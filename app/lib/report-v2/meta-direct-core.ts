/**
 * THE REPORT, STRAIGHT FROM META (the owner, 4 Dec 2026: "in reports, if a Meta account is connected, override it with
 * that … for FB and Instagram … Luxe Laser Instagram and FB should be showing those numbers").
 *
 * A client connected through our own Meta app (MD App, md-app.ts) has their Instagram account and Facebook Page read
 * by Meta's own Graph API, on their own connection. That is the same place the Instagram app's Insights screen reads
 * from: no copy in between (Zernio's was hours old, and once badly off), and nothing hidden from it (the public
 * scrapers were refused 8 of Luxe Laser's 20 November posts as age restricted).
 *
 * HOW IT IS LAID IN. The report's numbers are worked out by `normaliseAccount` from answers in Zernio's shape. So
 * Meta's answers are turned into that shape here and put in the place of Zernio's before the working out, and every
 * rule and check downstream applies to them unchanged. What Meta cannot give is left as it was.
 *
 * TWO LIMITS OF META'S, said on the report when they bite:
 *   - Instagram account insights take at most 30 days between `since` and `until`. A 31-day month is read in two
 *     pieces and added, which is right for counts (views, likes…) and WRONG for people (reach, accounts engaged: the
 *     same person in both pieces would count twice), so those two are read for the month's last 30 days only.
 *   - A Facebook Page's "people reached" is given per day; adding days counts a person once per day they came back.
 *     Meta's own 28-day figure, ending on the month's last day, is used instead and named as that.
 *
 * EVERY MONTH META WILL ANSWER FOR (the owner, 4 Dec 2026, on last month still being Zernio's: "why are we not doing
 * this?"). The November floor that the scraper has does not apply here: Meta holds the account's own history, so a
 * connected client's earlier months, and the "last month" beside each figure, are read from Meta too. A month Meta
 * refuses (too far back) keeps what the report had.
 *
 * Pure: time windows and shapes. No I/O.
 */

export const META_DIRECT_FROM = ''
const DAY = 86400
export const IG_MAX_WINDOW_S = 30 * DAY

/** the Instagram account metrics a month's report shows, by Meta's names; `unique` = people, never added across windows */
export const IG_MONTH_METRICS = ['views', 'reach', 'total_interactions', 'profile_views', 'profile_links_taps', 'likes', 'comments', 'shares', 'saves', 'accounts_engaged', 'replies', 'reposts', 'website_clicks'] as const
export const IG_UNIQUE_METRICS: readonly string[] = ['reach', 'accounts_engaged']
export const IG_POST_METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions'] as const

/** the UTC second a wall-clock midnight falls on in a time zone ('2026-11-01' in Australia/Melbourne → 31 Oct 13:00Z) */
export function zoneMidnight(day: string, zone: string): number {
  const guess = Date.parse(`${day}T00:00:00Z`)
  const wall = (ms: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]))
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`)
  }
  // two passes settle a daylight-saving edge
  let ms = guess - (wall(guess) - guess)
  ms = guess - (wall(ms) - ms)
  return Math.floor(ms / 1000)
}

/** a calendar month ('YYYY-MM') in a zone: its first second and the first second of the next month */
export function monthWindow(month: string, zone: string): { since: number; until: number; days: number } {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  const since = zoneMidnight(`${month}-01`, zone), until = zoneMidnight(`${next}-01`, zone)
  return { since, until, days: Math.round((until - since) / DAY) }
}

/** a month still running stops at now */
export const cappedAt = (w: { since: number; until: number }, nowS: number) => ({ since: w.since, until: Math.min(w.until, nowS) })

/** the window cut into pieces Meta accepts (≤ 30 days each), for the metrics that are counts */
export function countWindows(w: { since: number; until: number }): { since: number; until: number }[] {
  const out: { since: number; until: number }[] = []
  for (let s = w.since; s < w.until; s += IG_MAX_WINDOW_S) out.push({ since: s, until: Math.min(s + IG_MAX_WINDOW_S, w.until) })
  return out
}

/** the one window for the metrics that are people: the whole month when it fits, else its last 30 days */
export function peopleWindow(w: { since: number; until: number }): { since: number; until: number; whole: boolean } {
  const whole = w.until - w.since <= IG_MAX_WINDOW_S
  return { since: whole ? w.since : w.until - IG_MAX_WINDOW_S, until: w.until, whole }
}

type Row = { name?: unknown; total_value?: { value?: unknown; breakdowns?: unknown }; values?: unknown }
const rowsOf = (json: unknown): Row[] => (Array.isArray((json as { data?: unknown })?.data) ? (json as { data: Row[] }).data : [])
const numberOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)

/** one Graph insights answer → metric → number (a `total_value`, or the sum of `values`) */
export function metricValues(json: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  for (const r of rowsOf(json)) {
    if (typeof r.name !== 'string') continue
    const total = numberOf(r.total_value?.value)
    if (total != null) { out[r.name] = total; continue }
    if (Array.isArray(r.values)) {
      const nums = r.values.map(v => numberOf((v as { value?: unknown })?.value)).filter((n): n is number => n != null)
      if (nums.length) out[r.name] = nums.reduce((a, b) => a + b, 0)
    }
  }
  return out
}

/** the latest of a metric's `values` (a 28-day figure is given once per day; the last one is the one that ends on `until`) */
export function lastValue(json: unknown, metric: string): number | null {
  const r = rowsOf(json).find(x => x.name === metric)
  if (!r || !Array.isArray(r.values) || !r.values.length) return null
  return numberOf((r.values[r.values.length - 1] as { value?: unknown })?.value)
}

/** a breakdown answer (`breakdown=follow_type`) → the rows normaliseAccount reads: [{ dimension, value }] */
export function breakdownRows(json: unknown, metric: string): { dimension: string; value: number }[] {
  const r = rowsOf(json).find(x => x.name === metric)
  const groups = Array.isArray(r?.total_value?.breakdowns) ? r!.total_value!.breakdowns as { results?: unknown }[] : []
  const out: { dimension: string; value: number }[] = []
  for (const g of groups) for (const x of Array.isArray(g?.results) ? g.results as { dimension_values?: unknown; value?: unknown }[] : []) {
    const dim = Array.isArray(x.dimension_values) ? String(x.dimension_values[0] ?? '') : ''
    const v = numberOf(x.value)
    if (dim && v != null) out.push({ dimension: dim, value: v })
  }
  return out
}

/** breakdown rows from several windows, added by dimension */
export function addRows(lists: readonly { dimension: string; value: number }[][]): { dimension: string; value: number }[] {
  const sum = new Map<string, number>()
  for (const l of lists) for (const r of l) sum.set(r.dimension, (sum.get(r.dimension) ?? 0) + r.value)
  return [...sum].map(([dimension, value]) => ({ dimension, value }))
}

/**
 * INSTAGRAM'S MONTH, in the shape Zernio's account-insights answer has (`{ metrics: { views: n, … } }`): the counts
 * added over the count windows, the people metrics from the one people window.
 */
export function igMonthAsZernio(counts: readonly unknown[], people: unknown): { metrics: Record<string, number> } {
  const metrics: Record<string, number> = {}
  for (const piece of counts) for (const [k, v] of Object.entries(metricValues(piece))) if (!IG_UNIQUE_METRICS.includes(k)) metrics[k] = (metrics[k] ?? 0) + v
  for (const [k, v] of Object.entries(metricValues(people))) if (IG_UNIQUE_METRICS.includes(k)) metrics[k] = v
  return { metrics }
}

/** a breakdown, in Zernio's shape: `{ metrics: { [metric]: { breakdowns: [{ dimension, value }] } } }` */
export const breakdownAsZernio = (metric: string, rows: { dimension: string; value: number }[]) => ({ metrics: { [metric]: { breakdowns: rows } } })

/** one post's insights → the analytics fields the report reads (Meta says `saved`, the report says `saves`) */
export function postAnalytics(json: unknown): Record<string, number> {
  const v = metricValues(json)
  const out: Record<string, number> = {}
  for (const [from, to] of [['views', 'views'], ['reach', 'reach'], ['likes', 'likes'], ['comments', 'comments'], ['shares', 'shares'], ['saved', 'saves']] as const) if (v[from] != null) out[to] = v[from]
  return out
}

/** the shortcode in an Instagram permalink */
export function codeOf(link: string | null | undefined): string | null {
  const m = /instagram\.com\/(?:[^/?#]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i.exec(String(link ?? ''))
  return m ? m[1] : null
}

/** what to say on the report about a month's people figures */
export function peopleNote(month: string, w: { whole: boolean; since: number; until: number }, zone: string): string | null {
  if (w.whole) return null
  const day = (s: number) => new Intl.DateTimeFormat('en-AU', { timeZone: zone, day: 'numeric', month: 'short' }).format(new Date(s * 1000))
  return `Instagram gives "accounts reached" and "accounts engaged" for 30 days at most, so for this 31-day month they cover ${day(w.since)} to ${day(w.until - 1)}; every other figure is the whole month`
}
