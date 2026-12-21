/**
 * "THIS CAPTION ALREADY WENT OUT TODAY" — a warning at booking, never a block (21 Dec 2026).
 *
 * Alia's reel went out at 4 pm with the old file; Joy booked it again and it went out twice on TikTok and
 * Facebook. A second booking of the same words on the same network within a day is nearly always that.
 * Pure: the caller hands in the client's publish jobs.
 */
export type RepeatJob = {
  id: string
  post_id?: string | null
  client_id?: string | null
  status: string
  caption?: string | null
  targets?: unknown
  scheduled_for?: string | null
  published_at?: string | null
  updated_at?: string | null
}

const DAY_MS = 24 * 3_600_000
const LIVE = ['scheduled', 'published', 'duplicate', 'queued', 'publishing']

/** Words compared without case, spacing or trailing punctuation differences. */
export function captionKey(caption: string | null | undefined): string {
  return String(caption ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

const NAMES: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn', twitter: 'X',
  youtube: 'YouTube', threads: 'Threads', pinterest: 'Pinterest', bluesky: 'Bluesky', reddit: 'Reddit',
}

function timeWords(iso: string, now: Date, timeZone: string): string {
  const d = new Date(iso)
  const day = (x: Date) => x.toLocaleDateString('en-AU', { timeZone })
  const time = d.toLocaleTimeString('en-AU', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').toLowerCase()
  const when = day(d) === day(now) ? 'today' : d.getTime() < now.getTime() ? 'yesterday' : 'tomorrow'
  return `${when} at ${time}`
}

/**
 * The warning sentence, or null. `at` is when the new booking goes (now when null).
 * Jobs of the same post are ignored — a post meeting its own booking is not a repeat.
 */
export function repeatCaptionWarning(input: {
  caption: string
  platforms: readonly string[]
  postId: string
  clientId: string
  at: string | null
  jobs: readonly RepeatJob[]
  now: Date
  timeZone?: string
}): string | null {
  const key = captionKey(input.caption)
  if (!key) return null
  const at = input.at ? Date.parse(input.at) : input.now.getTime()
  const tz = input.timeZone || 'Australia/Melbourne'
  const hits: { platform: string; when: string; ms: number }[] = []
  for (const j of input.jobs) {
    if (j.client_id !== input.clientId || (j.post_id && j.post_id === input.postId)) continue
    if (!LIVE.includes(j.status)) continue
    if (captionKey(j.caption) !== key) continue
    const when = j.published_at || j.scheduled_for || j.updated_at
    if (!when) continue
    const ms = Date.parse(when)
    if (!Number.isFinite(ms) || Math.abs(ms - at) > DAY_MS) continue
    const theirs = Array.isArray(j.targets) ? j.targets.map(t => String((t as { platform?: unknown })?.platform ?? '')) : []
    for (const p of theirs) if (input.platforms.includes(p)) hits.push({ platform: p, when, ms })
  }
  if (hits.length === 0) return null
  hits.sort((a, b) => a.ms - b.ms)
  const first = hits[0]
  const gone = first.ms <= input.now.getTime()
  const name = NAMES[first.platform] ?? first.platform
  return `This caption already ${gone ? 'went out' : 'is booked'} on ${name} ${timeWords(first.when, input.now, tz)} — check this isn't a double post.`
}
