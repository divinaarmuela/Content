import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { ANALYTICS_SOURCE, emptyMetrics, type AnalyticsPost } from '@/app/lib/social-analytics-core'
import { sourceLabel, withMetaStats } from '@/app/lib/analytics-meta-core'

/**
 * THE ANALYTICS PAGES SAY WHO GAVE EACH NUMBER (the owner, 9 Dec 2026: "in reports we have tags right, let's make sure
 * it shows meta tag or zernio" … "the data which can be pulled from Meta shows there"). A client connected through
 * our own Meta app gets Meta's figures for its Instagram posts, tagged Meta; everything else is Zernio's, tagged so.
 */
const post = (over: Partial<AnalyticsPost>): AnalyticsPost => ({
  id: 'p', content: '', publishedAt: null, platform: 'instagram', accountId: 'a', url: null, thumbnail: null, mediaType: null,
  metrics: { ...emptyMetrics(), views: 100, impressions: 900, reach: 80, likes: 5, comments: 1, shares: 0, saves: 2, clicks: 3 },
  engagementRate: null, updatedAt: null, ...over,
})

describe('Meta\'s numbers go onto the posts Meta has, and each post says who gave its numbers', () => {
  const ig = new Map([['ABC123', { views: 2969, reach: 1799, likes: 74, comments: 4, shares: 10, saves: 1 }]])
  const posts = [
    post({ id: '1', url: 'https://www.instagram.com/reel/ABC123/' }),
    post({ id: '2', url: 'https://www.instagram.com/p/ZZZ999/' }),
    post({ id: '3', platform: 'tiktok', url: 'https://www.tiktok.com/@x/video/1' }),
  ]
  const out = withMetaStats(posts, ig)
  it('a matched Instagram post takes Meta\'s figures and is marked meta', () => {
    expect(out[0].source).toBe('meta')
    expect(out[0].metrics).toMatchObject({ views: 2969, reach: 1799, likes: 74, comments: 4, shares: 10, saves: 1 })
    // Zernio's "times shown" must not outrank Meta's views under a Meta tag; clicks are not Meta's, so they stay
    expect(out[0].metrics.impressions).toBe(0)
    expect(out[0].metrics.clicks).toBe(3)
  })
  it('a post Meta did not answer for, and another platform\'s post, keep their numbers and are marked zernio', () => {
    expect(out[1]).toMatchObject({ source: 'zernio', metrics: { views: 100, impressions: 900 } })
    expect(out[2].source).toBe('zernio')
  })
  it('no Meta connection: every post is Zernio\'s, untouched', () => {
    expect(withMetaStats(posts, null).map(p => p.source)).toEqual(['zernio', 'zernio', 'zernio'])
    expect(withMetaStats(posts, null)[0].metrics.views).toBe(100)
  })
  it('the tag on a total says both when it adds both', () => {
    expect(sourceLabel([out[0]])).toBe('Meta')
    expect(sourceLabel([out[1], out[2]])).toBe('Zernio')
    expect(sourceLabel(out)).toBe('Meta + Zernio')
    expect(sourceLabel([])).toBe(ANALYTICS_SOURCE)
  })
})

describe('where it is wired', () => {
  it('every tile in the totals row carries a tag', () => {
    const shared = readFileSync('app/dashboard/social/analytics/shared.tsx', 'utf8')
    expect(shared).toContain('data-via')
  })
  it('one client\'s page and one channel\'s posts read Meta; the all-clients page stays Zernio (too many reads)', () => {
    expect(readFileSync('app/api/social/analytics/overview/route.ts', 'utf8')).toContain('clientId ? await metaStatsFor(clientId, from, to) : null')
    expect(readFileSync('app/api/social/analytics/posts/route.ts', 'utf8')).toContain('metaStatsFor(')
  })
  it('it only reads: no Graph write from the analytics pages', () => {
    expect(readFileSync('app/lib/analytics-meta.ts', 'utf8')).not.toMatch(/\bpost\(|postJson\(|\bdel\(/)
  })
})

describe('the follower count says who counted it, as a report\'s "Followers now" does', () => {
  it('our own newest daily count is used where we hold one, named by who read that day', async () => {
    const { followersTagged } = await import('@/app/lib/analytics-meta-core')
    expect(followersTagged({ followers: 2441 }, { count: 2460, day: '2026-12-09', source: 'm' })).toEqual({ followers: 2460, followersVia: 'Meta' })
    expect(followersTagged({ followers: 2441 }, { count: 2455, day: '2026-12-09', source: 's' })).toEqual({ followers: 2455, followersVia: 'Our scraper' })
    expect(followersTagged({ followers: 2441 }, null)).toEqual({ followers: 2441, followersVia: 'Zernio' })
  })
  it('a total of several channels names every counter once', async () => {
    const { viaOfMany } = await import('@/app/lib/analytics-meta-core')
    expect(viaOfMany(['Meta', 'Zernio', 'Meta', 'Our scraper'])).toBe('Meta + Our scraper + Zernio')
    expect(viaOfMany(['Zernio', undefined])).toBe('Zernio')
    expect(viaOfMany([])).toBe('Zernio')
  })
})

/* the owner, 9 Dec 2026, on Anthony's page still saying "Meta + Zernio": "fb? how about instagram… his fb is connected
   too right". A connected account's Views, Reach and Engagement are Meta's own totals for the days picked (stories
   included), as its report's are; each figure Meta did not give stays the posts' and says so. */
describe('a connected channel shows Meta\'s own totals for the days picked', () => {
  const totals = { ...emptyMetrics(), views: 900, impressions: 1200, reach: 700, likes: 5, comments: 1, shares: 2, saves: 3 }
  it('all three from Meta', async () => {
    const { channelNumbers } = await import('@/app/lib/analytics-meta-core')
    expect(channelNumbers(totals, { views: 43866, reach: 11766, engagement: 1521 })).toEqual({
      views: 43866, reach: 11766, engagement: 1521, via: { views: 'Meta', reach: 'Meta', engagement: 'Meta' }, tag: 'Meta',
    })
  })
  it('a figure Meta did not give keeps the posts\' number and its name', async () => {
    const { channelNumbers } = await import('@/app/lib/analytics-meta-core')
    const n = channelNumbers(totals, { views: 1756, reach: null, engagement: 7 }, 'Zernio')
    expect(n).toMatchObject({ views: 1756, reach: 700, engagement: 7, via: { views: 'Meta', reach: 'Zernio', engagement: 'Meta' }, tag: 'Meta + Zernio' })
  })
  it('not connected: the posts\' numbers, under the posts\' tag', async () => {
    const { channelNumbers } = await import('@/app/lib/analytics-meta-core')
    expect(channelNumbers(totals, undefined, 'Meta + Zernio')).toMatchObject({ views: 1200, reach: 700, engagement: 11, tag: 'Meta + Zernio' })
    expect(channelNumbers(undefined, undefined)).toMatchObject({ views: 0, reach: 0, engagement: 0, tag: 'Zernio' })
  })
})
