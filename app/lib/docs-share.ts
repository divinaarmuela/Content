import 'server-only'
import { table } from '@/lib/db'
import type { DocsBody, DocsComment, DocsPage, DocsShare } from '@/lib/db-types'
import { AuthzError, type TeamUser } from './authz'
import {
  clientAccess, clientPages, checkNewComment, visibleComments, mayResolve, QUOTE_MAX,
  type CommentRow, type NewComment, type PageLite, type ShareAccess, type ShareRow, type Viewer,
} from './docs-share-core'
import { notifyManagersOfComment, portalActor } from './portal-actor'
import { logDocsActivity } from './docs-history'

/**
 * DOCS → CLIENT PORTAL (stage 3) — the server half. The rules are docs-share-core.ts; every portal read and write
 * goes through `clientView`, which asks them against fresh rows, so unsharing takes effect on the next request.
 */

const pages = () => table<DocsPage>('docs_pages')
const shares = () => table<DocsShare>('docs_shares')
const comments = () => table<DocsComment>('docs_comments')
const now = () => new Date().toISOString()

export type ShareState = { access: 'off' | ShareAccess; include_subpages: boolean; client_id: string | null; shared_by_name: string | null; inherited_from: string | null }

export async function getShare(pageId: string): Promise<ShareState> {
  const [s, all, allShares] = await Promise.all([shares().get(pageId), pages().list(), shares().list()])
  const page = all.find(p => p.id === pageId)
  if (!page) throw new AuthzError('That page is gone', 404)
  // shared through a page above it?
  let inherited: string | null = null
  if (!s && page.client_id && clientAccess(pageId, page.client_id, all as PageLite[], allShares as ShareRow[])) {
    let cur = page.parent_id ? all.find(p => p.id === page.parent_id) : undefined
    while (cur && !inherited) { if (allShares.some(x => x.page_id === cur!.id)) inherited = cur.id; cur = cur.parent_id ? all.find(p => p.id === cur!.parent_id) : undefined }
  }
  return {
    access: s ? (s.access === 'comment' ? 'comment' : 'view') : 'off', include_subpages: s ? s.include_subpages : true,
    client_id: s?.client_id ?? page.client_id ?? null, shared_by_name: s?.shared_by_name ?? null, inherited_from: inherited,
  }
}

export async function setShare(user: TeamUser, pageId: string, input: { access: 'off' | ShareAccess; include_subpages: boolean }): Promise<ShareState> {
  const page = await pages().get(pageId, { fresh: true })
  if (!page) throw new AuthzError('That page is gone', 404)
  if (input.access === 'off') {
    const had = await shares().get(pageId)
    await shares().remove(pageId)
    if (had) await logDocsActivity(user, { page_id: pageId, page_title: page.title, kind: 'unshared', detail: null })
  } else {
    if (!page.client_id) throw new AuthzError('Pick the page’s client first', 400)
    await shares().upsert({
      id: pageId, page_id: pageId, client_id: page.client_id, access: input.access, include_subpages: !!input.include_subpages,
      shared_by: user.id, shared_by_name: user.name, updated_at: now(),
    })
    await logDocsActivity(user, { page_id: pageId, page_title: page.title, kind: 'shared', detail: input.access === 'comment' ? 'can comment' : 'can view' })
  }
  return getShare(pageId)
}

/** The page's client changed: a share made for the old client must not follow the page to the new one. */
export async function unshareIfClientChanged(pageId: string, clientId: string | null): Promise<void> {
  const s = await shares().get(pageId)
  if (s && s.client_id !== clientId) await shares().remove(pageId)
}

/* ── the portal's reads ───────────────────────────────────────────────────────────────── */

async function world() {
  const [all, allShares] = await Promise.all([pages().list(), shares().list()])
  return { all: all as unknown as (PageLite & DocsPage)[], allShares: allShares as ShareRow[] }
}

export type PortalDocMeta = { id: string; title: string; icon: string | null; cover: string | null; updated_at: string; parent_id: string | null; kind: string | null }
const lite = (p: DocsPage): PortalDocMeta => ({ id: p.id, title: p.title || 'Untitled', icon: p.icon, cover: p.cover, updated_at: p.updated_at, parent_id: p.parent_id, kind: p.kind ?? null })

export async function portalDocList(clientId: string): Promise<{ roots: PortalDocMeta[]; all: PortalDocMeta[] }> {
  const { all, allShares } = await world()
  const r = clientPages(clientId, all, allShares)
  return { roots: (r.roots as DocsPage[]).map(lite), all: (r.all as DocsPage[]).map(lite) }
}

export type PortalDoc = {
  page: PortalDocMeta & { cover_y: number | null; full_width: boolean; small_text: boolean; updated_by_name: string | null }
  access: ShareAccess
  content: unknown[]
  /** the pages it may link to (others show as plain text) */
  visible: PortalDocMeta[]
  /** sub-pages of this page the client may open */
  children: PortalDocMeta[]
  crumbs: PortalDocMeta[]
  comments: CommentRow[]
}

export async function portalDoc(clientId: string, pageId: string): Promise<PortalDoc | null> {
  const { all, allShares } = await world()
  const access = clientAccess(pageId, clientId, all, allShares)
  if (!access) return null
  const page = all.find(p => p.id === pageId)!
  const [body, cs] = await Promise.all([table<DocsBody>('docs_bodies').get(pageId), comments().list({ by: { page_id: pageId } })])
  let content: unknown[] = []
  try { const v = JSON.parse(body?.content_json ?? '[]'); if (Array.isArray(v)) content = v } catch { /* empty */ }
  const visible = clientPages(clientId, all, allShares).all as DocsPage[]
  const vis = new Set(visible.map(v => v.id))
  const crumbs: DocsPage[] = []
  let cur = page.parent_id ? all.find(p => p.id === page.parent_id) : undefined
  while (cur && vis.has(cur.id)) { crumbs.unshift(cur); cur = cur.parent_id ? all.find(p => p.id === cur!.parent_id) : undefined }
  return {
    page: { ...lite(page), cover_y: page.cover_y, full_width: page.full_width, small_text: page.small_text, updated_by_name: page.updated_by_name },
    access, content,
    visible: visible.map(lite),
    children: visible.filter(v => v.parent_id === pageId).sort((a, b) => a.sort_key.localeCompare(b.sort_key)).map(lite),
    crumbs: crumbs.map(lite),
    comments: visibleComments(cs as CommentRow[], { kind: 'client', clientId, access }).map(stripForClient),
  }
}

/** a client never sees who on the team wrote what by id, only by name */
const stripForClient = (c: CommentRow): CommentRow => ({ ...c, author_id: null })

/* ── comments ─────────────────────────────────────────────────────────────────────────── */

export async function listComments(pageId: string): Promise<CommentRow[]> {
  return (await comments().list({ by: { page_id: pageId } })) as CommentRow[]
}

export async function addComment(
  pageId: string, input: NewComment & { client_key?: string | null },
  who: { kind: 'team'; user: TeamUser } | { kind: 'client'; clientId: string; clientName: string; authorName?: string | null },
): Promise<CommentRow> {
  const page = await pages().get(pageId, { fresh: true })
  if (!page) throw new AuthzError('Not found', 404)
  let viewer: Viewer = { kind: 'team' }
  if (who.kind === 'client') {
    const { all, allShares } = await world()
    viewer = { kind: 'client', clientId: who.clientId, access: clientAccess(pageId, who.clientId, all, allShares) }
  }
  const existing = await listComments(pageId)
  // a retry of one already stored (the answer was lost): hand back the same one
  const key = input.client_key ? String(input.client_key).slice(0, 64) : null
  const dup = key ? existing.find(c => c.client_key === key) : null
  if (dup) return dup
  const ok = checkNewComment(input, viewer, existing)
  if (!ok.ok) throw new AuthzError(ok.error, ok.status)
  const parent = input.parent_id ? existing.find(c => c.id === input.parent_id)! : null
  const body = String(input.body).trim()
  let row: CommentRow
  if (who.kind === 'team') {
    row = await comments().insert({
      page_id: pageId, parent_id: parent?.id ?? null, block_id: parent ? null : (input.block_id ? String(input.block_id).slice(0, 80) : null),
      quote: parent ? null : (input.quote ? String(input.quote).slice(0, QUOTE_MAX) : null), body, author_kind: 'team',
      author_id: who.user.id, author_name: who.user.name || 'MD Media', client_id: null,
      internal: parent ? parent.internal : !!input.internal, resolved: false, resolved_by_name: null, client_key: key, created_at: now(),
    }) as CommentRow
    await logDocsActivity(who.user, { page_id: pageId, page_title: page.title, kind: 'comment_added', detail: body.slice(0, 120) })
    return row
  }
  const actor = await portalActor(who.clientId, who.clientName)
  const name = (who.authorName ?? '').replace(/["<>\r\n]/g, '').trim().slice(0, 60)
  row = await comments().insert({
    page_id: pageId, parent_id: parent?.id ?? null, block_id: parent ? null : (input.block_id ? String(input.block_id).slice(0, 80) : null),
    quote: parent ? null : (input.quote ? String(input.quote).slice(0, QUOTE_MAX) : null), body, author_kind: 'client',
    author_id: actor.id, author_name: name ? `${name} · ${who.clientName}` : who.clientName, client_id: who.clientId,
    internal: false, resolved: false, resolved_by_name: null, client_key: key, created_at: now(),
  }) as CommentRow
  await logDocsActivity({ id: actor.id, name: row.author_name } as TeamUser, { page_id: pageId, page_title: page.title, kind: 'comment_added', detail: body.slice(0, 120) })
  // the team hears it the way every other portal comment reaches them (managers + the inbox, email included)
  await notifyManagersOfComment({
    clientId: who.clientId, speaker: row.author_name, subjectTitle: page.title || 'a shared page',
    body: row.quote ? `On “${row.quote}”: ${body}` : body,
    dashboardPath: `/dashboard/docs/${pageId}?comments=1`,
    alsoUserIds: [page.created_by, page.updated_by],
  }).catch(e => console.error('docs comment notify error:', e))
  return stripForClient(row)
}

export async function resolveComment(user: TeamUser, commentId: string, resolved: boolean): Promise<CommentRow> {
  if (!mayResolve({ kind: 'team' })) throw new AuthzError('Not allowed', 403)
  const c = await comments().get(commentId)
  if (!c || c.parent_id) throw new AuthzError('That comment is not there any more.', 404)
  const row = await comments().update(commentId, { resolved, resolved_by_name: resolved ? user.name : null })
  const page = await pages().get(c.page_id)
  await logDocsActivity(user, { page_id: c.page_id, page_title: page?.title ?? '', kind: resolved ? 'comment_resolved' : 'comment_reopened', detail: c.body.slice(0, 120) })
  return (row ?? c) as CommentRow
}

export async function removeCommentsAndShares(ids: string[]): Promise<void> {
  const set = new Set(ids)
  await Promise.all([shares().removeWhere(s => set.has(s.page_id)), comments().removeWhere(c => set.has(c.page_id))])
}

/* ── a database inside a shared page, read only, as text (the first view's rows and columns) ─────────────────── */

export type PortalTable = { id: string; title: string; view: string; columns: string[]; rows: { id: string; title: string; icon: string | null; cells: string[] }[] }

export async function portalDatabase(clientId: string, dbId: string): Promise<PortalTable | null> {
  const { all, allShares } = await world()
  if (!clientAccess(dbId, clientId, all, allShares)) return null
  const page = all.find(p => p.id === dbId)
  if (!page || page.kind !== 'database') return null
  const [{ getDatabase }, core, team, client] = await Promise.all([
    import('./docs-db'), import('./docs-db-core'),
    table<{ id: string; name: string | null }>('team_users').list(), table<{ id: string; name: string | null }>('clients').get(clientId),
  ])
  const db = await getDatabase(dbId)
  // people by name; a Client cell shows only THIS client's own name, never another client's
  const lk = { people: new Map(team.map(t => [t.id, t.name || 'Someone'])), clients: new Map(client ? [[client.id, client.name || 'You']] : []) }
  const view = db.schema.views[0]
  const live = db.rows.filter(r => !r.archived_at)
  const rows = view ? core.applyView(live, db.schema, view, lk) : live
  const props = view ? core.visibleProps(db.schema, view).filter(p => p.type !== 'title') : []
  return {
    id: dbId, title: page.title || 'Untitled', view: view?.name ?? 'Table',
    columns: props.map(p => p.name),
    rows: rows.slice(0, 500).map(r => ({ id: r.id, title: r.title || 'Untitled', icon: r.icon, cells: props.map(p => core.displayText(r, p, lk)) })),
  }
}
