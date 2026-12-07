import { describe, expect, it } from 'vitest'
import { checkPostTransition, readPostState, type AccountRef, type PostState } from '../app/lib/post-stage-core'
import { ACCOUNT_HOLD_LEAD_MS, accountHold, approvalOnly, skipWaitingJob } from '../app/lib/approval-only-core'

/**
 * APPROVAL ONLY (the owner, 8 Dec 2026): "allow the card to be made even though it's disconnected — we just want
 * approval … add a tag in the card … say approvals only, but once it's connected it will post".
 *
 * A post may go to an account that WAS connected and is not now. It is made, checked, booked in and shown to the
 * client like any post, and wears "Approval only". Its job waits instead of being refused by the provider; when the
 * account is connected again it is handed over for its time. Nothing changes for a post whose accounts are connected.
 */
const NOW = Date.parse('2026-12-08T00:00:00.000Z')
const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString()
const ACCOUNTS: AccountRef[] = [
  { id: 'acc-ig', platform: 'instagram', live: false },
  { id: 'acc-li', platform: 'linkedin', live: true },
]
const mk = (over: Record<string, unknown> = {}): PostState => readPostState({
  id: 'p1', client_id: 'c1', created_by: 'u-maker', stage: 'draft', rev: 1, stage_at: at(-1), draft_version: 1,
  channels: ['acc-ig'], slides: [{ url: 'https://media.mdmmarketing.com.au/test/1.png', name: '1.png', type: 'image' }],
  caption: 'Hello', per_channel: {}, scheduled_for: at(48), timezone: 'Australia/Melbourne', ...over,
})!
const AM = { id: 'u-am', hats: ['am' as const] }
const ctx = { now: NOW, accounts: ACCOUNTS, clientHasContact: true }

describe('the rules: a disconnected account no longer stops the post being booked for approval', () => {
  it('Schedule it books a draft whose account is disconnected', () => {
    expect(checkPostTransition(mk(), 'schedule_direct', AM, { expect_rev: 1, scheduled_for: at(48) }, ctx).ok).toBe(true)
  })
  it('Book in books an approved post whose account is disconnected', () => {
    const ready = mk({ stage: 'ready', sent_version: 1, draft_version: 2, approval: { version: 1, by: 'u-joy', hat: 'quality_reviewer', at: at(-1) } })
    expect(checkPostTransition(ready, 'book', AM, { expect_rev: 1 }, ctx).ok).toBe(true)
  })
  it('Post now is still refused: nothing can go out now on an account that is not connected', () => {
    const ready = mk({ stage: 'ready', sent_version: 1, draft_version: 2, approval: { version: 1, by: 'u-joy', hat: 'quality_reviewer', at: at(-1) } })
    const r = checkPostTransition(ready, 'post_now', AM, { expect_rev: 1, confirm: true }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/Instagram is not connected/)
  })
  it('an account that is not on file at all is still refused — there is nothing to reconnect', () => {
    const r = checkPostTransition(mk({ channels: ['acc-gone'] }), 'schedule_direct', AM, { expect_rev: 1, scheduled_for: at(48) }, ctx)
    expect(r.ok).toBe(false)
  })
})

describe('the tag', () => {
  it('names the network, and says it posts once connected', () => {
    expect(approvalOnly(mk({ stage: 'booked' }), ACCOUNTS)).toEqual({
      label: 'Approval only',
      line: 'Instagram is not connected, so this post is for approval only. It goes out at its time once Instagram is connected again.',
    })
  })
  it('several networks are named together; connected ones are left out', () => {
    const accounts: AccountRef[] = [...ACCOUNTS, { id: 'acc-tt', platform: 'tiktok', live: false }]
    expect(approvalOnly(mk({ channels: ['acc-ig', 'acc-li', 'acc-tt'] }), accounts)?.line)
      .toBe('Instagram and TikTok are not connected, so this post is for approval only on those. It goes out there at its time once they are connected again.')
  })
  it('no tag when every account is connected, when the accounts have not loaded, or once the post is out or cancelled', () => {
    expect(approvalOnly(mk({ channels: ['acc-li'] }), ACCOUNTS)).toBeNull()
    expect(approvalOnly(mk(), null)).toBeNull()
    expect(approvalOnly(mk({ stage: 'posted' }), ACCOUNTS)).toBeNull()
    expect(approvalOnly(mk({ stage: 'cancelled' }), ACCOUNTS)).toBeNull()
  })
})

describe('the job waits for the account, then goes — or is tried at its time', () => {
  const far = at(48)
  const accounts = [{ platform: 'instagram', active: false }, { platform: 'linkedin', active: true }]
  it('waits while a target account is disconnected and its time is far off', () => {
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['instagram'], accounts, nowMs: NOW })).toBe(true)
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['linkedin', 'instagram'], accounts, nowMs: NOW })).toBe(true)
  })
  it('does not wait once the account is connected again', () => {
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['instagram'], accounts: [{ platform: 'instagram', active: true }], nowMs: NOW })).toBe(false)
  })
  it('a second, connected account on the same network is enough', () => {
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['instagram'], accounts: [...accounts, { platform: 'instagram', active: true }], nowMs: NOW })).toBe(false)
  })
  it('never waits for a post whose accounts are all connected, or that has no account row to judge', () => {
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['linkedin'], accounts, nowMs: NOW })).toBe(false)
    expect(accountHold({ provider: null, scheduledFor: far, platforms: ['youtube'], accounts, nowMs: NOW })).toBe(false)
  })
  it('stops waiting 30 minutes before its time, so the connected networks still go out on time', () => {
    const soon = new Date(NOW + ACCOUNT_HOLD_LEAD_MS - 1000).toISOString()
    expect(accountHold({ provider: null, scheduledFor: soon, platforms: ['instagram', 'linkedin'], accounts, nowMs: NOW })).toBe(false)
  })
  it('a post with no time (Post now), and a job on our own Meta connection, never wait', () => {
    expect(accountHold({ provider: null, scheduledFor: null, platforms: ['instagram'], accounts, nowMs: NOW })).toBe(false)
    expect(accountHold({ provider: 'meta_ig', scheduledFor: far, platforms: ['instagram'], accounts, nowMs: NOW })).toBe(false)
  })
  it('the dispatcher leaves a waiting job alone until its time is near', () => {
    expect(skipWaitingJob({ waiting_on_account: true, scheduled_for: far }, NOW)).toBe(true)
    expect(skipWaitingJob({ waiting_on_account: true, scheduled_for: new Date(NOW + 20 * 60_000).toISOString() }, NOW)).toBe(false)
    expect(skipWaitingJob({ waiting_on_account: false, scheduled_for: far }, NOW)).toBe(false)
    expect(skipWaitingJob({ scheduled_for: far }, NOW)).toBe(false)
  })
})
