import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'

/**
 * APPROVAL ONLY, AT THE PUBLISH JOB (the owner, 8 Dec 2026): the real publish.ts on the in-memory database, the
 * provider a recorder. A job for a disconnected account must WAIT — never reach the provider, never count as a try —
 * and go the moment the account is connected again. A job whose accounts are connected goes exactly as before.
 */
let sent: { targets: unknown }[] = []
vi.mock('../app/lib/publisher', () => ({
  getPublisher: () => ({
    configured: () => true,
    createPost: async (p: { targets: unknown }) => { sent.push({ targets: p.targets }); return { kind: 'published' as const, postId: 'zernio-1' } },
    uploadMedia: async (m: { filename: string }) => ({ url: `https://zernio.com/${m.filename}`, type: 'image' as const }),
    listAccounts: async () => [{ providerAccountId: 'prov-ig', platform: 'instagram', name: 'ZZ Test', username: 'zztest', avatarUrl: null }],
  }),
}))
vi.mock('../app/lib/production-publish', () => ({ recordPostOutcome: vi.fn(async () => ({})) }))
vi.mock('../app/lib/comment-automation', () => ({ armPostAutomations: vi.fn(async () => {}) }))
vi.mock('../app/lib/account-health', () => ({ refreshClientAccountsHealth: vi.fn(async () => {}) }))
vi.mock('../app/inngest/client', () => ({ inngest: { send: vi.fn(async () => {}) } }))
vi.mock('../app/lib/storage', async () => {
  const real = await vi.importActual<typeof import('../app/lib/storage')>('../app/lib/storage')
  return { ...real, publicBase: () => 'https://media.example.com', headStoredObject: async () => null }
})

const { runPublishJob, dueJobIds, syncSocialAccounts } = await import('../app/lib/publish')
const { ACCOUNT_WAITING } = await import('../app/lib/approval-only-core')

const CLIENT = 'zz-test-client'
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString()
const job = (over: Record<string, unknown> = {}): Row => ({
  id: 'j1', client_id: CLIENT, content_item_id: null, status: 'queued', caption: 'Hello',
  media: [{ url: 'https://media.example.com/c/1.jpg', type: 'image' }], targets: [{ platform: 'instagram' }],
  scheduled_for: inDays(3), timezone: 'Australia/Melbourne', request_id: 'req-1', attempts: 0,
  created_at: '2026-12-08T00:00:00.000Z', updated_at: '2026-12-08T00:00:00.000Z', ...over,
} as unknown as Row)
const account = (active: boolean): Row => ({
  id: 'acc-ig', client_id: CLIENT, platform: 'instagram', provider_account_id: 'prov-ig', username: 'zztest', name: 'ZZ Test', active,
} as unknown as Row)

let fake: ReturnType<typeof seedDb>
const seed = (jobs: Row[], accounts: Row[]) => {
  fake = seedDb({ publish_jobs: jobs, social_accounts: accounts, social_accounts_retired: [], clients: [{ id: CLIENT, name: 'ZZ TEST' }] as unknown as Row[], social_posts: [], claim_locks: [], encode_jobs: [] })
}
const jobNow = async () => (await (await import('@/lib/db')).table('publish_jobs').get('j1', { fresh: true })) as Record<string, unknown>
const realFetch = globalThis.fetch
beforeEach(() => {
  sent = []
  globalThis.fetch = (async () => new Response('bytes', { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '5' } })) as typeof fetch
})
afterEach(() => { fake?.restore(); globalThis.fetch = realFetch })

describe('a job for a disconnected account', () => {
  it('waits: nothing reaches the provider, it is not a try, and the row says why', async () => {
    seed([job()], [account(false)])
    expect(await runPublishJob('j1')).toBe('held')
    expect(sent).toHaveLength(0)
    const row = await jobNow()
    expect(row).toMatchObject({ status: 'queued', attempts: 0, waiting_on_account: true, error: ACCOUNT_WAITING })
  })
  it('is left alone by the dispatcher while it waits', async () => {
    seed([job()], [account(false)])
    await runPublishJob('j1')
    expect(await dueJobIds()).toEqual([])
  })
  it('goes for its time once the account is connected again', async () => {
    seed([job()], [account(false)])
    await runPublishJob('j1')
    // the reconnect: the provider lists the account again, and the sync lets the waiting job go
    await syncSocialAccounts(CLIENT, 'profile-1')
    expect((await jobNow()).waiting_on_account).toBe(false)
    expect(await dueJobIds()).toEqual(['j1'])
    expect(await runPublishJob('j1')).toBe('scheduled')
    expect(sent).toHaveLength(1)
    expect((await jobNow()).error ?? null).toBeNull()
  })
})

describe('nothing changes for a connected account', () => {
  it('a job whose account is connected is handed over at once, as before', async () => {
    seed([job()], [account(true)])
    expect(await runPublishJob('j1')).toBe('scheduled')
    expect(sent).toHaveLength(1)
    expect((await jobNow()).waiting_on_account ?? false).toBe(false)
  })
})
