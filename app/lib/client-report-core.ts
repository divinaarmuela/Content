/**
 * THE MONTHLY CLIENT REPORT — the pure half (the owner, 26 Oct 2026: "we need to build a client reporting page", from
 * the team's "Monthly Client Reports Guide"). One report per client per month, 1st to last day. Every figure comes
 * from the client's own accounts through Zernio (client-report.ts), never typed — the guide's warning that "Claude has
 * previously presented incorrect figures" is answered by never asking a person or the AI for a number. Claude writes
 * the analysis from those figures with the guide's own prompt; the team edits it, adds their own strategy and pillars,
 * ticks the guide's checks, and downloads the PDF.
 *
 * WHO: super admins, and account managers for their own clients. Deleting a saved report is a super admin's only.
 *
 * Pure: months, shaping, the prompt, the rules. No I/O.
 */

export type MonthKey = string // 'YYYY-MM'

export function isMonthKey(v: unknown): v is MonthKey {
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
}

/** first and last day of the month, 'YYYY-MM-DD' */
export function monthRange(m: MonthKey): { from: string; to: string } {
  const [y, mo] = m.split('-').map(Number)
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` }
}

export function previousMonth(m: MonthKey): MonthKey {
  const [y, mo] = m.split('-').map(Number)
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
}

export function monthLabel(m: MonthKey): string {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** the months a report can be made for: the last 12, newest first, ending with the current one */
export function recentMonths(now: Date, n = 12): MonthKey[] {
  const out: MonthKey[] = []
  let y = now.getUTCFullYear(), mo = now.getUTCMonth() + 1
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(mo).padStart(2, '0')}`)
    mo--; if (mo === 0) { mo = 12; y-- }
  }
  return out
}

/** the report's id: one per client per month */
export const reportId = (clientId: string, m: MonthKey) => `${clientId}_${m}`

/* ── who ─────────────────────────────────────────────────────────────────── */

export function mayOpenReports(role: string | null | undefined): boolean {
  return role === 'super_admin' || role === 'account_manager'
}
export function mayDeleteReport(role: string | null | undefined): boolean {
  return role === 'super_admin'
}

/* ── the figures ─────────────────────────────────────────────────────────── */

export type Breakdown = { label: string; value: number; pct: number }
export type TopPost = {
  id: string
  platform: string
  publishedAt: string | null
  url: string | null
  thumbnail: string | null
  caption: string
  format: string | null
  views: number; reach: number; likes: number; comments: number; shares: number; saves: number
  engagementRate: number | null
  /** Instagram's own per-post signals (27 Oct 2026, the post breakdowns): a reel's length, its average watch time,
   *  the share who skipped it in the first 3 seconds (Meta's estimate), and the follows a feed post brought */
  durationSec?: number | null
  avgWatchMs?: number | null
  skipRate?: number | null
  follows?: number | null
  profileVisits?: number | null
  /** a carousel's slide count, and the first slides' pictures */
  slides?: number | null
  images?: string[]
}
export type PlatformFigures = {
  platform: ReportPlatform
  handle: string | null
  /** the account's own profile picture, as Zernio gives it, kept as our copy (19 Nov 2026) */
  avatar?: string | null
  followers: { start: number | null; end: number | null; previousEnd: number | null; gained: number | null
    /** what the month before gained, as Zernio gives it (5 Nov 2026: "each month compared to the previous month") */
    previousGained?: number | null
    /** Instagram only: its follows and unfollows in the month, and the first day Zernio has them (5 Nov 2026) */
    followsIn?: number | null; unfollowsOut?: number | null; trackedFrom?: string | null }
  views: number | null
  reach: number | null
  interactions: number | null
  /** what the account totals count (the owner, 5 Nov 2026: "for reports it's whatever for that month"):
   *  'month' = views, reach and interactions that happened DURING the month, on any post (Zernio's day-by-day);
   *  'posts' = what the month's own posts have had so far (only where the platform gives nothing day by day) */
  countedAs?: 'month' | 'posts'
  /** the interactions' own parts as the platform gave them (5 Nov 2026) */
  interactionParts?: { likes: number | null; comments: number | null; shares: number | null; saves: number | null }
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  profileVisits: number | null
  linkTaps: number | null
  /** % of views from people who follow the account, and from those who don't */
  viewsFromFollowers: number | null
  viewsFromNonFollowers: number | null
  previous: { views: number | null; reach: number | null; interactions: number | null }
  daily: { date: string; views: number; engagement: number; followersGained: number }[]
  topPosts: TopPost[]
  posts: number
}
export type Audience = {
  /** when it was read — Instagram only gives "this month", so a past month shows its month-end snapshot or nothing */
  asOf: string | null
  // NO GENDER (the owner, 26 Oct 2026: "ignore the gender check, remove it, it will not work") — read, shown,
  // printed and sent to the writer nowhere; a month saved before then keeps it in the database, unused
  age: Breakdown[]
  cities: Breakdown[]
  countries: Breakdown[]
  /** WHO ENGAGED THIS MONTH, not just who follows (the owner, 26 Oct 2026) — Instagram's engaged-audience breakdown */
  engaged?: { age: Breakdown[]; cities: Breakdown[]; countries: Breakdown[] } | null
}
/** one of the month's posts, for the "Posts in this report" picker; `byMdm` = published through our app */
export type CandidatePost = {
  id: string; platform: string; publishedAt: string | null; url: string | null; thumbnail: string | null
  caption: string; format: string | null; views: number; byMdm: boolean
  /** the post's other numbers (read from 5 Nov 2026; an older month has views only) */
  reach?: number; likes?: number; comments?: number; shares?: number; saves?: number
}
/** RAISE WHEN HOW THE FIGURES ARE READ CHANGES: a month saved under an older one is read again on its next open
 *  (5 Nov 2026: stories were saved as "video" and ranked as blank top posts until someone pressed Read again) */
export const REPORT_DATA_VERSION = 11
export type ReportData = {
  /** the client's logo for the report's cover: the profile picture of their first account (19 Nov 2026) */
  logo?: string | null
  /** REPORT_DATA_VERSION the figures were read under; unset = before 5 Nov 2026 */
  v?: number
  /** every post of the month on each account, marked when MD Media published it (5 Nov 2026) */
  candidates?: CandidatePost[]
  clientId: string
  clientName: string
  industry: string | null
  month: MonthKey
  fetchedAt: string
  platforms: PlatformFigures[]
  audience: Audience | null
  /** what could not be read, in words — shown on the page, never silently empty */
  gaps: string[]
}

/** counts to labelled shares, biggest first, top N */
export function toBreakdown(rows: readonly { dimension?: unknown; value?: unknown }[] | null | undefined, top = 10, rename: (s: string) => string = s => s): Breakdown[] {
  const clean = (rows ?? []).map(r => ({ label: rename(String(r.dimension ?? '')), value: Number(r.value) || 0 })).filter(r => r.label && r.value > 0)
  const total = clean.reduce((n, r) => n + r.value, 0)
  return clean.sort((a, b) => b.value - a.value).slice(0, top).map(r => ({ ...r, pct: total ? Math.round((r.value / total) * 1000) / 10 : 0 }))
}


/** a change in words and a sign: "+12%" / "−8%" / "new" / null when there is nothing to compare */
export function change(now: number | null | undefined, before: number | null | undefined): { text: string; up: boolean } | null {
  if (now == null || before == null) return null
  // LAST MONTH'S 0 IS NOT A COMPARISON (5 Nov 2026, Capila's Facebook: views 27 "new vs last month (0)" — Zernio gave
  // 0 for September because it did not count views then, not because nobody watched). No percentage against 0.
  if (before === 0) return null
  // NOR ACROSS A LOSS (8 Dec 2026, MGMT's November: 266 followers lost against 18 lost read "+1378%"). A percentage of a
  // negative number says the opposite of what happened; the two figures side by side say it plainly.
  if (now < 0 || before < 0) return null
  const pct = Math.round(((now - before) / before) * 100)
  return { text: `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`, up: pct >= 0 }
}

export function fmt(n: number | null | undefined): string {
  if (n == null) return '—'
  return n.toLocaleString('en-AU')
}

/* ── the written report ──────────────────────────────────────────────────── */

export type ReportChecks = Record<string, boolean>
/** the guide's Step 3, one tick each — the PDF is ready when every one is ticked */
export const REVIEW_CHECKS: { key: string; words: string }[] = [
  { key: 'figures', words: 'Every figure matches the data on this page' },
  { key: 'period', words: 'The reporting period is right' },
  { key: 'top', words: 'The top performing content is right' },
  { key: 'brand', words: 'The language suits the client’s brand and industry' },
  { key: 'realistic', words: 'The recommendations are realistic and relevant' },
  { key: 'no_ads', words: 'No advertising commentary (unless the client runs ads)' },
  { key: 'own', words: 'Our own analysis, pillars and next month’s focus are added' },
]

/** one earlier version of the written report, kept when it is rebuilt or edited */
export type ReportVersion = {
  body: string; objective: string | null; notes: string | null
  /** that version as the editor's document, when it had been edited as one (19 Nov 2026, report-doc.ts) */
  body_doc?: string | null
  written_at: string | null; written_by: string | null
  edited_at: string | null; edited_by: string | null
  replaced_at: string; replaced_by: string
}
export const HISTORY_KEEP = 30

/** the history with the CURRENT body added on top — called before anything replaces it; nothing to keep, unchanged */
export function keepVersion(cur: { body?: string | null; body_doc?: string | null; objective?: string | null; notes?: string | null; generated_at?: string | null; generated_by?: string | null; updated_at?: string | null; updated_by?: string | null; history?: unknown } | null | undefined, by: string, now: string): ReportVersion[] {
  const before = Array.isArray(cur?.history) ? (cur!.history as ReportVersion[]) : []
  if (!cur?.body || !cur.body.trim()) return before
  const v: ReportVersion = {
    body: cur.body, ...(cur.body_doc ? { body_doc: cur.body_doc } : {}), objective: cur.objective ?? null, notes: cur.notes ?? null,
    written_at: cur.generated_at ?? null, written_by: cur.generated_by ?? null,
    edited_at: cur.updated_at ?? null, edited_by: cur.updated_by ?? null,
    replaced_at: now, replaced_by: by,
  }
  return [v, ...before].slice(0, HISTORY_KEEP)
}

export function readHistory(raw: unknown): ReportVersion[] {
  return Array.isArray(raw) ? raw.filter((v): v is ReportVersion => !!v && typeof (v as ReportVersion).body === 'string') : []
}

export function allChecked(checks: ReportChecks | null | undefined): boolean {
  return REVIEW_CHECKS.every(c => checks?.[c.key] === true)
}

/**
 * THE GUIDE'S PROMPT, with the figures from the page — not pasted by a person, so nothing is copied wrong. The
 * objective, the team's notes and the shoot concepts already planned (the guide: "add these concepts in the report")
 * are the only free text.
 */
export function reportPrompt(input: {
  data: ReportData
  objective: string
  notes: string
  shootConcepts: string[]
  previousReport: string | null
  /** the month's post breakdowns, as lines (post-breakdown-core.ts breakdownLines) */
  breakdowns?: string[]
  /** the posts the team picked for this report (5 Nov 2026); unset = every post */
  included?: ReadonlySet<string> | null
}): { system: string; user: string } {
  const { data } = input
  const platforms = data.platforms.map(p => platformLabel(p.platform)).join(' and ') || 'Instagram'
  // only what was read: today's count and the month's gain (5 Nov 2026)
  const followers = data.platforms.map(p => `${platformLabel(p.platform)}: ${p.followers.start != null && p.followers.end != null ? `${fmt(p.followers.start)} at the start of the month, ${fmt(p.followers.end)} at the end, ` : ''}${p.followers.gained == null ? 'gain not available' : `${p.followers.gained >= 0 ? '+' : ''}${fmt(p.followers.gained)} gained in ${monthLabel(data.month)}`}${p.followers.previousGained != null ? ` (the month before: ${p.followers.previousGained >= 0 ? '+' : ''}${fmt(p.followers.previousGained)})` : ''}`).join('; ')
  const { from, to } = monthRange(data.month)
  const system = [
    'You write monthly social media reports for MD Media, a Melbourne content agency, for its clients.',
    'Every figure you use must come from the JSON analytics provided. Never invent, round differently or estimate a number; if a figure is missing, say it was not available.',
    'Write in plain Australian English. Do not use dashes as punctuation anywhere in the report.',
    'Whenever you name a post, link it in Markdown as [a few words about the post](its url), using only the url given for that post in the data. Never write a link that is not in the data; a post without a url is named without one.',
    // the owner, 4 Dec 2026: "things that didn't work, why does it include stories". Said as a rule, with the order not to
    // repeat it: said among the things to analyse, the model wrote the rule itself into the report as a sentence
    'RULES TO FOLLOW SILENTLY (never repeat, quote or explain a rule in the report): (1) Never list a story under What underperformed and never compare a story with a reel, carousel or image. Do not mention stories at all unless the figures given include story numbers. (2) Every number is written in digits exactly as given (34, 10,057, 40%), never spelled out in words, and every table asked for is kept. (3) The one exception to a number: a Facebook carousel or image post has no views figure, so in that one cell write not given in place of a number, and do not describe that post as having no views.',
    'Format the report in Markdown with these sections, in this order: Summary, Key insights, Top performing content, What underperformed, Content themes and formats, Audience, Follower growth, Benchmark comparison, Content gaps, Strategy for next month, Content pillars (with a % split), Content ideas (10 to 20).',
    // THE REPORT'S LOOK (the owner, 19 Nov 2026, after the Basfoods report): section headings and tables are what the
    // page, the PDF and the portal draw in the report's blue (report-look.ts), so the writer is asked for them
    'Start every section with a single # heading. Inside a section, use a ### heading for each named post, pillar or sub-topic.',
    'Use a Markdown table wherever posts, months or pillars are set side by side: Top performing content (columns: #, Post, Views, Interactions, and any other figure the data gives for every post listed), Benchmark comparison (columns: Metric, last month, this month, Change), and Content pillars (columns: %, Pillar, What it covers, Why). Keep every table cell to one short line with no line breaks, and put the explanation in sentences under the table. A post named in a table is linked the same way as anywhere else.',
  ].join('\n')
  const user = [
    'Data Analytics prompts, Analyse this social media performance dataset.',
    '',
    'Context:',
    `Client: ${data.clientName}`,
    `Industry: ${data.industry || 'not recorded'}`,
    `Platform: ${platforms}`,
    `Followers: ${followers}`,
    `Time period: ${from} to ${to} (${monthLabel(data.month)})`,
    `Objective: ${input.objective || 'growth and engagement'}`,
    '',
    'I want you to analyse:',
    'Top-performing content and why it worked',
    'Underperforming content and why it failed',
    'Content themes and patterns',
    'Format performance',
    'Audience behaviour',
    'Follower conversion patterns',
    'Benchmark: Compare this account to top creators in the same niche',
    'Highlight the gap vs high-performing accounts',
    '',
    'Output:',
    'Key insights', 'Audience segmentation', 'Content gaps', 'Benchmark comparison', 'Strategy recommendations', 'Content pillars with % split', '10–20 content ideas',
    '',
    'Be direct, opinionated, and avoid generic advice.',
    "Do not include ads in here just social media report, so don't mention budgets for ads, unless it is needed, and strategy wise keep it realistic. Please don't add dashes to the report. Keep in mind we do content month by month not weekly, anything you suggest will be the focus for next month not weekly, a strategy we keep in place for next month. Remember we do content for both Instagram and Facebook and don't suggest doing different content based on each platform. Compare followers from this month to last, the actual final number, so we know. Don't say things like \"Retire static image posts, or rebuild them as short reels\" as clients pay us to do graphics too; these work as fillers and to engage with current followers and build trust, instead give insights on what carousels could work better or different angles.",
    ...(input.shootConcepts.length ? ['', 'Shoot concepts already planned for next month (align the strategy and ideas with these):', ...input.shootConcepts.map(c => `• ${c}`)] : []),
    ...(input.notes.trim() ? ['', 'Notes from the team (take these into account):', input.notes.trim()] : []),
    ...(input.previousReport ? ['', 'Last month’s report for this client, for continuity of structure and to compare against:', input.previousReport.slice(0, 20000)] : []),
    ...(input.breakdowns ?? []),
    ...includedLines(data, input.included ?? null),
    ...(data.platforms.some(p => p.platform === 'tiktok' || p.platform === 'linkedin')
      ? ['', `This report also covers ${data.platforms.filter(p => p.platform === 'tiktok' || p.platform === 'linkedin').map(p => platformLabel(p.platform)).join(' and ')}. Report on each of these accounts in its own right (its posts, what worked, its followers) alongside Instagram and Facebook.`]
      : []),
    // REACH WHERE THERE IS NO VIEW COUNT, FOR EVERY CLIENT (9 Dec 2026): this was part of the TikTok/LinkedIn line above, so
    // a client with Instagram and Facebook only never got it and a Page of carousels was written up as "0 views"
    '', 'Facebook and LinkedIn give no view count for a picture or a carousel, only how many people it reached. For a post whose views are 0 and whose reach is above 0, use its reach and say "reached": never write "0 views" for it and never call it unseen. Videos and reels have views: use views for those. In a table that lists both kinds, head the column "Views or reach" and put the reach figure for the posts that have no view count.',
    '',
    'With the following analytics below:',
    // an older month's audience may still carry a gender split — it is never sent
    JSON.stringify(data, (k, v) => (k === 'gender' ? undefined : v), 1),
  ].join('\n')
  return { system, user }
}

/**
 * THE WRITTEN REPORT AS HTML — a small, safe Markdown: headings, bullet and numbered lists, bold, italics, tables and
 * paragraphs. Everything is escaped first, so nothing the AI or a person wrote can become markup of its own.
 */
export function reportHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // LINKS (the owner, 2 Nov 2026: "provide hyperlinks in the pdf or the summary … so its easy to click"): [words](https://…)
  // opens the post; only http(s) addresses, escaped like everything else, so no link can carry script
  // A PERSON'S OWN STARS AND BRACKETS (19 Nov 2026, the report editor — report-markdown.ts): `\*`, `\[`, `\|` and the
  // like are that character as typed, never formatting — set aside before anything is read, put back at the end
  const inline = (s: string) => esc(s)
    .replace(/\\([\\*[\]|#•.)(-])/g, (_, c: string) => `${c.charCodeAt(0)}`)
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>')
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(\d+)/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/​/g, '')
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let para: string[] = []
  let table: string[][] = []
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = [] } }
  const flushList = () => { if (list) { out.push(`</${list}>`); list = null } }
  const flushTable = () => {
    if (!table.length) return
    const [head, ...rows] = table
    out.push(`<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    table = []
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flushPara(); flushList()
      const cells = line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim())
      if (!cells.every(c => /^:?-{2,}:?$/.test(c))) table.push(cells)
      continue
    }
    flushTable()
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) { flushPara(); flushList(); const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue }
    const li = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/)
    if (li) {
      flushPara()
      const kind = li[1] ? 'ol' : 'ul'
      if (list !== kind) { flushList(); out.push(`<${kind}>`); list = kind }
      out.push(`<li>${inline(li[2])}</li>`)
      continue
    }
    if (!line.trim()) { flushPara(); flushList(); continue }
    flushList()
    para.push(line.trim())
  }
  flushPara(); flushList(); flushTable()
  return out.join('\n')
}

/**
 * A SAVED REPORT'S FIGURES, WHOLE. The database keeps no empty list (an empty `gaps`, a platform's empty `topPosts` or
 * `daily` come back missing — live, 26 Oct 2026: Justin's October crashed reading `gaps.length`), so every list is put
 * back before anything reads it.
 */
export function readReportData(raw: unknown): ReportData | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Partial<ReportData>
  const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : [])
  const a = d.audience as Partial<Audience> | null | undefined
  return {
    clientId: String(d.clientId ?? ''), clientName: String(d.clientName ?? ''), industry: d.industry ?? null,
    month: String(d.month ?? ''), fetchedAt: String(d.fetchedAt ?? ''),
    gaps: list<string>(d.gaps),
    candidates: list<CandidatePost>(d.candidates),
    v: typeof d.v === 'number' ? d.v : undefined,
    logo: typeof d.logo === 'string' && d.logo ? d.logo : null,
    audience: a ? {
      asOf: a.asOf ?? null, age: list(a.age), cities: list(a.cities), countries: list(a.countries),
      engaged: a.engaged ? { age: list(a.engaged.age), cities: list(a.engaged.cities), countries: list(a.engaged.countries) } : null,
    } : null,
    platforms: list<Partial<PlatformFigures>>(d.platforms).map(p => ({
      ...(p as PlatformFigures),
      followers: { start: null, end: null, previousEnd: null, gained: null, ...(p.followers ?? {}) },
      previous: { views: null, reach: null, interactions: null, ...(p.previous ?? {}) },
      daily: list(p.daily),
      topPosts: list(p.topPosts),
      posts: Number(p.posts ?? 0),
    })),
  }
}

/* ── HOW SETTLED A MONTH'S FIGURES ARE (the owner, 2 Nov 2026: "can we specify this in the report dashboard") ──
 * Zernio's own freshness (its docs, read 2 Nov 2026): likes and comments are up to an hour old; reach and views come
 * from Instagram about a day behind; follower counts refresh once a day. So a month's figures keep moving until about
 * two days after it ends. A month still running is not compared with last month: one day of November against all of
 * October read "−96% views" on Jordan Wilson's report. */

export const SETTLE_DAYS = 2

export const FRESHNESS: readonly { what: string; how: string }[] = [
  { what: 'Likes, comments, shares, saves', how: 'up to an hour behind' },
  { what: 'Views and accounts reached', how: 'about a day behind (Instagram sends them late)' },
  { what: 'Followers', how: 'counted once a day' },
]

export type MonthState =
  | { kind: 'running'; settlesOn: string }
  | { kind: 'settling'; settlesOn: string }
  | { kind: 'final'; settlesOn: string; readEarly: boolean }

/** the day (YYYY-MM-DD) a month's figures are complete: SETTLE_DAYS after its last day */
export function settlesOn(m: MonthKey): string {
  const { to } = monthRange(m)
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + SETTLE_DAYS)
  return d.toISOString().slice(0, 10)
}

/** where a month stands on `today` (YYYY-MM-DD, Melbourne), and whether its saved figures were read before it settled */
export function monthState(m: MonthKey, today: string, fetchedAt?: string | null): MonthState {
  const on = settlesOn(m)
  if (today <= monthRange(m).to) return { kind: 'running', settlesOn: on }
  if (today < on) return { kind: 'settling', settlesOn: on }
  const readDay = fetchedAt ? melbourneDay(new Date(fetchedAt)) : null
  return { kind: 'final', settlesOn: on, readEarly: !!readDay && readDay < on }
}

/** a moment as its Melbourne calendar day, YYYY-MM-DD */
export function melbourneDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/* THE POSTS IN THIS REPORT (the owner, 5 Nov 2026: "showcase these posts are included, add any more, and then it
 * will do it"). The report is about the posts MD Media made: those published through the app start ticked, and the
 * team may tick any other post of the month to add it. The account's own totals stay as context. */

/** the ticked ids: what the team saved, else MD Media's own posts, else (none published through us) every post */
export function includedIds(saved: unknown, candidates: readonly CandidatePost[]): Set<string> {
  if (Array.isArray(saved)) return new Set(saved.map(String))
  const ours = candidates.filter(c => c.byMdm)
  return new Set((ours.length ? ours : candidates).map(c => c.id))
}

/** the picked posts, for the writer: which they are, and what to do with them */
export function includedLines(data: ReportData, included: ReadonlySet<string> | null): string[] {
  const all = data.candidates ?? []
  if (!included || !all.length) return []
  const picked = all.filter(c => included.has(c.id))
  if (!picked.length) return []
  return [
    '',
    `The posts this report is about (${picked.length} of the month's ${all.length}): the content MD Media made for the client, plus any the team added. Base Top performing content, What underperformed, Content themes and formats and the strategy on THESE posts. The account totals in the data are the whole account, for context only; never present them as these posts' results.`,
    ...picked.map(c => `- ${c.platform} ${(c.publishedAt ?? '').slice(0, 10)} ${c.format ?? ''} | ${c.views} views${c.byMdm ? '' : ' | added by the team'}${c.url ? ` | ${c.url}` : ''} | "${c.caption.slice(0, 140).replace(/\s+/g, ' ')}"`),
  ]
}

/* THE ACCOUNTS IN A REPORT (5 Nov 2026) ── Instagram and Facebook by default; TikTok and LinkedIn when connected and
 * ticked. What is ticked is what the written report, the PDF and the client's portal show. */
export type ReportPlatform = 'instagram' | 'facebook' | 'tiktok' | 'linkedin'
export const REPORT_PLATFORMS: readonly ReportPlatform[] = ['instagram', 'facebook', 'tiktok', 'linkedin']
const LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn' }
export const platformLabel = (p: string): string => LABEL[p] ?? (p ? p[0].toUpperCase() + p.slice(1) : 'Post')
export const DEFAULT_PLATFORMS: readonly ReportPlatform[] = ['instagram', 'facebook']

/** the ticked platforms, among those connected: what the team saved, else Instagram and Facebook, else whatever there is */
export function includedPlatforms(saved: unknown, connected: readonly string[]): Set<string> {
  if (Array.isArray(saved)) return new Set(saved.map(String).filter(p => connected.includes(p)))
  const base = connected.filter(p => (DEFAULT_PLATFORMS as readonly string[]).includes(p))
  return new Set(base.length ? base : connected)
}

/** the month's figures with only the ticked accounts and their posts */
export function scopeData(data: ReportData, platforms: ReadonlySet<string>): ReportData {
  return {
    ...data,
    platforms: data.platforms.filter(p => platforms.has(p.platform)),
    candidates: (data.candidates ?? []).filter(c => platforms.has(c.platform)),
  }
}

/** a month's followers from the count NOW, what was gained after the month, and what the month gained (5 Nov 2026) */
export function monthFollowers(now: number | null, gainedSince: number, gainedInMonth: number | null): PlatformFigures['followers'] {
  if (now == null) return { start: null, end: null, previousEnd: null, gained: gainedInMonth }
  const end = now - gainedSince
  const start = gainedInMonth == null ? null : end - gainedInMonth
  return { start, end, previousEnd: start, gained: gainedInMonth }
}

/** WRITTEN FROM OLD FIGURES (5 Nov 2026): the text predates a correction to how the figures are read, so its numbers
 *  (followers, the comparisons with last month) may be wrong. Flagged, and kept off the client's portal, until rebuilt. */
export function writtenFromOldFigures(r: { body?: string | null; written_v?: unknown } | null | undefined): boolean {
  if (!r?.body) return false
  return typeof r.written_v !== 'number' || r.written_v < REPORT_DATA_VERSION
}

/* ── ONLY WHAT EACH PLATFORM GIVES (the owner, 5 Nov 2026: "show only what analytics are available for Instagram,
 * LinkedIn, Facebook and TikTok") ──
 * A number a platform does not give came back as 0 and was drawn as one (Facebook reels: 0 likes, 0 comments, which
 * Facebook never reports — Graph answers "nonexisting field (reactions)"). A number is shown for a platform and kind
 * of post only when some post of that platform and kind this month has it; otherwise it is left out, not drawn as 0. */
export type Stat = 'views' | 'reach' | 'likes' | 'comments' | 'shares' | 'saves'
export const STATS: readonly Stat[] = ['views', 'reach', 'likes', 'comments', 'shares', 'saves']
export const STAT_WORD: Record<Stat, [string, string]> = {
  views: ['view', 'views'], reach: ['person reached', 'people reached'], likes: ['like', 'likes'], comments: ['comment', 'comments'], shares: ['share', 'shares'], saves: ['save', 'saves'],
}
type StatPost = { platform: string; format?: string | null } & Partial<Record<Stat, number | null>>
export function postKindOf(format: string | null | undefined): 'story' | 'reel' | 'carousel' | 'image' {
  const f = String(format ?? '').toLowerCase()
  if (f === 'story') return 'story'
  if (/carousel|album/.test(f)) return 'carousel'
  if (/video|reel/.test(f)) return 'reel'
  return 'image'
}
const statKey = (p: StatPost) => `${p.platform}:${postKindOf(p.format)}`

/** which numbers each platform and kind of post actually gave this month */
export function availableStats(posts: readonly StatPost[]): Map<string, Set<Stat>> {
  const out = new Map<string, Set<Stat>>()
  for (const p of posts) {
    const k = statKey(p)
    const set = out.get(k) ?? new Set<Stat>()
    // A 0 IS NOT "NOT GIVEN" (5 Nov 2026, Anthony: "carousels … not given: saves" — Instagram gives saves, none of
    // his October carousels got one). Instagram gives every one of these for every post but an expired story.
    if (p.platform === 'instagram' && postKindOf(p.format) !== 'story') for (const s of STATS) set.add(s)
    // TikTok gives all six on every video; LinkedIn gives reach, likes, comments and shares on every post (views only on
    // text posts and personal-profile videos, so those still come from the posts; no saves at all)
    if (p.platform === 'tiktok') for (const s of STATS) set.add(s)
    if (p.platform === 'linkedin') for (const s of ['reach', 'likes', 'comments', 'shares'] as const) set.add(s)
    for (const s of STATS) if ((p[s] ?? 0) > 0) set.add(s)
    out.set(k, set)
  }
  return out
}

/** the numbers to show for this post: those its platform and kind give (never a 0 that means "not given") */
export function statsFor(post: StatPost, avail: Map<string, Set<Stat>> | null): Stat[] {
  const set = avail?.get(statKey(post))
  return STATS.filter(s => (set ? set.has(s) : (post[s] ?? 0) > 0))
}

/** the 1st of the month after (YYYY-MM-DD) */
export function nextMonthStart(m: MonthKey): string {
  const [y, mo] = m.split('-').map(Number)
  return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`
}

/** a month's followers from Zernio's counts on the 1sts: nothing worked out beyond the two differences */
export function followerMonth(start: number | null, end: number | null, prevStart: number | null): PlatformFigures['followers'] {
  return {
    start, end, previousEnd: start,
    gained: start != null && end != null ? end - start : null,
    previousGained: prevStart != null && start != null ? start - prevStart : null,
  }
}
