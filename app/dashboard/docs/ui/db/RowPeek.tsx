'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronsRight, Maximize2, MoreHorizontal, Trash2, Copy, Loader2, Plus, Link as LinkIcon, ChevronRight, Menu } from 'lucide-react'
import { SaveQueue, newSessionId } from '@/app/lib/docs-autosave-core'
import { editedAgo } from '@/app/lib/docs-core'
import { COMPUTED_TYPES, type DbProperty } from '@/app/lib/docs-db-core'
import { useDocs } from '../store'
import { useDatabase, getStore, type DatabaseStore } from './dbStore'
import { CellView, CellEditor, Floating } from './cells'
import { PropIcon, PropertyMenu, AddPropertyMenu } from './menus'
import { useLookup, type ViewCtx } from './DatabaseView'

const Editor = dynamic(() => import('../Editor'), { ssr: false, loading: () => <div className="h-24" /> })

const SESSION = typeof window === 'undefined' ? 'server' : newSessionId()
const bodyCache = new Map<string, unknown[]>()

/** A row opened at the side of its database (Notion's "side peek"). */
export default function RowPeek({ store, rowId, onClose }: { store: DatabaseStore; rowId: string; onClose: () => void }) {
  const { navigate } = useDocs()
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.docs-floating')) onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[55]" role="dialog" aria-label="Row">
      <div className="absolute inset-0 bg-black/10 sm:bg-transparent" onClick={onClose} />
      <div className="docs-root absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden bg-white text-neutral-800 shadow-[-8px_0_30px_rgba(15,15,15,0.12)] sm:w-[min(640px,55vw)]">
        <div className="flex h-11 shrink-0 items-center gap-1 px-2">
          <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" aria-label="Close" onClick={onClose}><ChevronsRight className="h-4 w-4" /></button>
          <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" aria-label="Open as full page" title="Open as full page" onClick={() => { void store.queue.flush(); navigate(rowId) }}><Maximize2 className="h-4 w-4" /></button>
          <span className="flex-1" />
          <RowMenu store={store} rowId={rowId} after={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <RowPage store={store} rowId={rowId} />
        </div>
      </div>
    </div>
  )
}

function RowMenu({ store, rowId, after }: { store: DatabaseStore; rowId: string; after: () => void }) {
  const { setNotice, showUndo } = useDocs()
  const [rect, setRect] = useState<DOMRect | null>(null)
  return (
    <>
      <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" aria-label="Row options" onClick={e => setRect(e.currentTarget.getBoundingClientRect())}><MoreHorizontal className="h-4 w-4" /></button>
      {rect && (
        <Floating anchor={rect} onClose={() => setRect(null)}>
          <div className="w-52 py-1">
            <button className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-neutral-100" onClick={() => { void navigator.clipboard?.writeText(`${location.origin}/dashboard/docs/${rowId}`).then(() => setNotice('Link copied')); setRect(null) }}><LinkIcon className="h-3.5 w-3.5 text-neutral-500" />Copy link</button>
            <button className="flex w-full items-center gap-2 px-3 py-1.5 hover:bg-neutral-100" onClick={() => { setRect(null); void store.duplicate(rowId) }}><Copy className="h-3.5 w-3.5 text-neutral-500" />Duplicate</button>
            <button className="flex w-full items-center gap-2 px-3 py-1.5 text-red-600 hover:bg-neutral-100" onClick={() => { setRect(null); after(); void store.trash(rowId).then(ok => { if (ok) showUndo('Row deleted', () => { void store.restore(rowId).then(() => store.openRow?.(rowId)) }) }) }}><Trash2 className="h-3.5 w-3.5" />Delete</button>
          </div>
        </Floating>
      )}
    </>
  )
}

/** A row as a page: its title, its properties, then its body (the normal block editor with autosave). */
export function RowPage({ store, rowId }: { store: DatabaseStore; rowId: string }) {
  const state = useDatabase(store)
  const { api } = useDocs()
  const { lk, people, clients } = useLookup()
  const row = state.rows.find(r => r.id === rowId)
  const schema = state.schema
  const [content, setContent] = useState<unknown[] | null>(() => bodyCache.get(rowId) ?? null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ prop: DbProperty; rect: DOMRect } | null>(null)
  const [propMenu, setPropMenu] = useState<{ prop: DbProperty; rect: DOMRect } | null>(null)
  const [addRect, setAddRect] = useState<DOMRect | null>(null)
  const [status, setStatus] = useState<string>('')

  useEffect(() => {
    let alive = true
    if (bodyCache.has(rowId)) { setContent(bodyCache.get(rowId)!); return }
    setContent(null)
    // a row still being made has no body yet
    if (row && Date.now() - Date.parse(row.created_at) < 5000 && !row.title) { bodyCache.set(rowId, []); setContent([]); return }
    api.getRow(rowId).then(r => { if (!alive) return; bodyCache.set(rowId, r.content); setContent(r.content) }, e => { if (alive) setLoadErr(e instanceof Error ? e.message : 'Could not open') })
    return () => { alive = false }
  }, [rowId, api]) // eslint-disable-line react-hooks/exhaustive-deps

  // the body's autosave, as a page's
  const queue = useRef<SaveQueue<() => unknown[]> | null>(null)
  useEffect(() => {
    const q = new SaveQueue<() => unknown[]>({
      delay: 600,
      send: async (get, seq) => {
        const c = get()
        bodyCache.set(rowId, c)
        await store.whenCreated(rowId) // a brand-new row must exist before its body is saved
        await api.save(rowId, c, SESSION, seq)
      },
      onStatus: s => setStatus(s === 'error' ? 'Not saved, retrying…' : s === 'saving' || s === 'pending' ? 'Saving…' : s === 'saved' ? 'Saved' : ''),
    })
    queue.current = q
    const hide = () => { if (document.visibilityState === 'hidden') void q.flush() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); void q.flush(); q.dispose() }
  }, [rowId, api, store])
  const onChange = useCallback((get: () => unknown[]) => queue.current?.change(get), [])

  const [title, setTitle] = useState(row?.title ?? '')
  const typing = useRef(false)
  useEffect(() => { if (!typing.current) setTitle(row?.title ?? '') }, [row?.title])
  const ta = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { const el = ta.current; if (el) { el.style.height = '0px'; el.style.height = `${el.scrollHeight}px` } }, [title])
  // a new row: straight into its title
  useEffect(() => { if (row && !row.title) ta.current?.focus() }, [rowId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!schema || !row) {
    if (state.error) return <p className="p-8 text-red-600">{state.error}</p>
    return <div className="grid h-40 place-items-center text-neutral-400">{state.schema ? 'This row is not here any more.' : <Loader2 className="h-5 w-5 animate-spin" />}</div>
  }
  const ctx: ViewCtx = {
    store, schema, view: schema.views[0], rows: state.rows, rowsRef: { current: state.rows }, lk, people, clients,
    op: o => store.op(o), openRow: () => {}, newRowValues: () => ({}), showFilters: () => {},
  }
  const props = schema.properties.filter(p => p.type !== 'title')

  return (
    <div className="mx-auto w-full max-w-[860px] pb-[30vh]">
      {row.archived_at && (
        <div className="docs-trashbar mx-4 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-[13px] text-neutral-600" role="status">
          <span className="flex items-center gap-2 font-medium text-red-600"><Trash2 className="h-4 w-4" />This row is deleted</span>
          <button className="ml-auto rounded-md border border-neutral-200 bg-white px-2.5 py-1 font-medium text-neutral-800 hover:bg-neutral-100" onClick={() => void store.restore(row.id)}>Restore</button>
        </div>
      )}
      <div className="px-6 pt-8 sm:px-[54px]">
        <textarea ref={ta} value={title} rows={1} placeholder="Untitled" aria-label="Row title"
          className="docs-title block w-full resize-none overflow-hidden bg-transparent text-[30px] font-bold leading-tight text-neutral-900 outline-none placeholder:text-neutral-300 sm:text-[36px]"
          onFocus={() => { typing.current = true }} onBlur={() => { typing.current = false }}
          onChange={e => { const v = e.target.value.replace(/[\r\n]+/g, ' '); setTitle(v); store.setCell(row.id, 'title', v) }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); document.querySelector<HTMLElement>('.docs-row-body [contenteditable="true"]')?.focus() } }} />
        <div className="mt-3 space-y-0.5 text-[14px]">
          {props.map(p => (
            <div key={p.id} className="flex min-h-[34px] items-start gap-2">
              <button className="flex w-36 shrink-0 items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-neutral-500 hover:bg-neutral-100 sm:w-40" onClick={e => setPropMenu({ prop: p, rect: e.currentTarget.getBoundingClientRect() })}>
                <PropIcon type={p.type} /><span className="truncate">{p.name}</span>
              </button>
              <div role="button" tabIndex={0} aria-label={`Edit ${p.name}`}
                className={`flex min-h-[32px] min-w-0 flex-1 items-center rounded px-1.5 py-1 ${COMPUTED_TYPES.has(p.type) ? '' : 'cursor-pointer hover:bg-neutral-100'}`}
                onClick={e => { if (p.type === 'checkbox' || COMPUTED_TYPES.has(p.type)) return; setEdit({ prop: p, rect: e.currentTarget.getBoundingClientRect() }) }}
                onKeyDown={e => { if (e.key === 'Enter' && p.type !== 'checkbox' && !COMPUTED_TYPES.has(p.type)) setEdit({ prop: p, rect: e.currentTarget.getBoundingClientRect() }) }}>
                <CellView row={row} prop={p} lk={lk} onToggle={v => store.setCell(row.id, p.id, v)} />
                {p.type !== 'checkbox' && !COMPUTED_TYPES.has(p.type) && !hasValue(row, p) && <span className="text-neutral-300">Empty</span>}
              </div>
            </div>
          ))}
          <button className="flex items-center gap-1.5 rounded px-1.5 py-1.5 text-neutral-400 hover:bg-neutral-100" onClick={e => setAddRect(e.currentTarget.getBoundingClientRect())}><Plus className="h-3.5 w-3.5" />Add a property</button>
        </div>
        <p className="mt-2 text-[12px] text-neutral-400">{row.updated_by_name ? `Last edited by ${row.updated_by_name}, ${editedAgo(row.updated_at)}` : ''}{status ? ` · ${status}` : ''}</p>
        <div className="mt-3 border-t border-neutral-200" />
      </div>
      <div className="docs-row-body pt-3">
        {loadErr ? <p className="px-6 text-red-600 sm:px-[54px]">{loadErr}</p>
          : content ? <Editor key={rowId} pageId={rowId} initialContent={content} onChange={onChange} smallText={false} isRow />
            : <div className="h-24" />}
      </div>
      {edit && (
        <Floating anchor={edit.rect} onClose={() => setEdit(null)}>
          <CellEditor row={row} prop={schema.properties.find(p => p.id === edit.prop.id) ?? edit.prop} lk={lk} people={people} clients={clients}
            onSet={v => store.setCell(row.id, edit.prop.id, v)} onAddOption={o => store.op({ op: 'addOption', propId: edit.prop.id, option: o })}
            onDone={() => setEdit(null)} />
        </Floating>
      )}
      {propMenu && <Floating anchor={propMenu.rect} onClose={() => setPropMenu(null)}><PropertyMenu ctx={ctx} prop={propMenu.prop} onClose={() => setPropMenu(null)} /></Floating>}
      {addRect && <Floating anchor={addRect} onClose={() => setAddRect(null)}><AddPropertyMenu ctx={ctx} onDone={() => setAddRect(null)} /></Floating>}
    </div>
  )
}

function hasValue(row: { values: Record<string, unknown> }, p: DbProperty) {
  const v = row.values[p.id]
  return !(v == null || v === '' || (Array.isArray(v) && !v.length))
}

/** A row opened as a full page (its own address). */
export function RowFullPage({ id, onOpenSidebar }: { id: string; onOpenSidebar: () => void }) {
  const { api, setNotice, byId, navigate, ws } = useDocs()
  const [dbId, setDbId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setDbId(null); setErr(null)
    api.getRow(id).then(r => {
      if (!alive) return
      bodyCache.set(id, r.content)
      const s = getStore(api, r.database.id, setNotice)
      s.upsertRow(r.row)
      setDbId(r.database.id)
    }, e => { if (alive) setErr(e instanceof Error ? e.message : 'Could not open') })
    return () => { alive = false }
  }, [id, api, setNotice])
  const store = dbId ? getStore(api, dbId, setNotice) : null
  if (store) store.me = ws?.me ?? null
  const db = dbId ? byId.get(dbId) : null
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 px-2 sm:px-3">
        <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100 md:hidden" onClick={onOpenSidebar} aria-label="Show pages"><Menu className="h-4 w-4" /></button>
        {db && <button className="max-w-[200px] truncate rounded px-1.5 py-0.5 text-[13px] text-neutral-600 hover:bg-neutral-100" onClick={() => navigate(db.id)}>{db.icon ? `${db.icon} ` : ''}{db.title || 'Untitled'}</button>}
        {db && <ChevronRight className="h-3 w-3 text-neutral-300" />}
        <span className="flex-1" />
        {store && <RowMenu store={store} rowId={id} after={() => db && navigate(db.id)} />}
      </div>
      <div className="docs-scroll min-h-0 flex-1 overflow-y-auto">
        {err ? <p className="grid h-40 place-items-center text-[14px] text-neutral-500">This page is not here any more. It may have been deleted.</p>
          : store ? <RowPage store={store} rowId={id} /> : <div className="grid h-40 place-items-center text-neutral-400"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      </div>
    </div>
  )
}
