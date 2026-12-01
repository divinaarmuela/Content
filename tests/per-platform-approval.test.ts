import { describe, expect, it } from 'vitest'
import {
  checkPostTransition, planPostTransition, postActions, postLaneOf, readPostState, waitingForClientWords, POST_APPROVAL_LANES,
  type PostActor, type PostState, type TransitionContext,
} from '../app/lib/post-stage-core'
import {
  ANSWER_ALL_PLATFORMS, ANSWER_PLATFORMS, approvedChannels, clientStandingWords, partialHoldDue, partlyApproved, unapprovedChannels,
} from '../app/lib/one-portal-core'

/* ── ONE ANSWER PER PLATFORM (the owner, 1 Dec 2026): "approve 2 and not approve 1" ── */

const NOW_MS = Date.parse('2026-12-01T03:00:00.000Z')
const NOW = new Date(NOW_MS).toISOString()
const at = (min: number) => new Date(NOW_MS + min * 60_000).toISOString()
const ACCOUNTS = [
  { id: 'acc-ig', platform: 'instagram', live: true },
  { id: 'acc-fb', platform: 'facebook', live: true },
  { id: 'acc-li', platform: 'linkedin', live: true },
]
const ON: TransitionContext = { now: NOW, accounts: ACCOUNTS, clientHasContact: true, client: { portal_one: true }, bumpTo: at(30) }
const OFF: TransitionContext = { ...ON, client: {} }
const APPROVAL = { version: 1, by: 'u-qr', hat: 'quality_reviewer' as const, on_behalf_of_client: false, agreed_via: null, note: null, at: at(-60) }
const QC = { version: 1, by: 'u-qr', at: at(-60) }
const yes = (min = -5, by = 'Jordan') => ({ version: 1, verdict: 'approved' as const, note: null, by, at: at(min) })

function post(over: Partial<PostState> = {}): PostState {
  return {
    id: 'p1', client_id: 'c1', created_by: 'u-maker', stage: 'booked', rev: 3, stage_at: at(-30),
    draft_version: 2, sent_version: 1, scheduled_for: at(24 * 60), timezone: 'Australia/Melbourne',
    channels: ['acc-ig', 'acc-fb', 'acc-li'], slides: [{ url: 'https://x.invalid/1.png', name: '1.png', type: 'image' }], caption: 'Hi',
    per_channel: { 'acc-li': { caption: 'Hi, LinkedIn' } as never },
    approval_steps: null, approval: APPROVAL, qc_pass: QC, changes_asked: null, client_send: null, last_client_send: null,
    booking: { job_ids: ['job-1'], pending: false, at: at(-30), for_time: at(24 * 60) }, outcomes: {}, problem: null,
    cancelled: null, assigned_to: 'u-holder', source_item_id: 'i1', source_deleted: false, ...over,
  }
}
const CLIENT: PostActor = { id: null, hats: ['client'], name: 'the client' }
const SYSTEM: PostActor = { id: null, hats: ['system'] }
const planOk = (p: PostState, action: string, actor: PostActor, input: Record<string, unknown>, ctx = ON) => {
  const plan = planPostTransition(p, action, actor, input, ctx)
  if (!plan.ok) throw new Error(plan.reason)
  return plan
}

describe('which platforms the client has approved', () => {
  it('none, some by name, or all once the post is approved as a whole', () => {
    expect(approvedChannels(post())).toEqual([])
    const some = post({ client_review_by: { 'acc-ig': yes() } })
    expect(approvedChannels(some)).toEqual(['acc-ig'])
    expect(unapprovedChannels(some)).toEqual(['acc-fb', 'acc-li'])
    expect(partlyApproved(some)).toBe(true)
    expect(approvedChannels(post({ client_review: yes() }))).toEqual(['acc-ig', 'acc-fb', 'acc-li'])
    expect(partlyApproved(post({ client_review: yes() }))).toBe(false)
  })
  it('a later no to the whole post ends the earlier platform approvals', () => {
    const p = post({ client_review_by: { 'acc-ig': yes(-10) }, client_review: { version: 1, verdict: 'not_approved', note: 'no', by: 'J', at: at(-5) } })
    expect(approvedChannels(p)).toEqual([])
  })
  it('an approval for a channel the post no longer has is not counted', () => {
    expect(approvedChannels(post({ channels: ['acc-fb'], client_review_by: { 'acc-ig': yes() } }))).toEqual([])
  })
  it('a row without the new fields reads exactly as before', () => {
    const p = readPostState({ id: 'p', client_id: 'c', stage: 'booked', channels: ['a'], slides: [] })!
    expect(Object.keys(p)).not.toContain('client_review_by')
    expect(Object.keys(p)).not.toContain('split_from')
    const q = readPostState({ id: 'p', client_id: 'c', stage: 'booked', channels: ['a'], slides: [], client_review_by: { a: yes() }, split_from: 'p0' })!
    expect(q.client_review_by).toEqual({ a: yes() })
    expect(q.split_from).toBe('p0')
  })
})

describe('approve some platforms', () => {
  it('is kept by platform; the post stays booked, untouched, and is not yet approved as a whole', () => {
    const plan = planOk(post(), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-ig', 'acc-fb'], answered_by: 'Jordan' })
    expect(plan.to).toBe('booked')
    expect(Object.keys(plan.patch.client_review_by ?? {})).toEqual(['acc-ig', 'acc-fb'])
    expect(plan.patch.client_review_by?.['acc-ig']).toMatchObject({ verdict: 'approved', by: 'Jordan', version: 1 })
    expect(plan.patch.client_review).toBeUndefined()
    expect(plan.patch.booking).toBeUndefined()
    expect(plan.patch.channels).toBeUndefined()
    expect(plan.effects.some(e => e.kind === 'freeze' || e.kind === 'cancel_jobs' || e.kind === 'reschedule_jobs')).toBe(false)
    expect(plan.effects).toContainEqual({ when: 'after', kind: 'notify', to: 'account_managers', action: 'client_ok_some' })
  })
  it('adds to the platforms approved before', () => {
    const plan = planOk(post({ client_review_by: { 'acc-ig': yes() } }), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-fb'] })
    expect(Object.keys(plan.patch.client_review_by ?? {}).sort()).toEqual(['acc-fb', 'acc-ig'])
  })
  it('the last platform missing is the whole post\'s approval, which has its own move', () => {
    const p = post({ client_review_by: { 'acc-ig': yes(), 'acc-fb': yes() } })
    expect(checkPostTransition(p, 'client_ok_some', CLIENT, { version: 1, channels: ['acc-li'] }, ON)).toMatchObject({ ok: false, code: 'invalid', reason: ANSWER_ALL_PLATFORMS })
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-ig', 'acc-fb', 'acc-li'] }, ON)).toMatchObject({ ok: false, code: 'invalid' })
  })
  it('refuses no platform, another post\'s channel, a stale version, a live post, and a client not on the portal', () => {
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 1, channels: [] }, ON)).toMatchObject({ ok: false, code: 'invalid', reason: ANSWER_PLATFORMS })
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-other'] }, ON)).toMatchObject({ ok: false, code: 'invalid' })
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 0, channels: ['acc-ig'] }, ON)).toMatchObject({ ok: false, code: 'version' })
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-ig'] }, { ...ON, liveOnJobs: ['instagram'] })).toMatchObject({ ok: false, code: 'live' })
    expect(checkPostTransition(post(), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-ig'] }, OFF)).toMatchObject({ ok: false, code: 'portal' })
  })
  it('is the client\'s move only, and a post that needs no approval is not open to it', () => {
    expect(checkPostTransition(post(), 'client_ok_some', { id: 'u', hats: ['scheduler'] }, { version: 1, channels: ['acc-ig'] }, ON)).toMatchObject({ ok: false, code: 'not_allowed' })
    expect(checkPostTransition(post({ if_no_answer: 'none' }), 'client_ok_some', CLIENT, { version: 1, channels: ['acc-ig'] }, ON)).toMatchObject({ ok: false })
  })
})

describe('not approved on one platform', () => {
  it('takes only that platform off: it leaves as its own Draft with the note, the rest are booked again', () => {
    const plan = planOk(post(), 'client_no_some', CLIENT, { version: 1, channels: ['acc-li'], note: 'Wrong logo', answered_by: 'Jordan' })
    expect(plan.to).toBe('booked')
    expect(plan.patch.channels).toEqual(['acc-ig', 'acc-fb'])
    expect(Object.keys(plan.patch.per_channel ?? {})).toEqual([])
    // the old booking is pulled first, then the version without that platform is frozen and booked again
    expect(plan.effects[0]).toMatchObject({ when: 'before', kind: 'reschedule_jobs', job_ids: ['job-1'] })
    expect(plan.effects).toContainEqual(expect.objectContaining({ kind: 'freeze', frozen_for: 'retime', n: 2, drop_channels: ['acc-li'] }))
    expect(plan.patch.booking).toMatchObject({ pending: true, job_ids: [] })
    expect(plan.patch.sent_version).toBe(2)
    // same files and words: the team's approval and the quality check carry to it
    expect(plan.patch.approval?.version).toBe(2)
    expect(plan.patch.qc_pass?.version).toBe(2)
    expect(plan.effects).toContainEqual({ when: 'after', kind: 'split_off', channels: ['acc-li'], as: 'not_approved', from_version: 1, note: 'Wrong logo', by: 'Jordan' })
    // the post that stays is not "not approved"
    expect(plan.patch.client_review).toBeUndefined()
    expect(plan.patch.stage).toBeUndefined()
  })
  it('when every platform that stays was already approved, the post is approved as a whole', () => {
    const p = post({ client_review_by: { 'acc-ig': yes(), 'acc-fb': yes() } })
    const plan = planOk(p, 'client_no_some', CLIENT, { version: 1, channels: ['acc-li'], note: 'No' })
    expect(plan.patch.client_review).toMatchObject({ verdict: 'approved', version: 2 })
    expect(Object.keys(plan.patch.client_review_by ?? {}).sort()).toEqual(['acc-fb', 'acc-ig'])
  })
  it('an approved platform can still be refused: its approval goes with it', () => {
    const p = post({ client_review_by: { 'acc-ig': yes() } })
    const plan = planOk(p, 'client_no_some', CLIENT, { version: 1, channels: ['acc-ig'], note: 'Changed my mind' })
    expect(plan.patch.channels).toEqual(['acc-fb', 'acc-li'])
    expect(plan.patch.client_review_by).toBeNull()
  })
  it('needs a note, and every platform at once is the whole post\'s no', () => {
    expect(checkPostTransition(post(), 'client_no_some', CLIENT, { version: 1, channels: ['acc-li'], note: ' ' }, ON)).toMatchObject({ ok: false, code: 'note' })
    expect(checkPostTransition(post(), 'client_no_some', CLIENT, { version: 1, channels: ['acc-ig', 'acc-fb', 'acc-li'], note: 'x' }, ON)).toMatchObject({ ok: false, code: 'invalid' })
  })
  it('is refused once the post has gone out anywhere', () => {
    expect(checkPostTransition(post(), 'client_no_some', CLIENT, { version: 1, channels: ['acc-li'], note: 'x' }, { ...ON, liveOnJobs: ['facebook'] })).toMatchObject({ ok: false, code: 'live' })
  })
  it('on a held post nothing is booked, so nothing is pulled or booked again', () => {
    const held = post({ stage: 'ready', booking: null, if_no_answer: 'wait' })
    const plan = planOk(held, 'client_no_some', CLIENT, { version: 1, channels: ['acc-li'], note: 'No' })
    expect(plan.to).toBe('ready')
    expect(plan.effects.some(e => e.kind === 'reschedule_jobs' || e.kind === 'queue_publish')).toBe(false)
    expect(plan.patch.booking).toBeUndefined()
    expect(plan.patch.channels).toEqual(['acc-ig', 'acc-fb'])
  })
})

describe('"Wait for the client", approved on some platforms only', () => {
  const waiting = (min: number, over: Partial<PostState> = {}) =>
    post({ if_no_answer: 'wait', scheduled_for: at(min), booking: { job_ids: ['job-1'], pending: false, at: at(-30), for_time: at(min) }, client_review_by: { 'acc-ig': yes(), 'acc-fb': yes() }, ...over })

  it('stays ONE yellow card that says how far the client has got', () => {
    const p = waiting(24 * 60)
    expect(postLaneOf(POST_APPROVAL_LANES, p)).toBe('awaiting_client')
    expect(waitingForClientWords(p).label).toBe('Waiting for client · 2 of 3 approved')
    expect(clientStandingWords(p)).toBe('Client approved 2 of 3 platforms')
    expect(waitingForClientWords(post({ if_no_answer: 'wait' })).label).toBe('Waiting for client')
  })
  it('is settled 30 minutes before its time — not earlier, and not inside the last 15 minutes', () => {
    expect(partialHoldDue(waiting(60), NOW_MS)).toBe(false)
    expect(partialHoldDue(waiting(25), NOW_MS)).toBe(true)
    expect(partialHoldDue(waiting(10), NOW_MS)).toBe(false)
    expect(partialHoldDue(waiting(25, { client_review_by: null }), NOW_MS)).toBe(false)
    expect(partialHoldDue(waiting(25, { if_no_answer: 'post' }), NOW_MS)).toBe(false)
    expect(partialHoldDue(waiting(25, { client_review: yes() }), NOW_MS)).toBe(false)
  })
  it('the approved platforms go out at their time; the unanswered one comes off as its own post that keeps waiting', () => {
    const plan = planOk(waiting(25), 'hold_split', SYSTEM, {})
    expect(plan.to).toBe('booked')
    expect(plan.patch.channels).toEqual(['acc-ig', 'acc-fb'])
    expect(plan.patch.scheduled_for).toBeUndefined()
    expect(plan.patch.client_review).toMatchObject({ verdict: 'approved', version: 2, by: 'Jordan' })
    expect(plan.effects[0]).toMatchObject({ kind: 'reschedule_jobs', job_ids: ['job-1'], for_time: at(25) })
    expect(plan.effects).toContainEqual({ when: 'after', kind: 'split_off', channels: ['acc-li'], as: 'held', from_version: 1, note: null, by: 'Jordan' })
  })
  it('only the app does it, and only when it is due', () => {
    expect(checkPostTransition(waiting(25), 'hold_split', CLIENT, {}, ON)).toMatchObject({ ok: false, code: 'not_allowed' })
    expect(checkPostTransition(waiting(90), 'hold_split', SYSTEM, {}, ON)).toMatchObject({ ok: false, code: 'time' })
  })
  it('a held post approved on some platforms books those; the rest go on waiting as their own post', () => {
    const held = post({ stage: 'ready', booking: null, if_no_answer: 'wait' })
    const plan = planOk(held, 'client_ok_book', CLIENT, { version: 1, channels: ['acc-ig'] })
    expect(plan.to).toBe('booked')
    expect(plan.patch.channels).toEqual(['acc-ig'])
    expect(plan.patch.scheduled_for).toBe(at(30))
    expect(plan.effects).toContainEqual(expect.objectContaining({ kind: 'freeze', frozen_for: 'retime', time: at(30), drop_channels: ['acc-fb', 'acc-li'] }))
    expect(plan.effects).toContainEqual(expect.objectContaining({ kind: 'split_off', channels: ['acc-fb', 'acc-li'], as: 'held' }))
    expect(plan.effects).toContainEqual({ when: 'after', kind: 'queue_publish', for_time: at(30), now: false })
    // approving every platform of a held post is the move it always was: no split
    const all = planOk(held, 'client_ok_book', CLIENT, { version: 1 })
    expect(all.effects.some(e => e.kind === 'split_off')).toBe(false)
    expect(all.patch.channels).toBeUndefined()
  })
})

describe('nothing else changes', () => {
  it('the whole-post answers plan exactly what they did', () => {
    const ok = planOk(post({ channels: ['acc-ig'] }), 'client_ok', CLIENT, { version: 1 })
    expect(ok.patch.client_review_by).toBeUndefined()
    expect(ok.patch.channels).toBeUndefined()
    const no = planOk(post(), 'client_not_approved', CLIENT, { version: 1, note: 'No' })
    expect(no.to).toBe('draft')
    expect(no.effects.some(e => e.kind === 'split_off')).toBe(false)
  })
  it('the new moves are never buttons on the team\'s pages', () => {
    for (const hats of [['sa'], ['am'], ['scheduler'], ['qr'], ['creator']] as const) {
      const list = postActions(post({ if_no_answer: 'wait' }), hats, NOW, ON)
      const all = [list.primary, ...list.secondary, list.danger].filter(Boolean).map(a => a!.action)
      expect(all).not.toContain('client_ok_some')
      expect(all).not.toContain('client_no_some')
      expect(all).not.toContain('hold_split')
    }
  })
})
