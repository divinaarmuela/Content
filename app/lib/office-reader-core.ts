/**
 * THE OFFICE INSTAGRAM READER, FROM THIS APP (the owner, 4 Dec 2026: "look at my local project file called auto, we
 * build our own scraper … build the office reader").
 *
 * WHAT IT IS. The `auto` project (unlk.ai) runs a program on the office computer (its `scripts/ig-reader.mts`): a real
 * Chrome window, logged in as the team's Instagram account, that reads Instagram the way a person does. Other
 * programs leave a request in a shared Redis list and it leaves the answer under a key. No per-read fee.
 *
 * WHY THIS APP WANTS IT. ScrapeCreators and Apify read only what a logged-out stranger sees, and Instagram hides
 * age-restricted posts from strangers: 8 of Luxe Laser's 20 November posts were refused by both that day ("the post is
 * age restricted"). The office reader is logged in, so it sees them.
 *
 * HOW LITTLE IT IS ASKED. Instagram LOCKED the team account on 4 Dec 2026 after 191 reads in one day, so the reader
 * holds itself to 50 reads a day that week and 100 after, shared with unlk.ai. So this app never asks post by post:
 * ONE read of an account's Reels tab ("clips") returns the exact play count of every reel on it, restricted or not.
 * It is asked only when a report has a reel the paid scraper could not read, the answer is kept for six hours, and
 * every ask is counted against the same daily ceiling unlk.ai counts.
 *
 * This file is the pure half: the words of the protocol (copied from auto/lib/scrape/office.ts, which is the
 * authority), the ceiling, and how an answer is read. No I/O.
 */

export const OFFICE_REQ = 'ig:office:req'
export const OFFICE_ALIVE = 'ig:office:alive'
export const OFFICE_STOPPED = 'ig:office:stopped'
export const OFFICE_BLOCK = 'ig:office:block'
export const officeRes = (id: string) => `ig:office:res:${id}`
/** the count unlk.ai and the reader both keep: one a day, by the UTC date */
export const officeDayKey = (now: Date) => `ig:office:day:${now.toISOString().slice(0, 10)}`

/** our own keys, beside theirs */
export const reelPlaysKey = (username: string) => `mdm:ig:clips:${username.toLowerCase()}`
export const userIdKey = (username: string) => `mdm:ig:uid:${username.toLowerCase()}`
export const pendingKey = (username: string) => `mdm:ig:clips:pending:${username.toLowerCase()}`
export const REEL_PLAYS_KEPT_S = 6 * 3600
export const USER_ID_KEPT_S = 30 * 86400

export type OfficeOp = 'profile' | 'clips'
export type OfficeRequest = { id: string; op: OfficeOp; args: unknown[]; at: number }
export type OfficeAnswer = { ok: true; value: unknown } | { ok: false; cls: string; message: string }

/** the daily ceiling, as auto/lib/scrape/fallback.ts `officeCap` has it: 50 a day until 11 Dec 2026, then 100 */
export function officeCap(now: Date, override?: string | null): number {
  return Number(override) || (now < new Date('2026-12-11T00:00:00Z') ? 50 : 100)
}

/** WE LEAVE ROOM FOR UNLK.AI: this app stops asking with a tenth of the day's reads still unused */
export function mayAsk(usedToday: number, cap: number): boolean {
  return usedToday < Math.floor(cap * 0.9)
}

export function officeRequest(op: OfficeOp, args: unknown[], now: number, rand: () => number = Math.random): OfficeRequest {
  return { id: `${now.toString(36)}${rand().toString(36).slice(2, 8)}`, op, args, at: now }
}

/** a stored value as the reader's Redis client wrote it: JSON text for an object, the bare text otherwise */
export function parseStored<T>(raw: unknown): T | null {
  if (raw == null) return null
  if (typeof raw !== 'string') return raw as T
  try { return JSON.parse(raw) as T } catch { return raw as unknown as T }
}

/** the shortcode in an Instagram post link: /p/CODE/, /reel/CODE/, /reels/CODE/, /tv/CODE/ */
export function shortcodeOf(url: string | null | undefined): string | null {
  const m = /instagram\.com\/(?:[^/?#]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i.exec(String(url ?? ''))
  return m ? m[1] : null
}

/** the reader's answer to "clips": shortcode → exact plays (a reel with no count, or a count of 0, is left out) */
export function reelPlaysFrom(value: unknown): Record<string, number> {
  const list = (value as { plays?: unknown } | null)?.plays
  const out: Record<string, number> = {}
  if (Array.isArray(list)) for (const r of list) {
    const code = typeof (r as { shortcode?: unknown })?.shortcode === 'string' ? (r as { shortcode: string }).shortcode : ''
    const n = (r as { plays?: unknown })?.plays
    if (code && typeof n === 'number' && Number.isFinite(n) && n > 0) out[code] = Math.round(n)
  }
  return out
}

/** the reader's answer to "profile": the account's id (needed to ask for its reels) and its follower count */
export function profileFrom(value: unknown): { id: string; followers: number | null } | null {
  const v = value as { id?: unknown; followers?: unknown } | null
  const id = typeof v?.id === 'string' && /^\d+$/.test(v.id) ? v.id : typeof v?.id === 'number' ? String(v.id) : ''
  if (!id) return null
  return { id, followers: typeof v?.followers === 'number' && Number.isFinite(v.followers) ? Math.round(v.followers) : null }
}

/** was a paid scraper's refusal "this post is age restricted"? (ScrapeCreators 403, read 4 Dec 2026) */
export function isAgeRestricted(error: string | null | undefined): boolean {
  return /age[\s-]?restricted/i.test(String(error ?? ''))
}

export type OfficeState = 'not_set_up' | 'off' | 'stopped' | 'parked' | 'at_limit' | 'ready'

/** can the reader be asked right now, and if not, why, in words a person can act on */
export function officeState(s: { configured: boolean; alive: unknown; stopped: unknown; block: unknown; usedToday: number; cap: number }): { state: OfficeState; words: string } {
  if (!s.configured) return { state: 'not_set_up', words: 'The office reader is not connected to this app yet' }
  if (!s.alive) return { state: 'off', words: 'The office reader is not running (the office computer is off, or its Chrome window is closed)' }
  if (s.stopped) return { state: 'stopped', words: 'The office reader has stopped itself because Instagram showed a check; a person must clear it in the reader’s Chrome window and restart it' }
  if (s.block) return { state: 'parked', words: 'The office reader is resting after Instagram slowed it down' }
  if (!mayAsk(s.usedToday, s.cap)) return { state: 'at_limit', words: `The office reader is near today’s limit (${s.usedToday} of ${s.cap} reads used)` }
  return { state: 'ready', words: `The office reader is running (${s.usedToday} of ${s.cap} reads used today)` }
}
