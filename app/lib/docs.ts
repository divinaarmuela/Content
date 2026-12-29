import 'server-only'
import { rtdbFetch, table } from '@/lib/db'
import type { Client, DocsBody, DocsFavourite, DocsPage, TeamUser as TeamUserRow } from '@/lib/db-types'
import { AuthzError, requireSignedIn, type TeamUser } from './authz'
import {
  mayUseDocs, keyBetween, lastChildKey, canMoveUnder, descendantIds, restoreParent, blocksToPlainText, linkedPageIds,
  searchPages, MAX_CONTENT_BYTES, byKey, type DocMeta, type MetaPatch, type SearchHit,
} from './docs-core'
import { acceptSave } from './docs-autosave-core'
import { LIVE_SWITCH_PATH, livePage, liveOn, newEpoch, plainSaveVerdict } from './docs-collab-core'
import { firstImage } from './docs-db-core'
import { after } from 'next/server'
import { unshareIfClientChanged, removeCommentsAndShares } from './docs-share'
import { logDocsActivity, recordVersion, removeHistory } from './docs-history'

/** history and activity go after the answer: a slow or failed history write never holds up, or loses, a save */
function later(fn: () => Promise<unknown>): void {
  try { after(() => fn().catch(e => console.error('[docs history]', e))) } catch { void fn().catch(e => console.error('[docs history]', e)) }
}
import { initDatabase, rowExists, touchRow, removeDatabases, copyDatabase, searchRows } from './docs-db'

/**
 * DOCS — the server half (the pure rules are docs-core.ts). Every team member may read and write every page; a
 * client never gets in (requireDocsUser). Writes that must not lose a race go through claim().
 */

export async function requireDocsUser(): Promise<TeamUser> {
  const tu = await requireSignedIn()
  if (!mayUseDocs(tu.role)) throw new AuthzError('Docs are for the team', 403)
  return tu
}

const pages = () => table<DocsPage>('docs_pages')
const bodies = () => table<DocsBody>('docs_bodies')
const favs = () => table<DocsFavourite>('docs_favourites')

const now = () => new Date().toISOString()

export async function listPages(): Promise<DocMeta[]> {
  return (await pages().list()) as DocMeta[]
}

export type Workspace = {
  pages: DocMeta[]
  favourites: string[]
  me: { id: string; name: string }
  people: { id: string; name: string }[]
  clients: { id: string; name: string; share_token?: string | null }[]
}

export async function workspace(user: TeamUser): Promise<Workspace> {
  const [all, mine, team, clients] = await Promise.all([
    listPages(),
    favs().list({ by: { team_user_id: user.id } }),
    table<TeamUserRow>('team_users').list(),
    table<Client>('clients').list(),
  ])
  return {
    pages: all,
    favourites: mine.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(f => f.page_id),
    me: { id: user.id, name: user.name },
    people: team.filter(t => t.active_status && t.role !== 'client').map(t => ({ id: t.id, name: t.name || 'Someone' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    clients: clients.filter(c => c.status !== 'archived').map(c => ({ id: c.id, name: c.name || 'Client', share_token: c.share_token ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export async function getPageWithBody(id: string): Promise<{ page: DocMeta; content: unknown[] } | null> {
  const [page, body] = await Promise.all([pages().get(id), bodies().get(id)])
  if (!page) return null
  let content: unknown[] = []
  if (body?.content_json) { try { const v = JSON.parse(body.content_json); if (Array.isArray(v)) content = v } catch { /* keep empty */ } }
  return { page: page as DocMeta, content }
}

export async function createPage(
  user: TeamUser, input: { parent_id?: string | null; title?: string; after_id?: string | null; content?: unknown[]; kind?: 'database' | null },
): Promise<DocMeta> {
  const all = await listPages()
  const parent = input.parent_id ?? null
  if (parent && !all.some(p => p.id === parent)) throw new AuthzError('That page is gone', 404)
  let sort_key: string
  const sibs = all.filter(p => (p.parent_id ?? null) === parent && !p.archived_at).sort(byKey)
  const ai = input.after_id ? sibs.findIndex(s => s.id === input.after_id) : -1
  if (ai >= 0) sort_key = keyBetween(sibs[ai].sort_key, sibs[ai + 1]?.sort_key ?? null)
  else sort_key = keyBetween(lastChildKey(parent, all), null)
  const t = now()
  const row = await pages().insert({
    parent_id: parent, sort_key, title: String(input.title ?? '').slice(0, 300), icon: null, cover: null, cover_y: null,
    client_id: null, full_width: false, small_text: false, created_by: user.id, created_by_name: user.name,
    created_at: t, updated_by: user.id, updated_by_name: user.name, updated_at: t, archived_at: null, kind: input.kind ?? null,
  })
  if (input.kind === 'database') await initDatabase(row.id)
  if (input.content?.length) await writeBody(row.id, input.content, null)
  later(() => logDocsActivity(user, { page_id: row.id, page_title: row.title || (input.kind === 'database' ? 'Untitled database' : 'Untitled'), kind: 'created', detail: null }))
  return row as DocMeta
}

async function writeBody(id: string, content: unknown[], save: { session: string; seq: number } | null): Promise<boolean> {
  const json = JSON.stringify(content)
  if (json.length > MAX_CONTENT_BYTES) throw new AuthzError('This page is too long to save. Split it into sub-pages.', 413)
  const plain = blocksToPlainText(content)
  const links = linkedPageIds(content)
  const r = await bodies().claim(id, cur => {
    if (save && !acceptSave(cur, save)) return null
    return {
      id, content_json: json, plain_text: plain, links: links.length ? links : null,
      last_session: save?.session ?? cur?.last_session ?? null, last_seq: save?.seq ?? cur?.last_seq ?? null, saved_at: now(),
    }
  })
  return r.claimed
}

/** A restore from History: the old blocks become the page now (the same store a save uses). */
export async function overwriteContent(user: TeamUser, id: string, content: unknown[]): Promise<void> {
  const page = await pages().get(id, { fresh: true })
  if (!page) throw new AuthzError('That page is gone', 404)
  await writeBody(id, content, null)
  await pages().update(id, { updated_at: now(), updated_by: user.id, updated_by_name: user.name })
  // LIVE EDITING: a restore replaces the page, so the live copy starts again from it. Everyone with the page open sees
  // the generation change and reloads it; changes still on their way go to the old generation and are dropped there.
  await rtdbFetch(livePage(id), { method: 'PUT', body: JSON.stringify({ epoch: newEpoch() }) })
}

/** Store a page's blocks. `stale: true` when a newer save from the same tab already landed (nothing changed). */
export async function saveContent(
  user: TeamUser, id: string, content: unknown[], save: { session: string; seq: number; live?: boolean },
): Promise<{ stale: boolean; updated_at: string }> {
  const page = await pages().get(id, { fresh: true })
  // a database row is a page too: its body is stored the same way (docs-db.ts)
  const isRow = !page && await rowExists(id)
  if (!page && !isRow) throw new AuthzError('That page is gone', 404)
  // LIVE EDITING (docs-collab-core plainSaveVerdict): a whole-page save from a tab still on the old editor must not
  // overwrite what others are typing live. A live editor's own save skips this (no extra reads while typing).
  let resetLive = false
  if (page && !save.live) {
    const [sw, state] = await Promise.all([
      rtdbFetch(LIVE_SWITCH_PATH).catch(() => null),
      rtdbFetch(livePage(id), { query: { shallow: 'true' } }).catch(() => null),
    ])
    const verdict = plainSaveVerdict({ live: false, switchOn: liveOn(sw, id), liveStateExists: state != null })
    if (verdict === 'refuse') throw new AuthzError('This page is now edited live. Refresh the page to keep editing', 409)
    resetLive = verdict === 'save-and-reset'
  }
  const ok = await writeBody(id, content, save)
  if (ok && resetLive) await rtdbFetch(livePage(id), { method: 'DELETE' }).catch(() => {})
  const t = now()
  if (ok && page) await pages().update(id, { updated_at: t, updated_by: user.id, updated_by_name: user.name })
  if (ok) later(() => recordVersion(user, id, 'edit', { content }))
  if (ok && isRow) return { stale: false, updated_at: await touchRow(user, id, firstImage(content)) }
  return { stale: !ok, updated_at: ok ? t : page?.updated_at ?? t }
}

export async function patchPage(user: TeamUser, id: string, patch: MetaPatch): Promise<DocMeta> {
  const all = await listPages()
  const page = all.find(p => p.id === id)
  if (!page) throw new AuthzError('That page is gone', 404)
  if ('parent_id' in patch && !canMoveUnder(id, patch.parent_id ?? null, all)) {
    throw new AuthzError('A page cannot go inside itself', 400)
  }
  if ('parent_id' in patch && !('sort_key' in patch)) patch.sort_key = keyBetween(lastChildKey(patch.parent_id ?? null, all.filter(p => p.id !== id)), null)
  const touchesContent = Object.keys(patch).some(k => !['sort_key', 'parent_id'].includes(k))
  if ('client_id' in patch && (patch.client_id ?? null) !== (page.client_id ?? null)) await unshareIfClientChanged(id, patch.client_id ?? null)
  const updated = await pages().update(id, {
    ...patch, ...(touchesContent ? { updated_at: now(), updated_by: user.id, updated_by_name: user.name } : {}),
  })
  const title = (updated ?? page).title
  later(async () => {
    if ('title' in patch && patch.title !== page.title) {
      await recordVersion(user, id, 'title')
      await logDocsActivity(user, { page_id: id, page_title: patch.title ?? '', kind: 'renamed', detail: page.title || 'Untitled' })
    }
    if ('icon' in patch && patch.icon !== page.icon) { await recordVersion(user, id, 'icon'); await logDocsActivity(user, { page_id: id, page_title: title, kind: 'icon', detail: null }) }
    if ('cover' in patch && patch.cover !== page.cover) { await recordVersion(user, id, 'cover'); await logDocsActivity(user, { page_id: id, page_title: title, kind: 'cover', detail: null }) }
    if ('parent_id' in patch && (patch.parent_id ?? null) !== (page.parent_id ?? null)) {
      await logDocsActivity(user, { page_id: id, page_title: title, kind: 'moved', detail: patch.parent_id ? (all.find(p => p.id === patch.parent_id)?.title || 'Untitled') : null })
    }
    if ('client_id' in patch && (patch.client_id ?? null) !== (page.client_id ?? null)) {
      const c = patch.client_id ? await table<Client>('clients').get(patch.client_id) : null
      await logDocsActivity(user, { page_id: id, page_title: title, kind: 'client', detail: c?.name ?? 'no client' })
    }
  })
  return (updated ?? page) as DocMeta
}

export async function trashPage(id: string, user?: TeamUser): Promise<void> {
  const page = await pages().get(id)
  if (!page) throw new AuthzError('That page is gone', 404)
  await pages().update(id, { archived_at: now() })
  if (user) later(() => logDocsActivity(user, { page_id: id, page_title: page.title, kind: 'trashed', detail: null }))
}

export async function restorePage(id: string, user?: TeamUser): Promise<DocMeta> {
  const all = await listPages()
  const page = all.find(p => p.id === id)
  if (!page) throw new AuthzError('That page is gone', 404)
  const parent = restoreParent(page, all)
  const patch: Partial<DocsPage> = { archived_at: null }
  if (parent !== page.parent_id) {
    patch.parent_id = parent
    patch.sort_key = keyBetween(lastChildKey(parent, all.filter(p => p.id !== id)), null)
  }
  if (user) later(() => logDocsActivity(user, { page_id: id, page_title: page.title, kind: 'restored', detail: null }))
  return ((await pages().update(id, patch)) ?? page) as DocMeta
}

/** Delete a page and everything under it, for good. Only from the trash. */
export async function deleteForever(id: string, user?: TeamUser): Promise<number> {
  const all = await listPages()
  const page = all.find(p => p.id === id)
  if (!page) return 0
  if (!page.archived_at) throw new AuthzError('Move the page to the trash first', 409)
  const ids = [id, ...descendantIds(id, all)]
  const set = new Set(ids)
  await Promise.all(ids.flatMap(i => [pages().remove(i), bodies().remove(i)]))
  await favs().removeWhere(f => set.has(f.page_id))
  await removeDatabases(all.filter(p => set.has(p.id) && p.kind === 'database').map(p => p.id))
  await removeCommentsAndShares(ids)
  await removeHistory(ids)
  await Promise.all(ids.map(i => rtdbFetch(livePage(i), { method: 'DELETE' }).catch(() => {})))
  if (user) later(() => logDocsActivity(user, { page_id: id, page_title: page.title, kind: 'deleted', detail: ids.length > 1 ? `and ${ids.length - 1} sub-page${ids.length > 2 ? 's' : ''}` : null }))
  return ids.length
}

/** Copy a page and its sub-pages, placed right after the original. */
export async function duplicatePage(user: TeamUser, id: string): Promise<DocMeta> {
  const all = await listPages()
  const src = all.find(p => p.id === id)
  if (!src) throw new AuthzError('That page is gone', 404)
  const live = all.filter(p => !p.archived_at)
  const copyOne = async (from: DocMeta, parent: string | null, sort_key: string, title: string): Promise<DocMeta> => {
    const body = await getPageWithBody(from.id)
    const t = now()
    const row = await pages().insert({
      parent_id: parent, sort_key, title, icon: from.icon, cover: from.cover, cover_y: from.cover_y, client_id: from.client_id,
      full_width: from.full_width, small_text: from.small_text, created_by: user.id, created_by_name: user.name,
      created_at: t, updated_by: user.id, updated_by_name: user.name, updated_at: t, archived_at: null, kind: from.kind ?? null,
    })
    if (body?.content.length) await writeBody(row.id, body.content, null)
    if (from.kind === 'database') await copyDatabase(user, from.id, row.id)
    const kids = live.filter(p => p.parent_id === from.id).sort(byKey)
    for (const k of kids) await copyOne(k, row.id, k.sort_key, k.title)
    return row as DocMeta
  }
  const sibs = live.filter(p => (p.parent_id ?? null) === (src.parent_id ?? null)).sort(byKey)
  const i = sibs.findIndex(s => s.id === id)
  const key = keyBetween(src.sort_key, sibs[i + 1]?.sort_key ?? null)
  const copy = await copyOne(src, src.parent_id ?? null, key, `${src.title || 'Untitled'} (copy)`.slice(0, 300))
  later(() => logDocsActivity(user, { page_id: copy.id, page_title: src.title, kind: 'duplicated', detail: null }))
  return copy
}

export async function setFavourite(user: TeamUser, pageId: string, on: boolean): Promise<void> {
  const id = `${user.id}__${pageId}`
  if (on) await favs().upsert({ id, team_user_id: user.id, page_id: pageId, created_at: now() })
  else await favs().remove(id)
}

export async function search(q: string): Promise<SearchHit[]> {
  const [all, bs] = await Promise.all([listPages(), bodies().list()])
  const byId = new Map(all.map(p => [p.id, p]))
  const live = all.filter(p => {
    let cur: DocMeta | undefined = p
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) { if (cur.archived_at) return false; seen.add(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined }
    return true
  })
  const texts = new Map(bs.map(b => [b.id, b.plain_text ?? '']))
  const found = searchPages(q, live, texts)
  // rows of live databases, by title (and their words)
  const liveDbs = new Map(live.filter(p => p.kind === 'database').map(p => [p.id, p]))
  const rowsFound = await searchRows(q, liveDbs, texts)
  return [...found, ...rowsFound.map(r => ({ id: r.id, title: r.title, icon: r.icon, snippet: r.snippet, score: r.score, row: true }))]
    .sort((a, b) => b.score - a.score).slice(0, 25)
}
