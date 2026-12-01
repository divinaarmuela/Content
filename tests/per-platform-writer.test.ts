import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'
import type { TeamUser } from '@/app/lib/authz'

/**
 * ONE ANSWER PER PLATFORM, THROUGH THE ONE WRITER (the owner, 1 Dec 2026) — on the real `@/lib/db` over the
 * in-memory database, with the provider and the mailer swapped for fakes: what is really written when a client
 * approves some platforms, refuses one, or leaves one unanswered on a "wait" post.
 */

const engine = await import('../app/lib/post-stage')
const { performPostTransition, performSystemTransition, clientActOnPost, teamActorFor, usePostEngineDeps, insertDraftPost, splitPostId } = engine
const { heldForClient, waitingForClient } = await import('../app/lib/post-stage-core')
const { approvedChannels } = await import('../app/lib/one-portal-core')

const CLIENT = 'c1'
const ITEM = 'item-1'
const person = (id: string, role: string) => ({
  id, role, email: `${id}@x.invalid`, name: id.replace('u-', '').toUpperCase(), clerk_user_id: null,
  employment_type: 'employee', timezone: 'Australia/Melbourne', client_id: null, active_status: true,
}) as unknown as TeamUser
const SCHED = person('u-sch', 'scheduler')
const QR = person('u-qr', 'quality_checker')
const SLIDES = [{ url: 'https://media.mdmmarketing.com.au/one.jpg', name: 'one.jpg', type: 'image' }]
const IN_MIN = (m: number) => new Date(Date.now() + m * 60_000).toISOString()
const ALL = ['acc-ig', 'acc-fb', 'acc-li']

let fake: ReturnType<typeof seedDb>
let undo: () => void
let jobSeq = 0
const deps = {
  autoBook: false,
  queuePublish: vi.fn(async (_input: unknown): Promise<{ id: string } | { error: string }> => ({ id: `job-${++jobSeq}` })),
  cancelJob: vi.fn(async (_id: string): Promise<{ ok: true } | { ok: false; error: string }> => ({ ok: true })),
  liveOnJobs: vi.fn(async () => [] as string[]),
  pauseAutomations: vi.fn(async () => {}),
  notify: vi.fn(async (_n: unknown) => {}),
  announce: vi.fn(),
  mayActOnClient: vi.fn(async () => true),
}

beforeEach(() => {
  jobSeq = 0
  fake = seedDb({
    clients: [{ id: CLIENT, name: 'Acme', timezone: 'Australia/Melbourne', share_token: 'tok-1', portal_one: true }] as unknown as Row[],
    client_contacts: [],
    social_accounts: [
      { id: 'acc-ig', client_id: CLIENT, platform: 'instagram', provider_account_id: 'p-ig', name: 'Acme IG', active: true },
      { id: 'acc-fb', client_id: CLIENT, platform: 'facebook', provider_account_id: 'p-fb', name: 'Acme FB', active: true },
      { id: 'acc-li', client_id: CLIENT, platform: 'linkedin', provider_account_id: 'p-li', name: 'Acme LinkedIn', active: true },
    ] as unknown as Row[],
    content_items: [{ id: ITEM, client_id: CLIENT, title: 'Launch', status: 'approved_for_scheduling' }] as unknown as Row[],
    team_users: [SCHED, QR] as unknown as Row[],
    social_posts: [], post_versions: [], post_events: [], publish_jobs: [], claim_locks: [], post_comments: [],
  } as never)
  for (const f of Object.values(deps)) if (typeof f === 'function') f.mockClear()
  undo = usePostEngineDeps(deps as never)
})
afterEach(() => { undo(); fake.restore() })

const stateOf = async (id: string) => (await engine.loadPostState(id)).post!
const versionOf = (id: string, n: number) => fake.rows('post_versions').find(v => v.id === `${id}_v${n}`) as Record<string, any> | undefined

/** A booked post going to Instagram, Facebook and LinkedIn — LinkedIn with words of its own. */
async function booked(minutesAhead = 48 * 60, wait = false): Promise<string> {
  const row = await insertDraftPost({
    client_id: CLIENT, item_id: ITEM, created_by: SCHED.id, slides: SLIDES as never, caption: 'Hello everyone',
    channels: ALL, per_channel: { 'acc-li': { caption: 'Hello, LinkedIn' } }, scheduled_for: IN_MIN(minutesAhead), timezone: 'Australia/Melbourne',
  } as never)
  const id = row.id
  let p = await stateOf(id)
  const actor = teamActorFor(SCHED, p)
  if (wait) {
    const w = await performPostTransition(id, 'set_if_no_answer', actor, { expect_rev: p.rev, if_no_answer: 'wait' })
    expect(w.ok, w.ok ? '' : w.reason).toBe(true)
    p = await stateOf(id)
  }
  const sent = await performPostTransition(id, 'send_to_qc', actor, { expect_rev: p.rev })
  expect(sent.ok, sent.ok ? '' : sent.reason).toBe(true)
  p = await stateOf(id)
  const passed = await performPostTransition(id, 'pass', teamActorFor(QR, p), { expect_rev: p.rev, version: p.sent_version })
  expect(passed.ok, passed.ok ? '' : passed.reason).toBe(true)
  p = await stateOf(id)
  const book = await performPostTransition(id, 'book', actor, { expect_rev: p.rev })
  expect(book.ok, book.ok ? '' : book.reason).toBe(true)
  for (const f of Object.values(deps)) if (typeof f === 'function') f.mockClear()
  return id
}

describe('the client approves two platforms and refuses the third', () => {
  it('the refused platform leaves as its own Draft with the note; the other two are booked again, approved', async () => {
    const id = await booked()
    let p = await stateOf(id)
    expect(p.booking?.job_ids).toEqual(['job-1'])

    // Instagram and Facebook: approved, one press each — nothing about the booking moves
    for (const ch of ['acc-ig', 'acc-fb']) {
      const r = await clientActOnPost(CLIENT, id, { action: 'client_ok_some', version: 1, channels: [ch], answered_by: 'Jordan' })
      expect(r.ok, r.ok ? '' : r.reason).toBe(true)
    }
    p = await stateOf(id)
    expect(approvedChannels(p)).toEqual(['acc-ig', 'acc-fb'])
    expect(p.client_review).toBeUndefined()
    expect(p.booking?.job_ids).toEqual(['job-1'])
    expect(deps.cancelJob).not.toHaveBeenCalled()
    expect(deps.queuePublish).not.toHaveBeenCalled()

    // LinkedIn: not approved
    const no = await clientActOnPost(CLIENT, id, { action: 'client_no_some', version: 1, channels: ['acc-li'], note: 'Wrong logo', answered_by: 'Jordan' })
    expect(no.ok, no.ok ? '' : no.reason).toBe(true)
    if (!no.ok) return

    // the post that stays: Instagram + Facebook, still booked — on a NEW booking for those two only
    p = await stateOf(id)
    expect(p.stage).toBe('booked')
    expect(p.channels).toEqual(['acc-ig', 'acc-fb'])
    expect(Object.keys(p.per_channel)).toEqual([])
    expect(p.sent_version).toBe(2)
    expect(deps.cancelJob).toHaveBeenCalledWith('job-1')
    expect(p.booking).toMatchObject({ job_ids: ['job-2'], pending: false })
    const q = deps.queuePublish.mock.calls[0][0] as { copy: { n: number; channels: string[] }; accounts: { id: string }[]; forTime: string }
    expect(q.copy.channels).toEqual(['acc-ig', 'acc-fb'])
    expect(q.accounts.map(a => a.id).sort()).toEqual(['acc-fb', 'acc-ig'])
    expect(q.forTime).toBe(p.scheduled_for)
    // every platform left was approved: the post is approved as a whole, and its team approval carried over
    expect(p.client_review).toMatchObject({ verdict: 'approved', version: 2 })
    expect(p.approval?.version).toBe(2)
    expect(waitingForClient(p)).toBe(false)
    // version 1 is untouched (what the client saw); version 2 is the same without LinkedIn
    expect(versionOf(id, 1)!.channels).toEqual(ALL)
    expect(versionOf(id, 2)!.channels).toEqual(['acc-ig', 'acc-fb'])
    expect(versionOf(id, 2)!.caption).toBe('Hello everyone')

    // the post LinkedIn became: a Draft, off the schedule, with the client's note, for the holder to change
    const splitId = (no as { created_post_id?: string }).created_post_id!
    expect(splitId).toBeTruthy()
    const s = await stateOf(splitId)
    expect(s.stage).toBe('draft')
    expect(s.channels).toEqual(['acc-li'])
    expect(s.per_channel['acc-li']).toMatchObject({ caption: 'Hello, LinkedIn' })
    expect(s.booking).toBeNull()
    expect(s.approval).toBeNull()
    expect(s.split_from).toBe(id)
    expect(s.source_item_id).toBe(ITEM)
    expect(s.scheduled_for).toBe(p.scheduled_for)
    expect(s.client_review).toMatchObject({ verdict: 'not_approved', note: 'Wrong logo', by: 'Jordan', version: 1 })
    expect(s.changes_asked).toMatchObject({ who: 'client', note: 'Wrong logo', to: SCHED.id })
    expect(versionOf(splitId, 1)!.channels).toEqual(['acc-li'])
    // the team is told about the post they have to change, as a whole post's no tells them
    const told = deps.notify.mock.calls.map(c => c[0] as { action: string; to: string; post: { id: string } }).filter(n => n.post.id === splitId)
    expect(told.map(n => n.action)).toContain('client_not_approved')
    expect(told.map(n => n.to)).toEqual(expect.arrayContaining(['person', 'account_managers']))
  })

  it('a no for one platform with nothing approved leaves the rest booked and still to answer', async () => {
    const id = await booked()
    const no = await clientActOnPost(CLIENT, id, { action: 'client_no_some', version: 1, channels: ['acc-fb'], note: 'Not for Facebook' })
    expect(no.ok, no.ok ? '' : no.reason).toBe(true)
    const p = await stateOf(id)
    expect(p.stage).toBe('booked')
    expect(p.channels).toEqual(['acc-ig', 'acc-li'])
    expect(p.client_review).toBeUndefined()
    expect(p.per_channel['acc-li']).toMatchObject({ caption: 'Hello, LinkedIn' })
    // the answer the client's page now holds is for version 2; the old page's version is refused as stale
    const stale = await clientActOnPost(CLIENT, id, { action: 'client_ok', version: 1 })
    expect(stale).toMatchObject({ ok: false })
    const ok = await clientActOnPost(CLIENT, id, { action: 'client_ok', version: 2 })
    expect(ok.ok, ok.ok ? '' : ok.reason).toBe(true)
    expect((await stateOf(id)).client_review).toMatchObject({ verdict: 'approved' })
  })

  it('the same answer pressed twice makes one split post, not two', async () => {
    const id = await booked()
    const first = await clientActOnPost(CLIENT, id, { action: 'client_no_some', version: 1, channels: ['acc-li'], note: 'No' })
    expect(first.ok).toBe(true)
    // the second press is for a version and a channel the post no longer has
    const second = await clientActOnPost(CLIENT, id, { action: 'client_no_some', version: 1, channels: ['acc-li'], note: 'No' })
    expect(second.ok).toBe(false)
    expect(fake.rows('social_posts').filter(r => (r as Record<string, unknown>).split_from === id)).toHaveLength(1)
  })

  it('is refused, and nothing moves, once the post has gone out somewhere', async () => {
    const id = await booked()
    deps.liveOnJobs.mockResolvedValueOnce(['instagram'])
    const no = await clientActOnPost(CLIENT, id, { action: 'client_no_some', version: 1, channels: ['acc-li'], note: 'No' })
    expect(no).toMatchObject({ ok: false, code: 'live' })
    expect(deps.cancelJob).not.toHaveBeenCalled()
    expect((await stateOf(id)).channels).toEqual(ALL)
    expect(fake.rows('social_posts')).toHaveLength(1)
  })
})

describe('a "wait" post approved on some platforms only', () => {
  it('30 minutes out: the approved platform goes at its time, the others come off as one post that keeps waiting', async () => {
    const id = await booked(25, true)
    const yes = await clientActOnPost(CLIENT, id, { action: 'client_ok_some', version: 1, channels: ['acc-ig'], answered_by: 'Jordan' })
    expect(yes.ok, yes.ok ? '' : yes.reason).toBe(true)
    let p = await stateOf(id)
    const time = p.scheduled_for
    expect(waitingForClient(p)).toBe(true)

    const held = await performSystemTransition(id, 'hold_split')
    expect(held.ok, held.ok ? '' : held.reason).toBe(true)

    p = await stateOf(id)
    expect(p.stage).toBe('booked')
    expect(p.channels).toEqual(['acc-ig'])
    expect(p.scheduled_for).toBe(time)
    expect(p.client_review).toMatchObject({ verdict: 'approved', by: 'Jordan' })
    expect(waitingForClient(p)).toBe(false)
    expect(deps.cancelJob).toHaveBeenCalledWith('job-1')
    expect(p.booking).toMatchObject({ job_ids: ['job-2'], pending: false })

    const split = fake.rows('social_posts').find(r => (r as Record<string, unknown>).split_from === id) as Record<string, any>
    expect(split).toBeTruthy()
    const s = await stateOf(split.id)
    expect(s.stage).toBe('ready')
    expect(s.channels).toEqual(['acc-fb', 'acc-li'])
    expect(s.if_no_answer).toBe('wait')
    expect(s.booking).toBeNull()
    expect(s.approval?.version).toBe(1)
    expect(heldForClient(s)).toBe(true)

    // the client approves one of the two late: it is booked for the next free slot; the last one keeps waiting
    const late = await clientActOnPost(CLIENT, s.id, { action: 'client_ok_book', version: 1, channels: ['acc-fb'], answered_by: 'Jordan' })
    expect(late.ok, late.ok ? '' : late.reason).toBe(true)
    const b = await stateOf(s.id)
    expect(b.stage).toBe('booked')
    expect(b.channels).toEqual(['acc-fb'])
    const rest = fake.rows('social_posts').find(r => (r as Record<string, unknown>).split_from === s.id) as Record<string, any>
    expect(rest).toBeTruthy()
    const r = await stateOf(rest.id)
    expect(r.stage).toBe('ready')
    expect(r.channels).toEqual(['acc-li'])
    expect(heldForClient(r)).toBe(true)
  })

  it('is not settled early, and not at all when nothing or everything is approved', async () => {
    const far = await booked(120, true)
    await clientActOnPost(CLIENT, far, { action: 'client_ok_some', version: 1, channels: ['acc-ig'] })
    expect(await performSystemTransition(far, 'hold_split')).toMatchObject({ ok: false, code: 'time' })
    const none = await booked(25, true)
    expect(await performSystemTransition(none, 'hold_split')).toMatchObject({ ok: false, code: 'time' })
  })
})

describe('the split post id', () => {
  it('is one per move of the post it left', () => {
    expect(splitPostId('p1', 7)).toBe('p1_s7')
  })
})
