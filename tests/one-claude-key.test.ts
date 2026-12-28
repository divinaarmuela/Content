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
})
