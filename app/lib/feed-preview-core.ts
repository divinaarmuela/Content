/**
 * THE FEED AS IT WILL LOOK — the pure half (the owner, 24 Sep 2026, pointing
 * at Later's visual Instagram planner: "cant u see the link i shared").
 *
 * Our Preview drew only the posts made here, so an account with three drafts
 * showed three tiles against nothing — no use for judging how the next post
 * sits in the grid. A planner shows what is already up. The account's own
 * published posts are read from the platform (25 most recent, everything on
 * the account, not only what went out through this dashboard) and drawn under
 * what we have planned, so the grid reads as one continuous feed: the next
 * post top left, then the rest, then what is already live.
 *
 * No I/O.
 */
import { canonicalPostKey } from './external-post-match-core'

export type PlannedTile = {
  kind: 'planned'
  id: string
  /** null when it has no time yet — a draft leads the grid */
  at: string | null
  status: string
  title: string | null
  thumbnail: string | null
}

export type LiveTile = {
  kind: 'live'
  id: string
  at: string | null
  /** the post on the platform, so a tile can be opened where it really lives */
  permalink: string | null
  thumbnail: string | null
  mediaType: string | null
  likes: number | null
  comments: number | null
  caption: string
  /** who put it on the account (the team's pages only): us, somebody else, or null when it cannot be told */
  by?: PostedBy | null
}

export type FeedTile = PlannedTile | LiveTile

/* ── who posted it ───────────────────────────────────────────────────────── */

/**
 * WHO POSTED IT (the owner, 8 Dec 2026: "posted by MD Media tags and not posted by MD Media"). The account's feed is
 * everything on the account, and the provider's feed does not say which posts were ours — three posts appeared on a
 * client's Instagram at 1 am that nobody here had booked, and nothing on our pages told them apart from our own.
 * A post is OURS when one of our publishes recorded its link (publish_jobs: the job's permalink, and each network's
 * own link in platform_results). Links are compared by the post's identity, not as text (canonicalPostKey), because
 * Instagram hands the same reel back as /p/ and /reel/ and with tracking on the end.
 */
export type PostedBy = 'md' | 'other'
export const POSTED_BY_WORDS: Record<PostedBy, string> = { md: 'Posted by MD Media', other: 'Not posted by MD Media' }
/** short enough for a 120px tile */
export const POSTED_BY_SHORT: Record<PostedBy, string> = { md: 'MD Media', other: 'Not MD Media' }

type JobLinks = { status?: unknown; permalink?: unknown; platform_results?: unknown }
/** a job that never left (cancelled, failed before a link) proves nothing; one with a link on a network went out there */
const WENT_OUT = new Set(['published', 'partial', 'duplicate', 'scheduled', 'publishing'])

export function ourPostKeys(jobs: readonly JobLinks[]): Set<string> {
  const keys = new Set<string>()
  const add = (url: unknown) => { const k = canonicalPostKey(url); if (k) keys.add(k) }
  for (const j of jobs) {
    const results = Array.isArray(j.platform_results) ? j.platform_results : j.platform_results && typeof j.platform_results === 'object' ? Object.values(j.platform_results as object) : []
    // A JOB MARKED FAILED CAN STILL HAVE GONE OUT ON SOME NETWORKS (22 Dec 2026, Justin's 19 Dec carousel: TikTok
    // refused it, so the job read "failed", and its Instagram, Facebook and LinkedIn posts were tagged "Not MD Media").
    // Each network's own published result counts on its own.
    const went = WENT_OUT.has(String(j.status ?? ''))
    if (went) add(j.permalink)
    for (const r of results) {
      if (!r || typeof r !== 'object') continue
      const st = String((r as { status?: unknown }).status ?? '')
      if (went || st === 'published') add((r as { url?: unknown }).url)
    }
    if (!went && results.some(r => r && typeof r === 'object' && String((r as { status?: unknown }).status ?? '') === 'published')) add(j.permalink)
  }
  return keys
}

/** each live post with who posted it; one with no link is left unsaid rather than guessed */
export function tagPostedBy<T extends { permalink?: string | null }>(tiles: readonly T[], ours: ReadonlySet<string>): (T & { by: PostedBy | null })[] {
  return tiles.map(t => {
    const key = canonicalPostKey(t.permalink)
    return { ...t, by: key ? (ours.has(key) ? 'md' as const : 'other' as const) : null }
  })
}

/* ── on a calendar ───────────────────────────────────────────────────────── */

/** a post on the client's account that did not go out from here, as a calendar draws it */
export type OutsidePost = {
  /** `<account id>:<the platform's post id>` — one account's post, never confused with another's */
  id: string
  account_id: string
  platform: string
  at: string
  permalink: string | null
  thumbnail: string | null
  caption: string
}

/**
 * THE POSTS A CALENDAR SHOWS AS "Not posted by MD Media": those the tag says are somebody else's, and only ones with a
 * time (a calendar has nowhere to put a post without one). A post that cannot be told (no link) is left off: saying
 * "not ours" about one of our own would be worse than not listing it. Earliest first.
 */
export function outsidePosts(feeds: readonly { account_id: string; platform: string; tiles: readonly LiveTile[] }[]): OutsidePost[] {
  const out: OutsidePost[] = []
  for (const f of feeds) {
    for (const t of f.tiles) {
      if (t.by !== 'other' || !t.at || !Number.isFinite(Date.parse(t.at))) continue
      out.push({ id: `${f.account_id}:${t.id}`, account_id: f.account_id, platform: f.platform, at: t.at, permalink: t.permalink, thumbnail: t.thumbnail, caption: t.caption })
    }
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** the calendar day ('YYYY-MM-DD') a moment falls on in a zone */
function dayIn(iso: string, tz: string): string {
  try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: tz }) } catch { return iso.slice(0, 10) }
}

export function outsideByDay(posts: readonly OutsidePost[], tz: string): Map<string, OutsidePost[]> {
  const by = new Map<string, OutsidePost[]>()
  for (const p of posts) {
    const key = dayIn(p.at, tz)
    by.set(key, [...(by.get(key) ?? []), p])
  }
  return by
}

/** one post as the provider hands it back */
export type ProviderPost = {
  id?: unknown
  message?: unknown
  createdTime?: unknown
  picture?: unknown
  permalink?: unknown
  mediaType?: unknown
  likeCount?: unknown
  commentCount?: unknown
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** the account's own posts, newest first, only the ones with a picture to draw */
export function liveTiles(raw: unknown, limit = 24): LiveTile[] {
  const list = Array.isArray((raw as { posts?: unknown })?.posts) ? (raw as { posts: ProviderPost[] }).posts : []
  return list
    .map(p => ({
      kind: 'live' as const,
      id: str(p.id),
      at: str(p.createdTime) || null,
      permalink: str(p.permalink) || null,
      thumbnail: str(p.picture) || null,
      mediaType: str(p.mediaType) || null,
      likes: num(p.likeCount),
      comments: num(p.commentCount),
      caption: str(p.message),
    }))
    .filter(t => t.id && t.thumbnail)
    .sort((a, b) => str(b.at).localeCompare(str(a.at)))
    .slice(0, limit)
}

/**
 * The grid: what we have planned, then what is already up.
 *
 * A planned post with no time yet leads, where the next post goes; the rest
 * run newest first, the order Instagram itself reads in. A live post that we
 * also hold as planned is dropped from the live half, so a post that went out
 * through this dashboard is not drawn twice.
 */
export function feedTiles(planned: readonly PlannedTile[], live: readonly LiveTile[]): FeedTile[] {
  const at = (p: PlannedTile) => Date.parse(String(p.at ?? ''))
  const undated = planned.filter(p => !Number.isFinite(at(p)))
  const dated = planned.filter(p => Number.isFinite(at(p))).sort((a, b) => at(b) - at(a))
  const ours = new Set(planned.map(p => p.thumbnail).filter(Boolean) as string[])
  return [...undated, ...dated, ...live.filter(l => !l.thumbnail || !ours.has(l.thumbnail))]
}

/** what the strip above the grid says, in plain words */
export function feedWords(plannedCount: number, liveCount: number, handle: string | null): string {
  const who = handle ? `@${handle}` : 'the account'
  if (liveCount === 0 && plannedCount === 0) return 'Nothing planned yet, so there is nothing to preview.'
  if (liveCount === 0) return `${plannedCount} planned. ${who}’s own posts could not be read, so the grid below is only what is planned.`
  const p = plannedCount === 1 ? '1 planned post' : `${plannedCount} planned posts`
  return `${p} above ${who}’s feed as it is now.`
}
