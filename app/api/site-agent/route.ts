import { createHash } from 'node:crypto'
import { convertToModelMessages, stepCountIs, streamText, tool, type UIMessage } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { table } from '@/lib/db'
import {
  SITE_AGENT_CHOICES, SITE_AGENT_LIMITS, SITE_AGENT_MODEL, calendarFor, countVisit, leadProblem, overLimit,
  siteAgentInstructions, submitBodyFor, type AgentLead,
} from '../../lib/site-agent-core'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/**
 * THE WEBSITE'S AGENT (site-agent-core). PUBLIC: no sign-in, and so no tool here reads anything — the two tools are
 * "show the tappable options" and "save this lead and open the calendar". The lead is saved by /api/submit itself,
 * the one road every website lead takes (the team's email, the ad fields, the timeline, the live "new lead" all come
 * from it), so a chat lead cannot differ from a form lead.
 *
 * Ceilings on every request: the conversation's length, the size of one message, the size of one reply, and how many
 * requests one visitor makes in a day (a counter in claim_locks, bumped inside a claim — never check-then-write).
 *
 * SITE_AGENT_DRY_RUN=1 (local trials only): the conversation runs and the calendar opens, but no lead is saved and
 * nobody is emailed.
 */
export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'The chat is not switched on' }, { status: 503 })
  const body = await req.json().catch(() => null) as { messages?: UIMessage[]; tracking?: { utm?: unknown; first_visit?: unknown; page?: string | null } } | null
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
  const now = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'full', timeStyle: 'short' })

  const result = streamText({
    model: anthropic(SITE_AGENT_MODEL),
    system: siteAgentInstructions(now),
    messages: await convertToModelMessages(messages),
    maxOutputTokens: SITE_AGENT_LIMITS.reply,
    stopWhen: stepCountIs(SITE_AGENT_LIMITS.steps),
    tools: {
      show_options: tool({
        description: 'Show the visitor tappable options for the service question or the budget question. Call it in the same turn as you ask.',
        inputSchema: z.object({ kind: z.enum(['service', 'budget']) }),
        execute: async ({ kind }) => ({ kind, options: [...SITE_AGENT_CHOICES[kind]] }),
      }),
      book_call: tool({
        description: 'Save the visitor\'s details as a new lead and open the booking calendar in the chat. Call once, when everything required is collected.',
        inputSchema: z.object({
          first_name: z.string(), last_name: z.string(), email: z.string(), phone: z.string(), business: z.string(),
          service: z.string().describe('exactly one of the service options'),
          need: z.string().describe('what they want help with, in their words'),
          found: z.string().describe('how they found MD Media'),
          budget: z.string().nullable().optional().describe('exactly one of the budget options, or left out'),
          goal: z.string().nullable().optional(), struggles: z.string().nullable().optional(),
        }),
        execute: async (input) => {
          const lead = input as AgentLead
          const problem = leadProblem(lead)
          if (problem) return { ok: false as const, problem }
          if (process.env.SITE_AGENT_DRY_RUN !== '1') {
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
              // as on /book-call: the calendar still opens, and the booking's webhook makes the lead
              console.error('site agent lead save failed:', e)
            }
          }
          return { ok: true as const, ...calendarFor(lead) }
        },
      }),
    },
  })
  return result.toUIMessageStreamResponse()
}
