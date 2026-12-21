import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'

/** The post's Log route hands back the media changes, named and in time order (21 Dec 2026). */

const h = vi.hoisted(() => ({ user: { id: 'u-sa', role: 'super_admin', name: 'Boss', email: 'b@x.invalid' } as Record<string, unknown> }))
vi.mock('../app/lib/authz', async orig => ({
  ...(await orig<object>()),
  requireSignedIn: async () => h.user,
}))
vi.mock('../app/lib/post-stage', () => ({
  loadPostState: async (id: string) => ({ row: { id, client_id: 'c1' }, post: { id, client_id: 'c1', source_item_id: null } }),
  mayActOn: async () => true,
}))
const { GET } = await import('../app/api/posts/[id]/log/route')

let fake: ReturnType<typeof seedDb>
beforeEach(() => {
  fake = seedDb({
    post_events: [],
    notification_log: [],
    clients: [{ id: 'c1', name: 'ZZ TEST' }] as unknown as Row[],
    team_users: [{ id: 'u-m', name: 'Manal Rizwan', email: 'm@x.invalid' }] as unknown as Row[],
    post_media_changes: [
      { id: 'p1__m3', post_id: 'p1', rev: 3, actor_id: null, at: '2026-12-03T00:00:00.000Z', head: 'Cover changed on Instagram', what: 'changed the cover on Instagram' },
      { id: 'p1__m1', post_id: 'p1', rev: 1, actor_id: 'u-m', at: '2026-12-01T00:00:00.000Z', head: 'Media changed', what: 'replaced slide 2, added slide 5' },
      { id: 'p2__m1', post_id: 'p2', rev: 1, actor_id: 'u-m', at: '2026-12-02T00:00:00.000Z', head: 'Media changed', what: 'x' },
    ],
  } as never)
})
afterEach(() => fake.restore())

describe('GET /api/posts/<id>/log', () => {
  it('returns this post\'s media changes, oldest first, with who', async () => {
    const res = await GET(new Request('https://x.test'), { params: Promise.resolve({ id: 'p1' }) })
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.media.map((m: { rev: number; by: string; line: string }) => [m.rev, m.by])).toEqual([[1, 'Manal Rizwan'], [3, 'The app']])
    expect(j.media[0].line).toBe('Media changed by Manal Rizwan — replaced slide 2, added slide 5')
  })
})
