import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'
import { alreadyInPost, partApproved } from '../app/lib/post-batch-core'

/**
 * SOME VIDEOS APPROVED, SOME LATER, AND HAND TO… ALREADY PRESSED (31 Dec 2026). The real hand-over, client tick, team
 * tick, make-posts and split routes on the in-memory database; every person is a made-up .invalid address.
 */
const ITEM = 'aaaaaaaa-0000-4000-8000-0000000ba002'
const JOY = { id: 'u-joy', role: 'account_manager', email: 'joy@x.invalid', name: 'Joy', clerk_user_id: null }
const CATH = { id: 'u-cath', role: 'scheduler', email: 'cath@x.invalid', name: 'Cath', clerk_user_id: null }
const KIM = { id: 'u-kim', role: 'scheduler', email: 'kim@x.invalid', name: 'Kim', clerk_user_id: null }
const h = vi.hoisted(() => ({ emails: [] as { recipientEmail: string; subject: string; bodyHtml: string }[] }))

vi.mock('../app/lib/authz', () => ({
  requireSignedIn: async () => JOY, requireRole: async () => JOY,
  AuthzError: class AuthzError extends Error { status: number; constructor(m: string, s: number) { super(m); this.status = s } },
  authzErrorResponse: (e: unknown) => ({ error: e instanceof Error ? e.message : 'error', status: (e as { status?: number })?.status ?? 500 }),
}))
vi.mock('../app/lib/production-access', () => ({
  loadItemForUser: async (_u: unknown, id: string) => (await import('@/lib/db')).table('content_items').get(id),
}))
vi.mock('../app/lib/mailer', () => ({
  notify: vi.fn(async (m: never) => { h.emails.push(m); return 'sent' }), renderEmail: (_s: string, b: string) => b, escapeHtml: (s: string) => s,
}))
vi.mock('../app/lib/gdrive-mirror', () => ({ mirrorLatestVersionSoon: vi.fn(), mirrorVersionSlides: vi.fn(), mirrorRawAssets: vi.fn(), newRawAssets: () => [] }))
vi.mock('../app/lib/stream', () => ({ previewVideos: vi.fn() }))
vi.mock('../app/lib/production-live', () => ({ announceItemChange: vi.fn(), announceBatchChange: vi.fn() }))
vi.mock('../lib/live', () => ({ announce: vi.fn(), announceAfter: vi.fn() }))
vi.mock('../app/inngest/client', () => ({ inngest: { send: vi.fn(async () => ({})) } }))
vi.mock('../app/lib/portal-actor', () => ({
  portalActor: async () => ({ id: 'client:c1', role: 'client', name: 'Client', email: 'client@x.invalid' }), notifyManagersOfComment: vi.fn(async () => undefined),
}))
vi.mock('../app/lib/editing-portal', () => ({
  editingPortalItem: async (_t: string, id: string) => ({ owner: { client: { id: 'c1', name: 'Walk Client' } }, item: await (await import('@/lib/db')).table('content_items').get(id) }),
}))

const route = {
  handoff: (await import('../app/api/production/items/[id]/handoff/route')).POST,
  clip: (await import('../app/api/production/items/[id]/clip-approval/route')).POST,
  posts: (await import('../app/api/production/items/[id]/make-posts/route')).POST,
  split: (await import('../app/api/production/items/[id]/split/route')).POST,
  back: (await import('../app/api/production/items/[id]/send-back/route')).POST,
  move: (await import('../app/api/production/items/[id]/transition/route')).POST,
}
const { POST: PORTAL_CLIP } = await import('../app/api/portal/clip/route')

const fid = (n: number) => `1driveFileIdForClipNumber0000${n}`
const FILES = [1, 2, 3, 4, 5].map(n => ({ id: fid(n), name: `Clip ${n}.mp4`, url: `https://r2.test/clip-${n}.mp4`, mime: 'video/mp4', size: 1000 + n, version: 1, uploaded_at: '2026-12-30T00:00:00.000Z', by: 'u-ed' }))
const tick = (n: number) => ({ file_id: fid(n), name: `Clip ${n}.mp4`, at: '2026-12-31T00:00:00.000Z', by: 'Laura' })

let fake: ReturnType<typeof seedDb>
const seed = (item: Record<string, unknown> = {}, posts: unknown[] = []) => { fake = seedDb({
  clients: [{ id: 'c1', name: 'Walk Client', timezone: 'Australia/Melbourne', posts_own_content: false, default_scheduler_ids: [] }],
  team_users: [JOY, CATH, KIM].map(u => ({ ...u, active_status: true })),
  team_user_clients: [{ id: 'l1', team_user_id: JOY.id, client_id: 'c1' }],
  content_items: [{ id: ITEM, client_id: 'c1', title: 'First Shoot', status: 'client_review', content_type: 'reel', owner_id: 'u-ed', scheduler_ids: [],
    current_version_number: 1, edit_round: 1, client_approval_required: true, final_files: FILES, clip_approvals: [tick(1), tick(2)], ...item }],
  asset_versions: [], workflow_activity: [], social_posts: posts,
} as unknown as Record<string, Row[]> as never) }
const call = async (name: keyof typeof route, body: unknown = {}) => {
  const r = await route[name](new Request('https://x.test/a', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: ITEM }) })
  await new Promise(res => setTimeout(res, 30))
  return { status: r.status, json: await r.json() as Record<string, any> }
}
const clientTicks = async (n: number, more = {}) => {
  const r = await PORTAL_CLIP(new Request('https://x.test/a', { method: 'POST', body: JSON.stringify({ token: 't', item: ITEM, file_id: fid(n), name: `Clip ${n}.mp4`, author_name: 'Laura', ...more }) }))
  expect(r.status).toBe(200)
}
const card = () => fake.rows('content_items').find(r => r.id === ITEM) as Record<string, any>
const drafts = () => fake.rows('social_posts') as Record<string, any>[]
const files = () => drafts().map(p => p.slides[0].name).sort()
const cathMail = () => h.emails.filter(e => e.recipientEmail === CATH.email)
const part = (who = CATH.id) => call('handoff', { scheduler_ids: [who], only_approved: true })

beforeEach(() => { h.emails = [] })
afterEach(() => fake?.restore())

describe('Hand to… with only some approved', () => {
  it('drafts the approved videos only; the job stays with the client and its editor', async () => {
    seed()
    expect(await part()).toMatchObject({ status: 200, json: { posts: 2, handed_to: 'Cath' } })
    expect(files()).toEqual(['Clip 1.mp4', 'Clip 2.mp4'])
    expect(drafts().every(p => p.assigned_to === CATH.id && p.stage === 'draft')).toBe(true)
    expect(card()).toMatchObject({ status: 'client_review', owner_id: 'u-ed', posting_to: CATH.id })
    expect(cathMail()).toHaveLength(1)
    expect(cathMail()[0].bodyHtml).toContain('3 more are still waiting on the client')
  })
  it('a video the client approves later goes to the same person, who is told; pressing twice makes nothing twice', async () => {
    seed(); await part()
    await clientTicks(3); await clientTicks(3)
    expect(files()).toEqual(['Clip 1.mp4', 'Clip 2.mp4', 'Clip 3.mp4'])
    expect(cathMail()).toHaveLength(2)
    await call('clip', { file_id: fid(4) }) // the team ticks for the client
    expect(files()).toHaveLength(4)
    expect(drafts().every(p => p.assigned_to === CATH.id)).toBe(true)
  })
  it('one press approving several tells the person once', async () => {
    seed(); await part()
    await clientTicks(3, { quiet: true }); await clientTicks(4, { quiet: true }); await clientTicks(5, { summary_of: 3 })
    expect(files()).toHaveLength(5)
    expect(cathMail()).toHaveLength(2)
    expect(cathMail()[1].subject).toContain('3 draft posts')
  })
  it('the whole job approved afterwards finishes with the same person, only the missing drafts are made', async () => {
    seed(); await part()
    expect((await call('move', { to: 'approved_for_scheduling' })).status).toBe(200)
    expect(files()).toHaveLength(5)
    expect(card()).toMatchObject({ status: 'draft_uploaded', scheduler_ids: [CATH.id] })
    expect(card().posting_to ?? null).toBeNull()
    expect(cathMail()).toHaveLength(2)
    expect(cathMail()[1].subject).toContain('3 draft posts')
  })
  it('every video already sent one by one: the final approval says nothing new', async () => {
    seed(); await part(); for (const n of [3, 4, 5]) await clientTicks(n)
    const before = cathMail().length
    await call('move', { to: 'approved_for_scheduling' })
    expect(card().status).toBe('draft_uploaded')
    expect(files()).toHaveLength(5)
    expect(cathMail()).toHaveLength(before)
  })
  it('"All" still approves and hands over everything', async () => {
    seed()
    expect((await call('handoff', { scheduler_ids: [KIM.id], approve: true })).json.posts).toBe(5)
    expect(card().status).toBe('draft_uploaded')
  })
  it('works on a job logged approved with videos never ticked, and is refused when nothing is partly approved', async () => {
    seed({ status: 'approved_for_scheduling' })
    expect((await part()).json.posts).toBe(2)
    expect(card().status).toBe('approved_for_scheduling')
    fake.restore(); seed({ clip_approvals: [] })
    expect((await part()).status).toBe(409)
    expect(drafts()).toHaveLength(0)
  })
  it('without a hand-over, a tick makes no post; a deliver-only job is refused', async () => {
    seed(); await clientTicks(3); expect(drafts()).toHaveLength(0)
    fake.restore(); seed({ deliver_only: true })
    expect((await part()).status).toBe(400)
    expect(drafts()).toHaveLength(0)
  })
  it('a split keeps the person for the Round 2 job', async () => {
    seed(); await part()
    expect((await call('split')).status).toBe(200)
    expect(card()).toMatchObject({ status: 'draft_uploaded', scheduler_ids: [CATH.id] })
    expect(files()).toEqual(['Clip 1.mp4', 'Clip 2.mp4'])
    expect((fake.rows('content_items') as Record<string, any>[]).find(r => r.id !== ITEM)).toMatchObject({ posting_to: CATH.id, status: 'revision_required' })
  })
})

describe('no second draft', () => {
  it('"Post the approved ones" first, then Hand to… on the whole job', async () => {
    seed()
    expect((await call('posts', { file_ids: [fid(1), fid(2)], to: CATH.id })).json.made).toBe(2)
    await call('handoff', { scheduler_ids: [CATH.id], approve: true })
    expect(files()).toEqual(FILES.map(f => f.name))
  })
  it('…and the other way round', async () => {
    seed(); await part()
    expect((await call('posts', { file_ids: [fid(1), fid(3)], to: CATH.id })).json.made).toBe(1)
    expect(files()).toEqual(['Clip 1.mp4', 'Clip 2.mp4', 'Clip 3.mp4'])
  })
  it('the same video uploaded again counts; a cancelled post and a new cut do not', () => {
    const slide = { url: 'a', name: '6-12/Clip 1.mp4', bytes: 9 }
    const post = (s: object, stage = 'booked') => [{ id: 'p', stage, slides: [s] }]
    expect(alreadyInPost([slide], post({ url: 'b', name: 'Clip 1 (2).mp4', bytes: 9 }))).toBe(true)
    expect(alreadyInPost([slide], post({ url: 'b', name: 'Clip 1.mp4', bytes: 10 }))).toBe(false)
    expect(alreadyInPost([slide], post(slide, 'cancelled'))).toBe(false)
  })
  // REPLACED AFTER THE HAND-OVER (1 Jan 2027: "what if the other 2 that weren't approved yet, you replace the versions")
  const newCut = (n: number, version: number) => ({ ...FILES[n - 1], id: `new-cut-${n}`, asset_id: fid(n), replaces: fid(n), url: `https://r2.test/clip-${n}-new.mp4`, size: 9000 + n, version })
  const ticksNew = (n: number) => clientTicks(n, { file_id: `new-cut-${n}` })
  const urls = () => drafts().map(p => p.slides[0].url).sort()
  it('a waiting video replaced while the client has the job: approving the new cut sends the new cut, never the old', async () => {
    seed(); await part()
    await (await import('@/lib/db')).table('content_items').update(ITEM, { final_files: [...FILES, newCut(3, 1), newCut(4, 1)] } as never)
    expect(files()).toEqual(['Clip 1.mp4', 'Clip 2.mp4'])
    await ticksNew(3)
    expect(urls()).toEqual(['https://r2.test/clip-1.mp4', 'https://r2.test/clip-2.mp4', 'https://r2.test/clip-3-new.mp4'])
    await ticksNew(4)
    expect(urls()).toHaveLength(4)
    expect(drafts().every(p => p.assigned_to === CATH.id)).toBe(true)
  })
  it('the job sent back and the waiting ones come back as Version 2: same person, new cuts only, nothing doubled', async () => {
    seed(); await part()
    const r = await call('back', { comment: 'Fix 3, 4 and 5', note: 'Fix 3, 4 and 5', assets: [fid(3), fid(4), fid(5)] })
    expect(r.status).toBe(200)
    expect(card().posting_to).toBe(CATH.id)
    await (await import('@/lib/db')).table('content_items').update(ITEM, { status: 'client_review', edit_round: 2, final_files: [...FILES, newCut(3, 2), newCut(4, 2), newCut(5, 2)] } as never)
    await ticksNew(3)
    expect(urls()).toEqual(['https://r2.test/clip-1.mp4', 'https://r2.test/clip-2.mp4', 'https://r2.test/clip-3-new.mp4'])
    await ticksNew(4)
    await call('move', { to: 'approved_for_scheduling' })
    expect(urls()).toEqual(['https://r2.test/clip-1.mp4', 'https://r2.test/clip-2.mp4', 'https://r2.test/clip-3-new.mp4', 'https://r2.test/clip-4-new.mp4', 'https://r2.test/clip-5-new.mp4'])
  })
  it('a carousel is one post, so it is never handed over in part', () => {
    expect(partApproved({ status: 'client_review', content_type: 'carousel', edit_round: 1, final_files: FILES, clip_approvals: [tick(1)] })).toBeNull()
  })
})
