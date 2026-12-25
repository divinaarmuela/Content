import { describe, expect, it } from 'vitest'
import { failuresToTell, FAILURE_MOVES } from '../app/lib/post-notify-core'
import { EMAILED_MOVES } from '../app/lib/post-notify-core'
import fs from 'fs'

/** "Make it one hour after the failure and that's it" (the owner, 25 Dec 2026). */
const NOW = new Date('2026-12-28T05:00:00.000Z')
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
const ev = (rev: number, action: string, min: number, post_id = 'p1') => ({ post_id, rev, action, at: ago(min) })

describe('a post that did not go out is emailed once, one hour after', () => {
  it('not before the hour', () => {
    expect(failuresToTell([ev(1, 'book', 120), ev(2, 'record_failed', 59)], NOW)).toEqual([])
  })
  it('at the hour', () => {
    expect(failuresToTell([ev(1, 'book', 120), ev(2, 'record_failed', 61)], NOW).map(e => e.rev)).toEqual([2])
  })
  it('an old failure is never told (the six of December)', () => {
    expect(failuresToTell([ev(2, 'record_failed', 5 * 24 * 60)], NOW)).toEqual([])
  })
  it('later partial records of the same attempt are the same failure: only the first is told, once', () => {
    const out = failuresToTell([ev(1, 'book', 300), ev(2, 'record_partial', 100), ev(3, 'record_partial', 90), ev(4, 'record_partial', 70)], NOW)
    expect(out.map(e => e.rev)).toEqual([2])
  })
  it('a failure after a re-booking is a new failure', () => {
    const out = failuresToTell([ev(2, 'record_failed', 170), ev(3, 'book', 150), ev(4, 'record_failed', 65)], NOW)
    expect(out.map(e => e.rev)).toEqual([4])
  })
  it('the failure moves are not emailed the moment they land', () => {
    for (const m of FAILURE_MOVES) expect(EMAILED_MOVES.has(m)).toBe(true) // still worded and planned…
    const src = fs.readFileSync('app/lib/post-notify.ts', 'utf8')
    expect(src).toMatch(/if \(FAILURE_MOVES\.has\(notice\.action\)\) return/) // …but sendPostNotice holds them back
  })
  it('the 10-minute sweep sends them', () => {
    expect(fs.readFileSync('app/inngest/functions.ts', 'utf8')).toContain('sendFailedPostEmails')
  })
})
