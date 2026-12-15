import { describe, expect, it } from 'vitest'
import { answerWhere, clientAnswerBy, logSummary } from '../app/lib/post-log-core'

/**
 * THE POST'S LOG SAYS WHERE AN ANSWER CAME FROM (the owner, 7 Dec 2026). Justin's "96" was refused on his portal, made
 * again, and approved ten minutes after booking — and the Log said only "Approve — by The client". Nobody could tell
 * whether that was the client's portal link or somebody on the team recording it, or what name was typed.
 */
const nameOf = (id: string | null | undefined) => (id === 'u-manal' ? 'Manal Rizwan' : null)
const AT = '2026-12-04T01:04:38.669Z'

describe('where a client answer came from', () => {
  it('the portal link: says so, with the name that was typed', () => {
    const post = { client_reviews: [{ at: AT, by: 'Justin Engelke', verdict: 'approved', version: 1 }] }
    expect(answerWhere({ action: 'client_ok', actor_id: null, hat: 'client', at: AT }, post, nameOf))
      .toBe('On the client portal (name typed, no login).')
    expect(clientAnswerBy({ action: 'client_ok', actor_id: null, at: AT }, post)).toBe('Justin Engelke (the client)')
  })
  it('the portal link with no name on record says only where', () => {
    expect(answerWhere({ action: 'client_not_approved', actor_id: null, hat: 'client', at: AT }, {}, nameOf))
      .toBe('On the client portal (no name typed, no login).')
    expect(clientAnswerBy({ action: 'client_not_approved', actor_id: null, at: AT }, {})).toBeNull()
  })
  it('one platform at a time: the name is read off that platform’s answer', () => {
    const post = { client_review_by: { 'acc-ig': { at: AT, by: 'Paula', verdict: 'approved', version: 2 } } }
    expect(answerWhere({ action: 'client_ok_some', actor_id: null, hat: 'client', at: AT }, post, nameOf)).toBe('On the client portal (name typed, no login).')
    expect(clientAnswerBy({ action: 'client_ok_some', actor_id: null, at: AT }, post)).toBe('Paula (the client)')
    expect(clientAnswerBy({ action: 'client_ok', actor_id: 'u-manal', at: AT }, post)).toBeNull()
  })
  it('a team member recording it in MD App is named, never passed off as the client', () => {
    expect(answerWhere({ action: 'client_ok', actor_id: 'u-manal', hat: 'am', at: AT }, {}, nameOf))
      .toBe('Recorded in MD App by Manal Rizwan, for the client. Not from the client’s portal.')
    expect(answerWhere({ action: 'approve_for_client', actor_id: 'u-manal', hat: 'am', at: AT }, {}, nameOf))
      .toBe('Recorded in MD App by Manal Rizwan, for the client. Not from the client’s portal.')
  })
  it('a move that is not a client answer says nothing', () => {
    expect(answerWhere({ action: 'book', actor_id: 'u-manal', hat: 'am', at: AT }, {}, nameOf)).toBeNull()
    expect(answerWhere({ action: 'booking_done', actor_id: null, hat: 'system', at: AT }, {}, nameOf)).toBeNull()
  })
})

describe('the top of the log: who made the post, and its client setting', () => {
  const row = { created_by: 'u-manal', created_at: '2026-12-04T00:52:00.000Z', if_no_answer: 'wait', stage: 'booked' }
  it('names the maker and the setting, in the words the window uses', () => {
    expect(logSummary(row, { nameOf, asksClient: true })).toEqual({
      made_by: 'Manal Rizwan', made_at: '2026-12-04T00:52:00.000Z', if_no_answer: 'Wait for the client',
    })
    expect(logSummary({ ...row, if_no_answer: undefined }, { nameOf, asksClient: true }).if_no_answer).toBe('Post anyway')
    expect(logSummary({ ...row, if_no_answer: 'none' }, { nameOf, asksClient: true }).if_no_answer).toBe('No approval needed')
  })
  it('no client setting for a client who is not asked (not on the portal, or MD Media itself)', () => {
    expect(logSummary(row, { nameOf, asksClient: false }).if_no_answer).toBeNull()
  })
  it('a maker who is not on the team any more is not invented', () => {
    expect(logSummary({ ...row, created_by: 'u-gone' }, { nameOf, asksClient: true }).made_by).toBeNull()
  })
})
