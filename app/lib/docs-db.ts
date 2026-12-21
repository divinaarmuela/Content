import 'server-only'
import { table } from '@/lib/db'
import type { DocsBody, DocsDatabase, DocsPage, DocsRow } from '@/lib/db-types'
import { AuthzError, type TeamUser } from './authz'
import { keyBetween, isValidKey, type DocMeta } from './docs-core'
import { after } from 'next/server'
import { logDocsActivity } from './docs-history'
import { schemaOpActivity, cellActivity } from './docs-history-core'

/** activity goes after the answer and never fails the change it describes */
function later(fn: () => Promise<unknown>): void {
  try { after(() => fn().catch(e => console.error('[docs activity]', e))) } catch { void fn().catch(e => console.error('[docs activity]', e)) }
}
import {
  keyAfter, parseSchema, applySchemaOp, cleanRowPatch, mergeRowPatch, optionsForRetype, newDatabaseSchema, isSafeId, byOrder,
  type DbRow, type DbSchema, type SchemaOp, type CellSeqs, type RowHit,
  displayText,
} from './docs-db-core'

/**
 * DOCS DATABASES — the server half (pure rules: docs-db-core.ts). The same people as Docs (requireDocsUser in the
 * routes). Every write that could race goes through claim(): the schema one operation at a time, each row cell by
 * cell (mergeRowPatch), so different rows and different cells never overwrite each other.
 *
 * docs_rows is read whole and filtered by database_id (database_id is not in database.rules.json's .indexOn; adding
 * it there and to lib/db-indexes would make it an indexed read — the owner publishes rules).
 */

const pages = () => table<DocsPage>('docs_pages')
const dbs = () => table<DocsDatabase>('docs_databases')
const rows = () => table<DocsRow>('docs_rows')
const bodies = () => table<DocsBody>('docs_bodies')
const now = () => new Date().toISOString()

function parseObj<T>(json: string | null | undefined, fallback: T): T {
  try { const v = json ? JSON.parse(json) : null; return v && typeof v === 'object' && !Array.isArray(v) ? v as T : fallback } catch { return fallback }
}

export function toRow(r: DocsRow): DbRow {
  return {
    id: r.id, database_id: r.database_id, sort_key: r.sort_key, title: r.title ?? '', icon: r.icon ?? null, cover: r.cover ?? null,
    values: parseObj<Record<string, unknown>>(r.values_json, {}), created_by: r.created_by, created_by_name: r.created_by_name ?? null,
    created_at: r.created_at, updated_by: r.updated_by ?? null, updated_by_name: r.updated_by_name ?? null, updated_at: r.updated_at,
    archived_at: r.archived_at ?? null,
  }
}

async function requireDatabasePage(id: string): Promise<DocsPage> {
  const page = await pages().get(id)
  if (!page || page.kind !== 'database') throw new AuthzError('That database is gone', 404)
  return page
}

/** Make the schema record for a new database page (the page itself is made by docs.ts createPage). */
export async function initDatabase(id: string, schema: DbSchema = newDatabaseSchema()): Promise<void> {
  await dbs().claim(id, cur => cur ?? { id, schema_json: JSON.stringify(schema), rev: 1, updated_at: now() })
}

export async function getDatabase(id: string): Promise<{ schema: DbSchema; rev: number; rows: DbRow[] }> {
  await requireDatabasePage(id)
  const [rec, list] = await Promise.all([dbs().get(id), rows().list({ by: { database_id: id } })])
  return { schema: parseSchema(rec?.schema_json), rev: rec?.rev ?? 0, rows: list.map(toRow).sort(byOrder) }
}

/** Apply one schema change. A type change to a select-like type first gathers options from the existing cells. */
export async function changeSchema(id: string, op: SchemaOp, user?: TeamUser): Promise<{ schema: DbSchema; rev: number }> {
  const dbPage = await requireDatabasePage(id)
  const before = user ? parseSchema((await dbs().get(id))?.schema_json) : null
  if (op.op === 'retypeProperty' && (op.type === 'select' || op.type === 'multi_select' || op.type === 'status')) {
    const [rec, list] = await Promise.all([dbs().get(id), rows().list({ by: { database_id: id } })])
    const { propId, type } = op
    const prop = parseSchema(rec?.schema_json).properties.find(p => p.id === propId)
    if (prop) op = { ...op, options: optionsForRetype(prop, type, list.map(r => parseObj<Record<string, unknown>>(r.values_json, {})[propId])) }
  }
  let err: string | null = null
  const r = await dbs().claim(id, cur => {
    const next = applySchemaOp(parseSchema(cur?.schema_json), op)
    if ('error' in next) { err = next.error; return null }
    err = null
    return { id, schema_json: JSON.stringify(next), rev: (cur?.rev ?? 0) + 1, updated_at: now() }
  })
  if (!r.claimed) throw new AuthzError(err ?? 'Someone else changed this database. Try again.', err ? 400 : 409)
  const line = before ? schemaOpActivity(before, op) : null
  if (user && line) later(() => logDocsActivity(user, { page_id: id, page_title: (dbPage as { title?: string } | null)?.title ?? '', kind: line.kind, detail: line.detail, key: line.key }))
  return { schema: parseSchema(r.row.schema_json), rev: r.row.rev }
}

export async function createRow(
  user: TeamUser, databaseId: string, input: { id?: unknown; sort_key?: unknown; title?: unknown; values?: unknown },
): Promise<DbRow> {
  await requireDatabasePage(databaseId)
  const rec = await dbs().get(databaseId)
  const schema = parseSchema(rec?.schema_json)
  const cleaned = cleanRowPatch(schema, { title: input.title ?? '', ...(input.values ? { values: input.values } : {}) })
  if ('error' in cleaned) throw new AuthzError(cleaned.error, 400)
  let sort_key = typeof input.sort_key === 'string' && isValidKey(input.sort_key) ? input.sort_key : null
  if (!sort_key) {
    const list = (await rows().list({ by: { database_id: databaseId } })).filter(r => isValidKey(r.sort_key)).map(r => r.sort_key).sort()
    sort_key = keyAfter(list.at(-1) ?? null)
  }
  const id = isSafeId(input.id) ? input.id : undefined
  const t = now()
  const values: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(cleaned.patch.values ?? {})) if (v != null && !(Array.isArray(v) && !v.length)) values[k] = v
  const row: DocsRow = {
    id: id ?? '', database_id: databaseId, sort_key, title: cleaned.patch.title ?? '', icon: null, values_json: JSON.stringify(values), cover: null,
    cell_seqs_json: null, created_by: user.id, created_by_name: user.name, created_at: t, updated_by: user.id,
    updated_by_name: user.name, updated_at: t, archived_at: null,
  }
  later(async () => { const db = await table<DocsPage>('docs_pages').get(databaseId); await logDocsActivity(user, { page_id: databaseId, page_title: db?.title ?? '', kind: 'row_added', detail: null }) })
  if (!id) return toRow(await rows().insert({ ...row, id: undefined } as Omit<DocsRow, 'id'>))
  // the browser chose the id (the row was on its screen already): a repeat of the same request changes nothing
  const r = await rows().claim(id, cur => (cur ? null : { ...row, id }))
  if (!r.claimed) {
    if (r.current?.database_id === databaseId) return toRow(r.current)
    throw new AuthzError('That row id is taken', 409)
  }
  return toRow(r.row)
}

/** Save some cells of one row (see mergeRowPatch for who wins). */
export async function patchRow(
  user: TeamUser, rowId: string, raw: unknown, save: { session: string; seq: number },
): Promise<{ row: DbRow; taken: string[] }> {
  const cur = await rows().get(rowId)
  if (!cur) throw new AuthzError('That row is gone', 404)
  const rec = await dbs().get(cur.database_id)
  const cleaned = cleanRowPatch(parseSchema(rec?.schema_json), raw)
  if ('error' in cleaned) throw new AuthzError(cleaned.error, 400)
  let taken: string[] = []
  const r = await rows().claim(rowId, c => {
    if (!c) return null
    const m = mergeRowPatch(
      { title: c.title ?? '', icon: c.icon ?? null, sort_key: c.sort_key, values: parseObj(c.values_json, {}), seqs: parseObj<CellSeqs>(c.cell_seqs_json, {}) },
      cleaned.patch, save,
    )
    taken = m.taken
    if (!m.taken.length) return null
    const onlyOrder = m.taken.every(t => t === '_order')
    return {
      ...c, title: m.title, icon: m.icon, sort_key: m.sort_key, values_json: JSON.stringify(m.values), cell_seqs_json: JSON.stringify(m.seqs),
      ...(onlyOrder ? {} : { updated_by: user.id, updated_by_name: user.name, updated_at: now() }),
    }
  })
  if (r.claimed) {
    const done = toRow(r.row)
    const schema = parseSchema(rec?.schema_json)
    const props = new Map(schema.properties.map(p => [p.id, p]))
    for (const c of cellActivity(props, taken, cell => (cell === 'title' ? done.title : props.get(cell) ? displayText(done, props.get(cell)!) : ''))) {
      later(() => logDocsActivity(user, { page_id: rowId, page_title: done.title || 'Untitled', kind: 'cell', detail: c.detail, key: c.key }))
    }
    return { row: done, taken }
  }
  if (!r.current) throw new AuthzError('That row is gone', 404)
  return { row: toRow(r.current), taken: [] }
}

export async function getRow(id: string): Promise<{ row: DbRow; schema: DbSchema; database: DocMeta; content: unknown[] } | null> {
  const r = await rows().get(id)
  if (!r) return null
  const [page, rec, body] = await Promise.all([pages().get(r.database_id), dbs().get(r.database_id), bodies().get(id)])
  if (!page) return null
  let content: unknown[] = []
  if (body?.content_json) { try { const v = JSON.parse(body.content_json); if (Array.isArray(v)) content = v } catch { /* keep empty */ } }
  return { row: toRow(r), schema: parseSchema(rec?.schema_json), database: page as DocMeta, content }
}

export async function rowExists(id: string): Promise<boolean> {
  return !!(await rows().get(id, { fresh: true }))
}

export async function touchRow(user: TeamUser, id: string, cover: string | null): Promise<string> {
  const t = now()
  await rows().update(id, { updated_at: t, updated_by: user.id, updated_by_name: user.name, cover })
  return t
}

export async function trashRow(id: string, on: boolean, user?: TeamUser): Promise<DbRow> {
  const r = await rows().update(id, { archived_at: on ? now() : null })
  if (!r) throw new AuthzError('That row is gone', 404)
  if (user) later(() => logDocsActivity(user, { page_id: id, page_title: r.title || 'Untitled', kind: on ? 'row_deleted' : 'restored', detail: null }))
  return toRow(r)
}

export async function deleteRowForever(id: string): Promise<void> {
  const r = await rows().get(id)
  if (!r) return
  if (!r.archived_at) throw new AuthzError('Delete the row first', 409)
  await Promise.all([rows().remove(id), bodies().remove(id)])
}

async function copyBody(from: string, to: string): Promise<void> {
  const b = await bodies().get(from)
  if (b) await bodies().upsert({ ...b, id: to, last_session: null, last_seq: null, saved_at: now() })
}

export async function duplicateRow(user: TeamUser, id: string): Promise<DbRow> {
  const src = await rows().get(id)
  if (!src) throw new AuthzError('That row is gone', 404)
  const sibs = (await rows().list({ by: { database_id: src.database_id } })).filter(r => !r.archived_at && isValidKey(r.sort_key)).map(r => r.sort_key).sort()
  const next = sibs.find(k => k > src.sort_key) ?? null
  const t = now()
  const row = await rows().insert({
    database_id: src.database_id, sort_key: next ? keyBetween(src.sort_key, next) : keyAfter(src.sort_key), title: src.title ? `${src.title} (copy)`.slice(0, 300) : '',
    icon: src.icon ?? null, values_json: src.values_json, cover: src.cover ?? null, cell_seqs_json: null, created_by: user.id, created_by_name: user.name,
    created_at: t, updated_by: user.id, updated_by_name: user.name, updated_at: t, archived_at: null,
  })
  await copyBody(id, row.id)
  return toRow(row)
}

/** Copy a database's schema and every live row (with bodies) to a new database page `to`. */
export async function copyDatabase(user: TeamUser, from: string, to: string): Promise<void> {
  const [rec, list] = await Promise.all([dbs().get(from), rows().list({ by: { database_id: from } })])
  await initDatabase(to, parseSchema(rec?.schema_json))
  const t = now()
  for (const r of list.filter(x => !x.archived_at)) {
    const row = await rows().insert({
      database_id: to, sort_key: r.sort_key, title: r.title, icon: r.icon ?? null, values_json: r.values_json, cover: r.cover ?? null, cell_seqs_json: null,
      created_by: user.id, created_by_name: user.name, created_at: t, updated_by: user.id, updated_by_name: user.name, updated_at: t, archived_at: null,
    })
    await copyBody(r.id, row.id)
  }
}

/** Remove databases' schemas, rows and row bodies for good (their pages are being deleted for good). */
export async function removeDatabases(ids: string[]): Promise<void> {
  if (!ids.length) return
  const set = new Set(ids)
  const doomed = (await rows().list()).filter(r => set.has(r.database_id)).map(r => r.id)
  await Promise.all([...ids.map(i => dbs().remove(i)), ...doomed.flatMap(i => [rows().remove(i), bodies().remove(i)])])
}

/** Rows whose title matches, for the quick finder (only in live databases). */
export async function searchRows(q: string, liveDatabases: Map<string, DocMeta>, texts: Map<string, string>): Promise<(RowHit & { snippet: string | null; score: number })[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const list = await rows().list()
  const out: (RowHit & { snippet: string | null; score: number })[] = []
  for (const r of list) {
    const db = liveDatabases.get(r.database_id)
    if (!db || r.archived_at) continue
    const title = (r.title || '').toLowerCase()
    const text = (texts.get(r.id) ?? '').toLowerCase()
    let score = 0
    if (!words.every(w => (title.includes(w) ? (score += 10) : text.includes(w) ? (score += 3) : false))) continue
    if (title.startsWith(q.toLowerCase())) score += 20
    out.push({ id: r.id, title: r.title, icon: r.icon ?? null, database_id: r.database_id, database_title: db.title || 'Untitled', snippet: `in ${db.title || 'Untitled'}`, score })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 20)
}

