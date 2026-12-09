/**
 * OUR OWN READ OF THE PUBLIC NUMBERS (the owner, 4 Dec 2026: "numbers on reports don't match actual view counts …
 * can we use ScrapeCreators for this … from now on let's track daily follower count as well … see what it fetches
 * from Zernio, but we do our own scraping").
 *
 * WHY: a report's post numbers came from Zernio's copy of the platform, refreshed a few times a day. The team opened
 * the Instagram app beside the report and saw 2,681 views where the report said 2,677 (Luxe Laser's "Meet Alicia"
 * reel; Zernio's copy was five hours old). ScrapeCreators reads the public page at the moment it is asked.
 *
 * WHAT CAN BE READ THIS WAY, and what cannot (ScrapeCreators' docs, read 4 Dec 2026):
 *   followers  Instagram, TikTok, Facebook Page, LinkedIn PERSONAL profile, YouTube. NOT a LinkedIn company page
 *              (their answer has employees, no followers): that one stays Zernio's count.
 *   a post     Instagram reel: views, likes, comments.  TikTok: views, likes, comments, shares.
 *              Facebook: views, likes, comments, shares ("exact views are not guaranteed").
 *              LinkedIn: likes, comments (no views).
 *   never      reach, saves, Instagram shares, and every month total (views in the month, profile visits, link
 *              taps…). Those are the account owner's private insights; they stay Zernio's.
 *
 * Pure: which request to make, and how to read its answer. No I/O. The field names are the documented ones; an
 * answer that does not carry them reads as "nothing", and the caller keeps what it had.
 */

export type ScrapePlatform = 'instagram' | 'tiktok' | 'facebook' | 'linkedin' | 'youtube'
export type ScrapeRequest = { path: string; query: Record<string, string> }
export type AccountForScrape = { platform: string; username?: string | null; profileUrl?: string | null; accountType?: string | null }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
const count = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}
const handleOf = (s: string | null | undefined) => String(s ?? '').trim().replace(/^@/, '')
const isUrl = (s: string | null | undefined) => /^https?:\/\/\S+$/i.test(String(s ?? '').trim())

/** is this LinkedIn account a company page (no public follower count)? Zernio's `metadata.accountType`, else the link */
export function linkedinIsCompany(a: AccountForScrape): boolean {
  const t = String(a.accountType ?? '').toLowerCase()
  if (t) return t !== 'personal'
  return /linkedin\.com\/(company|school|showcase)\//i.test(String(a.profileUrl ?? ''))
}

/** the request that reads an account's follower count, or null (with why) when it cannot be read this way */
export function followerRequest(a: AccountForScrape): { request: ScrapeRequest } | { request: null; why: string } {
  const handle = handleOf(a.username)
  switch (a.platform) {
    case 'instagram': return handle && !/\s/.test(handle) ? { request: { path: '/v1/instagram/profile', query: { handle } } } : { request: null, why: 'no Instagram handle' }
    case 'tiktok': return handle && !/\s/.test(handle) ? { request: { path: '/v1/tiktok/profile', query: { handle } } } : { request: null, why: 'no TikTok handle' }
    case 'youtube': return handle && !/\s/.test(handle) ? { request: { path: '/v1/youtube/channel', query: { handle } } } : { request: null, why: 'no YouTube handle' }
    case 'facebook': return isUrl(a.profileUrl) ? { request: { path: '/v1/facebook/profile', query: { url: String(a.profileUrl).trim() } } } : { request: null, why: 'no Facebook page link' }
    case 'linkedin':
      if (linkedinIsCompany(a)) return { request: null, why: 'a LinkedIn company page has no public follower count' }
      return isUrl(a.profileUrl) ? { request: { path: '/v1/linkedin/profile', query: { url: String(a.profileUrl).trim() } } } : { request: null, why: 'no LinkedIn profile link' }
    default: return { request: null, why: `${a.platform} is not read` }
  }
}

/** the follower count in a profile answer, or null */
export function followersFrom(platform: string, json: unknown): number | null {
  const j = obj(json)
  switch (platform) {
    case 'instagram': return count(obj(obj(obj(j.data).user).edge_followed_by).count)
    case 'tiktok': return count(obj(j.stats).followerCount)
    case 'facebook': return count(j.followerCount)
    case 'linkedin': return count(j.followers)
    case 'youtube': return count(j.subscriberCount)
    default: return null
  }
}

/**
 * WHICH OF A CLIENT'S PICKED META ACCOUNTS IS THIS ROW? (9 Dec 2026.) A client's Meta connection has one Page and one
 * Instagram account ticked. A client with two Pages connected for posting had the ticked Page's follower count
 * written onto both rows every day. The client's only account of a platform takes the ticked one; where there are
 * several, only the row whose name is the ticked account's does, and the others are counted as before.
 */
export function metaAssetFor(row: { platform: string; username?: string | null; name?: string | null }, picked: readonly { kind: string; asset_id: string; name?: string | null }[], sameKind: number): string | null {
  const kind = row.platform === 'instagram' ? 'instagram' : row.platform === 'facebook' ? 'page' : null
  const asset = kind ? picked.find(r => r.kind === kind) : undefined
  if (!asset) return null
  if (sameKind <= 1) return asset.asset_id
  const norm = (v: string | null | undefined) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const mine = norm(asset.name)
  return mine && (norm(row.username) === mine || norm(row.name) === mine) ? asset.asset_id : null
}

export type LiveStats = { views?: number; likes?: number; comments?: number; shares?: number }

/** the request that reads one post's public numbers from its link, or null (a story, no link, a platform not read) */
export function postRequest(platform: string, url: string | null | undefined): ScrapeRequest | null {
  if (!isUrl(url)) return null
  const u = String(url).trim()
  switch (platform) {
    case 'instagram': return /instagram\.com\/(?:[^/]+\/)?(p|reel|reels|tv)\//i.test(u) ? { path: '/v1/instagram/post', query: { url: u } } : null
    case 'tiktok': return /tiktok\.com\//i.test(u) ? { path: '/v2/tiktok/video', query: { url: u } } : null
    case 'facebook': return /(facebook\.com|fb\.watch)\//i.test(u) ? { path: '/v1/facebook/post', query: { url: u } } : null
    case 'linkedin': return /linkedin\.com\//i.test(u) ? { path: '/v1/linkedin/post', query: { url: u } } : null
    default: return null
  }
}

/** a post's public numbers, only the ones the answer really carries */
export function postStatsFrom(platform: string, json: unknown): LiveStats {
  const j = obj(json)
  const out: LiveStats = {}
  const put = (k: keyof LiveStats, v: unknown) => { const n = count(v); if (n != null) out[k] = n }
  switch (platform) {
    case 'instagram': {
      const m = obj(obj(j.data).xdt_shortcode_media)
      put('views', m.video_play_count)
      put('likes', obj(m.edge_media_preview_like).count)
      put('comments', obj(m.edge_media_to_parent_comment).count ?? obj(m.edge_media_preview_comment).count)
      break
    }
    case 'tiktok': {
      const s = obj(obj(j.aweme_detail).statistics)
      put('views', s.play_count); put('likes', s.digg_count); put('comments', s.comment_count); put('shares', s.share_count)
      break
    }
    case 'facebook':
      put('views', j.view_count); put('likes', j.like_count); put('comments', j.comment_count); put('shares', j.share_count)
      break
    case 'linkedin':
      put('likes', j.likeCount); put('comments', j.commentCount)
      break
  }
  return out
}

/**
 * LAY THE LIVE NUMBERS OVER ZERNIO'S, on one post's `analytics` as Zernio gave it. Returns the new analytics, or the
 * same object when nothing changed.
 *
 * VIEWS ONLY GO UP. A live view count below the copy we already hold is a wrong read (Facebook's "may be below the
 * badge", Instagram's "may exclude Facebook views"), so the higher of the two is kept. Likes, comments and shares can
 * honestly fall (an unlike, a deleted comment), so the live one is taken as it is.
 */
export function overlayStats(analytics: Record<string, unknown>, live: LiveStats, readAt: string): Record<string, unknown> {
  const next: Record<string, unknown> = { ...analytics }
  let changed = false
  if (live.views != null) {
    const had = count(analytics.views) ?? count(analytics.impressions) ?? 0
    if (live.views > had) { next.views = live.views; changed = true }
  }
  for (const k of ['likes', 'comments', 'shares'] as const) {
    if (live[k] != null && live[k] !== count(analytics[k])) { next[k] = live[k]; changed = true }
  }
  if (!changed) return analytics
  next.liveReadAt = readAt
  return next
}

/** the Melbourne calendar day of a moment: the day a follower count is filed under */
export function melbourneDay(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

export type FollowerDayRow = {
  id: string; account_id: string; provider_account_id: string | null; client_id: string | null; platform: string
  day: string; followers: number; source: 'scrapecreators' | 'zernio'; taken_at: string
}

/** one account's count for one day: one row per account per day, so a second read the same day replaces the first */
export function followerDayRow(a: { id: string; provider_account_id?: string | null; client_id?: string | null; platform: string }, followers: number, source: FollowerDayRow['source'], at: Date): FollowerDayRow {
  const day = melbourneDay(at)
  return {
    id: `${a.id}__${day}`, account_id: a.id, provider_account_id: a.provider_account_id ?? null, client_id: a.client_id ?? null,
    platform: a.platform, day, followers, source, taken_at: at.toISOString(),
  }
}

/**
 * OUR DAYS OVER ZERNIO'S, for the report's follower gain: Zernio's daily list for the account with our own counts laid
 * over it, a day of ours winning the same day of theirs. Zernio keeps about four weeks; ours are kept for good.
 */
export function mergeFollowerDays(zernio: unknown, ours: readonly { day: string; followers: number }[]): { date: string; followers: number }[] {
  const byDay = new Map<string, number>()
  if (Array.isArray(zernio)) for (const r of zernio) {
    const d = typeof (r as { date?: unknown })?.date === 'string' ? String((r as { date: string }).date).slice(0, 10) : ''
    const n = count((r as { followers?: unknown })?.followers)
    if (d && n != null) byDay.set(d, n)
  }
  for (const r of ours) if (/^\d{4}-\d\d-\d\d$/.test(r.day) && Number.isFinite(r.followers)) byDay.set(r.day, r.followers)
  return [...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([date, followers]) => ({ date, followers }))
}
