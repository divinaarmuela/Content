import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  followerDayRow, followerRequest, followersFrom, linkedinIsCompany, melbourneDay, mergeFollowerDays, overlayStats, postRequest, postStatsFrom,
} from '../app/lib/scrape-stats-core'

describe('which request reads an account\'s follower count (the owner, 4 Dec 2026)', () => {
  it('Instagram, TikTok and YouTube by handle; Facebook and a LinkedIn person by their link', () => {
    expect(followerRequest({ platform: 'instagram', username: '@luxelaserskinsolutions' })).toEqual({ request: { path: '/v1/instagram/profile', query: { handle: 'luxelaserskinsolutions' } } })
    expect(followerRequest({ platform: 'tiktok', username: 'alia_fragrance' })).toEqual({ request: { path: '/v1/tiktok/profile', query: { handle: 'alia_fragrance' } } })
    expect(followerRequest({ platform: 'youtube', username: 'jesscarter815' })).toEqual({ request: { path: '/v1/youtube/channel', query: { handle: 'jesscarter815' } } })
    expect(followerRequest({ platform: 'facebook', username: 'Capila Finance', profileUrl: 'https://facebook.com/capila.finance' })).toEqual({ request: { path: '/v1/facebook/profile', query: { url: 'https://facebook.com/capila.finance' } } })
    expect(followerRequest({ platform: 'linkedin', username: 'Justin Engelke', profileUrl: 'https://www.linkedin.com/in/justin-engelke-b33563b1/', accountType: 'personal' }))
      .toEqual({ request: { path: '/v1/linkedin/profile', query: { url: 'https://www.linkedin.com/in/justin-engelke-b33563b1/' } } })
  })
  it('a LinkedIn company page has no public count, and says so; a display name is never sent as a handle', () => {
    expect(linkedinIsCompany({ platform: 'linkedin', accountType: 'organization' })).toBe(true)
    expect(linkedinIsCompany({ platform: 'linkedin', profileUrl: 'https://www.linkedin.com/company/pattons/' })).toBe(true)
    const r = followerRequest({ platform: 'linkedin', profileUrl: 'https://www.linkedin.com/company/pattons/' })
    expect(r.request).toBeNull()
    expect(followerRequest({ platform: 'facebook', username: 'Anthony Chimirri' }).request).toBeNull()
    expect(followerRequest({ platform: 'instagram', username: 'Anthony Chimirri' }).request).toBeNull()
  })
  it('reads the count from each platform\'s documented answer, and nothing from any other shape', () => {
    expect(followersFrom('instagram', { data: { user: { edge_followed_by: { count: 8047 } } } })).toBe(8047)
    expect(followersFrom('tiktok', { stats: { followerCount: 4100000 } })).toBe(4100000)
    expect(followersFrom('facebook', { followerCount: 3200, likeCount: 3224 })).toBe(3200)
    expect(followersFrom('linkedin', { followers: 64803 })).toBe(64803)
    expect(followersFrom('youtube', { subscriberCount: 2750000 })).toBe(2750000)
    expect(followersFrom('instagram', { error: 'nope' })).toBeNull()
    expect(followersFrom('linkedin', { followers: '' })).toBeNull()
    expect(followersFrom('facebook', null)).toBeNull()
  })
})

describe('a post\'s numbers, read live', () => {
  it('asks by the post\'s own link; a story or a missing link is not asked', () => {
    expect(postRequest('instagram', 'https://www.instagram.com/reel/DQsAbC/')).toEqual({ path: '/v1/instagram/post', query: { url: 'https://www.instagram.com/reel/DQsAbC/' } })
    expect(postRequest('tiktok', 'https://www.tiktok.com/@x/video/746')).toEqual({ path: '/v2/tiktok/video', query: { url: 'https://www.tiktok.com/@x/video/746' } })
    expect(postRequest('facebook', 'https://www.facebook.com/reel/1535656380759655')?.path).toBe('/v1/facebook/post')
    expect(postRequest('linkedin', 'https://www.linkedin.com/feed/update/urn:li:share:1')?.path).toBe('/v1/linkedin/post')
    expect(postRequest('instagram', 'https://www.instagram.com/stories/x/123/')).toBeNull()
    expect(postRequest('instagram', null)).toBeNull()
  })
  it('reads only what each platform\'s answer really carries', () => {
    expect(postStatsFrom('instagram', { data: { xdt_shortcode_media: { video_view_count: 1639, video_play_count: 2681, edge_media_preview_like: { count: 55 }, edge_media_to_parent_comment: { count: 17 } } } }))
      .toEqual({ views: 2681, likes: 55, comments: 17 })
    expect(postStatsFrom('tiktok', { aweme_detail: { statistics: { play_count: 355687, digg_count: 44855, comment_count: 270, share_count: 3100 } } }))
      .toEqual({ views: 355687, likes: 44855, comments: 270, shares: 3100 })
    expect(postStatsFrom('facebook', { view_count: null, like_count: 2095, comment_count: 48, share_count: 133 })).toEqual({ likes: 2095, comments: 48, shares: 133 })
    expect(postStatsFrom('linkedin', { likeCount: 210, commentCount: 17 })).toEqual({ likes: 210, comments: 17 })
    // an Instagram picture has no play count: nothing is made up for it
    expect(postStatsFrom('instagram', { data: { xdt_shortcode_media: { video_play_count: null, edge_media_preview_like: { count: 9 } } } })).toEqual({ likes: 9 })
    expect(postStatsFrom('instagram', { message: 'not found' })).toEqual({})
  })
  it('the team\'s own case: the report said 2,677, the app said 2,681 — the live count wins', () => {
    const zernio = { views: 2677, reach: 1516, likes: 55, saves: 14 }
    const after = overlayStats(zernio, { views: 2681, likes: 55 }, '2026-12-04T00:20:00.000Z')
    expect(after).toMatchObject({ views: 2681, reach: 1516, likes: 55, saves: 14, liveReadAt: '2026-12-04T00:20:00.000Z' })
  })
  it('views only go up: a live count below the copy we hold is a wrong read and is not taken', () => {
    const zernio = { views: 5000, likes: 10 }
    expect(overlayStats(zernio, { views: 4200 }, 'now')).toBe(zernio)
    // likes can honestly fall
    expect(overlayStats(zernio, { views: 4200, likes: 9 }, 'now')).toMatchObject({ views: 5000, likes: 9 })
  })
  it('nothing read, nothing changed: the same object comes back', () => {
    const zernio = { views: 10, likes: 1 }
    expect(overlayStats(zernio, {}, 'now')).toBe(zernio)
    expect(overlayStats(zernio, { views: 10, likes: 1 }, 'now')).toBe(zernio)
  })
})

describe('the follower count, kept day by day', () => {
  it('a count is filed under the Melbourne day it was read on, one row per account per day', () => {
    // 7 am Melbourne on 4 Dec is still 3 Dec in UTC
    const at = new Date('2026-12-03T20:00:00.000Z')
    expect(melbourneDay(at)).toBe('2026-12-04')
    expect(followerDayRow({ id: 'acc1', provider_account_id: 'z1', client_id: 'c1', platform: 'instagram' }, 8047, 'scrapecreators', at))
      .toMatchObject({ id: 'acc1__2026-12-04', day: '2026-12-04', followers: 8047, source: 'scrapecreators' })
  })
  it('our days are laid over Zernio\'s for the report, ours winning a shared day, oldest first', () => {
    const zernio = [{ date: '2026-12-01', followers: 8040 }, { date: '2026-12-02T00:00:00Z', followers: 8039 }, { date: '2026-12-03', followers: 8047 }]
    expect(mergeFollowerDays(zernio, [{ day: '2026-12-03', followers: 8049 }, { day: '2026-12-04', followers: 8055 }])).toEqual([
      { date: '2026-12-01', followers: 8040 }, { date: '2026-12-02', followers: 8039 }, { date: '2026-12-03', followers: 8049 }, { date: '2026-12-04', followers: 8055 },
    ])
    expect(mergeFollowerDays(undefined, [{ day: '2026-12-04', followers: 1 }])).toEqual([{ date: '2026-12-04', followers: 1 }])
  })
})

describe('Build report writes from the same numbers the page shows', () => {
  it('a saved post takes the page\'s live views, likes and comments; reach and saves stay as saved', async () => {
    const { freshPost } = await import('../app/lib/report-v2/to-report-data')
    const fig = (value: number) => ({ state: 'value' as const, value })
    const none = { state: 'not_given' as const }
    const page = new Map([['p1', { id: 'p1', stats: { views: fig(2681), reach: fig(1516), likes: fig(56), comments: fig(3), shares: none, saves: fig(14) } } as never]])
    const saved = { id: 'p1', views: 2677, reach: 1516, likes: 55, comments: 3, shares: 2, saves: 14 }
    expect(freshPost(saved, page)).toEqual({ id: 'p1', views: 2681, reach: 1516, likes: 56, comments: 3, shares: 2, saves: 14 })
    const other = { id: 'gone', views: 9 }
    expect(freshPost(other, page)).toBe(other)
  })
})

describe('the follower count itself is on the report, from the account scrape (the owner, 4 Dec 2026)', () => {
  it('the report reads the newest count we hold for the account and the page draws it as "Followers now"', () => {
    expect(readFileSync('app/lib/scrape-stats.ts', 'utf8')).toContain('export async function latestFollowers(')
    expect(readFileSync('app/lib/report-v2/read.ts', 'utf8')).toContain('if (posts) latest = await latestFollowers(raw.account.rowId)')
    const page = readFileSync('app/dashboard/reports/v2/PlatformSection.tsx', 'utf8')
    expect(page).toContain('<FigureCard label="Followers now" platformName={name}')
    expect(page).toContain('public page for the account, read once a day')
  })
})

describe('where it is wired', () => {
  it('the daily accounts job records the day\'s followers as its own step (no new function to re-sync)', () => {
    const fn = readFileSync('app/inngest/functions.ts', 'utf8')
    expect(fn).toContain("step.run('record-followers'")
    expect(fn).toContain('recordFollowersToday(new Date())')
  })
  it('the live report reads our numbers over Zernio\'s; a test that hands in recorded answers does not', () => {
    const read = readFileSync('app/lib/report-v2/read.ts', 'utf8')
    expect(read).toContain('opts.z ? undefined : ourNumbers')
    expect(read).toContain('withOurFollowerDays(')
    expect(read).toContain('liveNumbersOnto(raw.account.platform, raw.posts')
    // November 2026 onwards; October and earlier stay Zernio's ("starting November is ScrapeCreators, October is Zernio")
    expect(read).toContain("export const OWN_NUMBERS_FROM = '2026-11'")
    expect(read).toContain('if (posts && raw.month >= OWN_NUMBERS_FROM && !fromMeta) {')
  })
  it('the check route is a super admin\'s', () => {
    const r = readFileSync('app/api/reports/scrape-check/route.ts', 'utf8')
    expect(r.match(/requireRole\('super_admin'\)/g)?.length).toBe(2)
  })
})

describe('a figure says whose number it is, not the address it was read from (the owner, 4 Dec 2026: "why say Zernio")', () => {
  it('the platform is named, and the connection is not', async () => {
    const { sourceWords, DEFINITIONS } = await import('../app/lib/report-v2/definitions')
    for (const [platform, name] of [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn']] as const) {
      for (const def of Object.values(DEFINITIONS[platform])) {
        const words = sourceWords(def!.source, name)
        expect(words, def!.source).not.toMatch(/zernio|analytics|granularity/i)
        expect(words.length).toBeGreaterThan(8)
      }
    }
    expect(sourceWords(DEFINITIONS.instagram.views!.source, 'Instagram')).toBe('Instagram’s own insights for the account, the calendar month')
    expect(sourceWords("the month's posts' own numbers (Zernio /analytics)", 'TikTok')).toBe('added up from this month’s posts')
    expect(sourceWords(null, 'Instagram')).toBe('')
  })
  it('the card shows those words and keeps the technical line on hover', () => {
    const card = readFileSync('app/dashboard/reports/v2/FigureCard.tsx', 'utf8')
    expect(card).toContain('title={figure.source} data-source>')
    expect(card).toContain('From {sourceWords(figure.source, platformName)}')
    expect(card).toContain('data-via>{via}</span>')
  })
})

describe('Instagram followers gained is our own count from November 2026 (the owner, 4 Dec 2026)', () => {
  it('the rule and where it is applied', async () => {
    const { OWN_FOLLOWERS_FROM } = await import('../app/lib/report-v2/definitions')
    expect(OWN_FOLLOWERS_FROM).toBe('2026-11')
    const n = readFileSync('app/lib/report-v2/normalise.ts', 'utf8')
    // a month read from Meta itself keeps Instagram's own follows − unfollows ("Meta for Luxe is accurate already")
    expect(n).toContain('const ownCount = (month: string, daily: Figure) => !raw.fromMeta && month >= OWN_FOLLOWERS_FROM && hasValue(daily)')
    // and the daily follower count asks Meta first for a client connected through our own app
    const stats = readFileSync('app/lib/scrape-stats.ts', 'utf8')
    expect(stats).toContain("if (fromMeta != null) return { ...base, followers: fromMeta, source: 'meta', note: null }")
    expect(n).toContain('if (!ownCount(raw.month, dailyGained)) { gained = val(net.follows - net.unfollows')
    // the month it is compared with follows the same rule: October stays Instagram's own count
    expect(n).toContain('if (pnet && !ownCount(prevRange.from.slice(0, 7), prevDaily))')
  })
})

/* 9 Dec 2026: Anthony Chimirri has two Facebook Pages connected; from the day his Meta connection was made, the
   second one ("Ace and Chica", 1 follower) was recorded with the picked Page's 139. */
import { metaAssetFor } from '@/app/lib/scrape-stats-core'
describe('Meta\'s follower count goes onto the account it belongs to', () => {
  const picked = [
    { kind: 'page', asset_id: 'P1', name: 'Anthony Chimirri' },
    { kind: 'instagram', asset_id: 'I1', name: 'anthkodefinance' },
  ]
  it('the client\'s only account of a platform takes the picked one, whatever it is called', () => {
    expect(metaAssetFor({ platform: 'facebook', username: 'Anthony C' }, picked, 1)).toBe('P1')
    expect(metaAssetFor({ platform: 'instagram', username: 'anthkodefinance' }, picked, 1)).toBe('I1')
  })
  it('with two Pages, only the one whose name is the picked Page\'s', () => {
    expect(metaAssetFor({ platform: 'facebook', username: 'Anthony Chimirri' }, picked, 2)).toBe('P1')
    expect(metaAssetFor({ platform: 'facebook', username: 'Ace and Chica' }, picked, 2)).toBeNull()
    expect(metaAssetFor({ platform: 'facebook', username: ' anthony  chimirri ' }, picked, 2)).toBe('P1')
  })
  it('nothing picked, or another platform: none', () => {
    expect(metaAssetFor({ platform: 'facebook', username: 'x' }, [], 1)).toBeNull()
    expect(metaAssetFor({ platform: 'tiktok', username: 'x' }, picked, 1)).toBeNull()
  })
})
