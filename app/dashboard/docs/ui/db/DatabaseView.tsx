'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Plus, Search, ArrowUpDown, Filter, SlidersHorizontal, MoreHorizontal, Loader2, X, RotateCcw, Trash2, ChevronDown } from 'lucide-react'
import {
  applyView, defaultView, VIEW_TYPES, VIEW_LABEL, opKind,
  type DbRow, type DbSchema, type DbView, type Lookup, type SchemaOp,
} from '@/app/lib/docs-db-core'
import { useDocs } from '../store'
import { getStore, useDatabase, type DatabaseStore } from './dbStore'
import { Floating } from './cells'
import { FilterMenu, SortMenu, PropertiesMenu, ViewMenu, VIEW_ICONS } from './menus'
import TableView from './TableView'
import { BoardView, CalendarView, GalleryView, ListView } from './OtherViews'
import RowPeek from './RowPeek'

/** What every view gets. */
export type ViewCtx = {
  store: DatabaseStore
  schema: DbSchema
  view: DbView
  rows: DbRow[]
  rowsRef: MutableRefObject<DbRow[]>
  lk: Lookup
  people: { id: string; name: string }[]
  clients: { id: string; name: string }[]
  op: (op: SchemaOp) => void
  openRow: (id: string) => void
  /** values a new row starts with so it shows in this view (from simple filters), as Notion does */
  newRowValues: () => Record<string, unknown>
  showFilters: () => void
}

export function useDbStore(id: string): DatabaseStore {
  const { api, setNotice, ws } = useDocs()
  const store = useMemo(() => getStore(api, id, setNotice), [api, id, setNotice])
  store.me = ws?.me ?? null
  return store
}

export function useLookup(): { lk: Lookup; people: { id: string; name: string }[]; clients: { id: string; name: string }[] } {
  const { ws } = useDocs()
  return useMemo(() => {
    const people = ws?.people ?? []
    const clients = ws?.clients ?? []
    return { people, clients, lk: { people: new Map(people.map(p => [p.id, p.name])), clients: new Map(clients.map(c => [c.id, c.name])) } }
  }, [ws?.people, ws?.clients])
}

/**
 * A DATABASE — its view tabs, the toolbar (filter, sort, search, properties) and the chosen view. `inline` = inside
 * a page (a "/Database" block): a fixed-height table, and the page's own title is the database's link.
 */
export default function DatabaseView({ id, inline = false }: { id: string; inline?: boolean }) {
  const store = useDbStore(id)
  const state = useDatabase(store)
  const { lk, people, clients } = useLookup()
  const { byId, navigate } = useDocs()
  const [viewId, setViewId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [menu, setMenu] = useState<{ kind: 'filter' | 'sort' | 'props' | 'more' | 'addView' | 'view'; rect: DOMRect; viewId?: string } | null>(null)
  const [peek, setPeek] = useState<string | null>(null)
  const toolbar = useRef<HTMLDivElement>(null)

  useEffect(() => { try { setViewId(localStorage.getItem(`docs.view.${id}`)) } catch { /* private mode */ } }, [id])
  const pickView = (v: string) => { setViewId(v); try { localStorage.setItem(`docs.view.${id}`, v) } catch { /* private mode */ } }

  const schema = state.schema
  const view = schema ? schema.views.find(v => v.id === viewId) ?? schema.views[0] : null
  const rows = useMemo(() => (schema && view ? applyView(state.rows, schema, view, lk, search) : []), [state.rows, schema, view, lk, search])
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const op = useCallback((o: SchemaOp) => store.op(o), [store])
  const openRow = useCallback((rid: string) => setPeek(rid), [])
  useEffect(() => { store.openRow = openRow; return () => { if (store.openRow === openRow) store.openRow = null } }, [store, openRow])
  const showFilters = useCallback(() => {
    const r = toolbar.current?.querySelector('[data-tb="filter"]')?.getBoundingClientRect()
    if (r) setTimeout(() => setMenu({ kind: 'filter', rect: r }), 0)
  }, [])

  const ctx: ViewCtx | null = useMemo(() => (schema && view ? {
    store, schema, view, rows, rowsRef, lk, people, clients, op, openRow, showFilters,
    newRowValues: () => {
      const vals: Record<string, unknown> = {}
      for (const f of view.filters) {
        const p = schema.properties.find(x => x.id === f.prop)
        if (!p || f.value == null || f.value === '') continue
        const k = opKind(p.type)
        if (k === 'option' && f.op === 'is') vals[p.id] = f.value
        if (k === 'list' && f.op === 'contains') vals[p.id] = [f.value]
        if (p.type === 'checkbox' && f.op === 'checked') vals[p.id] = true
      }
      return vals
    },
  } : null), [schema, view, rows, store, lk, people, clients, op, openRow, showFilters])

  if (state.error && !schema) return <p className="px-2 py-6 text-[14px] text-red-600">{state.error} <button className="underline" onClick={() => store.load(true)}>Try again</button></p>
  if (!schema || !view || !ctx) return <div className="grid h-40 place-items-center text-neutral-400"><Loader2 className="h-5 w-5 animate-spin" /></div>

  const dbPage = byId.get(id)
  const deleted = state.rows.filter(r => r.archived_at)
  const open = (kind: NonNullable<typeof menu>['kind']) => (e: React.MouseEvent<HTMLElement>, viewId?: string) => setMenu({ kind, rect: e.currentTarget.getBoundingClientRect(), viewId })
  const tb = 'flex h-7 items-center gap-1 rounded px-1.5 text-[13px] hover:bg-neutral-100'

  return (
    <div className={`docs-db flex min-h-0 flex-col ${inline ? '' : 'h-full'}`} contentEditable={false} suppressContentEditableWarning>
      {inline && dbPage && (
        <button className="mb-1 truncate text-left text-[20px] font-bold text-neutral-900 hover:underline" onClick={() => navigate(id)}>{dbPage.icon ? `${dbPage.icon} ` : ''}{dbPage.title || 'Untitled database'}</button>
      )}
      {/* tabs + toolbar */}
      <div ref={toolbar} className="flex shrink-0 flex-wrap items-center gap-1 border-b border-neutral-200 pb-1">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label="Views">
          {schema.views.map(v => {
            const I = VIEW_ICONS[v.type]
            const on = v.id === view.id
            return (
              <button key={v.id} role="tab" aria-selected={on}
                className={`flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-[13px] ${on ? 'bg-neutral-100 font-medium text-neutral-900' : 'text-neutral-500 hover:bg-neutral-100'}`}
                onClick={e => { if (on) open('view')(e, v.id); else pickView(v.id) }}
                onContextMenu={e => { e.preventDefault(); open('view')(e, v.id) }}>
                <I className="h-3.5 w-3.5" />{v.name}{on && <ChevronDown className="h-3 w-3 text-neutral-400" />}
              </button>
            )
          })}
          <button className="grid h-7 w-7 shrink-0 place-items-center rounded text-neutral-400 hover:bg-neutral-100" aria-label="Add a view" onClick={open('addView')}><Plus className="h-4 w-4" /></button>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 text-neutral-500">
          {state.saving && <span className="mr-1 text-[12px] text-neutral-400">Saving…</span>}
          {state.saveError && <span className="mr-1 text-[12px] text-red-600" title={state.saveError}>Not saved, retrying…</span>}
          <button data-tb="filter" className={`${tb} ${view.filters.length ? 'text-[#2383E2]' : ''}`} onClick={open('filter')}><Filter className="h-3.5 w-3.5" /><span className="hidden sm:inline">Filter</span>{view.filters.length ? ` ${view.filters.length}` : ''}</button>
          <button className={`${tb} ${view.sorts.length ? 'text-[#2383E2]' : ''}`} onClick={open('sort')}><ArrowUpDown className="h-3.5 w-3.5" /><span className="hidden sm:inline">Sort</span>{view.sorts.length ? ` ${view.sorts.length}` : ''}</button>
          {searchOpen ? (
            <span className="flex h-7 items-center gap-1 rounded border border-neutral-200 px-1.5">
              <Search className="h-3.5 w-3.5" />
              <input autoFocus value={search} onChange={e => setSearch(e.target.value)} placeholder="Search…" aria-label="Search this database"
                className="w-28 bg-transparent text-[13px] text-neutral-800 outline-none sm:w-40" onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); setSearchOpen(false) } }} />
              <button aria-label="Close search" onClick={() => { setSearch(''); setSearchOpen(false) }}><X className="h-3.5 w-3.5" /></button>
            </span>
          ) : <button className={tb} aria-label="Search" onClick={() => setSearchOpen(true)}><Search className="h-3.5 w-3.5" /></button>}
          <button className={tb} aria-label="Properties" onClick={open('props')}><SlidersHorizontal className="h-3.5 w-3.5" /></button>
          <button className={tb} aria-label="More" onClick={open('more')}><MoreHorizontal className="h-3.5 w-3.5" /></button>
          <button className="ml-1 flex h-7 items-center gap-1 rounded bg-[#2383E2] px-2 text-[13px] font-medium text-white hover:bg-[#1b74cc]"
            onClick={() => { const r = store.addRow({ values: ctx.newRowValues(), beforeId: view.sorts.length ? null : state.rows.find(x => !x.archived_at)?.id ?? null }); setPeek(r.id) }}>New</button>
        </div>
      </div>

      <div className={`min-h-0 ${inline ? '' : 'flex-1'}`}>
        {view.type === 'table' && <TableView key={view.id} ctx={ctx} maxHeight={inline ? 460 : undefined} />}
        {view.type === 'board' && <BoardView ctx={ctx} inline={inline} />}
        {view.type === 'calendar' && <CalendarView ctx={ctx} />}
        {view.type === 'gallery' && <GalleryView ctx={ctx} inline={inline} />}
        {view.type === 'list' && <ListView ctx={ctx} maxHeight={inline ? 460 : undefined} />}
      </div>

      {menu && (
        <Floating anchor={menu.rect} onClose={() => setMenu(null)}>
          {menu.kind === 'filter' && <FilterMenu ctx={ctx} />}
          {menu.kind === 'sort' && <SortMenu ctx={ctx} />}
          {menu.kind === 'props' && <PropertiesMenu ctx={ctx} />}
          {menu.kind === 'view' && schema.views.find(v => v.id === menu.viewId) && <ViewMenu ctx={ctx} view={schema.views.find(v => v.id === menu.viewId)!} onClose={() => setMenu(null)} />}
          {menu.kind === 'addView' && (
            <div className="w-56 py-1">
              <p className="px-3 pb-1 pt-2 text-[11px] font-medium text-neutral-400">Add a view</p>
              {VIEW_TYPES.map(t => {
                const I = VIEW_ICONS[t]
                return <button key={t} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-neutral-100" onClick={() => {
                  const v = defaultView(t, VIEW_LABEL[t], schema)
                  op({ op: 'addView', view: v }); pickView(v.id); setMenu(null)
                }}><I className="h-4 w-4 text-neutral-500" />{VIEW_LABEL[t]}</button>
              })}
            </div>
          )}
          {menu.kind === 'more' && (
            <div className="w-72 py-1">
              <p className="px-3 pb-1 pt-2 text-[11px] font-medium text-neutral-400">Deleted rows</p>
              {!deleted.length && <p className="px-3 pb-2 text-neutral-400">None</p>}
              <div className="max-h-64 overflow-y-auto">
                {deleted.map(r => (
                  <div key={r.id} className="flex items-center gap-2 px-3 py-1">
                    <span className="min-w-0 flex-1 truncate">{r.title || 'Untitled'}</span>
                    <button className="text-neutral-400 hover:text-neutral-800" title="Restore" aria-label={`Restore ${r.title || 'Untitled'}`} onClick={() => void store.restore(r.id)}><RotateCcw className="h-3.5 w-3.5" /></button>
                    <button className="text-neutral-400 hover:text-red-600" title="Delete for good" aria-label={`Delete ${r.title || 'Untitled'} for good`} onClick={() => { if (window.confirm('Delete this row for good? This cannot be undone.')) void store.deleteForever(r.id) }}><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Floating>
      )}
      {peek && <RowPeek store={store} rowId={peek} onClose={() => setPeek(null)} />}
    </div>
  )
}
