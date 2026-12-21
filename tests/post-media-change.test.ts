import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'
import type { TeamUser } from '@/app/lib/authz'
import { describeMediaChange, mediaChangeLine, slideWords } from '@/app/lib/post-media-change-core'
import { mediaLogRows } from '@/app/lib/post-log-core'

/**
 * THE LOG SAYS WHEN THE MEDIA CHANGED, AND WHO (the owner, 21 Dec 2026). The words from two media lists, and the
 * engine writing exactly one `post_media_changes` row per move that changed the media — none for a caption save.
 */

const S = (n: string, type = 'image') => ({ url: `https://m.test/${n}`, type })
const side = (slides: ReturnType<typeof S>[], per_channel: Record<string, unknown> = {}) => ({ slides, per_channel: per_channel as never })
const say = (a: ReturnType<typeof side>, b: ReturnType<typeof side>, pf: (c: string) => string | null = c => c.replace('acc-', '')) => describeMediaChange(a, b, pf)

describe('the words', () => {
  it('nothing changed → null', () => {
    expect(say(side([S('a'), S('b')]), side([S('a'), S('b')]))).toBeNull()
    expect(slideWords([], [])).toEqual([])
  })
  it('replaced a slide', () => {
    expect(say(side([S('a'), S('b')]), side([S('a'), S('x')]))).toEqual({ head: 'Media changed', what: 'replaced slide 2' })
  })
  it('added a slide', () => {
    expect(say(side([S('a')]), side([S('a'), S('b')]))!.what).toBe('added slide 2')
  })
  it('removed slides', () => {
    expect(say(side([S('a'), S('b'), S('c')]), side([S('a')]))!.what).toBe('removed slides 2 and 3')
  })
  it('replaced and added together', () => {
    expect(say(side([S('a'), S('b'), S('c'), S('d')]), side([S('a'), S('x'), S('c'), S('d'), S('e')]))!.what)
      .toBe('replaced slide 2, added slide 5')
  })
  it('reordered', () => {
    expect(say(side([S('a'), S('b')]), side([S('b'), S('a')]))!.what).toBe('changed the order')
  })
  it('a single video swapped → Video replaced', () => {
    const r = say(side([S('v1', 'video')]), side([S('v2', 'video')]))!
    expect(r.head).toBe('Video replaced')
    expect(mediaChangeLine(r.head, 'Manal Rizwan', r.what)).toBe('Video replaced by Manal Rizwan')
  })
  it('cover changed (Reel frame or thumbnail) → Cover changed on that network', () => {
    const r = say(side([S('v', 'video')], { 'acc-instagram': { thumbOffset: 0 } }), side([S('v', 'video')], { 'acc-instagram': { thumbOffset: 1500 } }))!
    expect(r.head).toBe('Cover changed on Instagram')
    expect(say(side([S('v')], {}), side([S('v')], { 'acc-youtube': { thumbnailUrl: 'https://m.test/t.jpg' } }))!.head).toBe('Cover changed on YouTube')
  })
  it('a caption or other setting on a network is not a media change', () => {
    expect(say(side([S('a')], { 'acc-instagram': { caption: 'x' } }), side([S('a')], { 'acc-instagram': { caption: 'y', firstComment: 'z' } }))).toBeNull()
  })
  it('one network only', () => {
    const r = say(side([S('a'), S('b')]), side([S('a'), S('b')], { 'acc-instagram': { slides: [S('a')] } }))!
    expect(r).toEqual({ head: 'Media changed on Instagram only', what: 'removed slide 2' })
    expect(mediaChangeLine(r.head, 'Manal Rizwan', r.what)).toBe('Media changed on Instagram only by Manal Rizwan — removed slide 2')
  })
  it('main and a network both', () => {
    const r = say(side([S('a')], { 'acc-linkedin': { slides: [S('a'), S('z')] } }), side([S('a'), S('b')], { 'acc-linkedin': { slides: [S('a'), S('y')] } }))!
    expect(r.head).toBe('Media changed')
    expect(r.what).toBe('added slide 2; on LinkedIn: replaced slide 2')
  })
  it('an unknown channel is named by its id', () => {
    expect(say(side([S('a')]), side([S('a')], { weird: { slides: [S('b')] } }), () => null)!.head).toBe('Media changed on Weird only')
  })
  it('the Log line', () => {
    expect(mediaChangeLine('Media changed', 'Manal Rizwan', 'replaced slide 2, added slide 5')).toBe('Media changed by Manal Rizwan — replaced slide 2, added slide 5')
  })
  it('log rows: sorted by time then move, "The app" when nobody', () => {
    const rows = mediaLogRows([
      { id: 'b', post_id: 'p', rev: 3, actor_id: null, at: '2026-12-02T00:00:00Z', head: 'Media changed', what: 'added slide 2' },
      { id: 'a', post_id: 'p', rev: 1, actor_id: 'u1', at: '2026-12-01T00:00:00Z', head: 'Media changed', what: 'replaced slide 1' },
      { id: 'c', post_id: 'p', rev: 2, actor_id: 'gone', at: '2026-12-01T00:00:00Z', head: 'Cover changed on Instagram', what: '' },
    ], id => (id === 'u1' ? 'Manal Rizwan' : null))
    expect(rows.map(r => [r.rev, r.by])).toEqual([[1, 'Manal Rizwan'], [2, 'Someone on the team'], [3, 'The app']])
    expect(rows[0].line).toBe('Media changed by Manal Rizwan — replaced slide 1')
  })
})

/* ── the engine: one row per move that changed media ───────────────────── */

process.env.EMAIL_TEST_ONLY = '1'
const engine = await import('../app/lib/post-stage')
const { performPostTransition, teamActorFor, usePostEngineDeps, insertDraftPost, saveWorkingCopy } = engine

const CLIENT = 'c1'
const ITEM = 'item-1'
const SCHED = { id: 'u-sch', role: 'scheduler', email: 'sch@x.invalid', name: 'Manal Rizwan', clerk_user_id: null, employment_type: 'employee', timezone: 'Australia/Melbourne', client_id: null, active_status: true } as unknown as TeamUser
const QR = { ...SCHED, id: 'u-qr', role: 'quality_checker', email: 'qr@x.invalid', name: 'QR' } as unknown as TeamUser
const SLIDES = [S('one.jpg'), S('two.jpg')]
const deps = {
  autoBook: false,
  queuePublish: vi.fn(async () => ({ id: 'job-1' })),
  cancelJob: vi.fn(async () => ({ ok: true as const })),
  deliverToClient: vi.fn(async (i: { emails: string[] }) => ({ delivered: i.emails, failed: [] as string[], link: null })),
  notify: vi.fn(async () => {}),
  announce: vi.fn(),
  mayActOnClient: vi.fn(async () => true),
}
let fake: ReturnType<typeof seedDb>
let undo: () => void
beforeEach(() => {
  fake = seedDb({
    clients: [{ id: CLIENT, name: 'ZZ TEST', timezone: 'Australia/Melbourne', share_token: 't', email: 'o@acme.invalid' }] as unknown as Row[],
    client_contacts: [],
    social_accounts: [{ id: 'acc-ig', client_id: CLIENT, platform: 'instagram', provider_account_id: 'p', name: 'IG', active: true }] as unknown as Row[],
    content_items: [{ id: ITEM, client_id: CLIENT, title: 'L', status: 'approved_for_scheduling' }] as unknown as Row[],
    team_users: [SCHED, QR] as unknown as Row[],
    social_posts: [], post_versions: [], post_events: [], publish_jobs: [], claim_locks: [], post_media_changes: [],
  } as never)
  undo = usePostEngineDeps(deps as never)
})
afterEach(() => { undo(); fake.restore() })

const newDraft = async () => (await insertDraftPost({
  client_id: CLIENT, item_id: ITEM, created_by: SCHED.id, slides: SLIDES as never, caption: 'Hi',
  channels: ['acc-ig'], per_channel: {}, scheduled_for: new Date(Date.now() + 48 * 3.6e6).toISOString(), timezone: 'Australia/Melbourne',
} as never)).id
const st = async (id: string) => (await engine.loadPostState(id)).post!
const changes = () => fake.rows('post_media_changes' as never) as unknown as Record<string, any>[]

describe('the engine writes the change', () => {
  it('a caption-only save writes nothing', async () => {
    const id = await newDraft()
    const p = await st(id)
    expect((await saveWorkingCopy(id, teamActorFor(SCHED, p), { caption: 'New words' }, p.rev)).ok).toBe(true)
    expect(changes()).toHaveLength(0)
  })
  it('a save with the same media writes nothing', async () => {
    const id = await newDraft()
    const p = await st(id)
    expect((await saveWorkingCopy(id, teamActorFor(SCHED, p), { slides: SLIDES as never, per_channel: {} }, p.rev)).ok).toBe(true)
    expect(changes()).toHaveLength(0)
  })
  it('a save that replaces and adds writes exactly one row, by the person', async () => {
    const id = await newDraft()
    const p = await st(id)
    const r = await saveWorkingCopy(id, teamActorFor(SCHED, p), { slides: [SLIDES[0], S('new.jpg'), S('three.jpg')] as never }, p.rev)
    expect(r.ok).toBe(true)
    expect(changes()).toHaveLength(1)
    expect(changes()[0]).toMatchObject({ post_id: id, actor_id: SCHED.id, head: 'Media changed', what: 'replaced slide 2, added slide 3' })
  })
  it('one network only, named by its platform', async () => {
    const id = await newDraft()
    const p = await st(id)
    await saveWorkingCopy(id, teamActorFor(SCHED, p), { per_channel: { 'acc-ig': { slides: [SLIDES[0]] } } as never }, p.rev)
    expect(changes().map(c => c.head)).toEqual(['Media changed on Instagram only'])
  })
  it('a stage move that does not touch media writes nothing, and the Edit after approval still resets (unchanged)', async () => {
    const id = await newDraft()
    let p = await st(id)
    expect((await performPostTransition(id, 'send_to_qc', teamActorFor(SCHED, p), { expect_rev: p.rev })).ok).toBe(true)
    p = await st(id)
    expect((await performPostTransition(id, 'pass', teamActorFor(QR, p), { expect_rev: p.rev, version: p.sent_version })).ok).toBe(true)
    p = await st(id)
    expect((await performPostTransition(id, 'edit', teamActorFor(SCHED, p), { expect_rev: p.rev })).ok).toBe(true)
    expect(changes()).toHaveLength(0)
    p = await st(id)
    await saveWorkingCopy(id, teamActorFor(SCHED, p), { slides: [SLIDES[1], SLIDES[0]] as never }, p.rev)
    expect(changes()).toHaveLength(1)
    expect(changes()[0].what).toBe('changed the order')
  })
})
