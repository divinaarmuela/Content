import { createHash } from 'node:crypto'
import { convertToModelMessages, stepCountIs, streamText, tool, type UIMessage } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { groq } from '@ai-sdk/groq'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { table } from '@/lib/db'
import {
  SITE_AGENT_CHOICES, SITE_AGENT_LIMITS, countVisit, leadProblem, overLimit,
  siteAgentInstructions, siteAgentModel, submitBodyFor, type AgentLead,
  applicationProblem, applicationBodyFor, type AgentApplication,
} from '../../lib/site-agent-core'
import { openStartMonths } from '../../lib/q1-apply-core'
import { slotLabel, slotsFor, windowStart, type Want } from '../../lib/calendly-booking-core'
import { chatLogId, chatLogRow } from '../../lib/site-chat-log-core'
import { bookCall, bookingIsOn, openTimes } from '../../lib/calendly-booking'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const TZ = 'Australia/Melbourne'

/**
 * THE WEBSITE'S AGENT (site-agent-core). PUBLIC: no sign-in, and so no tool here reads anything from the dashboard.
 * Three tools: "show the tappable options", "save this lead and offer times", "book the time they picked". The lead
 * is saved by /api/submit itself, the one road every website lead takes (the team's email, the ad fields, the
 * timeline, the live "new lead" all come from it), so a chat lead cannot differ from a form lead.
 *
 * THE CALL IS BOOKED HERE, NOT IN A CALENDAR (the owner, 3 Dec 2026: "can't it be filling up in the backend and
 * books it there?"): the open times come from Calendly, a few are offered in the conversation, and the one they pick
 * is booked through Calendly's Scheduling API (calendly-booking).
 *
 * NO CALENDAR, EVER (the owner, 3 Dec 2026, of the calendar that opened in the chat: "calendar should never open here
 * but conversation only … ask them when are they free and check the time that suits them"). The visitor says when
 * suits, `find_times` checks exactly that against what is open, and the answer is offered as buttons. WHENEVER
 * Calendly cannot be asked or says no — no token, no times, a refused booking — the answer carries `mode: 'team'`:
 * their details are already saved as a lead (the team's "New lead" email has gone), so the agent says the team
 * will ring to lock a time in. Nobody is left without a next step, and nobody is shown a calendar.
 *
 * Ceilings on every request: the conversation's length, the size of one message, the size of one reply, and how many
 * requests one visitor makes in a day (a counter in claim_locks, bumped inside a claim — never check-then-write).
 *
 * SITE_AGENT_DRY_RUN=1 (local trials only): the conversation runs, but no lead is saved, nobody is emailed and no
 * call is booked.
 */
const leadFields = {
  first_name: z.string(), last_name: z.string(), email: z.string(), phone: z.string(), business: z.string(),
  service: z.string().describe('exactly one of the service options'),
  need: z.string().describe('what they want help with, in their words'),
  found: z.string().describe('how they found MD Media'),
  budget: z.string().nullable().optional().describe('exactly one of the budget options, or left out'),
  goal: z.string().nullable().optional(), struggles: z.string().nullable().optional(),
}

export async function POST(req: Request) {
  // Claude, or Groq when it is asked for and has a key (site-agent-core siteAgentModel). Each variable is spelled out.
  const answers = siteAgentModel({
    ANTHROPIC_API_KEY: process.env.ANT_API_KEY || process.env.ANTHROPIC_API_KEY, GROQ_API_KEY: process.env.GROQ_API_KEY,
    SITE_AGENT_PROVIDER: process.env.SITE_AGENT_PROVIDER, SITE_AGENT_GROQ_MODEL: process.env.SITE_AGENT_GROQ_MODEL,
  })
  if (!answers) return NextResponse.json({ error: 'The chat is not switched on' }, { status: 503 })
  const body = await req.json().catch(() => null) as { id?: unknown; messages?: UIMessage[]; tracking?: { utm?: Record<string, string | null> | null; first_visit?: unknown; page?: string | null } } | null
  const messages = Array.isArray(body?.messages) ? body!.messages : []
  if (messages.length === 0) return NextResponse.json({ error: 'Nothing to answer' }, { status: 400 })
  const over = overLimit(messages as never)
  if (over) return NextResponse.json({ error: over }, { status: 429 })

  // one visitor, one day: a hash of the address, never the address itself
  const ip = (req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? 'unknown').split(',')[0].trim()
  const day = new Date().toISOString().slice(0, 10)
  const key = `site_agent__${day}__${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`
  try {
    const counted = await table<{ id: string; count?: number }>('claim_locks' as never).claim(key, cur => {
      const next = countVisit(cur)
      return next ? { ...(cur ?? { id: key }), ...next } as never : null
    })
    if (!counted.claimed) return NextResponse.json({ error: 'That is the limit for today. You can book a call at /book-call.' }, { status: 429 })
  } catch (e) {
    // the counter must never be the reason a visitor cannot book
    console.error('site agent counter failed:', e)
  }

  const tracking = body?.tracking ?? {}
  const origin = new URL(req.url).origin
  const dry = process.env.SITE_AGENT_DRY_RUN === '1'
  const now = new Date().toLocaleString('en-AU', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' })

  /**
   * The open times that answer "when are you free?", or none when Calendly cannot be asked. A local test run
   * (SITE_AGENT_DRY_RUN) has no Calendly: it gets weekday half-hours, 9 to 5, so the conversation can be walked.
   */
  const timesFor = async (want: Want) => {
    const nowMs = Date.now()
    if (dry && !bookingIsOn()) {
      const fake: string[] = []
      for (let t = Math.ceil(nowMs / 1_800_000) * 1_800_000; t < nowMs + 21 * 86_400_000; t += 1_800_000) {
        const d = new Date(t); const day = d.toLocaleDateString('en-AU', { timeZone: TZ, weekday: 'short' })
        const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d))
        if (day !== 'Sat' && day !== 'Sun' && hour >= 9 && hour < 17) fake.push(d.toISOString())
      }
      return slotsFor(fake, TZ, nowMs, want)
    }
    if (!bookingIsOn()) return { matched: false, slots: [] }
    try { return slotsFor(await openTimes(windowStart(want, nowMs)), TZ, nowMs, want) }
    catch (e) { console.error('site agent: open times failed:', e); return { matched: false, slots: [] } }
  }
  /** what the agent is told when the call cannot be booked here: the lead is saved, the team rings */
  const team = { ok: false as const, mode: 'team' as const, note: 'The call could not be booked here. Their details ARE saved with the team. Tell them, in one sentence, that our team will ring them to lock in a time. Do not mention a calendar or a form.' }
  const whenFields = {
    date: z.string().nullable().optional().describe('the day they asked for, as YYYY-MM-DD in Melbourne time, worked out from today\'s date; leave out if they named no day'),
    part: z.enum(['morning', 'afternoon', 'evening', 'any']).nullable().optional().describe('the part of the day they asked for; "any" if they did not say'),
  }
  const offer = async (want: Want) => {
    const found = await timesFor(want)
    if (found.slots.length === 0) return team
    return { ok: true as const, mode: 'times' as const, matched: found.matched, timezone: 'Melbourne time', slots: found.slots,
      note: found.matched ? 'These are open in what they asked for. Ask which one suits.' : 'Nothing is open in what they asked for. Say so in a few words and offer these nearest open times instead.' }
  }

  const result = streamText({
    model: answers.provider === 'groq' ? groq(answers.model) : anthropic(answers.model),
    system: siteAgentInstructions(now),
    messages: await convertToModelMessages(messages),
    maxOutputTokens: SITE_AGENT_LIMITS.reply,
    stopWhen: stepCountIs(SITE_AGENT_LIMITS.steps),
    tools: {
      show_options: tool({
        description: 'Show the visitor tappable options for the service question or the budget question. Call it in the same turn as you ask. NEVER call it for something the visitor has already told you earlier in the chat (for example they opened by saying they need a website), and never twice for the same kind.',
        inputSchema: z.object({ kind: z.enum(['service', 'budget', 'category', 'investment', 'outcome', 'start']) }),
        execute: async ({ kind }) => ({ kind, options: [...(kind === 'start' ? openStartMonths(new Date()) : SITE_AGENT_CHOICES[kind])] }),
      }),
      book_call: tool({
        description: 'Save the visitor\'s details as a new lead. Call ONCE, THE MOMENT the required details are collected, BEFORE asking when they are free: a visitor who leaves at the time question must still be a lead. Pass date and part only if they have already said when suits.',
        inputSchema: z.object({ ...leadFields, ...whenFields }),
        execute: async (input) => {
          const { date, part, ...rest } = input
          const lead = rest as AgentLead
          const problem = leadProblem(lead)
          if (problem) return { ok: false as const, problem }
          if (!dry) {
            try {
              const res = await fetch(`${origin}/api/submit`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(submitBodyFor(lead, tracking)),
              })
              if (res.status === 400) {
                const j = await res.json().catch(() => ({})) as { error?: string }
                return { ok: false as const, problem: j.error ?? 'Some details are missing.' }
              }
            } catch (e) {
              // the booking still goes ahead, and the booking's webhook makes the lead
              console.error('site agent lead save failed:', e)
            }
          }
          // THE LEAD IS SAVED BEFORE THE TIME IS ASKED (the owner, 3 Dec 2026, of a visitor whose details were all
          // gathered and who then stopped at the time question: "why no new lead"). Only when they have already
          // said when suits are times offered in the same step.
          if (!date && (!part || part === 'any')) return { ok: true as const, saved: true as const, mode: 'ask_when' as const, note: 'Their details are saved with the team. Now ask when suits them for the call (a day and roughly what time), then call find_times with their answer.' }
          return offer({ date, part })
        },
      }),
      apply_q1: tool({
        description: 'Send the visitor\'s Q1 2027 application to the team. Call ONCE, the moment you have the four answers (category, investment, outcome, start) and their name, business, email and phone.',
        inputSchema: z.object({
          first_name: z.string(), last_name: z.string(), email: z.string(), phone: z.string(), business: z.string(),
          category: z.string(), investment: z.string(), outcome: z.string(), start: z.string(),
        }),
        execute: async (input) => {
          const app = input as AgentApplication
          const problem = applicationProblem(app)
          if (problem) return { ok: false as const, problem }
          if (dry) return { ok: true as const, applied: true as const }
          try {
            const res = await fetch(`${origin}/api/submit`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(applicationBodyFor(app, tracking)),
            })
            if (!res.ok) {
              const j = await res.json().catch(() => ({})) as { error?: string }
              return { ok: false as const, problem: j.error ?? 'It did not go through. Ask them to try again in a moment, or use the form at /#apply.' }
            }
            return { ok: true as const, applied: true as const }
          } catch (e) {
            console.error('site agent application failed:', e)
            return { ok: false as const, problem: 'It did not go through. Ask them to try again in a moment, or use the form at /#apply.' }
          }
        },
      }),
      find_times: tool({
        description: 'Check what is open for the day and part of the day the visitor said suits them. Call it after book_call, with their answer to "when suits you?", and again whenever none of the offered times suit or they name a different day ("what about Friday afternoon?", "anytime").',
        inputSchema: z.object(whenFields),
        execute: async ({ date, part }) => offer({ date, part }),
      }),
      confirm_time: tool({
        description: 'Book the call at the time the visitor picked. Pass the exact `start` of one of the offered slots, and their details again.',
        inputSchema: z.object({ ...leadFields, start_time: z.string().describe('the `start` value of the slot they chose, exactly as given') }),
        execute: async (input) => {
          const { start_time, ...rest } = input
          const lead = rest as AgentLead
          const problem = leadProblem(lead)
          if (problem) return { ok: false as const, problem }
          if (!Number.isFinite(Date.parse(start_time))) return { ok: false as const, problem: 'That is not one of the offered times. Call find_times for the day they want, then pass a slot\'s exact start.' }
          if (dry) return { ok: true as const, booked: { start: start_time, label: slotLabel(start_time, TZ), timezone: 'Melbourne time' } }
          try {
            const done = await bookCall({ lead, start: start_time, tz: TZ, utm: tracking.utm ?? null })
            return { ok: true as const, booked: { start: done.start, label: slotLabel(done.start, TZ), timezone: 'Melbourne time', reschedule_url: done.reschedule_url, cancel_url: done.cancel_url } }
          } catch (e) {
            console.error('site agent: booking failed:', e)
            const gone = e instanceof Error && /no longer open/.test(e.message)
            if (!gone) return team
            // the time went: offer what is open around it now
            const again = await offer({ date: new Date(start_time).toLocaleDateString('en-CA', { timeZone: TZ }), part: 'any' })
            return again.mode === 'times' ? { ...again, ok: false as const, problem: 'That time was just taken.' } : again
          }
        },
      }),
    },
  })
  // THE CHAT IS KEPT (the owner, 3 Dec 2026: "why don't we save the chat logs"): after every reply the whole
  // conversation is written to `site_chats`, one row per chat. It is how a missing lead or a wrong answer is looked
  // into afterwards. `consumeStream` lets the reply finish and be kept even if the visitor closes the tab mid-answer.
  // Keeping the log must never be the reason a visitor gets no reply, so its failure is only logged.
  const chatId = chatLogId(body?.id, messages as never)
  void result.consumeStream()
  return result.toUIMessageStreamResponse({
    originalMessages: messages,
    // THE REAL REASON, NOT "An error occurred" (28 Dec 2026: the chat failed and nobody could see why). The AI
    // service's own message, cut short; it never carries a key. The chat still shows its own friendly words.
    onError: (e) => { console.error('site agent:', e); return `AI error: ${String((e as Error)?.message ?? e).slice(0, 200)}` },
    onFinish: async ({ messages: all }) => {
      if (dry) return
      try {
        const nowIso = new Date().toISOString()
        await table('site_chats').claim(chatId, cur => chatLogRow(chatId, all as never, nowIso, typeof tracking.page === 'string' ? tracking.page : null, cur as never) as never)
      } catch (e) { console.error('site agent: chat log failed:', e) }
    },
  })
}
