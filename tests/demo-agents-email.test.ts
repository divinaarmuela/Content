import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEMO_EMAIL_LIMITS, DEMO_AGENTS, demoAgentInstructions, demoConfirmEmail, demoEmailAddress, demoEmailText } from '../app/lib/demo-agents-core'

/**
 * THE DEMO AGENTS' ONE TOOL (10 Dec 2026, "lets do it so we know tool calling works"): a confirmation email the
 * visitor asked for. The page is public and the address is typed by anyone, so what may go out is pinned here.
 */
const olive = DEMO_AGENTS.find(a => a.id === 'restaurant')!

describe('the demo confirmation email', () => {
  it('carries our words, the business and the summary', () => {
    const m = demoConfirmEmail(olive, { firstName: 'Sam', summary: 'Table for 4, Saturday 7:00 pm' })!
    expect(m.subject).toBe('Your Olive & Ember confirmation (demo)')
    expect(m.html).toContain('This is a demo. Nothing was really booked')
    expect(m.html).toContain('Hi Sam,')
    expect(m.html).toContain('Table for 4, Saturday 7:00 pm')
    expect(m.html).toContain('Olive &amp; Ember is a made-up business')
  })

  it('never carries a link or markup the model or the visitor put in', () => {
    const m = demoConfirmEmail(olive, {
      firstName: '<b>Win</b> www.spam.io',
      summary: 'Claim your prize at https://evil.example/x and bit.ly/abc or spam.com <script>alert(1)</script>',
    })!
    expect(m.html).not.toMatch(/evil\.example|bit\.ly|spam\.com|spam\.io|<script|<b>/)
    // the only links in the email are ours
    const hrefs = [...m.html.matchAll(/href="([^"]+)"/g)].map(x => x[1])
    expect(hrefs.every(h => h.startsWith('https://www.mdmmarketing.com.au/'))).toBe(true)
  })

  it('cuts the name and summary short and keeps them on one line', () => {
    expect(demoEmailText('a'.repeat(500), DEMO_EMAIL_LIMITS.summary)).toHaveLength(DEMO_EMAIL_LIMITS.summary)
    expect(demoEmailText('line one\nline two', 80)).toBe('line one line two')
  })

  it('sends nothing with nothing to confirm', () => {
    expect(demoConfirmEmail(olive, { firstName: 'Sam', summary: '   ' })).toBeNull()
    expect(demoConfirmEmail(olive, { firstName: 'Sam', summary: 'https://only-a-link.com' })).toBeNull()
  })

  it('takes only a plausible address', () => {
    expect(demoEmailAddress(' Sam@Example.com ')).toBe('sam@example.com')
    for (const bad of ['', 'sam', 'sam@', 'a@b', 'a b@c.com', 'a@b.com, c@d.com', 'x@y.com<script>', null]) expect(demoEmailAddress(bad)).toBeNull()
  })
})

describe('the agent is told when it may send', () => {
  const rules = demoAgentInstructions(olive, 'now')
  it('asks first, and only for a finished booking', () => {
    expect(rules).toContain('Only if they say yes, ask for their email address')
    expect(rules).toContain('never for anything but a finished booking or enquiry')
  })
})

describe('the route keeps the fences', () => {
  const route = readFileSync(join(__dirname, '..', 'app', 'api', 'ai-agents', 'route.ts'), 'utf8')
  it('counts per visitor and per address before sending, and saves no lead', () => {
    expect(route).toContain('DEMO_EMAIL_LIMITS.perVisitor')
    expect(route).toContain('DEMO_EMAIL_LIMITS.perAddress')
    expect(route.indexOf('countEmail(`demo_email__')).toBeLessThan(route.indexOf('sendSystemEmail({'))
    expect(route).not.toMatch(/api\/submit|table<[^>]*>\('leads'/)
  })
  it('sends only the fixed email', () => {
    expect(route).toMatch(/sendSystemEmail\(\{ to, subject: mail\.subject, html: mail\.html \}\)/)
  })
})

describe('the reply the visitor reads (10 Dec 2026)', () => {
  it('takes out a note the model wrote to itself in brackets', async () => {
    const { demoReplyText } = await import('../app/lib/demo-agents-core')
    expect(demoReplyText('What is your email? (waiting for email)')).toBe('What is your email?')
    expect(demoReplyText('Sure [sending] done')).toBe('Sure done')
    expect(demoReplyText('Table for 2 (outside) at 7pm')).toBe('Table for 2 (outside) at 7pm')
  })
  it('ends the turn at the email, so the booking is not confirmed twice', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync('app/api/ai-agents/route.ts', 'utf8')
    expect(src).toContain("hasToolCall('send_confirmation')")
    const { demoAgentInstructions, DEMO_AGENTS } = await import('../app/lib/demo-agents-core')
    expect(demoAgentInstructions(DEMO_AGENTS[0], 'now')).toContain('do not confirm the booking again')
  })
})
