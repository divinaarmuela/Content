import { beforeEach, describe, expect, it, vi } from 'vitest'

// 31 Dec 2026: a job handed to a scheduler was listed for them but said "Item not found" when opened, with or
// without a scheduler set on the client.
const row = vi.hoisted(() => ({ item: {} as Record<string, unknown> }))
vi.mock('@/lib/db', async orig => ({
  ...(await orig<object>()),
  table: () => ({ get: async () => row.item, list: async () => [] }),
}))
import { loadItemForUser } from '../app/lib/production-access'
import { itemIsVisible, visibleItems } from '../app/lib/scope-client'
import { postingEligibility } from '../app/lib/social-schedule-core'

const card = {
  id: 'c', client_id: 'any', owner_id: 'editor', status: 'draft_uploaded', scheduler_ids: ['raven'], content_type: 'other',
  accepted_at: '2026-12-16T03:49:12.466Z', accepted_round: 1,
  final_files: [{ id: 'f1', name: 'v.mp4', url: 'https://x/v.mp4', mime: 'video/mp4', version: 1 }],
}
const as = (id: string) => ({ id, role: 'scheduler' }) as never
beforeEach(() => { row.item = card })

describe('a job handed to a scheduler', () => {
  it('is listed for them and opens for them, on the page and on the server', async () => {
    expect(visibleItems(as('raven'), [card] as never, [], {} as never)).toHaveLength(1)
    expect(itemIsVisible(as('raven'), card as never)).toBe(true)
    await expect(loadItemForUser(as('raven'), 'c')).resolves.toMatchObject({ id: 'c' })
  })
  it('stays closed to a scheduler it was not handed to, and an unhanded draft to everyone', async () => {
    expect(itemIsVisible(as('someone'), card as never)).toBe(false)
    await expect(loadItemForUser(as('someone'), 'c')).rejects.toThrow('Item not found')
    row.item = { ...card, scheduler_ids: [] }
    await expect(loadItemForUser(as('raven'), 'c')).rejects.toThrow('Item not found')
  })
  it('its approved files can start a post; a newer version nobody approved cannot', () => {
    expect(postingEligibility(card as never, [], false)).toMatchObject({ ok: true, needsClientApproval: false })
    expect(postingEligibility({ ...card, edit_round: 2 } as never, [], false).ok).toBe(false)
    expect(postingEligibility({ ...card, scheduler_ids: [] } as never, [], false).ok).toBe(false)
  })
})
