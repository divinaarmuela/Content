'use client'

import { useEffect, useSyncExternalStore } from 'react'
import {
  applySchemaOp, RowSaveQueue, newId, byOrder, keyAfter,
  type DbRow, type DbSchema, type RowPatch, type SchemaOp,
} from '@/app/lib/docs-db-core'
import { keyBetween } from '@/app/lib/docs-core'
import { newSessionId } from '@/app/lib/docs-autosave-core'
import type { DocsApi } from '../api'

/**
 * ONE DATABASE ON THE SCREEN — its schema and rows, shared by every place that shows it (the database page, an
 * inline block, a row's side peek), so an edit in one shows in all at once.
 *
 * Every edit lands on the screen first (optimistic) and is saved behind it:
 *  - cells: merged per row and sent 250 ms after the last keystroke, one save in flight per row (RowSaveQueue);
 *    each carries this tab's rising number so the server never lets an older save beat a newer one
 *  - schema changes: applied here with the same pure function the server uses (applySchemaOp), then sent one by one;
 *    the server's answer is taken only when nothing else is waiting, so a fast second change is never undone
 *  - new rows get their id here, so typing into a row that is still being made just queues behind its creation
 */

const SESSION = typeof window === 'undefined' ? 'server' : newSessionId()

export type DbState = { schema: DbSchema | null; rows: DbRow[]; error: string | null; saving: boolean; saveError: string | null }

export class DatabaseStore {
  state: DbState = { schema: null, rows: [], error: null, saving: false, saveError: null }
  private listeners = new Set<() => void>()
  private creating = new Map<string, Promise<unknown>>()
  private opChain: Promise<unknown> = Promise.resolve()
  private opsWaiting = 0
  private loaded = false
  me: { id: string; name: string } | null = null
  readonly queue: RowSaveQueue

  constructor(readonly api: DocsApi, readonly id: string, private onError: (msg: string) => void) {
    this.queue = new RowSaveQueue({
      delay: 250,
      send: async (rowId, patch, seq) => {
        await this.creating.get(rowId)
        this.set({ saving: true })
        const r = await this.api.patchRow(rowId, patch, SESSION, seq)
        // keep what was typed since; take the server's times and names
        this.patchRowLocal(rowId, { updated_at: r.row.updated_at, updated_by: r.row.updated_by, updated_by_name: r.row.updated_by_name })
        if (!this.queue.dirty) this.set({ saving: false, saveError: null })
      },
      onError: (_id, e) => this.set({ saveError: e instanceof Error ? e.message : 'Could not save' }),
    })
    this.queue.onIdle = () => this.set({ saving: false, saveError: null })
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.state
  private set(p: Partial<DbState>) { this.state = { ...this.state, ...p }; for (const l of this.listeners) l() }

  load(force = false): void {
    if (this.loaded && !force) return
    this.loaded = true
    this.api.getDatabase(this.id).then(
      d => this.set({ schema: d.schema, rows: d.rows.sort(byOrder), error: null }),
      e => { this.loaded = false; this.set({ error: e instanceof Error ? e.message : 'Could not open the database' }) },
    )
  }

  /* ── schema ── */

  op(op: SchemaOp): void {
    const cur = this.state.schema
    if (!cur) return
    const next = applySchemaOp(cur, op)
    if ('error' in next) { this.onError(next.error); return }
    this.set({ schema: next })
    this.opsWaiting++
    this.opChain = this.opChain.then(() => this.api.schemaOp(this.id, op)).then(
      r => { this.opsWaiting--; if (!this.opsWaiting) this.set({ schema: r.schema }) },
      e => {
        this.opsWaiting--
        this.onError(e instanceof Error ? e.message : 'Could not change the database')
        // put the screen back to what the server has
        this.api.getDatabase(this.id).then(d => { if (!this.opsWaiting) this.set({ schema: d.schema }) }, () => {})
      },
    )
  }

  /* ── rows ── */

  /** resolves once a row made on this screen exists on the server */
  async whenCreated(id: string): Promise<void> { await this.creating.get(id)?.catch(() => {}) }

  row(id: string): DbRow | undefined { return this.state.rows.find(r => r.id === id) }

  private patchRowLocal(id: string, p: Partial<DbRow>) {
    this.set({ rows: this.state.rows.map(r => (r.id === id ? { ...r, ...p } : r)) })
  }

  /** Change cells / title / order of a row: on the screen now, saved shortly. */
  edit(id: string, patch: RowPatch): void {
    const r = this.row(id)
    if (!r) return
    const local: Partial<DbRow> = { updated_at: new Date().toISOString(), updated_by: this.me?.id ?? r.updated_by, updated_by_name: this.me?.name ?? r.updated_by_name }
    if ('title' in patch) local.title = patch.title ?? ''
    if ('icon' in patch) local.icon = patch.icon ?? null
    if ('sort_key' in patch && patch.sort_key) local.sort_key = patch.sort_key
    if (patch.values) {
      const values = { ...r.values }
      for (const [k, v] of Object.entries(patch.values)) { if (v == null || (Array.isArray(v) && !v.length)) delete values[k]; else values[k] = v }
      local.values = values
    }
    let rows = this.state.rows.map(x => (x.id === id ? { ...x, ...local } : x))
    if (local.sort_key) rows = rows.sort(byOrder)
    this.set({ rows })
    this.queue.change(id, patch)
  }

  setCell(id: string, propId: string, value: unknown): void {
    if (propId === 'title' || this.state.schema?.properties.find(p => p.id === propId)?.type === 'title') this.edit(id, { title: String(value ?? '') })
    else this.edit(id, { values: { [propId]: value } })
  }

  /** Add a row (after `afterId`, or at the end) with starting values (e.g. the board column or calendar day). */
  addRow(opts: { afterId?: string | null; beforeId?: string | null; values?: Record<string, unknown>; title?: string } = {}): DbRow {
    const rows = this.state.rows
    let sort_key: string
    const ai = opts.afterId ? rows.findIndex(r => r.id === opts.afterId) : -1
    const bi = opts.beforeId ? rows.findIndex(r => r.id === opts.beforeId) : -1
    if (ai >= 0) sort_key = rows[ai + 1] ? keyBetween(rows[ai].sort_key, rows[ai + 1].sort_key) : keyAfter(rows[ai].sort_key)
    else if (bi >= 0) sort_key = keyBetween(rows[bi - 1]?.sort_key ?? null, rows[bi].sort_key)
    else sort_key = keyAfter(rows.at(-1)?.sort_key ?? null)
    const t = new Date().toISOString()
    const row: DbRow = {
      id: newId('r'), database_id: this.id, sort_key, title: opts.title ?? '', icon: null, cover: null, values: { ...(opts.values ?? {}) },
      created_by: this.me?.id ?? '', created_by_name: this.me?.name ?? null, created_at: t, updated_by: this.me?.id ?? null,
      updated_by_name: this.me?.name ?? null, updated_at: t, archived_at: null,
    }
    this.set({ rows: [...rows, row].sort(byOrder) })
    const p = this.api.createRow(this.id, { id: row.id, sort_key, title: row.title, values: row.values }).then(
      saved => { this.creating.delete(row.id); this.patchRowLocal(row.id, { created_at: saved.created_at }) },
      e => {
        this.creating.delete(row.id)
        this.set({ rows: this.state.rows.filter(r => r.id !== row.id) })
        this.onError(e instanceof Error ? e.message : 'Could not add the row')
        throw e
      },
    )
    p.catch(() => {})
    this.creating.set(row.id, p)
    return row
  }

  /** set by the database on screen: opens a row's side peek (Undo after a delete reopens it) */
  openRow: ((id: string) => void) | null = null

  async trash(id: string): Promise<boolean> {
    const t = new Date().toISOString()
    this.patchRowLocal(id, { archived_at: t })
    await this.creating.get(id)
    await this.queue.flush()
    try { await this.api.rowAction(id, 'trash'); return true } catch (e) { this.patchRowLocal(id, { archived_at: null }); this.onError(e instanceof Error ? e.message : 'Could not delete'); return false }
  }

  async restore(id: string): Promise<void> {
    this.patchRowLocal(id, { archived_at: null })
    try { await this.api.rowAction(id, 'restore') } catch (e) { this.onError(e instanceof Error ? e.message : 'Could not restore'); this.load(true) }
  }

  async deleteForever(id: string): Promise<void> {
    try { await this.api.deleteRowForever(id); this.set({ rows: this.state.rows.filter(r => r.id !== id) }) } catch (e) { this.onError(e instanceof Error ? e.message : 'Could not delete') }
  }

  async duplicate(id: string): Promise<void> {
    await this.creating.get(id)
    await this.queue.flush()
    try { const { row } = await this.api.rowAction(id, 'duplicate'); this.set({ rows: [...this.state.rows, row].sort(byOrder) }) } catch (e) { this.onError(e instanceof Error ? e.message : 'Could not copy') }
  }

  /** a row opened elsewhere (its own page) brings its newest copy */
  upsertRow(row: DbRow) {
    const have = this.row(row.id)
    this.set({ rows: have ? this.state.rows.map(r => (r.id === row.id ? { ...r, ...row } : r)) : [...this.state.rows, row].sort(byOrder) })
  }
}

const registry = new WeakMap<DocsApi, Map<string, DatabaseStore>>()

export function getStore(api: DocsApi, id: string, onError: (m: string) => void): DatabaseStore {
  let m = registry.get(api)
  if (!m) { m = new Map(); registry.set(api, m) }
  let s = m.get(id)
  if (!s) { s = new DatabaseStore(api, id, onError); m.set(id, s) }
  return s
}

export function useDatabase(store: DatabaseStore): DbState {
  useEffect(() => { store.load() }, [store])
  // flush unsaved cells when the tab hides or closes
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') void store.queue.flush() }
    const unload = (e: BeforeUnloadEvent) => { if (store.queue.dirty) { void store.queue.flush(); e.preventDefault() } }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('beforeunload', unload)
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('beforeunload', unload) }
  }, [store])
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}
