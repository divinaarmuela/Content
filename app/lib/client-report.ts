import 'server-only'
import { readReportV2 } from './report-v2/read'
import { overlayV2 } from './report-v2/to-report-data'
import { table } from '@/lib/db'
import type { AudienceSnapshot, Client, ClientReport } from '@/lib/db-types'
import {
  monthRange, previousMonth, readReportData, reportId, reportPrompt, toBreakdown,
  type Audience, type MonthKey, type PlatformFigures, type ReportData, type TopPost, keepVersion, includedIds, type CandidatePost, REPORT_DATA_VERSION, REPORT_PLATFORMS, platformLabel, includedPlatforms, scopeData, type ReportPlatform, nextMonthStart, followerMonth } from './client-report-core'
import { breakdownLines, readPostsExplained } from './post-breakdown-core'
import { keepPicture, keepPictures } from './report-pictures'
import { aiClient, aiError, viaGateway, writerModel } from './ai-gateway'

/**
 * THE MONTHLY CLIENT REPORT — the server half (client-report-core.ts has the why). Reads every figure from the client's
 * own accounts through Zernio (read only — nothing is posted or changed), keeps the month's audience snapshot, and has
 * Claude write the analysis with the team's guide. Saved per client per month in `client_reports`.
 */

const BASE = process.env.ZERNIO_API_URL ?? 'https://zernio.com/api/v1'

async function zernio<T = Record<string, unknown>>(path: string, query: Record<string, string | number | undefined>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const key = process.env.ZERNIO_API_KEY
  if (!key) return { ok: false, error: 'Zernio is not connected (no API key)' }
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))
  // ZERNIO'S RATE LIMIT (5 Nov 2026: Kode's Instagram post list came back EMPTY, "0 posts", in one read). The
  // analytics calls allow about 10 at a time (X-RateLimit-Limit: 10); a refused call used to read as "no posts".
  // A 429 waits until the window resets (X-RateLimit-Reset, or a few seconds) and tries again, up to four times.
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${BASE}${path}?${qs}`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' })
      const body = await res.json().catch(() => ({})) as Record<string, unknown>
      if (res.status === 429 && attempt < 4) {
        const reset = Number(res.headers.get('x-ratelimit-reset'))
        const wait = Number.isFinite(reset) && reset > 0 ? Math.min(20_000, Math.max(1000, reset * 1000 - Date.now() + 250)) : 2000 * (attempt + 1)
        await new Promise(r => setTimeout(r, wait))
        continue
      }
      if (!res.ok) return { ok: false, error: String(body.error ?? body.message ?? `Zernio ${res.status}`) }
      return { ok: true, data: body as T }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Zernio could not be reached' }
    }
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : [])
const metricTotal = (metrics: Record<string, unknown>, k: string) => num(obj(metrics[k]).total ?? metrics[k])

export type Account = { id: string; platform: ReportPlatform; handle: string | null; avatar?: string | null }

export async function accountsOf(clientId: string): Promise<Account[]> {
  const rows = await table<{ id: string; client_id: string | null; platform: string; provider_account_id: string | null; username: string | null; name: string | null; active?: boolean | null; avatar_url?: string | null }>('social_accounts')
    .list({ where: a => a.client_id === clientId && a.active !== false && (REPORT_PLATFORMS as readonly string[]).includes(a.platform) && !!a.provider_account_id })
  const seen = new Set<string>()
  return rows.filter(a => !seen.has(a.platform) && seen.add(a.platform))
    .map(a => ({ id: String(a.provider_account_id), platform: a.platform as Account['platform'], handle: a.username ?? a.name ?? null, avatar: a.avatar_url ?? null }))
    .sort((a, b) => REPORT_PLATFORMS.indexOf(a.platform) - REPORT_PLATFORMS.indexOf(b.platform))
}

/** one post as Zernio lists it, with its caption, picture, link and numbers */
function toTopPost(p: Record<string, unknown>, platform: Account['platform']): TopPost {
  const a = obj(p.analytics ?? p.metrics)
  const plat = arr(p.platforms).find(x => String(x.platform ?? '') === platform) ?? {}
  const items = arr(p.mediaItems)
  return {
    id: String(p._id ?? p.id ?? p.postId ?? ''),
    platform,
    publishedAt: String(p.publishedAt ?? plat.publishedAt ?? p.scheduledFor ?? '') || null,
    url: String(p.platformPostUrl ?? plat.platformPostUrl ?? '') || null,
    thumbnail: String(p.thumbnailUrl ?? items[0]?.url ?? '') || null,
    caption: String(p.content ?? p.caption ?? '').slice(0, 600),
    // a STORY is said as one (5 Nov 2026): it is gone after 24 hours, and with it its picture and its numbers
    format: String(p.mediaProductType ?? '').toUpperCase() === 'STORY' ? 'story' : String(p.mediaType ?? items[0]?.type ?? '') || null,
    views: num(a.views) ?? num(a.impressions) ?? 0,
    reach: num(a.reach) ?? 0,
    likes: num(a.likes) ?? 0,
    comments: num(a.comments) ?? 0,
    shares: num(a.shares) ?? 0,
    saves: num(a.saves) ?? 0,
    engagementRate: num(a.engagementRate),
    // Instagram's own per-post signals — read live off Justin's October (27 Oct 2026): reels carry their length,
    // average watch time and 3-second skip rate; feed posts carry the follows and profile visits they brought
    durationSec: num(a.videoDurationSeconds) || null,
    avgWatchMs: num(a.igReelsAvgWatchTime) || null,
    skipRate: num(a.reelsSkipRate) || null,
    follows: num(a.follows) || null,
    profileVisits: num(a.profileViews) || null,
    slides: items.length > 1 ? items.length : null,
    // a carousel's first slides, for the breakdown to look at (Instagram's links expire; used the day they are read)
    images: items.filter(i => String(i.type ?? '') === 'image').slice(0, 3).map(i => String(i.url ?? '')).filter(u => u.startsWith('https://')),
  }
}

/** every post on one account between two dates, page by page (at most `pages` pages of 100) */
export async function postsBetween(acc: Account, from: string, to: string, pages = 5, source: 'all' | 'late' = 'all'): Promise<TopPost[]> {
  const out: TopPost[] = []
  for (let page = 1; page <= pages; page++) {
    const r = await zernio<{ posts?: unknown; pagination?: { pages?: number } }>('/analytics', { platform: acc.platform, accountId: acc.id, fromDate: from, toDate: to, limit: 100, page, source })
    if (!r.ok) { if (page === 1) throw new Error(`the ${acc.platform} posts could not be read (${r.error})`); break }
    out.push(...arr(r.data.posts).map(p => toTopPost(p, acc.platform)).filter(p => p.id))
    if (!(Number(r.data.pagination?.pages) > page)) break
  }
  return out
}

/** the month's posts on one account */
async function postsOf(acc: Account, m: MonthKey): Promise<TopPost[]> {
  const { from, to } = monthRange(m)
  return postsBetween(acc, from, to, 1)
}

/** the audience breakdown: live for the current month (and saved as the month's snapshot), else the saved snapshot */
async function audienceOf(acc: Account, clientId: string, m: MonthKey, now: Date): Promise<Audience | null> {
  const id = `${acc.id}_${m}`
  const current = m === `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  if (current) {
    const fresh = await snapshotAudience(acc.id, clientId, m)
    if (fresh) return fresh
  }
  const kept = await table<AudienceSnapshot>('audience_snapshots').get(id).catch(() => null)
  return kept?.audience ? kept.audience as Audience : null
}

/** read Instagram's audience now and keep it as this month's (the daily job and the page both call this) */
export async function snapshotAudience(accountId: string, clientId: string | null, m: MonthKey): Promise<Audience | null> {
  const read = async (metric: string) => {
    const r = await zernio<{ demographics?: unknown }>('/analytics/instagram/demographics', { accountId, metric, breakdown: 'age,city,country', timeframe: 'this_month' })
    if (!r.ok) return null
    const d = obj(r.data.demographics)
    return {
      age: toBreakdown(arr(d.age), 8).sort((a, b) => a.label.localeCompare(b.label)),
      cities: toBreakdown(arr(d.city), 8),
      countries: toBreakdown(arr(d.country), 6),
    }
  }
  const followers = await read('follower_demographics')
  if (!followers) return null
  // who engaged this month, beside who follows — Instagram's own engaged-audience breakdown
  const engaged = await read('engaged_audience_demographics')
  const audience: Audience = {
    asOf: new Date().toISOString(), ...followers,
    engaged: engaged && (engaged.age.length || engaged.cities.length) ? engaged : null,
  }
  if (!audience.age.length && !audience.cities.length) return null
  const now = new Date().toISOString()
  const id = `${accountId}_${m}`
  await table<AudienceSnapshot>('audience_snapshots').claim(id, cur => ({
    ...(cur ?? { id, created_at: now }), id, account_id: accountId, client_id: clientId, month: m, audience: audience as never, updated_at: now,
  } as AudienceSnapshot)).catch(() => undefined)
  return audience
}

async function figuresOf(acc: Account, profileId: string | null, m: MonthKey, gaps: string[], candidates: CandidatePost[] = []): Promise<PlatformFigures | null> {
  const { from, to } = monthRange(m)
  const label = platformLabel(acc.platform)
  const dash = await zernio<Record<string, unknown>>('/analytics/dashboard', {
    ...(profileId ? { profileId } : {}), platform: acc.platform, fromDate: from, toDate: to, compare: 'previous_period', topPosts: 10, recentPosts: 0,
  })
  if (!dash.ok) { gaps.push(`${label}: ${dash.error}`); return null }
  const d = dash.data
  const totals = obj(d.totals)
  const mine = (f: unknown) => arr(obj(f).byAccount).find(a => String(a.accountId) === acc.id) ?? obj(f)
  const fNow = mine(d.followers)
  const prevRange = monthRange(previousMonth(m))
  const prevDash = await zernio<Record<string, unknown>>('/analytics/dashboard', {
    ...(profileId ? { profileId } : {}), platform: acc.platform, fromDate: prevRange.from, toDate: prevRange.to, topPosts: 0, recentPosts: 0,
  })
  const prev = prevDash.ok ? obj(prevDash.data.totals) : {}
  if (!prevDash.ok) gaps.push(`${label}: last month's figures could not be read (${prevDash.error})`)
  const fig: PlatformFigures = {
    platform: acc.platform,
    handle: acc.handle,
    // filled in below from the follower count NOW and the gains since (monthFollowers)
    followers: { start: null, end: null, previousEnd: null, gained: num(fNow.gained) },
    views: num(totals.views) ?? num(totals.impressions),
    reach: num(totals.reach),
    interactions: [totals.likes, totals.comments, totals.shares, totals.saves].map(num).reduce<number | null>((n, v) => (v == null ? n : (n ?? 0) + v), null),
    likes: num(totals.likes), comments: num(totals.comments), shares: num(totals.shares), saves: num(totals.saves),
    profileVisits: null, linkTaps: null, viewsFromFollowers: null, viewsFromNonFollowers: null,
    // filled in below from LAST CALENDAR MONTH's own read — not Zernio's "previous period", which is the same number of
    // days before the 1st (for October: 31 Aug – 30 Sep), so Capila's Facebook read 175 reached against September's 157
    previous: { views: null, reach: null, interactions: null },
    // what the interactions are made of, as given — so the page says "1 like + 6 shares", not a fixed list
    interactionParts: { likes: num(totals.likes), comments: num(totals.comments), shares: num(totals.shares), saves: num(totals.saves) },
    daily: arr(d.daily).map(x => ({ date: String(x.date), views: num(x.views) ?? num(x.impressions) ?? 0, engagement: num(x.engagement) ?? 0, followersGained: num(x.followersGained) ?? 0 })),
    topPosts: [],
    posts: 0,
  }
  fig.previous = prevDash.ok ? {
    views: num(prev.views) ?? num(prev.impressions), reach: num(prev.reach),
    interactions: [prev.likes, prev.comments, prev.shares, prev.saves].map(num).reduce<number | null>((n, v) => (v == null ? n : (n ?? 0) + v), null),
  } : { views: null, reach: null, interactions: null }
  // FOLLOWERS: ZERNIO'S DAILY FOLLOWER COUNT (5 Nov 2026), every platform: the month = its first tracked day's count
  // to its last day's (today's while it runs). Instagram October for Anthony: 2,371 (3 Oct) → 2,414 (31 Oct) = +43,
  // against Instagram's own app +44. A count Zernio does not have is left empty, never filled in.
  {
    const next = nextMonthStart(m)
    const prevStart = `${previousMonth(m)}-01`
    const today = new Date().toISOString().slice(0, 10)
    // DAILY, NOT MONTHLY (5 Nov 2026): Zernio's monthly bucket labelled "1 Oct" carries a mid-month count (Anthony's
    // Instagram: 2,390 = its 16 Oct count), so the month is read from the daily counts — first day in the month to the
    // first day of the next (or the last day there is), the same for every platform
    const fs = await zernio<{ accounts?: unknown; stats?: Record<string, unknown> }>('/accounts/follower-stats', {
      accountIds: acc.id, fromDate: prevStart, toDate: next <= today ? next : today, granularity: 'daily',
    })
    if (fs.ok) {
      const points = arr(obj(fs.data.stats)[acc.id]).map(p => ({ d: String(p.date).slice(0, 10), n: num(p.followers) })).filter(p => p.n != null).sort((a, b) => a.d.localeCompare(b.d))
      const firstFrom = (d: string, before: string) => points.find(p => p.d >= d && p.d < before)?.n ?? null
      const lastBefore = (d: string) => [...points].reverse().find(p => p.d < d)?.n ?? null
      const start = firstFrom(`${m}-01`, next)
      const end = next <= today ? lastBefore(next) : (num(arr(fs.data.accounts).find(a => String(a._id) === acc.id)?.currentFollowers) ?? lastBefore(next))
      const prevFirst = firstFrom(prevStart, `${m}-01`)
      const startDay = points.find(p => p.d >= `${m}-01` && p.d < next)?.d ?? null
      // TRACKED FOR TOO LITTLE OF THE MONTH TO SAY (5 Nov 2026, Basfoods September: tracked from the 30th, "0 gained"):
      // a gain needs at least a week of the month, else it is "not available", never 0
      const daysIn = startDay ? (Date.parse(`${next}T00:00:00Z`) - Date.parse(`${startDay}T00:00:00Z`)) / 864e5 : 0
      const enough = daysIn >= 7
      const prevDays = points.find(p => p.d >= prevStart && p.d < `${m}-01`)?.d
      const prevEnough = !!prevDays && (Date.parse(`${m}-01T00:00:00Z`) - Date.parse(`${prevDays}T00:00:00Z`)) / 864e5 >= 7
      // LAST MONTH THE SAME WAY AS ITS OWN CARD (5 Nov 2026, Anthony: October +43, November's "last month" 42): its
      // first tracked day to its LAST day — not to this month's 1st
      const prevEnd = lastBefore(`${m}-01`)
      const f = followerMonth(enough ? start : null, end, null)
      fig.followers = { ...f, previousGained: prevEnough && prevFirst != null && prevEnd != null ? prevEnd - prevFirst : null, trackedFrom: startDay }
    } else {
      gaps.push(`${label}: the follower counts could not be read (${fs.error})`)
      fig.followers = { start: null, end: null, previousEnd: null, gained: null, previousGained: null }
    }
  }
  // the month's posts — captions, pictures and links, ranked by views (the guide: "we primarily report on views")
  let posts: TopPost[] = []
  try { posts = await postsOf(acc, m) } catch (e) { gaps.push(`${label}: ${e instanceof Error ? e.message : 'the posts could not be read'} — press Read the figures again`) }
  fig.posts = posts.length
  // which of them MD Media published: Zernio's `source=late` is exactly the posts sent through the app (checked
  // against our own post_analytics on 5 Nov 2026)
  if (posts.length) {
    const { from, to } = monthRange(m)
    const ours = new Set((await postsBetween(acc, from, to, 1, 'late')).map(p => p.id))
    candidates.push(...posts.map(p => ({ id: p.id, platform: acc.platform, publishedAt: p.publishedAt, url: p.url, thumbnail: p.thumbnail,
      caption: p.caption.slice(0, 600), format: p.format, views: p.views, byMdm: ours.has(p.id),
      reach: p.reach, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves })))
  }
  // stories are not ranked with the posts: Facebook and Instagram drop a story's picture and figures once it expires,
  // so it showed as a blank 0-view card at the top (Shan, 5 Nov 2026)
  // ranked by views, or by reach where the platform gives no views (LinkedIn, Facebook carousels and images)
  fig.topPosts = [...posts].filter(p => p.format !== 'story').sort((a, b) => (b.views || b.reach) - (a.views || a.reach)).slice(0, 5)
  // THE MONTH'S OWN NUMBERS (the owner, 5 Nov 2026: "for reports it's whatever for that month"). Zernio's dashboard
  // counts views, reach and interactions day by day, on the day they happened, on any post (Anthony's Facebook:
  // 1,075 in October against 980 for October's posts so far, which includes November). That is the month's figure.
  // It is one account's only when the profile has one account on that platform: Anthony's profile holds two
  // LinkedIn accounts, so its LinkedIn totals would be both added together.
  const onPlatform = arr(obj(d.followers).byAccount).filter(a => String(a.platform ?? acc.platform) === acc.platform)
  const oneAccount = onPlatform.length <= 1 && (!onPlatform.length || String(onPlatform[0].accountId) === acc.id)
  fig.countedAs = 'month'
  // CONNECTED AFTER THE MONTH (5 Nov 2026, Basfoods' Facebook, connected that day): Zernio's day-by-day starts when an
  // account is connected, so October came back all 0 while its posts carried Facebook's own 7,438 views. Empty month
  // totals beside posts with numbers = the posts' own numbers, said as such — never a row of 0s.
  const monthEmpty = !(num(totals.views) || num(totals.impressions) || num(totals.reach) || num(totals.likes))
  const postsHave = posts.some(p => p.views > 0 || p.reach > 0 || p.likes > 0)
  if (monthEmpty && postsHave) gaps.push(`${label}: Zernio has no day-by-day figures for this month (the account was connected later), so the totals are this month's posts' own numbers`)
  if (((acc.platform === 'tiktok' || acc.platform === 'linkedin') && !oneAccount) || (monthEmpty && postsHave)) {
    // not one account's: the month's own posts, added up, said as such (no day-by-day, no last month)
    fig.countedAs = 'posts'
    const sum = (k: 'views' | 'reach' | 'likes' | 'comments' | 'shares' | 'saves') => posts.reduce((n, p) => n + (p[k] || 0), 0)
    fig.views = sum('views'); fig.reach = sum('reach')
    fig.likes = sum('likes'); fig.comments = sum('comments'); fig.shares = sum('shares'); fig.saves = sum('saves')
    fig.interactions = fig.likes + fig.comments + fig.shares + fig.saves
    fig.interactionParts = { likes: fig.likes, comments: fig.comments, shares: fig.shares, saves: fig.saves }
    fig.previous = { views: null, reach: null, interactions: null }
    fig.daily = []
  }
  // NO VIEWS AT ALL on a page's posts (5 Nov 2026, Capila Finance's Facebook): said, so a row of zeros is not read
  // as nobody watching
  const feed = posts.filter(p => p.format !== 'story')
  if (feed.length > 0 && feed.every(p => !p.views && !p.reach)) {
    gaps.push(`${label}: no views came through for any of the ${feed.length} posts this month, so they are not ranked by views.`)
  }
  if (!posts.length) {
    // the dashboard's own top posts, when the post list gave nothing
    fig.topPosts = arr(d.topPosts).slice(0, 5).map(t => {
      const mt = obj(t.metrics)
      return { id: String(t.postId ?? ''), platform: acc.platform, publishedAt: String(t.publishedAt ?? '') || null, url: null, thumbnail: null, caption: '', format: null,
        views: num(mt.views) ?? num(mt.impressions) ?? 0, reach: num(mt.reach) ?? 0, likes: num(mt.likes) ?? 0, comments: num(mt.comments) ?? 0,
        shares: num(mt.shares) ?? 0, saves: num(mt.saves) ?? 0, engagementRate: num(mt.engagementRate) }
    }).sort((a, b) => b.views - a.views)
  }
  // Instagram's own account figures: the account's views and interactions, profile visits, bio link taps, and who
  // the views came from (the guide's Overview tab)
  if (acc.platform === 'instagram') {
    const ins = await zernio<{ metrics?: unknown }>('/analytics/instagram/account-insights', {
      accountId: acc.id, metrics: IG_METRICS, fromDate: from, toDate: to, metricType: 'total_value',
    })
    if (ins.ok) {
      const mt = obj(ins.data.metrics)
      fig.views = metricTotal(mt, 'views') ?? fig.views
      fig.reach = metricTotal(mt, 'reach') ?? fig.reach
      fig.interactions = metricTotal(mt, 'total_interactions') ?? fig.interactions
      fig.profileVisits = metricTotal(mt, 'profile_views')
      fig.linkTaps = metricTotal(mt, 'profile_links_taps')
      // the parts of the interactions, from the same place, so they add up to it (5 Nov 2026: likes read 854 from
      // Zernio's post roll-up against Instagram's 1,379)
      fig.likes = metricTotal(mt, 'likes') ?? fig.likes
      fig.comments = metricTotal(mt, 'comments') ?? fig.comments
      fig.shares = metricTotal(mt, 'shares') ?? fig.shares
      fig.saves = metricTotal(mt, 'saves') ?? fig.saves
      fig.interactionParts = { likes: fig.likes, comments: fig.comments, shares: fig.shares, saves: fig.saves }
    } else gaps.push(`Instagram account figures: ${ins.error}`)
    // LAST MONTH FROM THE SAME PLACE (5 Nov 2026, Kode Finance: interactions "+99% vs last month (938)"). The
    // comparison came from Zernio's post roll-up, a smaller and different count, so it was never like for like
    // (September was really 1,684). Instagram's own figures for the month before, the same way as this month's.
    const prevIg = monthRange(previousMonth(m))
    const before = await zernio<{ metrics?: unknown }>('/analytics/instagram/account-insights', {
      accountId: acc.id, metrics: IG_METRICS, fromDate: prevIg.from, toDate: prevIg.to, metricType: 'total_value',
    })
    if (before.ok) {
      const mt = obj(before.data.metrics)
      fig.previous = { views: metricTotal(mt, 'views'), reach: metricTotal(mt, 'reach'), interactions: metricTotal(mt, 'total_interactions') }
    } else fig.previous = { views: null, reach: null, interactions: null }
    const split = await zernio<{ metrics?: unknown }>('/analytics/instagram/account-insights', {
      accountId: acc.id, metrics: 'views', fromDate: from, toDate: to, metricType: 'total_value', breakdown: 'follow_type',
    })
    if (split.ok) {
      const v = obj(obj(split.data.metrics).views)
      const rows = arr(v.breakdown ?? v.breakdowns ?? obj(v.breakdown).results)
      const val = (k: RegExp) => rows.filter(r => k.test(String(r.dimension ?? r.dimensionValue ?? r.key ?? ''))).reduce((n, r) => n + (num(r.value) ?? 0), 0)
      const f = val(/^follower$/i), nf = val(/non[_ ]?follower/i)
      if (f + nf > 0) { fig.viewsFromFollowers = Math.round((f / (f + nf)) * 1000) / 10; fig.viewsFromNonFollowers = Math.round((nf / (f + nf)) * 1000) / 10 }
    }
  }
  return fig
}

const IG_METRICS = 'views,reach,total_interactions,profile_views,profile_links_taps,likes,comments,shares,saves'

/** every figure for one client's month, read now, and kept on the report */
export async function loadReportData(clientId: string, m: MonthKey): Promise<ReportData> {
  const client = await table<Client>('clients').get(clientId)
  if (!client) throw new Error('No such client')
  const accounts = await accountsOf(clientId)
  const gaps: string[] = []
  if (!accounts.length) gaps.push('This client has no Instagram or Facebook account connected in Zernio')
  const now = new Date()
  const profileId = String((client as { social_profile_id?: string | null }).social_profile_id ?? '') || null
  const candidates: CandidatePost[] = []
  // one account at a time: all four at once ran past Zernio's rate limit (5 Nov 2026)
  const read: PlatformFigures[] = []
  for (const a of accounts) { const f = await figuresOf(a, profileId, m, gaps, candidates); if (f) read.push(f) }
  // Instagram's own picture addresses expire within days: the top posts keep our own copies (report-pictures.ts)
  // each account's own profile picture, kept (19 Nov 2026) — the first one there is, Instagram's before the rest, is
  // the logo on the report's cover
  const platforms = await Promise.all(read.map(async p => ({
    ...p, topPosts: await keepPictures(p.topPosts), avatar: await keepPicture(accounts.find(a => a.platform === p.platform)?.avatar),
  })))
  const logo = platforms.find(p => p.avatar)?.avatar ?? null
  const ig = accounts.find(a => a.platform === 'instagram')
  const audience = ig ? await audienceOf(ig, clientId, m, now) : null
  if (ig && !audience) gaps.push('Audience breakdown: Instagram only gives it for the current month, to accounts with 100+ followers — none was kept for this month')
  const data: ReportData = {
    clientId, clientName: client.name, industry: (client as { industry?: string | null }).industry ?? null,
    v: REPORT_DATA_VERSION, logo,
    month: m, fetchedAt: now.toISOString(), platforms, audience, gaps,
    candidates: candidates.sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? ''))),
  }
  // THE SAVED FIGURES ARE THE PAGE'S FIGURES (the owner, 4 Dec 2026, on Alia's October: the cards said 3,458 Facebook
  // views from Meta and the written report's own tiles said 19). The tiles, the PDF and the client's portal all draw
  // on this saved data, so the page's figures are laid over it before it is kept, not only handed to the writer.
  const v2Now = await readReportV2(clientId, m).catch(() => null)
  if (v2Now) Object.assign(data, overlayV2(data, v2Now))
  const id = reportId(clientId, m)
  const stamp = now.toISOString()
  // the month's saved post breakdowns keep our own copies of their pictures too — no AI asked again (2 Nov 2026)
  const saved = readPostsExplained((await table<ClientReport>('client_reports').get(id).catch(() => null))?.posts_explained)
  const keptPosts = saved ? await keepPictures(saved.posts) : null
  const changed = !!saved && !!keptPosts && keptPosts.some((p, i) => p.thumbnail !== saved.posts[i].thumbnail)
  await table<ClientReport>('client_reports').claim(id, cur => ({
    ...(cur ?? { id, client_id: clientId, month: m, created_at: stamp }), data: data as never, updated_at: stamp,
    // only onto the same breakdowns that were read (a re-explain since then keeps its own)
    ...(changed && readPostsExplained(cur?.posts_explained)?.at === saved!.at ? { posts_explained: { ...saved!, posts: keptPosts! } as never } : {}),
  } as ClientReport))
  return data
}

/** the shoots booked for the month after — their concepts go in the report (the guide's "Keep in mind") */
async function nextShootConcepts(clientId: string, m: MonthKey): Promise<string[]> {
  const { to } = monthRange(m)
  const shoots = await table<{ id: string; client_id: string; title: string; concept?: string | null; shoot_date?: string | null; archived_at?: string | null }>('batches')
    .list({ where: b => b.client_id === clientId && !b.archived_at && !!b.shoot_date && String(b.shoot_date) > to })
  return shoots.slice(0, 6).map(s => `${s.title}${s.shoot_date ? ` (${String(s.shoot_date).slice(0, 10)})` : ''}${s.concept ? `: ${String(s.concept).slice(0, 400)}` : ''}`)
}

/**
 * WRITE THE REPORT — streamed (a long report), with the guide's prompt and the page's figures; the model is
 * ai-gateway.ts's writer (Claude Sonnet 5.5 through Vercel's AI Gateway, or Claude Opus directly). The draft replaces
 * the body; the team then edits it. Refused or cut short: said, never saved half-written.
 */
export async function generateReport(clientId: string, m: MonthKey, by: string, opts: { objective: string; notes: string }): Promise<{ ok: true; body: string } | { ok: false; error: string }> {
  const id = reportId(clientId, m)
  const saved = await table<ClientReport>('client_reports').get(id)
  const saved0 = readReportData(saved?.data) ?? await loadReportData(clientId, m)
  // THE SAME NUMBERS THE PAGE SHOWS (5 Nov 2026: Reports shows report v2's figures): v2's month figures, last month and
  // followers laid over the saved data; if v2 cannot be read the saved figures are used and the page's checks say so
  const v2 = await readReportV2(clientId, m).catch(() => null)
  const all = v2 ? overlayV2(saved0, v2) : saved0
  // only the accounts ticked for this report
  const data = scopeData(all, includedPlatforms(saved?.included_platforms, all.platforms.map(p => p.platform)))
  const before = await table<ClientReport>('client_reports').get(reportId(clientId, previousMonth(m))).catch(() => null)
  const { system, user } = reportPrompt({ data, objective: opts.objective, notes: opts.notes, shootConcepts: await nextShootConcepts(clientId, m), previousReport: before?.body ?? null, included: includedIds(saved?.included_post_ids, data.candidates ?? []), breakdowns: (() => { const x = readPostsExplained(saved?.posts_explained); return x ? breakdownLines(x.items, x.posts) : [] })() })
  let msg: { stop_reason: string; content: { type: string; text?: string }[] }
  try {
    // Anthropic's own extras (effort, its server-side fallback) only where Anthropic is called directly; the
    // gateway is sent the plain Messages API
    const stream = viaGateway()
      ? aiClient().messages.stream({ model: writerModel(), max_tokens: 32000, system, messages: [{ role: 'user', content: user }] })
      : aiClient().beta.messages.stream({
        model: writerModel(),
        max_tokens: 32000,
        output_config: { effort: 'high' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: user }],
      } as never)
    msg = await stream.finalMessage() as unknown as typeof msg
  } catch (e) {
    console.error('[client-report] writing the report failed:', e instanceof Error ? e.message : e)
    return { ok: false, error: `${aiError(e, 'write the report')} — then press Generate again` }
  }
  if (msg.stop_reason === 'refusal') return { ok: false, error: 'The AI declined to write this report — try again, or write it by hand' }
  const body = msg.content.filter(b => b.type === 'text').map(b => b.text ?? '').join('').trim()
  if (!body) return { ok: false, error: 'The AI returned no report — try again' }
  if (msg.stop_reason === 'max_tokens') return { ok: false, error: 'The report was cut short — try again' }
  const now = new Date().toISOString()
  await table<ClientReport>('client_reports').claim(id, cur => ({
    ...(cur ?? { id, client_id: clientId, month: m, created_at: now }),
    // the report it replaces is kept, never lost (4 Nov 2026)
    history: keepVersion(cur, by, now) as never,
    // the figures the writer was given are the figures kept beside what it wrote (4 Dec 2026)
    ...(v2 ? { data: all as never } : {}),
    // a new draft is Markdown: the document the last one was edited as goes with that version, into the history
    body, body_doc: null, objective: opts.objective || null, notes: opts.notes || null, checks: {} as never,
    generated_at: now, generated_by: by, updated_by: by, updated_at: now,
    // written from figures read this way — older text is flagged on the page and cannot be shared (5 Nov 2026)
    written_v: all.v ?? null,
  } as ClientReport))
  return { ok: true, body }
}

/** every client's Instagram audience, kept as this month's — the nightly job (the month's last night is the one kept) */
export async function snapshotAllAudiences(): Promise<{ accounts: number; kept: number }> {
  const m = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }).slice(0, 7)
  const accounts = await table<{ id: string; client_id: string | null; platform: string; provider_account_id: string | null; active?: boolean | null }>('social_accounts')
    .list({ where: a => a.platform === 'instagram' && a.active !== false && !!a.client_id && !!a.provider_account_id })
  let kept = 0
  for (const a of accounts) if (await snapshotAudience(String(a.provider_account_id), a.client_id, m).catch(() => null)) kept++
  return { accounts: accounts.length, kept }
}
