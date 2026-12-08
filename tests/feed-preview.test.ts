import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { feedTiles, feedWords, liveTiles, type LiveTile, type PlannedTile } from '../app/lib/feed-preview-core'

/**
 * THE FEED AS IT WILL LOOK (the owner, 24 Sep 2026, pointing at Later's
 * visual Instagram planner: "cant u see the link i shared").
 */
describe('the account’s own grid under what is planned', () => {
  // the shape the provider returned for Alia Fragrance on 24 Sep 2026
  const raw = {
    status: 'success',
    posts: [
      { id: '1791', message: 'finish the sentence.', createdTime: '2026-09-24T05:00:15.000Z', picture: 'https://cdn/a.jpg', permalink: 'https://www.instagram.com/p/DdqFXLnkU3D/', mediaType: 'image', likeCount: 5, commentCount: 0 },
      { id: '1810', message: 'quietly made.', createdTime: '2026-09-23T06:33:03.000Z', picture: 'https://cdn/b.jpg', permalink: 'https://www.instagram.com/reel/Ddnq3ecijpQ/', mediaType: 'video', likeCount: 18, commentCount: 0 },
      { id: 'nopic', message: 'no picture', createdTime: '2026-09-22T06:33:03.000Z', mediaType: 'image' },
    ],
  }

  it('reads the account’s posts, newest first, and skips one with nothing to draw', () => {
    const tiles = liveTiles(raw)
    expect(tiles.map(t => t.id)).toEqual(['1791', '1810'])
    expect(tiles[0]).toMatchObject({ kind: 'live', permalink: 'https://www.instagram.com/p/DdqFXLnkU3D/', mediaType: 'image', likes: 5, caption: 'finish the sentence.' })
    expect(tiles[1].mediaType).toBe('video')
    expect(liveTiles({})).toEqual([])
    expect(liveTiles(null)).toEqual([])
    expect(liveTiles(raw, 1).map(t => t.id)).toEqual(['1791'])
  })

  it('puts a draft with no time first, then the dated ones, then the live grid', () => {
    const planned: PlannedTile[] = [
      { kind: 'planned', id: 'dated', at: '2026-09-26T02:00:00.000Z', status: 'scheduled', title: 'A', thumbnail: 'https://ours/1.jpg' },
      { kind: 'planned', id: 'draft', at: null, status: 'draft', title: 'B', thumbnail: 'https://ours/2.jpg' },
    ]
    const live = liveTiles(raw)
    expect(feedTiles(planned, live).map(t => t.id)).toEqual(['draft', 'dated', '1791', '1810'])
  })

  it('never draws the same picture twice when a planned post is already up', () => {
    const shared = 'https://cdn/a.jpg'
    const planned: PlannedTile[] = [{ kind: 'planned', id: 'p', at: '2026-09-24T05:00:15.000Z', status: 'published', title: null, thumbnail: shared }]
    const out = feedTiles(planned, liveTiles(raw))
    expect(out.map(t => t.id)).toEqual(['p', '1810'])
  })

  it('says in words what the grid is showing, including when the feed could not be read', () => {
    expect(feedWords(3, 12, 'alia_fragrance')).toBe('3 planned posts above @alia_fragrance’s feed as it is now.')
    expect(feedWords(1, 12, 'alia_fragrance')).toContain('1 planned post above')
    expect(feedWords(2, 0, 'alia_fragrance')).toContain('could not be read')
    expect(feedWords(0, 0, null)).toBe('Nothing planned yet, so there is nothing to preview.')
  })

  it('the route reads the account’s feed read-only and never fails the page over it', () => {
    const route = readFileSync('app/api/social/schedule/feed/route.ts', 'utf8')
    expect(route).toContain("const user = await requireRole('scheduler')")
    expect(route).toContain('await assertClientAccess(user, account.client_id)')
    // the portal's own feed reader (portal_feeds, refreshed from Zernio) — never a parallel fetch (2 Nov 2026)
    expect(route).toContain("import { feedFor } from '@/app/lib/one-portal-schedule'")
    expect(route).toContain('await feedFor(account, new Date())')
    expect(route).not.toContain('accountPosts(')
    expect(route).not.toMatch(/\.(insert|update|claim|remove|delete)\(/)
    const portal = readFileSync('app/lib/one-portal-schedule.ts', 'utf8')
    expect(portal).toContain('await getPublisher().accountPosts(account.provider_account_id)')
    const views = readFileSync('app/dashboard/social/schedule/views.tsx', 'utf8')
    expect(views).toContain('/api/social/schedule/feed?account=')
    expect(views).toContain('target="_blank"')
    const publisher = readFileSync('app/lib/publisher.ts', 'utf8')
    expect(publisher).toContain('accountPosts(providerAccountId: string): Promise<unknown>')
    expect(publisher).toContain('return this.getJson(`/accounts/${encodeURIComponent(providerAccountId)}/posts`)')
  })
})

describe('a story takes no place in the feed (the owner, 4 Dec 2026)', () => {
  it('leaves out this post and a booked post that go to the account as a story', async () => {
    const { networkFeedPreview } = await import('../app/lib/portal-core')
    const base = { caption: '', slides: [{ url: 'https://x/a.jpg', type: 'image' }], channels: ['acc'], scheduled_for: '2026-12-10T00:00:00Z' }
    const story = { ...base, id: 'p1', per_channel: { acc: { kind: 'story' } } }
    const post = { ...base, id: 'p2', per_channel: { acc: { kind: 'feed' } } }
    const bookedStory = { ...base, id: 'p3', stage: 'booked', per_channel: { acc: { kind: 'story' } } }
    const bookedPost = { ...base, id: 'p4', stage: 'booked', per_channel: { acc: {} } }
    expect(networkFeedPreview(story as never, [bookedStory, bookedPost] as never, 'acc', []).map(t => t.id)).toEqual(['p4'])
    expect(networkFeedPreview(post as never, [bookedStory, bookedPost] as never, 'acc', []).map(t => t.id).sort()).toEqual(['p2', 'p4'])
  })
})

describe('the Schedule page\'s Preview leaves stories out too (the owner, 4 Dec 2026)', () => {
  it('a post that goes to the shown account as a story is not in the feed', async () => {
    const { previewPosts } = await import('../app/lib/schedule-stage-core')
    const rows = [
      { id: 'a', stage: 'booked' as const, channels: ['ig'], per_channel: { ig: { kind: 'story' } } },
      { id: 'b', stage: 'booked' as const, channels: ['ig'], per_channel: { ig: {} } },
      { id: 'c', stage: 'ready' as const, channels: ['ig', 'fb'], per_channel: { ig: { kind: 'story' }, fb: {} } },
    ]
    expect(previewPosts(rows, new Set(['ig']), true).map(r => r.id)).toEqual(['b'])
    expect(previewPosts(rows, new Set(['fb']), true).map(r => r.id)).toEqual(['c'])
  })
})

describe('who posted it (the owner, 8 Dec 2026: "posted by MD Media tags and not posted by MD Media")', () => {
  it('a post on the account is ours when one of our publishes recorded its link, whatever shape the link has', async () => {
    const { ourPostKeys, tagPostedBy, POSTED_BY_WORDS } = await import('../app/lib/feed-preview-core')
    const keys = ourPostKeys([
      { status: 'published', permalink: 'https://www.instagram.com/reel/AbC123/', platform_results: [
        { platform: 'instagram', status: 'published', url: 'https://www.instagram.com/reel/AbC123/' },
        { platform: 'tiktok', status: 'published', url: 'https://www.tiktok.com/@acme/video/777?utm_source=x' },
        { platform: 'facebook', status: 'failed', url: null },
      ] },
      { status: 'cancelled', permalink: 'https://www.instagram.com/p/NEVER/' },
    ])
    const tiles = tagPostedBy([
      { id: '1', permalink: 'https://instagram.com/p/AbC123/?igsh=1' },   // the same reel, as Instagram's feed spells it
      { id: '2', permalink: 'https://www.instagram.com/p/Other9/' },      // posted on the phone
      { id: '3', permalink: 'https://www.tiktok.com/@acme/video/777' },
      { id: '4', permalink: 'https://www.instagram.com/p/NEVER/' },       // a cancelled job never went out from here
      { id: '5', permalink: null },                                        // no link: nothing is said on a guess
    ], keys)
    expect(tiles.map(t => t.by)).toEqual(['md', 'other', 'md', 'other', null])
    expect(POSTED_BY_WORDS).toEqual({ md: 'Posted by MD Media', other: 'Not posted by MD Media' })
  })
})

describe('the posts on a calendar that did not go out from here', () => {
  it('only the posts somebody else made, with a time, each on its day in the client zone, earliest first', async () => {
    const { outsidePosts, outsideByDay } = await import('../app/lib/feed-preview-core')
    const tile = (over: Record<string, unknown>) => ({ kind: 'live' as const, id: 'x', at: '2026-12-07T14:00:03.000Z', permalink: 'https://www.instagram.com/p/A/', thumbnail: 't.jpg', mediaType: 'image', likes: 0, comments: 0, caption: 'Hello', by: 'other' as const, ...over })
    const posts = outsidePosts([
      { account_id: 'ig1', platform: 'instagram', tiles: [tile({ id: '1' }), tile({ id: '2', by: 'md' }), tile({ id: '3', at: null }), tile({ id: '4', by: null })] },
      { account_id: 'fb1', platform: 'facebook', tiles: [tile({ id: '5', at: '2026-12-07T13:00:00.000Z' })] },
    ])
    expect(posts.map(p => [p.id, p.platform])).toEqual([['fb1:5', 'facebook'], ['ig1:1', 'instagram']])
    // 14:00 UTC on the 7th is 1 am on the 8th in Melbourne: the day the client saw it
    const byDay = outsideByDay(posts, 'Australia/Melbourne')
    expect([...byDay.keys()]).toEqual(['2026-12-08'])
    expect(byDay.get('2026-12-08')!.map(p => p.id)).toEqual(['fb1:5', 'ig1:1'])
  })
})
