import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { register } from '../instrumentation'

/** ANT_API_KEY is the working Claude key (the owner, 28 Dec 2026); every Claude call must use it. */
describe('one Claude key for the whole app', () => {
  it('puts ANT_API_KEY where the SDKs look, at server start', () => {
    const before = { ant: process.env.ANT_API_KEY, anthropic: process.env.ANTHROPIC_API_KEY }
    process.env.ANT_API_KEY = 'new-key'; process.env.ANTHROPIC_API_KEY = 'old-key'
    register()
    expect(process.env.ANTHROPIC_API_KEY).toBe('new-key')
    process.env.ANT_API_KEY = before.ant; process.env.ANTHROPIC_API_KEY = before.anthropic
    if (before.ant === undefined) delete process.env.ANT_API_KEY
    if (before.anthropic === undefined) delete process.env.ANTHROPIC_API_KEY
  })
  it('the website chat and the demo agents read it first', () => {
    for (const f of ['app/api/site-agent/route.ts', 'app/api/ai-agents/route.ts'])
      expect(readFileSync(f, 'utf8')).toContain('process.env.ANT_API_KEY || process.env.ANTHROPIC_API_KEY')
  })
})

import { demoReplyText } from '../app/lib/demo-agents-core'
describe('a demo reply is never cut (28 Dec 2026)', () => {
  it('keeps the whole reply', () => expect(demoReplyText('One? Two?')).toBe('One? Two?'))
  it('ends where the model glued on turns of its own (no space after the question)', () => {
    expect(demoReplyText('A Margherita is $24. Would you like to add it to your order?Great! Anything else?May I have your first name?'))
      .toBe('A Margherita is $24. Would you like to add it to your order?')
    expect(demoReplyText('Your order is ready.That was a demo.')).toBe('Your order is ready.')
  })
  it('never cuts prices, decimals or a normal reply', () => {
    expect(demoReplyText('Gluten-free adds $4.50. Which would you like?')).toBe('Gluten-free adds $4.50. Which would you like?')
    expect(demoReplyText('Hi! How can I help you today?')).toBe('Hi! How can I help you today?')
  })
})
