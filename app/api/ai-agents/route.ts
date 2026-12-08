import { createHash } from 'node:crypto'
import { convertToModelMessages, streamText, type UIMessage } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { groq } from '@ai-sdk/groq'
import { NextResponse } from 'next/server'
import { table } from '@/lib/db'
import { DEMO_LIMITS, countDemoVisit, demoAgent, demoAgentInstructions, demoAgentModel, demoOverLimit } from '../../lib/demo-agents-core'

export const maxDuration = 30
export const dynamic = 'force-dynamic'

/**
 * THE AI AGENTS PAGE'S CHAT (demo-agents-core has the five agents and the reasons). PUBLIC: no sign-in, so it reads
 * nothing from the dashboard and has NO TOOLS — a demo agent answers from the facts written for its made-up business
 * and nothing else. Nothing is saved: no lead, no booking, no chat log.
 *
 * Ceilings on every request: the conversation's length, the size of one message, the size of one reply, and how many
 * requests one visitor makes in a day (a counter in claim_locks, bumped inside a claim — never check-then-write).
 */
export async function POST(req: Request) {
  const answers = demoAgentModel({
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, GROQ_API_KEY: process.env.GROQ_API_KEY,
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

  const now = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'full', timeStyle: 'short' })
  const result = streamText({
    model: answers.provider === 'groq' ? groq(answers.model) : anthropic(answers.model),
    system: demoAgentInstructions(agent, now),
    messages: await convertToModelMessages(messages),
    maxOutputTokens: DEMO_LIMITS.reply,
  })
  return result.toUIMessageStreamResponse()
}
