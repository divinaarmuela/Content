import 'server-only'
import { table } from '@/lib/db'
import { isAgeRestricted, shortcodeOf } from './office-reader-core'
import {
  followerRequest, followersFrom, melbourneDay, metaAssetFor, mergeFollowerDays, overlayStats, postRequest, postStatsFrom,
  type LiveStats, type ScrapeRequest,
} from './scrape-stats-core'

/**
 * OUR OWN READ OF THE PUBLIC NUMBERS, the half that asks (scrape-stats-core.ts has the why and the rules).
 *
 *   recordFollowersToday  once a day: every connected account's follower count, kept for good in `follower_months`
 *   followerDaysFor       the report's reader of those days
 *   liveNumbersOnto       a month's posts, their views / likes / comments read live and laid over Zernio's copy
 *
 * NOTHING HERE MAY BREAK A REPORT OR A JOB: no key, a refused call, an answer in another shape, a slow network all
 * read as "nothing", and the caller keeps Zernio's number.
 */
const BASE = 'https://api.scrapecreators.com'
const ZERNIO = process.env.ZERNIO_API_URL ?? 'https://zernio.com/api/v1'

export type ScrapeAnswer = { ok: true; data: unknown } | { ok: false; error: string }

export const scrapeKeySet = () => !!process.env.SCRAPECREATORS_API_KEY?.trim()

export async function scrapeGet(r: ScrapeRequest, timeoutMs = 25_000): Promise<ScrapeAnswer> {
  const key = process.env.SCRAPECREATORS_API_KEY?.trim()
  if (!key) return { ok: false, error: 'ScrapeCreators is not connected (no API key)' }
  try {
    const res = await fetch(`${BASE}${r.path}?${new URLSearchParams(r.query)}`, { headers: { 'x-api-key': key }, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    const body = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, error: `ScrapeCreators ${res.status}${body && typeof body === 'object' && 'message' in body ? `: ${String((body as { message?: unknown }).message).slice(0, 140)}` : ''}` }
    return { ok: true, data: body }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'ScrapeCreators could not be reached' }
  }
}

/** a few at a time, in order */
async function pooled<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]) }
  }))
  return out
}

/* ── followers, day by day ───────────────────────────────────────────────── */

type AccountRow = { id: string; client_id: string | null; platform: string; provider_account_id: string | null; username: string | null; name?: string | null; active?: boolean | null }
type ZernioAccount = { _id?: string; platform?: string; username?: string; profileUrl?: string; followersCount?: number; metadata?: { accountType?: string } }
export type FollowerMonthRow = {
  id: string; account_id: string; provider_account_id: string | null; client_id: string | null; platform: string; month: string
  /** 'YYYY-MM-DD' (Melbourne) → the count read that day */
  days: Record<string, number>
  /** the same days → where the count came from: 's' ScrapeCreators, 'z' Zernio */
  sources: Record<string, string>
  updated_at?: string
}

/** Zernio's own list of connected accounts: each one's public link, its LinkedIn kind, and Zernio's last count */
async function zernioAccounts(): Promise<Map<string, ZernioAccount>> {
  const out = new Map<string, ZernioAccount>()
  const key = process.env.ZERNIO_API_KEY
  if (!key) return out
  try {
    for (let page = 1; page <= 10; page++) {
      const res = await fetch(`${ZERNIO}/accounts?limit=100&page=${page}`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(25_000) })
      if (!res.ok) break
      const j = await res.json().catch(() => ({})) as { accounts?: ZernioAccount[]; data?: ZernioAccount[] }
      const list = j.accounts ?? j.data ?? []
      const before = out.size
      for (const a of list) if (a?._id) out.set(String(a._id), a)
      if (list.length < 100 || out.size === before) break
    }
  } catch (e) { console.error('[followers] Zernio accounts could not be read', e instanceof Error ? e.message : e) }
  return out
}

export type FollowerRead = { account_id: string; platform: string; username: string | null; followers: number | null; source: 'meta' | 'scrapecreators' | 'zernio' | null; note: string | null }

/**
 * META FIRST, FOR A CLIENT CONNECTED THROUGH OUR OWN META APP (the owner, 4 Dec 2026: "daily follower count? Meta for
 * Luxe is accurate already, right?"): the Instagram account's or the Page's own follower count, read from Meta on the
 * client's connection. Null when the client is not connected that way, or Meta does not answer: the scrape is next.
 */
async function metaFollowers(row: AccountRow, sameKind = 1): Promise<number | null> {
  if (!row.client_id || (row.platform !== 'instagram' && row.platform !== 'facebook')) return null
  try {
    const { authFor, mdGraph } = await import('./md-app')
    const { auth, picked } = await authFor(row.client_id)
    // only the row that IS the ticked account (metaAssetFor: a second Page was given the first one's count)
    const id = metaAssetFor(row, picked, sameKind)
    if (!id) return null
    const who = row.platform === 'instagram' ? auth : await mdGraph.pageAuth(auth, id)
    const j = await mdGraph.get(who, id, { fields: 'followers_count' })
    return typeof j?.followers_count === 'number' && Number.isFinite(j.followers_count) ? Math.round(j.followers_count) : null
  } catch { return null }
}

/** read one account's follower count now: ScrapeCreators where it can, else Zernio's own last count */
export async function readFollowers(row: AccountRow, z: ZernioAccount | undefined, sameKind = 1): Promise<FollowerRead> {
  const base = { account_id: row.id, platform: row.platform, username: row.username }
  const fromMeta = await metaFollowers(row, sameKind)
  if (fromMeta != null) return { ...base, followers: fromMeta, source: 'meta', note: null }
  const asked = followerRequest({ platform: row.platform, username: z?.username ?? row.username, profileUrl: z?.profileUrl ?? null, accountType: z?.metadata?.accountType ?? null })
  let note: string | null = asked.request ? null : asked.why
  if (asked.request) {
    const a = await scrapeGet(asked.request)
    if (a.ok) {
      const n = followersFrom(row.platform, a.data)
      if (n != null) return { ...base, followers: n, source: 'scrapecreators', note: null }
      note = 'the answer carried no follower count'
    } else note = a.error
  }
  const fallback = typeof z?.followersCount === 'number' && Number.isFinite(z.followersCount) ? Math.round(z.followersCount) : null
  return { ...base, followers: fallback, source: fallback != null ? 'zernio' : null, note }
}

/**
 * ONCE A DAY: every connected account's follower count, filed under today (Melbourne). One row per account per month,
 * the days inside it, so a month's days are one read by id and the table never has to be read whole.
 */
export async function recordFollowersToday(now = new Date(), opts: { onlyAccountId?: string } = {}): Promise<{ accounts: number; fromMeta: number; scraped: number; fromZernio: number; missed: number; reads: FollowerRead[] }> {
  const all = await table<AccountRow>('social_accounts').list({ where: a => a.active !== false && !!a.client_id && !!a.provider_account_id })
  const rows = all.filter(a => !opts.onlyAccountId || a.id === opts.onlyAccountId)
  const zs = await zernioAccounts()
  const day = melbourneDay(now)
  const month = day.slice(0, 7)
  const reads = await pooled(rows, 5, async row => {
    const read = await readFollowers(row, zs.get(String(row.provider_account_id)), all.filter(a => a.client_id === row.client_id && a.platform === row.platform).length)
    if (read.followers == null || !read.source) return read
    const id = `${row.id}__${month}`
    try {
      await table<FollowerMonthRow>('follower_months').claim(id, cur => ({
        id, account_id: row.id, provider_account_id: row.provider_account_id, client_id: row.client_id, platform: row.platform, month,
        days: { ...(cur?.days ?? {}), [day]: read.followers! },
        sources: { ...(cur?.sources ?? {}), [day]: read.source === 'meta' ? 'm' : read.source === 'scrapecreators' ? 's' : 'z' },
      }))
    } catch (e) { read.note = `could not be saved: ${e instanceof Error ? e.message : e}` }
    return read
  })
  return {
    accounts: rows.length,
    fromMeta: reads.filter(r => r.source === 'meta').length,
    scraped: reads.filter(r => r.source === 'scrapecreators').length,
    fromZernio: reads.filter(r => r.source === 'zernio').length,
    missed: reads.filter(r => !r.source).length,
    reads,
  }
}

/** our own days for one account over the months named ('YYYY-MM'), oldest first */
export async function followerDaysFor(accountRowId: string, months: readonly string[]): Promise<{ day: string; followers: number }[]> {
  const out: { day: string; followers: number }[] = []
  for (const m of [...new Set(months)]) {
    const row = await table<FollowerMonthRow>('follower_months').get(`${accountRowId}__${m}`).catch(() => null)
    for (const [day, followers] of Object.entries(row?.days ?? {})) if (typeof followers === 'number') out.push({ day, followers })
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

/**
 * THE ACCOUNT'S FOLLOWERS NOW, FROM THE ACCOUNT SCRAPE (the owner, 4 Dec 2026: "we can still get the followers count
 * … from the account scrape"): the newest count we hold for it, the day it was read, and whether that read was the
 * account's own public page ('s') or Zernio's count ('z', where the page gives none). Null before the first read.
 */
export async function latestFollowers(accountRowId: string | null | undefined, now = new Date()): Promise<{ count: number; day: string; source: 's' | 'z' | 'm' } | null> {
  if (!accountRowId) return null
  const thisMonth = melbourneDay(now).slice(0, 7)
  const lastMonth = new Date(Date.UTC(Number(thisMonth.slice(0, 4)), Number(thisMonth.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7)
  for (const m of [thisMonth, lastMonth]) {
    const row = await table<FollowerMonthRow>('follower_months').get(`${accountRowId}__${m}`).catch(() => null)
    const days = Object.keys(row?.days ?? {}).filter(d => typeof row!.days[d] === 'number').sort()
    const day = days[days.length - 1]
    if (row && day) return { count: row.days[day], day, source: row.sources?.[day] === 's' ? 's' : row.sources?.[day] === 'm' ? 'm' : 'z' }
  }
  return null
}

/** Zernio's follower-stats answer for one account, with our own days laid over it (ours win a shared day) */
export async function withOurFollowerDays(answerData: unknown, providerAccountId: string, accountRowId: string | null | undefined, months: readonly string[]): Promise<unknown> {
  if (!accountRowId) return answerData
  const ours = await followerDaysFor(accountRowId, months)
  if (!ours.length) return answerData
  const data = (answerData && typeof answerData === 'object' ? answerData : {}) as { stats?: Record<string, unknown> }
  return { ...data, stats: { ...(data.stats ?? {}), [providerAccountId]: mergeFollowerDays(data.stats?.[providerAccountId], ours) } }
}

/* ── a month's posts, read live ──────────────────────────────────────────── */

/**
 * THE REELS NO SCRAPER MAY SEE, THROUGH THE OFFICE READER (the owner, 4 Dec 2026: "build the office reader"). The posts
 * ScrapeCreators refused as age restricted get their views from one read of the account's Reels tab by our own
 * signed-in reader (office-reader.ts). Reels only: a picture has no public view count for anybody. Returns what to
 * say on the report, or null when there was nothing to ask.
 */
export async function officeViewsOnto(handle: string | null | undefined, restricted: readonly RawPost[]): Promise<string | null> {
  const reels = restricted.map(p => ({ p, code: shortcodeOf(urlOfPost(p, 'instagram')), reel: /\/reels?\//i.test(String(urlOfPost(p, 'instagram') ?? '')) })).filter(x => x.code && x.reel)
  if (!reels.length || !handle) return null
  const { officeReelPlays } = await import('./office-reader')
  const r = await officeReelPlays(handle, 60_000)
  const n = reels.length, word = n === 1 ? 'reel is' : 'reels are'
  if (!r.ok) return `${n} ${word} age-restricted on Instagram, so only a signed-in adult can see ${n === 1 ? 'its' : 'their'} views; our office reader could not read ${n === 1 ? 'it' : 'them'} just now (${r.why}), so ${n === 1 ? 'it shows' : 'they show'} Zernio’s last count`
  let read = 0
  for (const { p, code } of reels) {
    const plays = r.plays[code!]
    if (!plays) continue
    const held = p.analytics ?? (p as { metrics?: unknown }).metrics
    const before = (held && typeof held === 'object' ? held : {}) as Record<string, unknown>
    const after = overlayStats(before, { views: plays }, r.readAt)
    if (after !== before) p.analytics = after
    read++
  }
  return `${n} ${word} age-restricted on Instagram; ${read} had ${read === 1 ? 'its' : 'their'} views read by our own office reader${read < n ? ` (${n - read} not found on the Reels tab)` : ''}`
}

type RawPost = Record<string, unknown> & { analytics?: Record<string, unknown>; platforms?: { platform?: string; platformPostUrl?: string }[] }

const urlOfPost = (p: RawPost, platform: string): string | null => {
  const own = typeof p.platformPostUrl === 'string' ? p.platformPostUrl : null
  const onPlatform = Array.isArray(p.platforms) ? p.platforms.find(x => String(x?.platform ?? '') === platform)?.platformPostUrl : null
  return own || (typeof onPlatform === 'string' ? onPlatform : null) || null
}

/**
 * LAY THE LIVE NUMBERS OVER A MONTH'S POSTS, in place, on Zernio's own answers (`{ posts: [...] }`), before the report
 * works anything out from them, so a post and the totals built from posts agree. Stories are left alone (no public
 * page). Bounded: at most `max` posts, a few at a time, and it stops asking at the deadline; whatever was not reached
 * keeps Zernio's number.
 */
export async function liveNumbersOnto(platform: string, answers: readonly { ok: boolean; data?: unknown }[], opts: { max?: number; deadlineMs?: number } = {}): Promise<{ asked: number; changed: number; failed: number; restricted: RawPost[] }> {
  /** the posts the scraper was refused as age restricted: only a signed-in adult sees them (office-reader-core.ts) */
  const restricted: RawPost[] = []
  const tally = { asked: 0, changed: 0, failed: 0, restricted }
  if (!scrapeKeySet()) return tally
  const posts: RawPost[] = []
  for (const a of answers) {
    const list = a.ok ? (a.data as { posts?: unknown } | undefined)?.posts : null
    if (Array.isArray(list)) for (const p of list) if (p && typeof p === 'object') posts.push(p as RawPost)
  }
  const todo = posts
    .filter(p => String(p.mediaProductType ?? '').toUpperCase() !== 'STORY')
    .map(p => ({ p, request: postRequest(platform, urlOfPost(p, platform)) }))
    .filter((x): x is { p: RawPost; request: ScrapeRequest } => !!x.request)
    .slice(0, opts.max ?? 80)
  const stopAt = Date.now() + (opts.deadlineMs ?? 25_000)
  await pooled(todo, 8, async ({ p, request }) => {
    if (Date.now() > stopAt) return
    tally.asked++
    const a = await scrapeGet(request, 15_000)
    if (!a.ok) { tally.failed++; if (isAgeRestricted(a.error)) restricted.push(p); return }
    const live: LiveStats = postStatsFrom(platform, a.data)
    const held = p.analytics ?? (p as { metrics?: unknown }).metrics
    const before = (held && typeof held === 'object' ? held : {}) as Record<string, unknown>
    const after = overlayStats(before, live, new Date().toISOString())
    if (after !== before) { p.analytics = after; tally.changed++ }
  })
  return tally
}
