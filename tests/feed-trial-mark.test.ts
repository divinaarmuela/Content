import { describe, expect, it } from 'vitest'
import { networkFeedPreview } from '../app/lib/portal-core'
import { previewTrial } from '../app/lib/schedule-client-word-core'

// THE TRIAL REEL TAG ON A FEED PREVIEW TILE (the owner, 10 Dec 2026): like "Waiting for client", on the post window's
// Feed preview and on the Social Schedule's Preview — only on an Instagram Reel going out as a trial
const post = (id: string, extras: Record<string, unknown>, stage = 'draft') => ({
  id, stage, channels: ['ig'], scheduled_for: '2026-12-20T01:00:00.000Z', caption: '', slides: [{ url: 'v.mp4', type: 'video' }],
  per_channel: { ig: extras },
})

describe('trial reel tag', () => {
  it('tags this post and a booked one on Instagram when they go out as trials', () => {
    const tiles = networkFeedPreview(post('a', { trialGraduation: 'MANUAL' }) as never,
      [post('b', { trialGraduation: 'SS_PERFORMANCE' }, 'booked'), post('c', {}, 'booked')] as never, 'ig', [], 'instagram')
    expect(Object.fromEntries(tiles.map(t => [t.id, !!t.trial]))).toEqual({ a: true, b: true, c: false })
  })
  it('never on a Story, a feed post, or another network', () => {
    expect(networkFeedPreview(post('a', { trialGraduation: 'MANUAL', kind: 'feed' }) as never, [], 'ig', [], 'instagram')[0].trial).toBe(false)
    expect(networkFeedPreview(post('a', { trialGraduation: 'MANUAL' }) as never, [], 'ig', [], 'facebook')[0].trial).toBe(false)
    expect(previewTrial(post('a', { trialGraduation: 'MANUAL' }) as never, { id: 'ig', platform: 'instagram' })).toBe(true)
    expect(previewTrial(post('a', { trialGraduation: 'MANUAL', kind: 'story' }) as never, { id: 'ig', platform: 'instagram' })).toBe(false)
    expect(previewTrial(post('a', {}) as never, { id: 'ig', platform: 'instagram' })).toBe(false)
  })
})
