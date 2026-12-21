import 'server-only'
import { table } from '@/lib/db'
import type { DocsActivity, DocsBody, DocsPage, DocsVersion } from '@/lib/db-types'
import { AuthzError } from './authz'
import {
  coalescesWith, extendsSession, mayRestore, retentionDrops, filterActivity,
  type ActivityFilter, type ActivityLite, type VersionLite, type VersionReason,
} from './docs-history-core'

/**
 * DOCS HISTORY + ACTIVITY — the server half (rules: docs-history-core.ts). Written from server routes only, and
 * NEVER in the way of the thing itself: every write here is caught and reported, so a failed history line can never
 * lose the person's save, move or rename — that has already happened when we get here.
 */

const versions = () => table<DocsVersion>('docs_versions')
const activity = () => table<DocsActivity>('docs_activity')
const now = () => new Date().toISOString()

type Who = { id: string | null; name: string | null }

export type ActivityInput = { page_id: string | null; page_title: string | null; kind: string; detail: string | null; key?: string | null }

/** One line of activity. A burst of the same edit (a title typed, one cell changed again) updates its line. */
export async function logDocsActivity(who: Who, a: ActivityInput): Promise<void> {
  try {
    const t = now()
    const row = {
      at: t, actor_id: who.id ?? null, actor_name: who.name || 'Someone', kind: a.kind, page_id: a.page_id,
      page_title: (a.page_title ?? '').slice(0, 300) || null, detail: a.detail ? a.detail.slice(0, 300) : null,
    }
    if (a.page_id) {
      const recent = (await activity().list({ by: { page_id: a.page_id } })).sort((x, y) => y.at.localeCompare(x.at))[0]
      const lastKey = recent ? keys.get(recent.id) ?? null : null
      if (recent && coalescesWith(recent as ActivityLite, { actor_id: row.actor_id, kind: row.kind, page_id: row.page_id, key: a.key ?? null }, Date.now(), lastKey)) {
        await activity().update(recent.id, { at: t, detail: row.detail, page_title: row.page_title })
        return
      }
    }
    const ins = await activity().insert(row)
    if (a.key) { keys.set(ins.id, a.key); if (keys.size > 500) keys.delete(keys.keys().next().value!) }
  } catch (e) { console.error('[docs activity]', e) }
}
// which cell a "cell" line is about, for coalescing (kept in memory: a cold start just starts a new line)
const keys = new Map<string, string>()

/** Never throws. Call after a successful save / meta change. */
export async function recordVersion(who: Who, pageId: string, reason: VersionReason, snap?: { content?: unknown[]; title?: string | null; icon?: string | null }): Promise<void> {
  try {
    const [page, body, mine] = await Promise.all([
      table<DocsPage>('docs_pages').get(pageId), snap?.content ? Promise.resolve(null) : table<DocsBody>('docs_bodies').get(pageId),
      versions().list({ by: { page_id: pageId } }),
    ])
    const content_json = snap?.content ? JSON.stringify(snap.content) : body?.content_json ?? '[]'
    const title = snap?.title ?? page?.title ?? null
    const icon = snap?.icon ?? page?.icon ?? null
    const last = mine.sort((a, b) => b.at.localeCompare(a.at))[0] as VersionLite | undefined
    const t = now()
    if (extendsSession(last, who.id, reason, Date.now())) {
      await versions().update(last!.id, { at: t, content_json, title, icon })
      return
    }
    await versions().insert({ page_id: pageId, at: t, started_at: t, actor_id: who.id, actor_name: who.name || 'Someone', reason, title, icon, content_json })
  } catch (e) { console.error('[docs history]', e) }
}

export type VersionMeta = Omit<DocsVersion, 'content_json'>

export async function listVersions(pageId: string): Promise<VersionMeta[]> {
  const all = await versions().list({ by: { page_id: pageId } })
  return all.sort((a, b) => b.at.localeCompare(a.at)).map(({ content_json: _c, ...m }) => m)
}

export async function getVersion(pageId: string, versionId: string): Promise<{ version: VersionMeta; content: unknown[] }> {
  const v = await versions().get(versionId)
  if (!v || v.page_id !== pageId) throw new AuthzError('That version is gone', 404)
  let content: unknown[] = []
  try { const x = JSON.parse(v.content_json); if (Array.isArray(x)) content = x } catch { /* empty */ }
  const { content_json: _c, ...m } = v
  return { version: m, content }
}

/**
 * Put an old version back as the page now. Refused (409) if anyone saved after the person opened History — their
 * newer words are not overwritten silently; the screen reloads the list and they decide again.
 */
export async function restoreVersion(
  user: { id: string; name: string }, pageId: string, versionId: string, seenLatestAt: string | null,
  write: (content: unknown[]) => Promise<void>,
): Promise<{ restored_at: string }> {
  const [list, v] = await Promise.all([versions().list({ by: { page_id: pageId }, fresh: true }), getVersion(pageId, versionId)])
  const latest = list.sort((a, b) => b.at.localeCompare(a.at))[0]?.at ?? null
  if (!mayRestore(latest, seenLatestAt)) throw new AuthzError('Someone edited this page since you opened its history. Look again before restoring.', 409)
  await write(v.content)
  const page = await table<DocsPage>('docs_pages').get(pageId)
  await recordVersion(user, pageId, 'restore', { content: v.content })
  const when = new Date(v.version.started_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' })
  await logDocsActivity(user, { page_id: pageId, page_title: page?.title ?? '', kind: 'version_restored', detail: `from ${v.version.actor_name}, ${when}` })
  return { restored_at: now() }
}

export async function listActivity(f: ActivityFilter & { limit?: number }): Promise<ActivityLite[]> {
  const all = f.page ? await activity().list({ by: { page_id: f.page } }) : await activity().list()
  return filterActivity(all as ActivityLite[], f).slice(0, Math.min(500, f.limit ?? 200))
}

/** The daily clean-up (retention, docs-history-core). Returns how many snapshots went. */
export async function pruneVersions(): Promise<number> {
  const all = await versions().list()
  const drop = retentionDrops(all.map(({ content_json: _c, ...m }) => m as VersionLite), Date.now())
  for (const id of drop) await versions().remove(id)
  return drop.length
}

export async function removeHistory(pageIds: string[]): Promise<void> {
  const set = new Set(pageIds)
  try { await versions().removeWhere(v => set.has(v.page_id)) } catch (e) { console.error('[docs history]', e) }
}
