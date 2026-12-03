/**
 * THE CLIENT'S RECENT COMMENTS, IN ONE LIST (12 Nov 2026, the owner: "add another view called comments … the recent
 * client comments … so the AM or quality check, super admins can see it"). Pure: rows in, rows out. A comment is the
 * client's when its author is the client; what they answered with it (Approved / Not approved) is read off the post.
 */
export type CommentIn = {
  id: string; post_id: string; client_id?: string | null; author_role?: string | null; author_name?: string | null
  body?: string | null; created_at?: string | null; version?: number | null
}
export type PostIn = {
  id: string; client_id: string; stage?: string | null; scheduled_for?: string | null; caption?: string | null
  source_item_id?: string | null; sent_version?: number | null
  client_review?: { verdict?: string; note?: string | null; version?: number; at?: string } | null
}
export type ClientCommentRow = {
  id: string; post_id: string; client_id: string; client: string; title: string
  author: string; body: string; at: string
  /** what they answered WITH these words — null for a comment sent on its own */
  answer: 'approved' | 'not_approved' | null
  stage: string | null; scheduled_for: string | null
  /** written on a version the post has moved past */
  earlier_version: boolean
}

/**
 * THE PDF (3 Dec 2026). pdfkit's built-in fonts hold Western letters and ordinary punctuation; an emoji or a letter
 * outside them prints as a stray box, so those are dropped and the curly quotes a phone types are kept as they are.
 */
export function pdfSafe(text: string | null | undefined): string {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...').replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\n\t\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/[ \t]+\n/g, '\n').trim()
}

/**
 * WHAT GOES INTO AN EXPORT (the owner, 3 Dec 2026: "make the UI simple so they only export what they want for that
 * client"). Three plain choices: whose, which, and how far back. The panel counts with this and the route filters
 * with it, so the number on the button is the number in the file.
 */
export type ExportWhich = 'all' | 'not_approved'
export type ExportChoice = { clientId: string | null; which: ExportWhich; days: number | null }
export const EXPORT_DAYS = [7, 30, 90] as const

export function readExportChoice(q: { get(name: string): string | null }): ExportChoice {
  const days = Number(q.get('days'))
  return {
    clientId: q.get('client')?.trim() || null,
    which: q.get('which') === 'not_approved' ? 'not_approved' : 'all',
    days: (EXPORT_DAYS as readonly number[]).includes(days) ? days : null,
  }
}

export function exportQuery(c: ExportChoice): string {
  const q = new URLSearchParams()
  if (c.clientId) q.set('client', c.clientId)
  if (c.which !== 'all') q.set('which', c.which)
  if (c.days) q.set('days', String(c.days))
  const s = q.toString()
  return s ? `?${s}` : ''
}

export function filterForExport(rows: readonly ClientCommentRow[], c: ExportChoice, nowMs: number): ClientCommentRow[] {
  const since = c.days ? nowMs - c.days * 86_400_000 : null
  return rows.filter(r =>
    (!c.clientId || r.client_id === c.clientId)
    && (c.which === 'all' || r.answer === 'not_approved')
    && (since === null || new Date(r.at).getTime() >= since))
}

/** What the PDF's post card says beyond a comment row. */
export type PostCard = { caption: string; platforms: string[]; thumb: Buffer | null }

/** The picture that stands for a post: its first slide's still (a video's poster), or nothing. */
export function coverOf(slides: unknown): string | null {
  const first = (Array.isArray(slides) ? slides[0] : null) as { url?: string; type?: string; poster?: string | null } | null
  if (!first) return null
  const u = first.type === 'video' ? first.poster ?? null : first.url ?? null
  return typeof u === 'string' && /^https:\/\//.test(u) && /\.(png|jpe?g|webp)(\?|#|$)/i.test(u) ? u : null
}

/**
 * THE COMMENTS, UNDER THEIR POST (3 Dec 2026: "so we know which post"). Posts in the order of their newest comment;
 * inside a post, its comments oldest first, so the conversation reads downwards.
 */
export function groupCommentsByPost(rows: readonly ClientCommentRow[]): { post_id: string; comments: ClientCommentRow[] }[] {
  const by = new Map<string, ClientCommentRow[]>()
  for (const r of rows) by.set(r.post_id, [...(by.get(r.post_id) ?? []), r])
  const newest = (list: ClientCommentRow[]) => list.reduce((m, r) => (r.at > m ? r.at : m), '')
  return [...by.entries()]
    .sort((a, b) => newest(b[1]).localeCompare(newest(a[1])))
    .map(([post_id, list]) => ({ post_id, comments: [...list].sort((a, b) => a.at.localeCompare(b.at)) }))
}

/** "client-comments-basfoods-2026-12-03.pdf" — the day in Melbourne, the client's name when there is one */
export function commentsPdfName(clientName: string | null | undefined, madeAtIso: string): string {
  const day = new Date(madeAtIso).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })
  const slug = String(clientName ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `client-comments${slug ? `-${slug}` : ''}-${day}.pdf`
}

/** who may open the view: account managers, quality checkers, super admins */
export function mayReadClientComments(user: { role?: string | null; quality_reviewer?: boolean | null }): boolean {
  return user.role === 'super_admin' || user.role === 'account_manager' || user.role === 'quality_checker' || user.quality_reviewer === true
}

export function clientCommentRows(input: {
  comments: readonly CommentIn[]; posts: readonly PostIn[]
  clientName: (id: string) => string | null | undefined
  itemTitle: (id: string) => string | null | undefined
  /** the clients this person may see — null = every client */
  allowed: ReadonlySet<string> | null
  limit?: number
}): ClientCommentRow[] {
  const postById = new Map(input.posts.map(p => [p.id, p]))
  const rows: ClientCommentRow[] = []
  for (const c of input.comments) {
    if (c.author_role !== 'client') continue
    const body = String(c.body ?? '').trim()
    const at = String(c.created_at ?? '')
    const post = postById.get(c.post_id)
    if (!body || !at || !post) continue
    if (input.allowed && !input.allowed.has(post.client_id)) continue
    const r = post.client_review
    const answer = r && String(r.note ?? '').trim() === body && (r.verdict === 'approved' || r.verdict === 'not_approved') ? r.verdict : null
    const title = String((post.source_item_id ? input.itemTitle(post.source_item_id) : '') ?? '').trim()
      || String(post.caption ?? '').split('\n').find(l => l.trim())?.slice(0, 60) || 'A post'
    rows.push({
      id: c.id, post_id: post.id, client_id: post.client_id, client: String(input.clientName(post.client_id) ?? '').trim() || 'Client',
      title, author: String(c.author_name ?? '').trim() || 'The client', body, at, answer,
      stage: post.stage ?? null, scheduled_for: post.scheduled_for ?? null,
      earlier_version: typeof c.version === 'number' && typeof post.sent_version === 'number' && c.version < post.sent_version,
    })
  }
  rows.sort((a, b) => b.at.localeCompare(a.at))
  return rows.slice(0, input.limit ?? 100)
}
