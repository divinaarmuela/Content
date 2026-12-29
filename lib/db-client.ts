'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getApp, getApps, initializeApp } from 'firebase/app'
import { getDatabase, ref, query, orderByChild, equalTo, onValue, limitToLast, type Query } from 'firebase/database'
import { firebaseConfig } from './firebase-config'
import { JSON_ARRAY_COLUMNS, JSON_COLUMNS, NULLABLE_COLUMNS, type Row, type TableName } from './db-types'
import { pickPushdown } from './db-indexes'
import type { LiveChannel } from './live'

/**
 * Live reads straight from Realtime Database in the browser: the board
 * renders from a snapshot and re-renders the instant anyone changes a row.
 * Writes still go through the API routes, which own side effects.
 */

function db() {
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig())
  return getDatabase(app)
}

export function snapshotToRows<T>(name: TableName, val: Record<string, any> | null): T[] {
  if (!val) return []
  const nullable = NULLABLE_COLUMNS[name] ?? []
  const json = JSON_COLUMNS[name] ?? []
  const jsonArray = JSON_ARRAY_COLUMNS[name] ?? []
  return Object.entries(val).map(([id, r]) => {
    const row: any = { ...r, id: r?.id ?? id }
    for (const c of nullable) if (row[c] === undefined) row[c] = null
    // The Realtime Database stores no empty object/array: a json column
    // written as `{}` reads back missing. Restore it — null if the column is
    // nullable, else the empty value its Postgres default had. Mirrors
    // normalise() in lib/db.ts.
    for (const c of json) {
      if (row[c] !== undefined && row[c] !== null) continue
      row[c] = (nullable as readonly string[]).includes(c)
        ? null
        : (jsonArray as readonly string[]).includes(c) ? [] : {}
    }
    return row as T
  })
}

/**
 * A whole table, live, outside React: `onRows` is called with every row now and again on every change. Returns the
 * unsubscribe. For a screen that keeps its own state and merges what arrives (Docs' page list, docs-live-core).
 */
export function watchTable<T>(name: TableName, onRows: (rows: T[]) => void, onError?: (message: string) => void): () => void {
  return onValue(ref(db(), `/mdm/tables/${name}`), snap => onRows(snapshotToRows<T>(name, snap.val())), e => onError?.(e.message))
}

export type ClientQuery<T> = { where?: (r: T) => boolean; orderBy?: [keyof T & string, 'asc' | 'desc'][]; limit?: number }

/**
 * A ROW THAT DID NOT CHANGE STAYS THE SAME OBJECT (28 Oct 2026: "its still slow for my colleague's iMac … her Asana is
 * so quick"). The live database hands back the whole table as new objects on every change anywhere in it — one task's
 * description autosaving rebuilt all ~490 to-dos, and every row the list keeps from redrawing (memo, by identity) drew
 * again, several times a second while someone typed. Here a row whose contents are the same as last time is handed back
 * as last time's object, so only the row that changed draws. `cache` is the hook's own, carried between updates.
 */
export function keepUnchanged<T extends { id?: unknown }>(rows: T[], cache: Map<string, { key: string; row: T }>): T[] {
  const seen = new Set<string>()
  const out = rows.map(r => {
    const id = String(r.id)
    seen.add(id)
    const key = JSON.stringify(r)
    const had = cache.get(id)
    if (had && had.key === key) return had.row
    cache.set(id, { key, row: r })
    return r
  })
  for (const id of cache.keys()) if (!seen.has(id)) cache.delete(id)
  return out
}

/** keepUnchanged for rows a page builds itself (its own `...row` copies): the same object while the contents are the same */
export function useSteadyRows<T extends { id?: unknown }>(rows: T[]): T[] {
  const cache = useRef(new Map<string, { key: string; row: T }>())
  return useMemo(() => keepUnchanged(rows, cache.current), [rows])
}

export function applyQuery<T>(rows: T[], q: ClientQuery<T>): T[] {
  let out = q.where ? rows.filter(q.where) : rows.slice()
  if (q.orderBy?.length) {
    const ob = q.orderBy
    out.sort((a: any, b: any) => {
      for (const [col, dir] of ob) {
        const x = a[col], y = b[col]
        if (x === y) continue
        if (x == null) return 1
        if (y == null) return -1
        return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1)
      }
      return 0
    })
  }
  if (q.limit != null) out = out.slice(0, q.limit)
  return out
}

/**
 * `where`/`orderBy` run inside a `useMemo` keyed on their identity, so pass
 * referentially stable callbacks/arrays (`useCallback`/`useMemo` at the call
 * site) — a fresh arrow function every render defeats the memo and, worse,
 * re-subscribes nothing (the live listener doesn't depend on them) but still
 * re-sorts/re-filters every render.
 */
export function useTable<T extends Row>(
  name: TableName,
  opts: ClientQuery<T> & { by?: Partial<T>; enabled?: boolean } = {},
) {
  const [raw, setRaw] = useState<Record<string, any> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const byKey = opts.by ? JSON.stringify(opts.by) : ''
  const enabled = opts.enabled ?? true
  const same = useRef(new Map<string, { key: string; row: T }>())

  useEffect(() => {
    if (!enabled) { setLoading(false); return }
    let q: Query = ref(db(), `/mdm/tables/${name}`)
    const by = byKey ? (JSON.parse(byKey) as Record<string, unknown>) : null
    // Only push a key down as an orderBy/equalTo query when it is a declared
    // indexed column — an unindexed query 400s against the real database
    // the moment rules are enforced. Mirrors lib/db.ts's readAll exactly.
    const pushed = pickPushdown(by)
    if (pushed) q = query(q, orderByChild(pushed.key), equalTo(pushed.value as string | number | boolean))
    setLoading(true)
    const off = onValue(q, snap => { setRaw(snap.val()); setLoading(false); setError(null) }, e => { setError(e.message); setLoading(false) })
    return off
  }, [name, byKey, enabled])

  const rows = useMemo(() => {
    let r = keepUnchanged(snapshotToRows<T>(name, raw), same.current)
    const by = byKey ? (JSON.parse(byKey) as Record<string, unknown>) : null
    if (by) {
      // Filter in memory every `by` key EXCEPT the one actually pushed down
      // as a query above (matched by key name, not position) — including a
      // pushdown-eligible key whose value happened to be null/undefined,
      // which was never sent to the server as a query in the first place.
      const pushed = pickPushdown(by)
      const entries = Object.entries(by).filter(([k]) => k !== pushed?.key)
      if (entries.length) r = r.filter((row: any) => entries.every(([k, v]) => (v == null ? row[k] == null : row[k] === v)))
    }
    return applyQuery(r, opts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, name, byKey, opts.where, opts.orderBy, opts.limit])

  return { rows, loading, error }
}

export function useRow<T extends Row>(name: TableName, id: string | null | undefined) {
  const [row, setRow] = useState<T | null>(null)
  const [loading, setLoading] = useState(Boolean(id))
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!id) { setRow(null); setLoading(false); setError(null); return }
    setLoading(true)
    // Without the error callback a listener that is refused or drops never
    // calls back at all: `loading` stays true and the page spins forever.
    return onValue(ref(db(), `/mdm/tables/${name}/${id}`), snap => {
      const v = snap.val()
      setRow(v ? snapshotToRows<T>(name, { [id]: v })[0] : null)
      setLoading(false)
      setError(null)
    }, e => { setError(e.message); setLoading(false) })
  }, [name, id])
  return { row, loading, error }
}

/**
 * Subscribe to a change marker. Same contract as the old Inngest hook: the
 * callback refetches through its own authenticated API. Includes the
 * visibility-aware poll so a dropped socket or a sleeping laptop still
 * catches up. Keep `onChange` referentially stable (useCallback).
 */
export function useLive(channel: LiveChannel, onChange: (hint: Record<string, unknown> & { ts: number }) => void, opts?: { pollMs?: number }) {
  const lastTs = useRef(0)
  useEffect(() => {
    return onValue(ref(db(), `/mdm/live/${channel}`), snap => {
      const v = snap.val() as (Record<string, unknown> & { ts: number }) | null
      if (!v?.ts || v.ts === lastTs.current) return
      const first = lastTs.current === 0
      lastTs.current = v.ts
      if (!first) onChange(v)  // the initial snapshot is history, not news
    })
  }, [channel, onChange])
  useEffect(() => {
    const tick = () => { if (!document.hidden) onChange({ ts: Date.now() }) }
    const id = window.setInterval(tick, opts?.pollMs ?? 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [onChange, opts?.pollMs])
}

/**
 * Calls `onNewest` with the newest row of a table by one column, live, the moment it changes — one row on the wire,
 * not the table. The Inbox uses it on `inbox_touches.last_at` (3 Nov 2026: "why not immediate update?"): Zernio's
 * webhook notes a comment or DM there, and the client list re-sorts within a second or two instead of on a timer.
 */
export function useNewest<T extends Row>(name: TableName, column: keyof T & string, onNewest: (row: T | null) => void) {
  const cb = useRef(onNewest)
  cb.current = onNewest
  useEffect(() => {
    const q = query(ref(db(), `/mdm/tables/${name}`), orderByChild(column), limitToLast(1))
    return onValue(q, snap => { cb.current(snapshotToRows<T>(name, snap.val())[0] ?? null) }, () => { /* offline — the timer still covers it */ })
  }, [name, column])
}
