import 'server-only'
import { authFor, mdGraph } from '../md-app'
import {
  IG_MONTH_METRICS, IG_POST_METRICS, META_DIRECT_FROM, addRows, breakdownAsZernio, breakdownRows, cappedAt, codeOf, countWindows, igMonthAsZernio,
  lastValue, metricValues, monthWindow, peopleNote, peopleWindow, postAnalytics, zoneMidnight,
} from './meta-direct-core'
import type { RawAccountMonth, ZernioAnswer } from './types'
import { metaAssetFor } from '../scrape-stats-core'
import { previousMonth } from '../client-report-core'

/**
 * THE REPORT, STRAIGHT FROM META — the half that asks (meta-direct-core.ts has the why and the rules).
 *
 * `metaDirectOnto(clientId, raw, zone, posts)` is called for a client's Instagram or Facebook month before it is
 * worked out. When the client is connected through our own Meta app and has that account ticked, Meta's own figures
 * are put in the place of Zernio's on `raw`; it returns what to say on the report, or null when nothing was replaced
 * (not connected, the account not ticked, an older month, Meta refusing). READ ONLY, and it never throws: a report
 * that cannot reach Meta is the report it was before.
 */
const { get, pageAuth } = mdGraph
type Auth = Parameters<typeof get>[0]

const ok = (data: unknown): ZernioAnswer => ({ ok: true, data: data as never })

async function pooled<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) await work(items[next++]) }))
}

export type MetaDirect = { used: boolean; notes: string[]; detail?: Record<string, unknown> }

export async function metaDirectOnto(clientId: string, raw: RawAccountMonth, zone: string, posts: boolean, now = new Date()): Promise<MetaDirect | null> {
  const platform = raw.account.platform
  if (platform !== 'instagram' && platform !== 'facebook') return null
  if (raw.month < META_DIRECT_FROM) return null
  let auth: Auth, assetId: string | null
  try {
    const a = await authFor(clientId)
    auth = a.auth
    assetId = a.picked.find(r => r.kind === (platform === 'instagram' ? 'instagram' : 'page'))?.asset_id ?? null
  } catch { return null }   // not connected through our Meta app: the report is Zernio's, as before
  if (!assetId) return null
  try {
    return platform === 'instagram' ? await instagramOnto(auth, assetId, raw, zone, posts, now) : await facebookOnto(auth, assetId, raw, zone, posts, now)
  } catch (e) {
    console.error('[report] Meta could not be read for', platform, e instanceof Error ? e.message : e)
    return { used: false, notes: [`Meta could not be read for this account just now (${e instanceof Error ? e.message.slice(0, 140) : 'no answer'}), so these are Zernio’s figures`] }
  }
}

async function instagramOnto(auth: Auth, ig: string, raw: RawAccountMonth, zone: string, posts: boolean, now: Date): Promise<MetaDirect> {
  const notes: string[] = []
  const insights = (win: { since: number; until: number }, metric: string, breakdown?: string) =>
    get(auth, `${ig}/insights`, { metric, period: 'day', metric_type: 'total_value', since: win.since, until: win.until, ...(breakdown ? { breakdown } : {}) })
  /** one month from Meta: counts over every window, people over the one window, and the two follow-type breakdowns */
  const readMonth = async (m: string) => {
    const w = cappedAt(monthWindow(m, zone), Math.floor(now.getTime() / 1000))
    const counts = countWindows(w), people = peopleWindow(w)
    const pieces = await Promise.all(counts.map(c => insights(c, IG_MONTH_METRICS.join(','))))
    const peopleAnswer = people.whole && counts.length === 1 ? pieces[0] : await insights(people, 'reach,accounts_engaged')
    const month = igMonthAsZernio(pieces, peopleAnswer)
    if (!Object.keys(month.metrics).length) throw new Error('Meta answered with no figures')
    // views by follower / non-follower, and follows − unfollows: counts, so every window is added
    const split = addRows(await Promise.all(counts.map(async c => breakdownRows(await insights(c, 'views', 'follow_type').catch(() => null), 'views'))))
    const net = addRows(await Promise.all(counts.map(async c => breakdownRows(await insights(c, 'follows_and_unfollows', 'follow_type').catch(() => null), 'follows_and_unfollows'))))
    return { w, counts, people, month, split, net }
  }
  const { w, counts, people, month, split, net } = await readMonth(raw.month)
  if (raw.ig) raw.ig.insights = ok(month)
  raw.fromMeta = true
  const said = peopleNote(raw.month, people, zone); if (said) notes.push(said)
  if (raw.ig && split.length) raw.ig.split = ok(breakdownAsZernio('views', split))
  if (raw.ig && net.length) raw.ig.net = ok(breakdownAsZernio('follows_and_unfollows', net))
  // EACH DAY'S VIEWS, FROM META (the owner, 4 Dec 2026: 'fix daily chart'). Alia's October chart added up to 7,630 beside a
  // tile saying 10,057: the tile was Meta's month, the chart Zernio's days. Meta gives Instagram views only as a total
  // for a window (its reference lists no time series for views), so each day is asked as its own one-day window. Kept
  // only when the days add up to the month, within 2%: a chart that disagrees with its tile is what this replaces.
  if (posts) {
    const monthViews = month.metrics.views
    const dayCount = Math.round((w.until - w.since) / 86400)
    const days = Array.from({ length: dayCount }, (_, i) => ({ date: `${raw.month}-${String(i + 1).padStart(2, '0')}`, views: null as number | null }))
    await pooled(days, 6, async d => {
      const since = zoneMidnight(d.date, zone), until = Math.min(since + 86400, w.until)
      if (until <= since) return
      d.views = metricValues(await insights({ since, until }, 'views').catch(() => null)).views ?? null
    })
    const got = days.filter(d => d.views != null), sum = got.reduce((n, d) => n + (d.views ?? 0), 0)
    if (typeof monthViews === 'number' && monthViews > 0 && got.length === days.length && Math.abs(sum - monthViews) <= monthViews * 0.02) raw.metaDailyViews = days.map(d => ({ date: d.date, views: d.views ?? 0 }))
    else console.warn('[report] Meta daily views not used for', raw.month, { days: days.length, answered: got.length, sum, monthViews })
  }
  // "last month" on the card is read the same way once last month is itself a Meta month (never October 2026 or before)
  const before = previousMonth(raw.month as never)
  if (raw.ig && before >= META_DIRECT_FROM) {
    const prev = await readMonth(before).catch(() => null)
    if (prev) { raw.metaPrevRead = true; raw.ig.prevInsights = ok(prev.month); if (prev.net.length) raw.ig.prevNet = ok(breakdownAsZernio('follows_and_unfollows', prev.net)) }
  }

  // THE MONTH'S POSTS ARE META'S LIST (the owner, 4 Dec 2026: "why are we not doing this?"): which posts exist in the
  // month, their words, pictures and numbers all come from Meta. Zernio's copy of the same post is kept under it only
  // for what Meta cannot say (was it posted through this app). Stories are not in Meta's list after a day, so the
  // stories Zernio recorded stay.
  let listed = 0, fromApp = 0
  if (posts) {
    const zernio = zernioPosts(raw)
    const mine = new Map<string, Record<string, unknown>>()
    for (const p of zernio) { const code = codeOf(linkOf(p, 'instagram')); if (code) mine.set(code, p) }
    const fields = 'id,caption,permalink,timestamp,media_type,media_product_type,media_url,thumbnail_url'
    const media = (await listAll(auth, `${ig}/media`, { fields, since: w.since, until: w.until, limit: 100 })).filter(m => String(m.media_product_type ?? '').toUpperCase() !== 'STORY')
    listed = media.length
    const at = now.toISOString()
    const built: Record<string, unknown>[] = new Array(media.length)
    await pooled(media.map((m, i) => ({ m, i })), 6, async ({ m, i }) => {
      const stats = postAnalytics(await get(auth, `${m.id}/insights`, { metric: IG_POST_METRICS.join(',') }).catch(() => null))
      const known = mine.get(codeOf(String(m.permalink ?? '')) ?? '')
      if (known) fromApp++
      built[i] = {
        ...(known ?? {}),
        _id: known ? String(known._id ?? known.id ?? `meta_${m.id}`) : `meta_${m.id}`,
        content: typeof m.caption === 'string' ? m.caption : String(known?.content ?? ''),
        platformPostUrl: m.permalink ?? null, publishedAt: m.timestamp ?? null,
        mediaType: m.media_type ?? null, mediaProductType: m.media_product_type ?? null,
        thumbnailUrl: m.thumbnail_url ?? (String(m.media_type ?? '') === 'VIDEO' ? (known?.thumbnailUrl ?? null) : m.media_url ?? known?.thumbnailUrl ?? null),
        analytics: { ...stats, liveReadAt: at, readFrom: 'meta' },
      }
    })
    const stories = zernio.filter(p => String(p.mediaProductType ?? '').toUpperCase() === 'STORY')
    raw.posts = [ok({ posts: [...built.filter(Boolean), ...stories] })]
  }
  notes.unshift(`Read straight from Meta through this client’s own connection: the month’s Instagram figures${posts ? `, and its ${listed} ${listed === 1 ? 'post' : 'posts'}` : ''}`)
  return { used: true, notes, detail: { windows: counts.length, people_whole_month: people.whole, month: month.metrics, split, net, media_listed: listed, also_in_zernio: fromApp } }
}

/**
 * EVERY INSTAGRAM POST'S NUMBERS BETWEEN TWO DAYS, FROM META, by shortcode (the owner, 4 Dec 2026, on "Why the posts
 * worked": "for this, is it using Meta's posts, right?"). That section scores a month's posts against the ninety days
 * before it, so the same Meta read is offered for any stretch of days. Null when the client is not connected through
 * our Meta app or Meta does not answer: the caller keeps the numbers it had. Read only.
 */
export async function metaInstagramStats(clientId: string, fromDay: string, toDay: string, zone: string): Promise<Map<string, Record<string, number>> | null> {
  try {
    const { auth, picked } = await authFor(clientId)
    const ig = picked.find(r => r.kind === 'instagram')?.asset_id
    if (!ig) return null
    const since = zoneMidnight(fromDay, zone), until = zoneMidnight(toDay, zone) + 86400
    const media = (await listAll(auth, `${ig}/media`, { fields: 'id,permalink,media_product_type', since, until, limit: 100 })).filter(m => String(m.media_product_type ?? '').toUpperCase() !== 'STORY')
    const out = new Map<string, Record<string, number>>()
    await pooled(media, 6, async m => {
      const code = codeOf(String(m.permalink ?? '')); if (!code) return
      const stats = postAnalytics(await get(auth, `${m.id}/insights`, { metric: IG_POST_METRICS.join(',') }).catch(() => null))
      if (Object.keys(stats).length) out.set(code, stats)
    })
    return out
  } catch { return null }
}

/**
 * ONE CONNECTED ACCOUNT'S OWN TOTALS FOR ANY STRETCH OF DAYS, FROM META (the owner, 9 Dec 2026, on the analytics page:
 * "his fb is connected too right"). The same reads a month's report makes, for the days picked: an Instagram
 * account's views, people reached and likes + comments + shares + saves; a Page's views, post engagements and people
 * reached. People are never added across windows: Instagram's reach is given only when the days fit one 30-day
 * window, a Page's only for exactly seven days (Meta's weekly figure) or about a month (its 28-day figure), and null
 * otherwise, which the page then shows from the posts and says so. Only the row that IS the ticked account
 * (metaAssetFor). Null when not connected or Meta does not answer. READ ONLY.
 */
export async function metaChannelRange(clientId: string, row: { platform: string; username?: string | null; name?: string | null }, sameKind: number, fromDay: string, toDay: string, zone: string, now = new Date()): Promise<{ views: number | null; reach: number | null; engagement: number | null } | null> {
  if (row.platform !== 'instagram' && row.platform !== 'facebook') return null
  try {
    const { auth, picked } = await authFor(clientId)
    const id = metaAssetFor(row, picked, sameKind)
    if (!id) return null
    const w = cappedAt({ since: zoneMidnight(fromDay, zone), until: zoneMidnight(toDay, zone) + 86400 }, Math.floor(now.getTime() / 1000))
    if (w.until <= w.since) return null
    if (row.platform === 'instagram') {
      const insights = (win: { since: number; until: number }, metric: string) => get(auth, `${id}/insights`, { metric, period: 'day', metric_type: 'total_value', since: win.since, until: win.until })
      const counts = countWindows(w), people = peopleWindow(w)
      const pieces = await Promise.all(counts.map(c => insights(c, IG_MONTH_METRICS.join(','))))
      const m = igMonthAsZernio(pieces, people.whole && counts.length === 1 ? pieces[0] : null).metrics
      if (!Object.keys(m).length) return null
      const parts = ['likes', 'comments', 'shares', 'saves'].filter(k => typeof m[k] === 'number')
      return { views: m.views ?? null, reach: people.whole ? m.reach ?? null : null, engagement: parts.length ? parts.reduce((n, k) => n + m[k], 0) : null }
    }
    const pa = await pageAuth(auth, id)
    const cur = await pageMonth(pa, id, w)
    const days = Math.round((w.until - w.since) / 86400)
    const reach = days === 7
      ? lastValue(await get(pa, `${id}/insights`, { metric: 'page_total_media_view_unique', period: 'week', since: w.until - 3 * 86400, until: w.until }).catch(() => null), 'page_total_media_view_unique')
      : days >= 28 && days <= 31 ? cur.reach28 : null
    if (cur.views == null && reach == null && cur.engagements == null) return null
    return { views: cur.views, reach, engagement: cur.engagements }
  } catch { return null }
}

/**
 * WHAT META ANSWERS FOR A CLIENT'S PAGE, AS IT ANSWERS (4 Dec 2026). A Page read 0 followers and 2 views on the report,
 * and whether that is the Page's real month or a figure our code is not reading cannot be told from the report. This
 * asks the same things the report asks, one at a time, and returns each answer or Meta's error. READ ONLY.
 */
export async function metaPageFacts(clientId: string, month: string, zone: string): Promise<Record<string, unknown>> {
  const { auth, picked } = await authFor(clientId)
  const pageId = picked.find(r => r.kind === 'page')?.asset_id
  if (!pageId) return { error: 'no Page ticked' }
  const pa = await pageAuth(auth, pageId)
  const w = monthWindow(month, zone)
  const tryGet = async (path: string, q: Record<string, string | number>) => get(pa, path, q).then(j => j as unknown).catch(e => ({ error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }))
  const out: Record<string, unknown> = {}
  out.page = await tryGet(pageId, { fields: 'name,followers_count,fan_count' })
  for (const [metric, period] of [['page_media_view', 'day'], ['page_total_media_view_unique', 'days_28'], ['page_daily_follows_unique', 'day'], ['page_daily_unfollows_unique', 'day'], ['page_follows', 'day'], ['page_post_engagements', 'day'], ['page_impressions_unique', 'days_28'], ['page_views_total', 'day']] as const) {
    const j = await tryGet(`${pageId}/insights`, { metric, period, since: period === 'days_28' ? w.until - 3 * 86400 : w.since, until: w.until })
    const row = (j as { data?: { values?: { value?: unknown }[] }[] })?.data?.[0]
    const vals = Array.isArray(row?.values) ? row!.values.map(v => (typeof v?.value === 'number' ? v.value : null)) : null
    out[`${metric} (${period})`] = (j as { error?: string }).error ? { error: (j as { error: string }).error } : vals ? { days: vals.length, sum: vals.reduce<number>((n, x) => n + (x ?? 0), 0), last: vals[vals.length - 1] } : 'no rows'
  }
  const posts = await tryGet(`${pageId}/posts`, { fields: 'id,created_time,attachments{media_type},shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)', since: w.since, until: w.until, limit: 100 })
  const list = Array.isArray((posts as { data?: unknown[] })?.data) ? (posts as { data: Dict[] }).data : null
  out.posts = list ? { count: list.length, reactions: list.reduce((n, p) => n + (total(p.reactions) ?? 0), 0), comments: list.reduce((n, p) => n + (total(p.comments) ?? 0), 0), withNoReactionSummary: list.filter(p => total(p.reactions) == null).length } : posts
  const firstId = list?.[0]?.id
  if (firstId) for (const metric of ['post_media_view', 'post_total_media_view_unique', 'post_impressions_unique', 'post_reactions_by_type_total', 'post_clicks']) {
    const j = await tryGet(`${firstId}/insights`, { metric })
    out[`first post: ${metric}`] = (j as { error?: string }).error ? { error: (j as { error: string }).error } : ((j as { data?: { values?: { value?: unknown }[] }[] })?.data?.[0]?.values?.[0]?.value ?? 'no rows')
  }
  const vids = await tryGet(`${pageId}/video_reels`, { fields: 'id,created_time,likes.summary(total_count).limit(0),comments.summary(total_count).limit(0)', since: w.since, until: w.until, limit: 100 })
  const vl = Array.isArray((vids as { data?: unknown[] })?.data) ? (vids as { data: Dict[] }).data : null
  out.reels = vl ? { count: vl.length, likes: vl.reduce((n, p) => n + (total(p.likes) ?? 0), 0), comments: vl.reduce((n, p) => n + (total(p.comments) ?? 0), 0) } : vids
  return out
}

/* ── shared ── */

type Dict = Record<string, unknown>
const zernioPosts = (raw: RawAccountMonth): Dict[] => raw.posts.flatMap(a => (a.ok && Array.isArray((a.data as { posts?: unknown }).posts) ? (a.data as { posts: Dict[] }).posts : []))
const linkOf = (p: Dict, platform: string): string =>
  String(p.platformPostUrl ?? (Array.isArray(p.platforms) ? (p.platforms as { platform?: string; platformPostUrl?: string }[]).find(x => x?.platform === platform)?.platformPostUrl : '') ?? '')

/** every row of a Graph list, following its cursor, a few pages at most */
async function listAll(auth: Auth, path: string, params: Record<string, string | number>): Promise<Dict[]> {
  const out: Dict[] = []
  let after: string | undefined
  for (let i = 0; i < 6; i++) {
    const page: { data?: unknown; paging?: { cursors?: { after?: string }; next?: string } } = await get(auth, path, { ...params, ...(after ? { after } : {}) })
    for (const m of Array.isArray(page?.data) ? page.data as Dict[] : []) out.push(m)
    after = page?.paging?.next ? page.paging.cursors?.after : undefined
    if (!after) break
  }
  return out
}

/* ── Facebook ── */

const total = (v: unknown): number | null => { const n = (v as { summary?: { total_count?: unknown } } | null)?.summary?.total_count; return typeof n === 'number' ? n : null }

/** one Page month from Meta: views (days added), people reached (Meta's 28-day figure ending on the last day), new follows and unfollows */
async function pageMonth(pa: Auth, pageId: string, w: { since: number; until: number }) {
  const days = await get(pa, `${pageId}/insights`, { metric: 'page_media_view', period: 'day', since: w.since, until: w.until })
  const views = metricValues(days).page_media_view ?? null
  // each day's own figure, in the order Meta gives them (one per day of the window)
  const dayRow = (days as { data?: { name?: string; values?: { value?: unknown }[] }[] } | null)?.data?.find(r => r.name === 'page_media_view')
  const perDay = Array.isArray(dayRow?.values) ? dayRow!.values.map(v => (typeof v?.value === 'number' ? v.value : 0)) : []
  const reach28 = lastValue(await get(pa, `${pageId}/insights`, { metric: 'page_total_media_view_unique', period: 'days_28', since: w.until - 3 * 86400, until: w.until }).catch(() => null), 'page_total_media_view_unique')
  const follows = metricValues(await get(pa, `${pageId}/insights`, { metric: 'page_daily_follows_unique', period: 'day', since: w.since, until: w.until }).catch(() => null)).page_daily_follows_unique ?? null
  const unfollows = metricValues(await get(pa, `${pageId}/insights`, { metric: 'page_daily_unfollows_unique', period: 'day', since: w.since, until: w.until }).catch(() => null)).page_daily_unfollows_unique ?? null
  // META'S OWN ENGAGEMENT FOR THE PAGE (the owner, 4 Dec 2026: "just give me the right numbers"): Luxe's Page read 2
  // interactions, the likes, comments and shares on the month's own posts, while Meta's Page insights said 3,642
  // post engagements for the month. Meta's figure counts every reaction, comment, share and click on anything of the
  // Page's during the month, older posts and ads included, and it is the number Meta's own dashboard shows.
  const engagements = metricValues(await get(pa, `${pageId}/insights`, { metric: 'page_post_engagements', period: 'day', since: w.since, until: w.until }).catch(() => null)).page_post_engagements ?? null
  return { views, reach28, follows, unfollows, engagements, perDay }
}

/** a Page's posts in a window, each with its reactions, comments and shares (and, when asked, its views and reach) */
async function pagePosts(pa: Auth, pageId: string, w: { since: number; until: number }, withInsights: boolean, at: string): Promise<Dict[]> {
  const fields = 'id,message,created_time,permalink_url,full_picture,attachments{media_type,type},shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)'
  const list = await listAll(pa, `${pageId}/posts`, { fields, since: w.since, until: w.until, limit: 100 })
  const out: Dict[] = new Array(list.length)
  await pooled(list.map((m, i) => ({ m, i })), 6, async ({ m, i }) => {
    const ins = withInsights ? metricValues(await get(pa, `${m.id}/insights`, { metric: 'post_media_view,post_total_media_view_unique' }).catch(() => null)) : {}
    const kind = String(((m.attachments as { data?: { media_type?: string; type?: string }[] } | undefined)?.data?.[0]?.media_type) ?? '')
    const likes = total(m.reactions), comments = total(m.comments), shares = typeof (m.shares as { count?: unknown } | undefined)?.count === 'number' ? (m.shares as { count: number }).count : 0
    out[i] = {
      _id: `meta_${m.id}`, platformPostId: m.id, content: typeof m.message === 'string' ? m.message : '',
      platformPostUrl: m.permalink_url ?? null, publishedAt: m.created_time ?? null, mediaType: kind || null, thumbnailUrl: m.full_picture ?? null,
      analytics: {
        ...(ins.post_media_view != null ? { views: ins.post_media_view } : {}), ...(ins.post_total_media_view_unique != null ? { reach: ins.post_total_media_view_unique } : {}),
        ...(likes != null ? { likes } : {}), ...(comments != null ? { comments } : {}), shares, liveReadAt: at, readFrom: 'meta',
      },
    }
  })
  return out.filter(Boolean)
}

const sumOf = (posts: Dict[], k: string) => posts.reduce((n, p) => n + (typeof (p.analytics as Dict)?.[k] === 'number' ? (p.analytics as Record<string, number>)[k] : 0), 0)

async function facebookOnto(auth: Auth, pageId: string, raw: RawAccountMonth, zone: string, posts: boolean, now: Date): Promise<MetaDirect> {
  const pa = await pageAuth(auth, pageId)
  const nowS = Math.floor(now.getTime() / 1000), at = now.toISOString()
  const w = cappedAt(monthWindow(raw.month, zone), nowS)
  const cur = await pageMonth(pa, pageId, w)
  if (cur.views == null && cur.reach28 == null) throw new Error('Meta answered with no figures')
  // the month's posts, from Meta: the list, each post's views and reach, its reactions, comments and shares
  const list = await pagePosts(pa, pageId, w, posts, at).catch(() => null)
  if (list && posts) {
    // a post this app sent keeps Zernio's id, so "by MD Media" still knows it
    const zernio = zernioPosts(raw)
    const byUrl = new Map(zernio.map(p => [linkOf(p, 'facebook').replace(/[?#].*$/, '').replace(/\/$/, ''), p] as const).filter(([u]) => u))
    for (const p of list) {
      const known = byUrl.get(String(p.platformPostUrl ?? '').replace(/[?#].*$/, '').replace(/\/$/, '')) ?? zernio.find(z => String(z.platformPostId ?? '') === String(p.platformPostId))
      if (known) p._id = String(known._id ?? known.id ?? p._id)
    }
    const stories = zernio.filter(p => String(p.mediaProductType ?? '').toUpperCase() === 'STORY')
    raw.posts = [ok({ posts: [...list, ...stories] })]
  }
  const totalsOf = (m: { views: number | null; reach28: number | null; engagements?: number | null }, ps: Dict[] | null) => ({
    ...(m.engagements != null ? { engagements: m.engagements } : {}),
    ...(m.views != null ? { views: m.views, impressions: m.views } : {}), ...(m.reach28 != null ? { reach: m.reach28 } : {}),
    ...(ps ? { likes: sumOf(ps, 'likes'), comments: sumOf(ps, 'comments'), shares: sumOf(ps, 'shares'), saves: 0 } : {}),
  })
  if (raw.dash.ok) { const d = raw.dash.data as { totals?: Dict }; d.totals = { ...(d.totals ?? {}), ...totalsOf(cur, list) } }
  // followers gained: Meta's own new follows − unfollows for the month
  if (cur.follows != null) raw.metaNet = { follows: cur.follows, unfollows: cur.unfollows }
  if (cur.perDay.length) raw.metaDailyViews = cur.perDay.map((views, i) => ({ date: `${raw.month}-${String(i + 1).padStart(2, '0')}`, views }))
  raw.fromMeta = true
  // "last month" on the cards, read the same way
  const before = previousMonth(raw.month as never)
  if (before >= META_DIRECT_FROM) {
    const pw = monthWindow(before, zone)
    const prev = await pageMonth(pa, pageId, pw).catch(() => null)
    const prevPosts = prev ? await pagePosts(pa, pageId, pw, false, at).catch(() => null) : null
    if (prev && (prev.views != null || prev.reach28 != null)) {
      raw.prevDash = ok({ totals: totalsOf(prev, prevPosts) })
      raw.metaPrevRead = true
      if (prev.follows != null) raw.metaPrevNet = { follows: prev.follows, unfollows: prev.unfollows }
    }
  }
  const n = list?.length ?? 0
  const notes = [`Read straight from Meta through this client’s own connection: the Page’s views, new follows and unfollows for the month${list ? `, and its ${n} ${n === 1 ? 'post' : 'posts'} (likes, comments and shares are added up from those posts)` : ''}. People reached is Meta’s own 28-day figure ending on the month’s last day, so nobody is counted twice`]
  return { used: true, notes, detail: { ...cur, posts: n } }
}
