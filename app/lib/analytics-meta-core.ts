/**
 * META'S NUMBERS ON THE ANALYTICS PAGES (the owner, 9 Dec 2026: "the data which can be pulled from Meta shows there").
 * Pure: the posts the pages already hold, and Meta's own figures for a client's Instagram posts by shortcode.
 *
 * A post Meta answered for takes Meta's views, reach, likes, comments, shares and saves and is marked 'meta'; every
 * other post keeps what it had and is marked 'zernio'. The mark is what the chip on a tile, a channel and a post
 * reads, so a number never carries the wrong name. Reports does the same for a month (report-v2/meta-direct).
 */
import { codeOf } from './report-v2/meta-direct-core'
import { followerProvider } from './report-v2/definitions'
import { ANALYTICS_SOURCE, emptyMetrics, type AnalyticsPost, type MetricKey, type Metrics } from './social-analytics-core'

const FROM_META: readonly MetricKey[] = ['views', 'reach', 'likes', 'comments', 'shares', 'saves']

export function withMetaStats(posts: readonly AnalyticsPost[], instagram: ReadonlyMap<string, Record<string, number>> | null): AnalyticsPost[] {
  return posts.map(p => {
    const code = instagram && p.platform === 'instagram' ? codeOf(p.url) : null
    const stats = code ? instagram!.get(code) : undefined
    if (!stats) return { ...p, source: 'zernio' as const }
    const metrics = { ...p.metrics }
    for (const k of FROM_META) if (typeof stats[k] === 'number') metrics[k] = stats[k]
    // the pages show the larger of views and "times shown": Zernio's must not outrank Meta's under a Meta tag
    if (typeof stats.views === 'number') metrics.impressions = 0
    return { ...p, metrics, source: 'meta' as const }
  })
}

/** the tag for a number added up from these posts */
export function sourceLabel(posts: readonly { source?: 'meta' | 'zernio' }[]): string {
  const meta = posts.some(p => p.source === 'meta'), other = posts.some(p => p.source !== 'meta')
  if (!posts.length || !meta) return ANALYTICS_SOURCE
  return other ? `Meta + ${ANALYTICS_SOURCE}` : 'Meta'
}

/**
 * THE FOLLOWER COUNT AND WHO COUNTED IT. A report's "Followers now" is our own newest daily count of the account
 * (read from Meta, the scraper or Zernio that day); the analytics pages now show the same count with the same name.
 * Where we hold no count yet it is the publisher's, as before.
 */
export function followersTagged(row: { followers: number | null }, latest: { count: number; day: string; source: 's' | 'z' | 'm' } | null): { followers: number | null; followersVia: string } {
  if (!latest) return { followers: row.followers, followersVia: ANALYTICS_SOURCE }
  return { followers: latest.count, followersVia: followerProvider(latest.source) }
}

/** one tag for a number added up from several sources: each named once, Meta first */
export function viaOfMany(tags: readonly (string | null | undefined)[]): string {
  const order = ['Meta', 'Our scraper', ANALYTICS_SOURCE]
  const parts = new Set(tags.flatMap(t => (t ? t.split(' + ') : [])))
  const out = [...order.filter(o => parts.has(o)), ...[...parts].filter(p => !order.includes(p))]
  return out.length ? out.join(' + ') : ANALYTICS_SOURCE
}

/** Meta's own account totals for a stretch of days (report-v2/meta-direct `metaChannelRange`); null = Meta gave none */
export type MetaRange = { views: number | null; reach: number | null; engagement: number | null }
export type ChannelNumbers = { views: number; reach: number; engagement: number; via: { views: string; reach: string; engagement: string }; tag: string }

/**
 * A CHANNEL'S THREE NUMBERS AND WHO GAVE EACH. For an account connected through our Meta app they are Meta's totals
 * for the days picked: everything seen in those days, stories and older posts included, which is what the account's
 * report shows and what Instagram's own Insights screen shows. A figure Meta did not give, and every channel that is
 * not connected, is added up from the posts published in those days, under the posts' own tag.
 */
export function channelNumbers(totals: Metrics | undefined, meta: MetaRange | undefined, postsTag: string = ANALYTICS_SOURCE): ChannelNumbers {
  const t = totals ?? emptyMetrics()
  const mine = { views: Math.max(t.views, t.impressions), reach: t.reach, engagement: t.likes + t.comments + t.shares + t.saves }
  const pick = (k: 'views' | 'reach' | 'engagement') => (meta && typeof meta[k] === 'number' ? { n: meta[k] as number, via: 'Meta' } : { n: mine[k], via: postsTag })
  const v = pick('views'), r = pick('reach'), e = pick('engagement')
  return { views: v.n, reach: r.n, engagement: e.n, via: { views: v.via, reach: r.via, engagement: e.via }, tag: viaOfMany([v.via, r.via, e.via]) }
}

/** the posts' numbers added up */
export function sumOfPosts(posts: readonly AnalyticsPost[]): Metrics {
  const t = emptyMetrics()
  for (const p of posts) for (const k of Object.keys(t) as MetricKey[]) t[k] += p.metrics[k]
  return t
}
