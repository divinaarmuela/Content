/**
 * THE SCHEDULE'S CAPTION SEARCH, the pure half — no I/O (the owner, 8 Dec 2026: "in Schedule add a feature, search
 * global, where we can just search for any caption and it would remove the filter etc and show if it's by MD Media or
 * not").
 *
 * WHY. The Schedule page shows one week or month of one client through its stage, channel and owner filters, so
 * "where did we say 'falling behind on tax'?" meant paging back through months with the right filters on. The search
 * ignores all of that: every post of every client the person may see, at any stage, any date — and, for the client on
 * screen, the posts on their accounts that did NOT go out from here (the feed, tagged by feed-preview-core). Each
 * result says whose it is: "Posted by MD Media", "Not posted by MD Media", or the stage a post of ours is still at.
 */
import { matchesSearch } from './pager-core'
import { POSTED_BY_WORDS, type OutsidePost } from './feed-preview-core'
import { STAGE_LABEL, postTitle, type PostStage } from './post-stage-core'

/** fewer letters than this finds half the database */
export const SEARCH_MIN = 2
export const SEARCH_LIMIT = 60

export type SearchHit = {
  id: string
  kind: 'ours' | 'outside'
  client_id: string | null
  client: string | null
  title: string
  /** the caption around the first word found */
  snippet: string
  at: string | null
  /** "Posted by MD Media", "Not posted by MD Media", or our post's stage ("Booked in", "Draft") */
  tag: string
  by: 'md' | 'other' | null
  platforms: string[]
  thumb: string | null
  /** where a press goes: our post in its window, an outside post on the platform */
  href: string | null
  external: boolean
}

export const longEnough = (typed: string): boolean => typed.trim().length >= SEARCH_MIN

/** every caption a post carries: the one for every channel, and any written for one channel only */
export function captionsOfRow(row: { caption?: unknown; per_channel?: unknown }): string[] {
  const own = row.per_channel && typeof row.per_channel === 'object'
    ? Object.values(row.per_channel as Record<string, unknown>).map(x => (x && typeof x === 'object' ? (x as { caption?: unknown }).caption : null))
    : []
  return [row.caption, ...own].filter((t): t is string => typeof t === 'string' && t.trim() !== '')
}

/** the stretch of a caption around the first typed word it holds, on one line */
export function captionSnippet(captions: readonly string[], typed: string, max = 160): string {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  const text = (captions.find(c => words.some(w => c.toLowerCase().includes(w))) ?? captions[0] ?? '').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const at = Math.min(...words.map(w => text.toLowerCase().indexOf(w)).filter(i => i >= 0), text.length)
  const start = at === text.length ? 0 : Math.max(0, at - Math.floor(max / 3))
  const cut = text.slice(start, start + max).trim()
  return `${start > 0 ? '…' : ''}${cut}${start + max < text.length ? '…' : ''}`
}

type PostRow = {
  id: string; client_id?: string | null; item_id?: string | null; stage?: string | null; caption?: unknown; per_channel?: unknown
  scheduled_for?: string | null; updated_at?: string | null; created_at?: string | null; channels?: unknown; slides?: unknown; batch?: unknown
}

/**
 * OUR POSTS THAT HOLD WHAT WAS TYPED — every typed word, in the title, the client's name or any of its captions.
 * Newest first by the time it goes or went out. A cancelled post is found too, and says so: "did we ever write
 * this?" is a question about cancelled posts as well.
 */
export function searchOurPosts(
  posts: readonly PostRow[], typed: string,
  ctx: { clientName: (id: string) => string | null; titleOf: (itemId: string) => string | null; platformOf: (accountId: string) => string | null },
): SearchHit[] {
  if (!longEnough(typed)) return []
  const hits: SearchHit[] = []
  for (const p of posts) {
    const captions = captionsOfRow(p)
    const client = p.client_id ? ctx.clientName(p.client_id) : null
    const title = postTitle({ caption: String(p.caption ?? ''), batch: (p.batch as never) ?? null }, p.item_id ? ctx.titleOf(p.item_id) : null)
    if (!matchesSearch([title, client, ...captions], typed)) continue
    const stage = (p.stage ?? 'draft') as PostStage
    const channels = Array.isArray(p.channels) ? p.channels as string[] : []
    const slides = Array.isArray(p.slides) ? p.slides as { url?: string; type?: string }[] : []
    hits.push({
      id: p.id, kind: 'ours', client_id: p.client_id ?? null, client, title,
      snippet: captionSnippet(captions, typed),
      at: p.scheduled_for ?? null,
      tag: stage === 'posted' ? POSTED_BY_WORDS.md : (STAGE_LABEL[stage] ?? 'Draft'),
      by: stage === 'posted' ? 'md' : null,
      platforms: [...new Set(channels.map(c => ctx.platformOf(c)).filter((x): x is string => !!x))],
      thumb: slides.find(s => s?.type === 'image' && s.url)?.url ?? null,
      href: p.client_id ? `/dashboard/social/schedule?client=${encodeURIComponent(p.client_id)}&post=${encodeURIComponent(p.id)}` : null,
      external: false,
    })
  }
  const when = (h: SearchHit) => h.at ?? ''
  return hits.sort((a, b) => when(b).localeCompare(when(a)))
}

/** the posts on the client's accounts that did not go out from here, whose caption holds what was typed */
export function searchOutside(outside: readonly OutsidePost[], typed: string, client: { id: string; name: string | null } | null): SearchHit[] {
  if (!longEnough(typed)) return []
  return outside
    .filter(o => matchesSearch([o.caption], typed))
    .map(o => ({
      id: o.id, kind: 'outside' as const, client_id: client?.id ?? null, client: client?.name ?? null,
      title: o.caption.split('\n').map(l => l.trim()).find(Boolean)?.slice(0, 60) || 'Post',
      snippet: captionSnippet([o.caption], typed), at: o.at, tag: POSTED_BY_WORDS.other, by: 'other' as const,
      platforms: [o.platform], thumb: o.thumbnail, href: o.permalink, external: true,
    }))
    .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
}

/** both kinds as one list, newest first, no longer than the page can use */
export function mergeHits(ours: readonly SearchHit[], outside: readonly SearchHit[], limit = SEARCH_LIMIT): { hits: SearchHit[]; more: number } {
  const all = [...ours, ...outside].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
  return { hits: all.slice(0, limit), more: Math.max(0, all.length - limit) }
}
