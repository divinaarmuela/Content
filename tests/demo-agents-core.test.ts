import { describe, expect, it } from 'vitest'
import {
  DEMO_AGENTS, DEMO_LIMITS, countDemoVisit, demoAgent, demoAgentInstructions, demoAgentModel, demoOverLimit,
  DEMO_CLAUDE_MODEL, DEMO_GROQ_MODEL,
} from '../app/lib/demo-agents-core'

/** THE AI AGENTS PAGE (the owner, 8 Dec 2026): five example agents on the public site, each for a made-up business. */
describe('the five demo agents', () => {
  it('there are five, each for a different kind of business, with something to tap and facts to answer from', () => {
    expect(DEMO_AGENTS).toHaveLength(5)
    expect(new Set(DEMO_AGENTS.map(a => a.id)).size).toBe(5)
    expect(DEMO_AGENTS.map(a => a.id)).toEqual(['restaurant', 'finance', 'property', 'clinic', 'trades'])
    for (const a of DEMO_AGENTS) {
      expect(a.starters.length).toBeGreaterThanOrEqual(3)
      expect(a.facts.length).toBeGreaterThanOrEqual(5)
      expect(a.hello).toContain(a.business)
      // its app: a splash line, four things to tap on the home screen, and a name for who is typing
      expect(a.splash[0].length).toBeGreaterThan(10)
      expect(a.tiles).toHaveLength(4)
      expect(a.persona.length).toBeGreaterThan(2)
    }
    expect(demoAgent('finance')?.business).toBe('Harbour Lane Finance')
    expect(demoAgent('nope')).toBeNull()
    expect(demoAgent(undefined)).toBeNull()
  })
  it('every agent is told it is a demo for a fictional business, to stay on its facts, and to ask for no contact details', () => {
    for (const a of DEMO_AGENTS) {
      const said = demoAgentInstructions(a, 'Wednesday 9 December 2026, 2:00 pm')
      expect(said).toContain('FICTIONAL business made by MD Media')
      expect(said).toContain('Answer only from the FACTS below')
      // an email only for the confirmation they asked for (10 Dec 2026, demo-agents-email.test.ts); nothing else
      expect(said).toContain('never ask for a phone number, an address or a surname')
      expect(said).toContain('Ask for an email address only as below')
      expect(said).toContain('That was a demo, so nothing was really booked.')
      expect(said).toContain(a.facts[0])
      expect(said).toContain('Wednesday 9 December 2026, 2:00 pm')
    }
  })
  it('the finance agent gives no financial advice and the clinic agent no medical advice', () => {
    expect(demoAgentInstructions(demoAgent('finance')!, 'now')).toContain('You never give financial advice')
    expect(demoAgentInstructions(demoAgent('clinic')!, 'now')).toContain('You never give medical advice')
    expect(demoAgentInstructions(demoAgent('property')!, 'now')).toContain('Never estimate what a property is worth')
    expect(demoAgentInstructions(demoAgent('trades')!, 'now')).toContain('Never give a fixed price')
  })
})

describe('the ceilings on a public page', () => {
  const msg = (role: string, text: string) => ({ role, parts: [{ type: 'text', text }] })
  it('a conversation has a length and a message has a size', () => {
    expect(demoOverLimit([msg('user', 'hi')])).toBeNull()
    expect(demoOverLimit(Array.from({ length: DEMO_LIMITS.messages + 1 }, () => msg('user', 'hi')))).toMatch(/reached its length/)
    expect(demoOverLimit([msg('user', 'x'.repeat(DEMO_LIMITS.input + 1))])).toMatch(/too long/)
  })
  it('one visitor has a number of requests a day', () => {
    expect(countDemoVisit(null)).toEqual({ count: 1 })
    expect(countDemoVisit({ count: DEMO_LIMITS.perDay - 1 })).toEqual({ count: DEMO_LIMITS.perDay })
    expect(countDemoVisit({ count: DEMO_LIMITS.perDay })).toBeNull()
  })
})

describe('which model answers the demos', () => {
  it('the free one as soon as it has a key, Claude until then, and nothing without a key', () => {
    expect(demoAgentModel({ ANTHROPIC_API_KEY: 'a' })).toEqual({ provider: 'anthropic', model: DEMO_CLAUDE_MODEL })
    expect(demoAgentModel({ ANTHROPIC_API_KEY: 'a', GROQ_API_KEY: 'g' })).toEqual({ provider: 'groq', model: DEMO_GROQ_MODEL })
    expect(demoAgentModel({ ANTHROPIC_API_KEY: 'a', GROQ_API_KEY: 'g', DEMO_AGENTS_PROVIDER: 'Anthropic' })).toEqual({ provider: 'anthropic', model: DEMO_CLAUDE_MODEL })
    // hard-coded Qwen (28 Dec 2026): the old Vercel variable no longer picks a model
    expect(demoAgentModel({ GROQ_API_KEY: 'g', DEMO_AGENTS_GROQ_MODEL: 'openai/gpt-oss-120b' })).toEqual({ provider: 'groq', model: 'qwen/qwen3.8-27b' })
    expect(demoAgentModel({})).toBeNull()
  })
})

/* the owner, 8 Dec 2026: "I would also want restaurant to perform ordering, look up and stuff" */
describe('the restaurant takes an order and looks one up', () => {
  const r = DEMO_AGENTS.find(a => a.id === 'restaurant')!
  const said = demoAgentInstructions(r, 'Tuesday 8 December 2026, 6:00 pm')
  it('has a priced takeaway menu, so a total can be added up and never invented', () => {
    for (const dish of ['Margherita $24', 'Diavola $28', 'Cacio e pepe $28', 'Tiramisu $16']) expect(said).toContain(dish)
    expect(said).toMatch(/add up the total/i)
    expect(said).toMatch(/pickup/i)
  })
  it('holds sample orders and a booking it can look up by number or name', () => {
    expect(said).toContain('Order 4821')
    expect(said).toContain('Order 4830')
    expect(said).toMatch(/Booking under Sofia/)
    expect(said).toMatch(/not find/i)
  })
  it('its home screen offers both', () => {
    expect(r.tiles.map(t => t.title)).toEqual(['Book a table', 'Order takeaway', 'Track an order', 'Dietary'])
    expect(r.tiles[2].ask).toContain('4821')
  })
})

/* the owner, 8 Dec 2026: "also skin clinic as well" */
describe('the skin clinic takes a product order and looks up an appointment', () => {
  const c = DEMO_AGENTS.find(a => a.id === 'clinic')!
  const said = demoAgentInstructions(c, 'Tuesday 8 December 2026, 6:00 pm')
  it('has priced skincare to order and appointments and orders on file', () => {
    for (const x of ['Daily SPF 50 $42', 'Vitamin C serum $68', 'Appointment under Chloe', 'Order 2207']) expect(said).toContain(x)
    expect(said).toMatch(/add up the total/i)
    expect(said).toMatch(/not find/i)
  })
  it('its home screen offers them', () => {
    expect(c.tiles.map(t => t.title)).toEqual(['Facials', 'Skincare', 'My booking', 'Consultation'])
  })
})
