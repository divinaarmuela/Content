import { createHash } from 'node:crypto'
import { convertToModelMessages, hasToolCall, stepCountIs, streamText, tool, type UIMessage } from 'ai'
import { z } from 'zod'
import { anthropic } from '@ai-sdk/anthropic'
import { groq } from '@ai-sdk/groq'
import { NextResponse } from 'next/server'
import { table } from '@/lib/db'
import { DEMO_EMAIL_LIMITS, DEMO_LIMITS, countDemoVisit, demoAgent, demoAgentInstructions, demoAgentModel, demoConfirmEmail, demoEmailAddress, demoEmailText, demoOverLimit } from '../../lib/demo-agents-core'
import { sendSystemEmail } from '../../lib/mailer'

export const maxDuration = 30
export const dynamic = 'force-dynamic'

/**
 * THE AI AGENTS PAGE'S CHAT (demo-agents-core has the five agents and the reasons). PUBLIC: no sign-in, so it reads
 * nothing from the dashboard. A demo agent answers from the facts written for its made-up business and nothing else,
 * and has ONE tool: send_confirmation, which emails the visitor a demo confirmation they asked for (demo-agents-core
 * says why it is fenced as it is). Nothing is saved: no lead, no booking, no chat log.
 * DEMO_AGENTS_DRY_RUN=1 (local trials): the tool runs and answers, but no email leaves.
 *
 * Ceilings on every request: the conversation's length, the size of one message, the size of one reply, and how many
 * requests one visitor makes in a day (a counter in claim_locks, bumped inside a claim — never check-then-write).
 */
export async function POST(req: Request) {
  const answers = demoAgentModel({
    ANTHROPIC_API_KEY: process.env.ANT_API_KEY || process.env.ANTHROPIC_API_KEY, GROQ_API_KEY: process.env.GROQ_API_KEY,
    DEMO_AGENTS_PROVIDER: process.env.DEMO_AGENTS_PROVIDER, DEMO_AGENTS_GROQ_MODEL: process.env.DEMO_AGENTS_GROQ_MODEL,
  })
  if (!answers) return NextResponse.json({ error: 'The demos are not switched on' }, { status: 503 })
  const body = await req.json().catch(() => null) as { agent?: unknown; messages?: UIMessage[] } | null
  const agent = demoAgent(body?.agent)
  if (!agent) return NextResponse.json({ error: 'Which agent?' }, { status: 400 })
  const messages = Array.isArray(body?.messages) ? body!.messages : []
  if (messages.length === 0) return NextResponse.json({ error: 'Nothing to answer' }, { status: 400 })
  const over = demoOverLimit(messages as never)
  if (over) return NextResponse.json({ error: over }, { status: 429 })

  // one visitor, one day, across the five agents: a hash of the address, never the address itself
  const ip = (req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? 'unknown').split(',')[0].trim()
  const day = new Date().toISOString().slice(0, 10)
  const key = `demo_agent__${day}__${createHash('sha256').update(ip).digest('hex').slice(0, 24)}`
  try {
    const counted = await table<{ id: string; count?: number }>('claim_locks' as never).claim(key, cur => {
      const next = countDemoVisit(cur)
      return next ? { ...(cur ?? { id: key }), ...next } as never : null
    })
    if (!counted.claimed) return NextResponse.json({ error: 'That is the limit for today. Book a call and we will show you the rest.' }, { status: 429 })
  } catch (e) {
    // the counter must never be the reason the page does not work
    console.error('demo agent counter failed:', e)
  }

  // one more confirmation email for this key today, or false at the ceiling — counted inside a claim, never check-then-write
  const countEmail = async (k: string, max: number): Promise<boolean> => {
    const r = await table<{ id: string; count?: number }>('claim_locks' as never).claim(k, cur => {
      const n = Number(cur?.count ?? 0)
      return n >= max ? null : { ...(cur ?? { id: k }), count: n + 1 } as never
    })
    return r.claimed
  }
  const hash = (v: string) => createHash('sha256').update(v).digest('hex').slice(0, 24)

  const now = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'full', timeStyle: 'short' })
  const result = streamText({
    model: answers.provider === 'groq' ? groq(answers.model) : anthropic(answers.model),
    system: demoAgentInstructions(agent, now),
    messages: await convertToModelMessages(messages),
    // GROQ'S MODEL THINKS FIRST, AND THE THINKING COUNTS (the owner's screenshot, 28 Dec 2026: a reply cut off at
    // "I'm sorry, we"). 220 tokens ran out mid-sentence; it gets room to think, told to think little. The words stay
    // short because the instructions say so (under 60), not because the cap cuts them.
    maxOutputTokens: answers.provider === 'groq' ? DEMO_LIMITS.reply * 6 : DEMO_LIMITS.reply,
    // Qwen answers without thinking first: the reply comes straight out, nothing to cut it short
    providerOptions: answers.provider === 'groq' ? { groq: { reasoningEffort: 'none', reasoningFormat: 'hidden' } } : undefined,
    // THE EMAIL ENDS THE TURN (the owner, 10 Dec 2026: "two confirmation replies"): the chat's card says what happened,
    // so the model is not asked to say it again
    // ONE GO A TURN (the owner's screenshot, 28 Dec 2026: "like?Which dishes…", "order?Your order for Tiramisu…").
    // Groq's model calls tools it does not have; each failed call started another step that answered again, glued
    // onto the first with no space, and once invented the whole order. The email already ends the turn, so the demo
    // never needs a second step.
    stopWhen: [stepCountIs(1), hasToolCall('send_confirmation')],
    tools: {
      send_confirmation: tool({
        description: 'Email the visitor a confirmation of the booking or enquiry they just finished. Only after they said yes to an email and typed their address in this chat.',
        inputSchema: z.object({
          email: z.string().describe('the address the visitor typed, exactly'),
          first_name: z.string().describe('their first name, or empty'),
          summary: z.string().describe('one line: what was booked or asked, when, how many'),
        }),
        execute: async ({ email, first_name, summary }) => {
          const to = demoEmailAddress(email)
          if (!to) return { ok: false as const, problem: 'That does not look like an email address. Ask them to type it again.' }
          const mail = demoConfirmEmail(agent, { firstName: first_name, summary })
          if (!mail) return { ok: false as const, problem: 'There is nothing to confirm yet.' }
          try {
            if (!await countEmail(`demo_email__${day}__${hash(ip)}`, DEMO_EMAIL_LIMITS.perVisitor)
              || !await countEmail(`demo_email_to__${day}__${hash(to)}`, DEMO_EMAIL_LIMITS.perAddress)) {
              return { ok: false as const, problem: 'The demo has sent as many emails as it can today.' }
            }
            if (process.env.DEMO_AGENTS_DRY_RUN !== '1') await sendSystemEmail({ to, subject: mail.subject, html: mail.html })
            return { ok: true as const, sent_to: to, summary: demoEmailText(summary, DEMO_EMAIL_LIMITS.summary) }
          } catch (e) {
            console.error('demo agent confirmation email failed:', e)
            return { ok: false as const, problem: 'The email could not be sent just now.' }
          }
        },
      }),
    },
  })
  return result.toUIMessageStreamResponse()
}
