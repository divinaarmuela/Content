import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  META_DIRECT_FROM, addRows, breakdownAsZernio, breakdownRows, cappedAt, codeOf, countWindows, igMonthAsZernio, lastValue, metricValues, monthWindow,
  peopleNote, peopleWindow, postAnalytics, zoneMidnight,
} from '../app/lib/report-v2/meta-direct-core'
import { igNetFollows } from '../app/lib/report-v2/definitions'

/* ── the report, straight from Meta, for a client connected through our own Meta app (the owner, 4 Dec 2026) ── */

const DAY = 86400

describe('the month, in the client\'s own time', () => {
  it('a Melbourne midnight is the evening before in UTC', () => {
    expect(new Date(zoneMidnight('2026-11-01', 'Australia/Melbourne') * 1000).toISOString()).toBe('2026-10-31T13:00:00.000Z')
    expect(new Date(zoneMidnight('2026-07-01', 'Australia/Melbourne') * 1000).toISOString()).toBe('2026-06-30T14:00:00.000Z')
    expect(new Date(zoneMidnight('2026-11-01', 'UTC') * 1000).toISOString()).toBe('2026-11-01T00:00:00.000Z')
  })
  it('November is 30 days and fits Meta\'s limit in one piece; December is 31 and does not', () => {
    const nov = monthWindow('2026-11', 'Australia/Melbourne'), dec = monthWindow('2026-12', 'Australia/Melbourne')
    expect(nov.days).toBe(30); expect(dec.days).toBe(31)
    expect(countWindows(nov)).toHaveLength(1)
    expect(peopleWindow(nov)).toMatchObject({ whole: true, since: nov.since })
    const pieces = countWindows(dec)
    expect(pieces).toHaveLength(2)
    expect(pieces[0].until - pieces[0].since).toBe(30 * DAY)
    expect(pieces[1]).toEqual({ since: dec.since + 30 * DAY, until: dec.until })
    // people are never added across pieces: the last 30 days, said as such
    expect(peopleWindow(dec)).toEqual({ since: dec.until - 30 * DAY, until: dec.until, whole: false })
    expect(peopleNote('2026-12', peopleWindow(dec), 'Australia/Melbourne')).toContain('2 Dec to 31 Dec')
    expect(peopleNote('2026-11', peopleWindow(nov), 'Australia/Melbourne')).toBeNull()
  })
  it('a month still running stops at now', () => {
    const dec = monthWindow('2026-12', 'Australia/Melbourne')
    expect(cappedAt(dec, dec.since + 3 * DAY)).toEqual({ since: dec.since, until: dec.since + 3 * DAY })
  })
  it('has no first month: every month Meta will answer for is read from Meta ("why are we not doing this?")', () => {
    expect(META_DIRECT_FROM).toBe('')
    expect('2026-10' >= META_DIRECT_FROM).toBe(true)
  })
})

describe('Meta\'s answers, read', () => {
  const total = (name: string, value: number) => ({ name, period: 'day', total_value: { value } })
  it('a total_value, or the sum of daily values', () => {
    expect(metricValues({ data: [total('views', 309770), { name: 'page_media_view', values: [{ value: 10 }, { value: 5 }] }, { name: 'x' }] })).toEqual({ views: 309770, page_media_view: 15 })
    expect(metricValues(null)).toEqual({})
  })
  it('a 28-day figure is the last value given', () => {
    expect(lastValue({ data: [{ name: 'page_total_media_view_unique', values: [{ value: 70000 }, { value: 74065 }] }] }, 'page_total_media_view_unique')).toBe(74065)
    expect(lastValue({ data: [] }, 'x')).toBeNull()
  })
  it('counts are added across the pieces of a long month; people come from the one people window only', () => {
    const a = { data: [total('views', 100), total('likes', 10), total('reach', 900)] }
    const b = { data: [total('views', 7), total('likes', 1), total('reach', 80)] }
    const people = { data: [total('reach', 950), total('accounts_engaged', 60)] }
    expect(igMonthAsZernio([a, b], people)).toEqual({ metrics: { views: 107, likes: 11, reach: 950, accounts_engaged: 60 } })
  })
  it('a follow-type breakdown becomes the rows the report already reads, and the report reads follows − unfollows from it', () => {
    const answer = { data: [{ name: 'follows_and_unfollows', total_value: { breakdowns: [{ dimension_keys: ['follow_type'], results: [{ dimension_values: ['FOLLOWER'], value: 465 }, { dimension_values: ['NON_FOLLOWER'], value: 210 }] }] } }] }
    const rows = breakdownRows(answer, 'follows_and_unfollows')
    expect(rows).toEqual([{ dimension: 'FOLLOWER', value: 465 }, { dimension: 'NON_FOLLOWER', value: 210 }])
    expect(igNetFollows(breakdownAsZernio('follows_and_unfollows', rows))).toEqual({ follows: 465, unfollows: 210 })
    expect(addRows([rows, [{ dimension: 'FOLLOWER', value: 5 }]])).toEqual([{ dimension: 'FOLLOWER', value: 470 }, { dimension: 'NON_FOLLOWER', value: 210 }])
  })
  it('a post\'s insights become the fields the report reads (Meta says "saved")', () => {
    expect(postAnalytics({ data: [{ name: 'views', values: [{ value: 2684 }] }, { name: 'reach', values: [{ value: 1516 }] }, { name: 'saved', values: [{ value: 14 }] }, { name: 'total_interactions', values: [{ value: 120 }] }] }))
      .toEqual({ views: 2684, reach: 1516, saves: 14 })
  })
  it('a permalink gives its shortcode', () => {
    expect(codeOf('https://www.instagram.com/reel/DgJn5ubTymj/')).toBe('DgJn5ubTymj')
    expect(codeOf('https://www.instagram.com/luxelaserskinsolutions/p/DgOxfORiIAe/')).toBe('DgOxfORiIAe')
    expect(codeOf(null)).toBeNull()
  })
})

describe('where it is wired', () => {
  const read = readFileSync('app/lib/report-v2/read.ts', 'utf8')
  const io = readFileSync('app/lib/report-v2/meta-direct.ts', 'utf8')
  it('Meta is asked first, and an Instagram month read from Meta is not also asked of the scraper', () => {
    expect(read).toContain('const meta = await metaDirectOnto(clientId, raw, zone, posts)')
    expect(read).toContain('if (posts && raw.month >= OWN_NUMBERS_FROM && !fromMeta) {')
  })
  it('only a client connected through our Meta app, with that account ticked', () => {
    expect(io).toContain('if (raw.month < META_DIRECT_FROM) return null')
    expect(io).toContain('} catch { return null }')
    expect(io).toContain('if (!assetId) return null')
  })
  it('"Why the posts worked" scores a connected client\'s posts on Meta\'s numbers', () => {
    const b = readFileSync('app/lib/post-breakdown.ts', 'utf8')
    expect(b).toContain('const meta = await metaInstagramStats(clientId, minusDays(from, HISTORY_DAYS), to, zone)')
    expect(io).toContain('export async function metaInstagramStats(')
  })
  it('it only reads: no Graph write is made from the report', () => {
    expect(io).not.toMatch(/\bpost\(|postJson\(|\bdel\(/)
  })
  it('a Facebook Page\'s people reached is Meta\'s 28-day figure, never days added up', () => {
    expect(io).toContain("period: 'days_28'")
  })
  it('the month\'s posts are Meta\'s own list on both, and a Page\'s followers gained is Meta\'s follows − unfollows', () => {
    expect(io).toContain("await listAll(auth, `${ig}/media`")
    expect(io).toContain("await listAll(pa, `${pageId}/posts`")
    expect(io).toContain('raw.metaNet = { follows: cur.follows, unfollows: cur.unfollows }')
    expect(readFileSync('app/lib/report-v2/normalise.ts', 'utf8')).toContain("if (p !== 'instagram' && raw.metaNet) {")
  })
})

describe('each number says who gave it', () => {
  it('Meta, Zernio, our scraper, or our own daily count', async () => {
    const { providerOf, followerProvider } = await import('../app/lib/report-v2/definitions')
    expect(providerOf('Zernio account-insights', 'meta')).toBe('Meta')
    expect(providerOf('Zernio account-insights', 'zernio')).toBe('Zernio')
    expect(providerOf("the month's posts' own numbers", 'zernio', true)).toBe('Zernio + our scraper')
    expect(providerOf("the month's posts' own numbers", 'zernio', false)).toBe('Zernio')
    expect(providerOf('Zernio follower-stats', 'zernio')).toBe('Our daily count')
    expect(providerOf(null, 'meta')).toBe('')
    expect([followerProvider('m'), followerProvider('s'), followerProvider('z')]).toEqual(['Meta', 'Our scraper', 'Zernio'])
  })
})

describe('the written report\'s own figures are the page\'s figures (4 Dec 2026, Alia\'s October)', () => {
  it('a Meta-read account: the page\'s numbers, no start that contradicts the gain, and the chart adds up to the tile', async () => {
    const { overlayPlatform } = await import('../app/lib/report-v2/to-report-data')
    const fig = (value: number) => ({ state: 'value' as const, value, source: 'x' })
    const none = { state: 'not_given' as const, value: null, source: null }
    const old = { platform: 'facebook', views: 19, reach: 41, interactions: 0, daily: [{ date: '2026-10-28', views: 9, engagement: 2, followersGained: 0 }], topPosts: [], followers: { start: null, end: null, previousEnd: null, gained: null } } as never
    const v = {
      platform: 'facebook', via: 'meta', countedAs: 'month', posts: [],
      figures: { views: fig(3458), reach: fig(2182), interactions: fig(304), likes: fig(0), comments: fig(0), shares: fig(0), saves: none, profileVisits: none, linkTaps: none },
      previous: { views: fig(0), reach: fig(0), interactions: fig(0) },
      followers: { gained: fig(34), previousGained: fig(3), start: 86, end: 113, follows: 40, unfollows: 6, trackedFrom: null },
      dailyViews: [{ date: '2026-10-27', views: 100 }, { date: '2026-10-28', views: 3358 }],
    } as never
    const out = overlayPlatform(old, v) as unknown as { views: number; reach: number; interactions: number; daily: { date: string; views: number; engagement: number }[]; followers: { start: number | null; end: number | null; gained: number | null } }
    expect([out.views, out.reach, out.interactions]).toEqual([3458, 2182, 304])
    expect(out.followers).toMatchObject({ start: null, end: 113, gained: 34 })
    expect(out.daily.reduce((n, d) => n + d.views, 0)).toBe(3458)
    expect(out.daily.find(d => d.date === '2026-10-28')?.engagement).toBe(2)
  })
  it('the saved data is overlaid on every read and kept on every build', () => {
    const src = readFileSync('app/lib/client-report.ts', 'utf8')
    expect(src).toContain('if (v2Now) Object.assign(data, overlayV2(data, v2Now))')
    expect(src).toContain('...(v2 ? { data: all as never } : {}),')
  })
  it('the writer is given its rules as rules, never to be repeated in the report', () => {
    const src = readFileSync('app/lib/client-report-core.ts', 'utf8')
    expect(src).toContain('RULES TO FOLLOW SILENTLY')
    expect(src).not.toContain('Mention stories only as their own line about how the stories did')
  })
})
