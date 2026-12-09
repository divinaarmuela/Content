import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { inviteeBody, matchSlot, offerSlots, pickEventType, slotLabel, slotsFor, windowStart, type CalEventType } from '../app/lib/calendly-booking-core'
import { CALENDLY_CALL_URL } from '../app/lib/book-call-core'
import type { AgentLead } from '../app/lib/site-agent-core'

/**
 * THE CHAT BOOKS THE CALL ITSELF (the owner, 3 Dec 2026: "can't it be filling up in the backend and books it
 * there?"). Calendly's Scheduling API; the event's own questions are read at run time, never copied here.
 */
const TZ = 'Australia/Melbourne'
const type: CalEventType = {
  uri: 'https://api.calendly.com/event_types/ABC', scheduling_url: CALENDLY_CALL_URL, name: 'Inquiry call - MD Media', duration: 10,
  locations: [{ kind: 'outbound_call' }],
  custom_questions: [
    { name: 'Please share anything that will help prepare for our meeting.', position: 1, required: true, enabled: true },
    { name: 'Which service are you after?', position: 0, required: true, enabled: true, answer_choices: ['Ongoing Marketing Services', 'Content Creation Packages', 'Not Sure'] },
    { name: 'What’s your #1 goal in the next 90 days?', position: 2, required: false, enabled: true },
    { name: 'What are you struggling with?', position: 3, required: true, enabled: true },
    { name: 'Monthly marketing budget', position: 4, required: false, enabled: true, answer_choices: ['$2,000 – $3,500/month', 'Not sure yet / Still figuring it out'] },
    { name: 'How did you find MD Marketing?', position: 5, required: true, enabled: true },
    { name: 'An old question', position: 6, required: true, enabled: false },
  ],
}
const lead: AgentLead = { first_name: 'Sam', last_name: 'Carter', email: 'sam@example.com', phone: '0400 000 000', business: 'Carter Cafe', service: 'Content Creation Packages', need: 'Reels for Instagram', found: 'Instagram', budget: null }

describe('which event it books', () => {
  it('the one the site’s Book a call link points at, matched by address', () => {
    const other = { ...type, uri: 'x', scheduling_url: 'https://calendly.com/mdmmarketing-info/another' }
    expect(pickEventType([other, type], CALENDLY_CALL_URL + '/')?.uri).toBe(type.uri)
    expect(pickEventType([other], CALENDLY_CALL_URL)).toBeNull()
  })
})

describe('the times it offers', () => {
  const now = Date.parse('2026-12-03T03:00:00Z') // Thu 3 Dec, 2:00 pm in Melbourne
  const times = [
    '2026-12-03T03:30:00Z', // 30 minutes away: too soon
    '2026-12-03T05:30:00Z', '2026-12-03T05:40:00Z', '2026-12-03T06:00:00Z', '2026-12-03T06:30:00Z',
    '2026-12-03T23:00:00Z', '2026-12-04T00:00:00Z', '2026-12-04T02:00:00Z',
    '2026-12-06T23:30:00Z',
  ]
  it('nothing within two hours, at most two a day, spread over the first days, four at most', () => {
    const slots = offerSlots(times, TZ, now)
    expect(slots.map(s => s.start)).toEqual(['2026-12-03T05:30:00Z', '2026-12-03T06:00:00Z', '2026-12-03T23:00:00Z', '2026-12-04T00:00:00Z'])
    expect(slots[0].label).toBe('Thu 3 Dec, 4:30 pm')
    expect(slots[2].label).toBe('Fri 4 Dec, 10:00 am')
  })
  // THE VISITOR SAYS WHEN (the owner, 3 Dec 2026: "ask them when are they free and check the time that suits them")
  it('"tomorrow morning" gets tomorrow morning, and only that', () => {
    const r = slotsFor(times, TZ, now, { date: '2026-12-04', part: 'morning' })
    expect(r.matched).toBe(true)
    expect(r.slots.map(s => s.label)).toEqual(['Fri 4 Dec, 10:00 am', 'Fri 4 Dec, 11:00 am'])
  })
  it('"this afternoon" leaves out what is under two hours away', () => {
    const r = slotsFor(times, TZ, now, { date: '2026-12-03', part: 'afternoon' })
    expect(r.matched).toBe(true)
    expect(r.slots.map(s => s.start)).toEqual(['2026-12-03T05:30:00Z', '2026-12-03T05:40:00Z'])
  })
  it('a part of the day with no day named looks across the days', () => {
    const r = slotsFor(times, TZ, now, { part: 'morning' })
    expect(r.matched).toBe(true)
    expect(r.slots.map(s => s.label)).toEqual(['Fri 4 Dec, 10:00 am', 'Fri 4 Dec, 11:00 am', 'Mon 7 Dec, 10:30 am'])
  })
  it('what they asked for is taken: the rest of that day first, then the days after, and it says it did not match', () => {
    const evening = slotsFor(times, TZ, now, { date: '2026-12-04', part: 'evening' })
    expect(evening.matched).toBe(false)
    expect(evening.slots.map(s => s.label)).toEqual(['Fri 4 Dec, 10:00 am', 'Fri 4 Dec, 11:00 am', 'Fri 4 Dec, 1:00 pm'])
    const saturday = slotsFor(times, TZ, now, { date: '2026-12-05', part: 'any' })
    expect(saturday.matched).toBe(false)
    expect(saturday.slots.map(s => s.label)).toEqual(['Mon 7 Dec, 10:30 am'])
  })
  it('no day and no part is the old offer; a junk date is ignored; many times are spread, not the first four in a row', () => {
    expect(slotsFor(times, TZ, now, null).slots).toEqual(offerSlots(times, TZ, now))
    expect(slotsFor(times, TZ, now, { date: 'friday', part: 'any' }).slots).toEqual(offerSlots(times, TZ, now))
    const day = Array.from({ length: 16 }, (_, i) => new Date(Date.parse('2026-12-07T22:00:00Z') + i * 1_800_000).toISOString()) // Tue 8 Dec 9:00 am on
    expect(slotsFor(day, TZ, now, { date: '2026-12-08', part: 'any' }).slots.map(s => s.label)).toEqual(['Tue 8 Dec, 9:00 am', 'Tue 8 Dec, 11:30 am', 'Tue 8 Dec, 2:00 pm', 'Tue 8 Dec, 4:30 pm'])
  })
  it('Calendly is asked about the week that holds the day they named, never the past, never beyond two months', () => {
    expect(windowStart(null, now)).toBe(now)
    expect(windowStart({ date: '2026-12-03' }, now)).toBe(now)
    expect(windowStart({ date: '2026-12-20' }, now)).toBe(Date.parse('2026-12-19T10:00:00Z'))
    expect(windowStart({ date: '2030-01-01' }, now)).toBe(now + 60 * 86_400_000)
  })
  it('none open means none offered — the team rings instead, no calendar', () => {
    expect(offerSlots([], TZ, now)).toEqual([])
    expect(offerSlots(['2026-12-03T03:10:00Z'], TZ, now)).toEqual([])
  })
  it('says a time the way a person would, in Melbourne', () => {
    expect(slotLabel('2026-12-07T22:25:00Z', TZ)).toBe('Tue 8 Dec, 9:25 am')
  })
  it('only a time that is still open can be booked — the exact instant, or nothing', () => {
    expect(matchSlot('2026-12-03T05:30:00.000Z', times)).toBe('2026-12-03T05:30:00Z')
    expect(matchSlot('2026-12-03T05:35:00Z', times)).toBeNull()
    expect(matchSlot('Thursday at 4', times)).toBeNull()
  })
})

describe('what it sends Calendly', () => {
  const body = inviteeBody({ eventType: type, start: '2026-12-03T05:30:00Z', lead, phone: '+61 400 000 000', tz: TZ, utm: { utm_source: 'ig', utm_campaign: 'Nov Leads' } }) as {
    event_type: string; start_time: string; invitee: Record<string, string>; location?: Record<string, string>
    questions_and_answers: { question: string; answer: string; position: number }[]; tracking: Record<string, string | null>
  }
  it('the event, the time, and who', () => {
    expect(body.event_type).toBe(type.uri)
    expect(body.start_time).toBe('2026-12-03T05:30:00Z')
    expect(body.invitee).toEqual({ name: 'Sam Carter', first_name: 'Sam', last_name: 'Carter', email: 'sam@example.com', timezone: TZ })
  })
  it('a phone-call event carries their number on the location', () => {
    expect(body.location).toEqual({ kind: 'outbound_call', location: '+61 400 000 000' })
    expect(inviteeBody({ eventType: { ...type, locations: [{ kind: 'zoom_conference' }] }, start: 'x', lead, phone: 'p', tz: TZ }).location).toEqual({ kind: 'zoom_conference' })
    expect(inviteeBody({ eventType: { ...type, locations: [] }, start: 'x', lead, phone: 'p', tz: TZ }).location).toBeUndefined()
  })
  it('a video-call event that asks for a phone number gets their number as that answer, and the other answers keep their places', () => {
    const meet: CalEventType = { ...type, locations: [{ kind: 'google_conference' }], custom_questions: [{ name: 'Phone number', position: 0, required: true, enabled: true }, ...(type.custom_questions ?? []).map(q => ({ ...q, position: q.position + 1 }))] }
    const b = inviteeBody({ eventType: meet, start: 'x', lead, phone: '+61 400 000 000', tz: TZ }) as { location?: unknown; questions_and_answers: { question: string; answer: string }[] }
    expect(b.location).toEqual({ kind: 'google_conference' })
    expect(b.questions_and_answers.map(q => [q.question, q.answer])).toEqual([
      ['Phone number', '+61 400 000 000'],
      ...body.questions_and_answers.map(q => [q.question, q.answer]),
    ])
  })
  it('the event’s OWN questions, word for word, in its order, ours filling them by position', () => {
    expect(body.questions_and_answers.map(q => [q.position, q.question, q.answer])).toEqual([
      [0, 'Which service are you after?', 'Content Creation Packages'],
      [1, 'Please share anything that will help prepare for our meeting.', 'Reels for Instagram'],
      // no goal given and it is optional: left out
      [3, 'What are you struggling with?', 'Not provided'], // required, and we hold nothing
      // no budget given and it is optional: left out
      [5, 'How did you find MD Marketing?', 'Instagram'],
    ])
  })
  it('a dropdown only ever gets one of its own choices; a switched-off question is not answered', () => {
    const odd = inviteeBody({ eventType: type, start: 'x', lead: { ...lead, service: 'Websites', budget: '$2,000 – $3,500/month' }, phone: 'p', tz: TZ }) as { questions_and_answers: { question: string; answer: string }[] }
    expect(odd.questions_and_answers.find(q => q.question === 'Which service are you after?')?.answer).toBe('Not Sure')
    expect(odd.questions_and_answers.find(q => q.question === 'Monthly marketing budget')?.answer).toBe('$2,000 – $3,500/month')
    expect(odd.questions_and_answers.some(q => q.question === 'An old question')).toBe(false)
  })
  it('a choice Calendly stores with a stray space is still matched, and sent in Calendly’s own spelling (read live, 3 Dec 2026)', () => {
    const spaced = { ...type, custom_questions: [{ name: 'Which service are you after? ', position: 0, required: true, enabled: true, answer_choices: ['Ongoing Marketing Services', 'Podcast Studio ', 'Studio Hire ', 'Not Sure '] }] }
    const out = (svc: string) => (inviteeBody({ eventType: spaced, start: 'x', lead: { ...lead, service: svc }, phone: 'p', tz: TZ }) as { questions_and_answers: { question: string; answer: string }[] }).questions_and_answers[0]
    expect(out('Podcast Studio')).toEqual({ question: 'Which service are you after? ', answer: 'Podcast Studio ', position: 0 })
    expect(out('Studio Hire').answer).toBe('Studio Hire ')
    expect(out('Not Sure').answer).toBe('Not Sure ')
  })

  it('says where the booking came from, and keeps an ad’s tags', () => {
    expect(body.tracking).toMatchObject({ utm_source: 'ig', utm_medium: 'chat', utm_campaign: 'Nov Leads' })
    expect((inviteeBody({ eventType: type, start: 'x', lead, phone: 'p', tz: TZ }) as { tracking: Record<string, string | null> }).tracking).toMatchObject({ utm_source: 'website', utm_medium: 'chat' })
  })
})

describe('the chat always has a way to book', () => {
  const route = readFileSync('app/api/site-agent/route.ts', 'utf8')
  it('no token, no open times, or a refused booking hand the visitor to the team, never to a calendar (the owner, 3 Dec 2026)', () => {
    expect(route).toContain("if (!bookingIsOn()) return { matched: false, slots: [] }")
    expect(route).toContain("if (found.slots.length === 0) return team")
    expect(route).toContain("if (!gone) return team")
    expect(route).not.toContain("mode: 'calendar'")
    expect(route).not.toContain('calendarFor')
    const ui = readFileSync('app/components/SiteAgent.tsx', 'utf8')
    expect(ui).not.toContain('CallEmbed')
    expect(ui).toContain("p.type === 'tool-find_times'")
  })
  it('a dry run books nothing', () => {
    expect(route).toContain("if (dry) return { ok: true as const, booked:")
    expect(route.indexOf('if (dry) return { ok: true as const, booked:')).toBeLessThan(route.indexOf('await bookCall('))
  })
  it('the read-only check is a super admin’s and books nothing', () => {
    const check = readFileSync('app/api/site-agent/check/route.ts', 'utf8')
    expect(check).toContain("await requireRole('super_admin')")
    expect(check).not.toContain('bookCall')
  })
})
