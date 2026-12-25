import { describe, expect, it } from 'vitest'
import { planMoveEmails, type Roster, type TeamPerson } from '../app/lib/post-notify-core'

/**
 * EVERY WORD FROM THE CLIENT GOES TO ONE GROUP (the owner, 25 Dec 2026: "make everything here consistent", "also add
 * the approved with a comment", "sometimes a super admin would make that card too"): the client's account managers,
 * the post's creator (a super admin too), whoever holds it, and the client-answer inbox.
 */
const person = (id: string, role: string, extra: Partial<TeamPerson> = {}): TeamPerson =>
  ({ id, email: `${id}@x.invalid`, name: id, role, active_status: true, ...extra })
const AM = person('am', 'account_manager')
const BOSS = person('boss', 'super_admin') // made the post; on no client's team
const HOLDER = person('ed', 'editor')
const CONTACT = person('contact', 'super_admin', { email: 'contact@mdmmarketing.com.au' })
const roster: Roster = { people: [AM, BOSS, HOLDER, CONTACT], clientTeamIds: ['am'], defaultSchedulerIds: [] }

const post = (over: Record<string, unknown> = {}) => ({
  id: 'p1', client_id: 'c1', created_by: 'boss', assigned_to: 'ed', stage: 'booked', rev: 9, sent_version: 2,
  client_review: { version: 2, verdict: 'approved', note: null, by: 'Paula', at: '2026-12-25T05:00:00.000Z' },
  booking: { pending: false, job_ids: ['j1'], at: '2026-12-25T04:00:00.000Z', for_time: '2026-12-28T02:00:00.000Z' },
  ...over,
}) as never

const who = (action: string, p: unknown, to: string, note: string | null = null) => {
  const r = planMoveEmails({
    action, from: 'booked', to: to as never, version: 2, effects: [], post: p as never, roster, actorId: null,
    now: '2026-12-25T05:00:00.000Z', note,
  })
  return r.ok ? r.emails.map(e => e.person.id).sort() : r.reason
}
const GROUP = ['am', 'boss', 'contact', 'ed']

describe('one group hears the client', () => {
  it('not approved', () => {
    expect(who('client_not_approved', post({ stage: 'draft', booking: null, client_review: { version: 2, verdict: 'not_approved', note: 'Fix the cover', by: 'Paula', at: '2026-12-25T05:00:00.000Z' } }), 'draft')).toEqual(GROUP)
  })
  it('approved WITH a comment', () => {
    expect(who('client_ok', post({ client_review: { version: 2, verdict: 'approved', note: 'Love it, tweak the caption', by: 'Paula', at: '2026-12-25T05:00:00.000Z' } }), 'booked')).toEqual(GROUP)
  })
  it('a change asked', () => {
    expect(who('client_ask_change', post({ stage: 'draft', changes_asked: { version: 2, by: null, who: 'client', to: 'ed', note: 'Shorter', at: '2026-12-25T05:00:00.000Z' } }), 'draft', 'Shorter')).toEqual(GROUP)
  })
  it('a plain approval tells nobody', () => {
    expect(who('client_ok', post(), 'booked')).toEqual([])
  })
})
