import { afterEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'

/**
 * APPROVAL ONLY, ON THE CLIENT'S PORTAL (the owner, 8 Dec 2026: "please do tests on portal as well as client will
 * approve"). The real loader and the real answer path on the in-memory database; the provider is a recorder that must
 * never be asked for a disconnected account's feed.
 */
let feedAsked: string[] = []
vi.mock('../app/lib/publisher', () => ({
  getPublisher: () => ({ accountPosts: async (id: string) => { feedAsked.push(id); return [] } }),
}))
vi.mock('../app/lib/account-avatars', () => ({ avatarStale: () => false, refreshAvatars: async () => new Map() }))
vi.mock('../app/lib/mailer', () => ({
  notify: vi.fn(async () => 'sent'), renderEmail: () => '', escapeHtml: (s: string) => s,
}))
vi.mock('../lib/live', () => ({ announce: vi.fn(), announceAfter: vi.fn() }))

const { loadScheduling } = await import('../app/lib/one-portal-schedule')
const { clientActOnPost, usePostEngineDeps } = await import('../app/lib/post-stage')

const CLIENT = 'zz-test-client'
const NOW = new Date('2026-12-08T00:00:00.000Z')
const WHEN = '2026-12-12T02:00:00.000Z'
const acc = (id: string, platform: string, active: boolean): Row => ({ id, client_id: CLIENT, platform, provider_account_id: `prov-${id}`, username: `zz_${platform}`, name: 'ZZ Test', active } as unknown as Row)
const slide = { url: 'https://media.example.com/c/1.jpg', name: '1.jpg', type: 'image' }
const post = (id: string, channels: string[], over: Record<string, unknown> = {}): Row => ({
  id, client_id: CLIENT, item_id: '', created_by: 'u-am', stage: 'booked', rev: 3, stage_at: NOW.toISOString(), draft_version: 2, sent_version: 1,
  channels, slides: [slide], caption: 'Hello', per_channel: {}, scheduled_for: WHEN, timezone: 'Australia/Melbourne',
  approval: { version: 1, by: 'u-am', hat: 'account_manager', at: NOW.toISOString(), skipped_check: true },
  booking: { job_ids: ['j1'], pending: false, at: NOW.toISOString(), for_time: WHEN }, ...over,
} as unknown as Row)
const version = (postId: string, channels: string[]): Row => ({
  id: `${postId}_v1`, post_id: postId, client_id: CLIENT, n: 1, slides: [slide], channels, per_channel: {}, caption: 'Hello',
  scheduled_for: WHEN, timezone: 'Australia/Melbourne', frozen_for: 'schedule', frozen_at: NOW.toISOString(),
} as unknown as Row)

let fake: ReturnType<typeof seedDb>
const seed = (accounts: Row[], posts: Row[], versions: Row[]) => {
  feedAsked = []
  fake = seedDb({
    clients: [{ id: CLIENT, name: 'ZZ TEST', portal_one: true, share_token: 'tok', timezone: 'Australia/Melbourne' }] as unknown as Row[],
    social_accounts: accounts, social_posts: posts, post_versions: versions, content_items: [], post_comments: [], post_analytics: [],
    portal_feeds: [], video_previews: [], post_events: [], publish_jobs: [], client_contacts: [], team_users: [], team_user_clients: [],
  })
}
afterEach(() => fake?.restore())
const SCOPE = { kind: 'business' as const }

describe('the client sees a post booked on a disconnected account, and can answer it', () => {
  it('the disconnected network is drawn with its booked post, answerable — and its feed is never asked for', async () => {
    seed([acc('acc-ig', 'instagram', false)], [post('p1', ['acc-ig'])], [version('p1', ['acc-ig'])])
    const profiles = await loadScheduling(CLIENT, SCOPE, 'Australia/Melbourne', NOW, true)
    expect(profiles.map(p => p.network)).toEqual(['instagram'])
    expect(profiles[0].booked).toHaveLength(1)
    expect(profiles[0].booked[0]).toMatchObject({ post_id: 'p1', version: 1, answerable: true, state: 'not_reviewed' })
    expect(profiles[0].booked[0].platforms).toEqual([{ channel_id: 'acc-ig', platform: 'instagram', handle: 'zz_instagram', approved: false }])
    expect(profiles[0].feed_problem).toBeNull()
    expect(feedAsked).toEqual([])
  })
  it('the client approves it: the approval is kept on the post, which stays booked', async () => {
    seed([acc('acc-ig', 'instagram', false)], [post('p1', ['acc-ig'])], [version('p1', ['acc-ig'])])
    const undo = usePostEngineDeps({ now: () => NOW, liveOnJobs: async () => [], notify: async () => {}, announce: () => {}, pauseAutomations: async () => {} })
    try {
      const r = await clientActOnPost(CLIENT, 'p1', { action: 'client_ok', version: 1, answered_by: 'ZZ Client' })
      expect(r.ok).toBe(true)
      if (r.ok) {
        expect(r.post.stage).toBe('booked')
        expect(r.post.client_review).toMatchObject({ verdict: 'approved', by: 'ZZ Client', version: 1 })
      }
    } finally { undo() }
    const after = await loadScheduling(CLIENT, SCOPE, 'Australia/Melbourne', NOW, false)
    expect(after[0].booked[0]).toMatchObject({ state: 'approved' })
  })
  it('a disconnected account with nothing waiting is not drawn at all', async () => {
    seed([acc('acc-ig', 'instagram', false), acc('acc-li', 'linkedin', true)], [post('p1', ['acc-li'])], [version('p1', ['acc-li'])])
    const profiles = await loadScheduling(CLIENT, SCOPE, 'Australia/Melbourne', NOW, false)
    expect(profiles.map(p => p.network)).toEqual(['linkedin'])
  })
})

describe('nothing changes for a connected account', () => {
  it('a connected account is the one drawn, even beside an older disconnected row of the same network, and its feed is read', async () => {
    seed([acc('acc-a-old', 'instagram', false), acc('acc-b', 'instagram', true)], [post('p1', ['acc-b'])], [version('p1', ['acc-b'])])
    const profiles = await loadScheduling(CLIENT, SCOPE, 'Australia/Melbourne', NOW, true)
    expect(profiles).toHaveLength(1)
    expect(profiles[0].account_id).toBe('acc-b')
    expect(profiles[0].booked).toHaveLength(1)
    expect(feedAsked).toEqual(['prov-acc-b'])
  })
})
