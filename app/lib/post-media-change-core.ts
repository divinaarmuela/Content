/**
 * WHAT HAPPENED TO A POST'S MEDIA, IN PLAIN WORDS (the owner, 21 Dec 2026: "the card's Log must mention if the media
 * has been changed, and who changed it"). Pure: two copies of a post's media in, one sentence out — or null when
 * nothing about the pictures, videos, their order or the cover changed (a caption-only save says nothing here).
 *
 * The engine (post-stage.ts afterLanded) compares the post before and after every move that lands, and writes one
 * `post_media_changes` row when this answers; the Log (api/posts/[id]/log) shows it beside the moves.
 */

export type MediaSlide = { url: string; type?: string | null }
export type MediaChannel = { slides?: readonly MediaSlide[] | null; thumbOffset?: number | null; thumbnailUrl?: string | null }
export type MediaSide = {
  slides: readonly MediaSlide[]
  per_channel: Record<string, MediaChannel | null | undefined>
}

export type MediaChangeRow = {
  id: string
  post_id: string
  rev: number
  actor_id: string | null
  at: string
  /** the words after "… by <name>", e.g. "replaced slide 2, added slide 5" */
  what: string
  /** the lead: "Media changed", "Cover changed", "Video replaced", "Media changed on Instagram only" */
  head: string
}

const PLATFORM_NAME: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', youtube: 'YouTube',
  twitter: 'X', threads: 'Threads', pinterest: 'Pinterest', bluesky: 'Bluesky', googlebusiness: 'Google Business',
}
export const platformName = (p: string): string => PLATFORM_NAME[p] ?? (p ? p[0].toUpperCase() + p.slice(1) : p)

const list = (n: number[]): string => n.length === 1 ? `slide ${n[0]}` : `slides ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`

/** The words for one list of slides against another; [] when the same. */
export function slideWords(before: readonly MediaSlide[], after: readonly MediaSlide[]): string[] {
  const a = before.map(s => String(s?.url ?? ''))
  const b = after.map(s => String(s?.url ?? ''))
  if (a.length === b.length && a.every((u, i) => u === b[i])) return []
  const inA = new Set(a), inB = new Set(b)
  const removedIdx: number[] = [], addedIdx: number[] = []
  a.forEach((u, i) => { if (!inB.has(u)) removedIdx.push(i) })
  b.forEach((u, i) => { if (!inA.has(u)) addedIdx.push(i) })
  // a file gone at the very place a new one now stands is a replacement
  const replaced: number[] = []
  for (const i of [...removedIdx]) {
    const j = addedIdx.indexOf(i)
    if (j >= 0) { replaced.push(i + 1); addedIdx.splice(j, 1); removedIdx.splice(removedIdx.indexOf(i), 1) }
  }
  const words: string[] = []
  if (replaced.length) words.push(`replaced ${list(replaced)}`)
  if (removedIdx.length) words.push(`removed ${list(removedIdx.map(i => i + 1))}`)
  if (addedIdx.length) words.push(`added ${list(addedIdx.map(i => i + 1))}`)
  // the files both keep, in a different order
  const keptA = a.filter(u => inB.has(u))
  const keptB = b.filter(u => inA.has(u))
  if (keptA.some((u, i) => u !== keptB[i])) words.push('changed the order')
  return words
}

const coverOf = (c: MediaChannel | null | undefined) => `${c?.thumbOffset ?? ''}|${c?.thumbnailUrl ?? ''}`

/**
 * The change, or null. `platformOf` names a channel's network (an account id → 'instagram'); unknown → the id.
 */
export function describeMediaChange(
  before: MediaSide, after: MediaSide, platformOf: (channel: string) => string | null = () => null,
): { head: string; what: string } | null {
  const main = slideWords(before.slides, after.slides)
  const own: { name: string; words: string[] }[] = []
  const covers: string[] = []
  const keys = [...new Set([...Object.keys(before.per_channel ?? {}), ...Object.keys(after.per_channel ?? {})])].sort()
  for (const k of keys) {
    const x = before.per_channel?.[k], y = after.per_channel?.[k]
    const name = platformName(platformOf(k) ?? k)
    const xs = x?.slides && x.slides.length ? x.slides : null
    const ys = y?.slides && y.slides.length ? y.slides : null
    if (xs || ys) {
      // own pictures set or cleared: compared against what the channel actually showed
      const w = slideWords(xs ?? before.slides, ys ?? after.slides)
      if (w.length) own.push({ name, words: w })
    }
    if (coverOf(x) !== coverOf(y)) covers.push(name)
  }
  if (!main.length && !own.length && !covers.length) return null

  const parts: string[] = main.length ? [main.join(', ')] : []
  for (const o of own) if (!main.length || o.words.join() !== main.join()) parts.push(`on ${o.name}: ${o.words.join(', ')}`)
  if (covers.length) parts.push(`changed the cover on ${covers.join(', ')}`)

  let head = 'Media changed'
  if (!main.length && !own.length) head = `Cover changed on ${covers.join(', ')}`
  else if (!main.length && own.length === 1 && !covers.length) head = `Media changed on ${own[0].name} only`
  else if (main.length === 1 && main[0] === 'replaced slide 1' && before.slides.length === 1 && after.slides.length === 1
    && String(after.slides[0]?.type ?? '') === 'video' && !own.length && !covers.length) head = 'Video replaced'
  // "Media changed on Instagram only" already says where: the words need not say it again
  const what = head.endsWith(' only') ? own[0].words.join(', ') : parts.join('; ')
  return { head, what }
}

/** The Log's sentence, e.g. "Media changed by Manal Rizwan — replaced slide 2, added slide 5". */
export const mediaChangeLine = (head: string, by: string, what: string): string =>
  head.startsWith('Cover changed') || head === 'Video replaced' ? `${head} by ${by}` : `${head} by ${by} — ${what}`
