/**
 * DOCS SHARED TO THE CLIENT PORTAL (stage 3, 21 Dec 2026) — the pure rules, tested in tests/docs-share-core.test.ts.
 *
 * A page is shared with ONE client (its Client field) at 'view' or 'comment'. With "Include sub-pages" on, every
 * page under it is shared too, at the same access. The nearest shared page above (or the page itself) decides.
 * A page in the trash — or under one — is never shown. The server asks these rules on EVERY portal request.
 */

export type ShareAccess = 'view' | 'comment'
export type ShareRow = { id: string; page_id: string; client_id: string; access: string; include_subpages: boolean }
export type PageLite = { id: string; parent_id: string | null; archived_at: string | null; title?: string; icon?: string | null; updated_at?: string; kind?: string | null; sort_key?: string }

export type CommentRow = {
  id: string; page_id: string; parent_id: string | null; block_id: string | null; quote: string | null; body: string
  author_kind: string; author_id: string | null; author_name: string; client_id: string | null
  internal: boolean; resolved: boolean; resolved_by_name: string | null; client_key: string | null; created_at: string
}

export const COMMENT_MAX = 4000
export const QUOTE_MAX = 300

const asAccess = (v: string): ShareAccess | null => (v === 'view' || v === 'comment' ? v : null)

/** What a client may do with a page: null = nothing (not shared with them, unshared, in the trash). */
export function clientAccess(pageId: string, clientId: string, pages: PageLite[], shares: ShareRow[]): ShareAccess | null {
  if (!clientId) return null
  const byId = new Map(pages.map(p => [p.id, p]))
  const shareOf = new Map(shares.map(s => [s.page_id, s]))
  let cur = byId.get(pageId)
  if (!cur) return null
  const seen = new Set<string>()
  let decided: ShareAccess | null | undefined
  let first = true
  while (cur && !seen.has(cur.id)) {
    if (cur.archived_at) return null
    seen.add(cur.id)
    if (decided === undefined) {
      const s = shareOf.get(cur.id)
      // the nearest share decides; a share above that keeps its sub-pages to itself does not reach down
      if (s && (first || s.include_subpages)) decided = s.client_id === clientId ? asAccess(s.access) : null
    }
    first = false
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
  }
  return decided ?? null
}

/** Every page the client can open, top-level shares first (the portal's Documents list shows only these roots). */
export function clientPages(clientId: string, pages: PageLite[], shares: ShareRow[]): { roots: PageLite[]; all: PageLite[] } {
  const all = pages.filter(p => clientAccess(p.id, clientId, pages, shares))
  const ok = new Set(all.map(p => p.id))
  const roots = all.filter(p => !p.parent_id || !ok.has(p.parent_id))
    .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
  return { roots, all }
}

/** A page-link inside a shared page: only a page the client can open stays a link. */
export function linkAllowed(targetId: string, clientId: string, pages: PageLite[], shares: ShareRow[]): boolean {
  return !!clientAccess(targetId, clientId, pages, shares)
}

/* ── comments ─────────────────────────────────────────────────────────────────────────── */

export type Viewer = { kind: 'team' } | { kind: 'client'; clientId: string; access: ShareAccess | null }

/** The comments a viewer sees: the team sees all; a client never sees an internal note, nor replies in one. */
export function visibleComments(all: CommentRow[], viewer: Viewer): CommentRow[] {
  if (viewer.kind === 'team') return all
  const hiddenRoots = new Set(all.filter(c => !c.parent_id && c.internal).map(c => c.id))
  return all.filter(c => !c.internal && !(c.parent_id && hiddenRoots.has(c.parent_id)))
}

export type NewComment = { body: string; parent_id?: string | null; block_id?: string | null; quote?: string | null; internal?: boolean }

/** May this viewer post this comment? A reason when not (shown to them as is). */
export function checkNewComment(input: NewComment, viewer: Viewer, existing: CommentRow[]): { ok: true } | { ok: false; error: string; status: number } {
  const body = String(input.body ?? '').trim()
  if (!body) return { ok: false, error: 'Write a comment first', status: 400 }
  if (body.length > COMMENT_MAX) return { ok: false, error: 'That comment is too long', status: 400 }
  if (viewer.kind === 'client') {
    if (!viewer.access) return { ok: false, error: 'Not found', status: 404 }
    if (viewer.access !== 'comment') return { ok: false, error: 'This page is shared to read only', status: 403 }
    if (input.internal) return { ok: false, error: 'Not allowed', status: 403 }
  }
  if (input.parent_id) {
    const root = existing.find(c => c.id === input.parent_id)
    if (!root || root.parent_id) return { ok: false, error: 'That comment is not there any more.', status: 404 }
    if (viewer.kind === 'client' && root.internal) return { ok: false, error: 'That comment is not there any more.', status: 404 }
  }
  return { ok: true }
}

/** Only the team resolves or reopens a thread. */
export function mayResolve(viewer: Viewer): boolean { return viewer.kind === 'team' }

export type Thread = { root: CommentRow; replies: CommentRow[] }

/** Threads, oldest first; replies under their root. Open ones first when asked. */
export function threadsOf(comments: CommentRow[]): Thread[] {
  const roots = comments.filter(c => !c.parent_id).sort((a, b) => a.created_at.localeCompare(b.created_at))
  return roots.map(root => ({ root, replies: comments.filter(c => c.parent_id === root.id).sort((a, b) => a.created_at.localeCompare(b.created_at)) }))
}

export function openCount(comments: CommentRow[]): number {
  return comments.filter(c => !c.parent_id && !c.resolved).length
}

/* ── optimistic posting (the composer) ─────────────────────────────────────────────────── */

/**
 * A comment shown at once, before the server has it. `client_key` is sent with it so a retry after a lost answer
 * never makes two (the server answers with the one it already has).
 */
export type Pending = { key: string; input: NewComment; state: 'sending' | 'failed'; tries: number; error?: string }

export function mergePending(server: CommentRow[], pending: Pending[], me: { name: string; kind: 'team' | 'client' }, pageId: string): (CommentRow & { pending?: Pending['state'] })[] {
  const have = new Set(server.map(c => c.client_key).filter(Boolean))
  const extra = pending.filter(p => !have.has(p.key)).map((p, i) => ({
    id: `pending:${p.key}`, page_id: pageId, parent_id: p.input.parent_id ?? null, block_id: p.input.block_id ?? null,
    quote: p.input.quote ?? null, body: p.input.body, author_kind: me.kind, author_id: null, author_name: me.name, client_id: null,
    internal: !!p.input.internal, resolved: false, resolved_by_name: null, client_key: p.key,
    created_at: `9999-${String(i).padStart(4, '0')}`, pending: p.state,
  }))
  return [...server, ...extra]
}

/** Drop the pending ones the server now has. */
export function settlePending(server: CommentRow[], pending: Pending[]): Pending[] {
  const have = new Set(server.map(c => c.client_key).filter(Boolean))
  return pending.filter(p => !have.has(p.key))
}

/** Wait before the next try: 1s, 2s, 4s… up to 30s. */
export function retryDelay(tries: number): number { return Math.min(30_000, 1000 * 2 ** Math.max(0, tries - 1)) }

export function draftKey(pageId: string, thread: string | null): string { return `docs.draft.${pageId}.${thread ?? 'new'}` }

/* ── the undo toast ("Moved to Trash · Undo") ──────────────────────────────────────────── */

export type UndoToast = { id: number; text: string; until: number }
export const UNDO_MS = 6000

export function showToast(list: UndoToast[], text: string, now: number, id: number): UndoToast[] {
  // one at a time, as Notion does: the newest replaces the last
  return [{ id, text, until: now + UNDO_MS }]
}
export function liveToasts(list: UndoToast[], now: number): UndoToast[] { return list.filter(t => t.until > now) }
export function dropToast(list: UndoToast[], id: number): UndoToast[] { return list.filter(t => t.id !== id) }

/**
 * Where to go when a page is moved to the trash: if the page on screen is that page (or under it), its nearest live
 * parent, else Docs home. null = stay where you are.
 */
export function afterTrash(trashedId: string, currentId: string | null, pages: PageLite[]): { go: string | null } | null {
  if (!currentId) return null
  const byId = new Map(pages.map(p => [p.id, p]))
  let cur = byId.get(currentId)
  const seen = new Set<string>()
  let hit = false
  while (cur && !seen.has(cur.id)) { if (cur.id === trashedId) { hit = true; break } seen.add(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined }
  if (!hit) return null
  let up = byId.get(trashedId)?.parent_id ? byId.get(byId.get(trashedId)!.parent_id!) : undefined
  while (up && up.archived_at) up = up.parent_id ? byId.get(up.parent_id) : undefined
  return { go: up?.id ?? null }
}
