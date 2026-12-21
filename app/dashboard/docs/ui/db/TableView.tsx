'use client'

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plus, Maximize2 } from 'lucide-react'
import { clampWidth, moveColumn, visibleProps, COMPUTED_TYPES, type DbProperty, type DbRow } from '@/app/lib/docs-db-core'
import { CellView, CellEditor, Floating } from './cells'
import { PropIcon, PropertyMenu, AddPropertyMenu } from './menus'
import type { ViewCtx } from './DatabaseView'

/**
 * THE TABLE VIEW — a spreadsheet of the rows, as Notion's. Only the rows in sight are drawn (fixed row height, a
 * spacer above and below), so 2,000 rows scroll as smoothly as 20. Click a cell to select it; arrows move; Enter or
 * just typing edits; Escape leaves; Delete clears. Columns resize from their right edge and reorder by dragging.
 */

export const ROW_H = 34
const HEAD = 34
const OVERSCAN = 16
const DEFAULT_W = (p: DbProperty) => (p.type === 'title' ? 280 : p.type === 'checkbox' ? 90 : 180)

type Pos = { r: number; c: number }

export default function TableView({ ctx, maxHeight }: { ctx: ViewCtx; maxHeight?: number }) {
  const { schema, view, rows, store, op, openRow } = ctx
  const cols = useMemo(() => visibleProps(schema, view), [schema, view])
  const [liveW, setLiveW] = useState<Record<string, number>>({})
  const width = (p: DbProperty) => liveW[p.id] ?? view.widths[p.id] ?? DEFAULT_W(p)
  const widths = useMemo(() => cols.map(p => liveW[p.id] ?? view.widths[p.id] ?? DEFAULT_W(p)), [cols, liveW, view.widths])
  const totalW = widths.reduce((s, w) => s + w, 0)

  const scroller = useRef<HTMLDivElement>(null)
  // the window of rows drawn; it only changes (and the table only re-renders) when a new block of rows comes in sight
  const [win, setWin] = useState({ first: 0, last: 60 })
  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const top = Math.max(0, Math.floor((el.scrollTop - HEAD) / ROW_H))
    const bottom = Math.ceil((el.scrollTop + el.clientHeight) / ROW_H)
    setWin(w => {
      // keep the current window while what is on screen still sits inside it with some margin
      if (top >= w.first + 2 && bottom <= w.last - 2) return w
      return { first: Math.max(0, top - OVERSCAN), last: bottom + OVERSCAN }
    })
  }, [])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure])
  const onScroll = measure
  const first = Math.min(win.first, rows.length)
  const last = Math.min(rows.length, win.last)

  /* selection and editing */
  const [sel, setSel] = useState<Pos | null>(null)
  const [editing, setEditing] = useState<{ pos: Pos; rect: DOMRect; seed?: string } | null>(null)
  const cellEl = (p: Pos) => scroller.current?.querySelector<HTMLElement>(`[data-cell="${p.r}:${p.c}"]`) ?? null

  const ensureVisible = useCallback((p: Pos) => {
    const el = scroller.current
    if (!el) return
    const top = HEAD + p.r * ROW_H
    if (top < el.scrollTop + HEAD) el.scrollTop = top - HEAD
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight
  }, [])

  const startEdit = useCallback((p: Pos, seed?: string) => {
    const row = rows[p.r], prop = cols[p.c]
    if (!row || !prop) return
    if (prop.type === 'checkbox') { store.setCell(row.id, prop.id, !row.values[prop.id]); return }
    if (COMPUTED_TYPES.has(prop.type)) return
    ensureVisible(p)
    const open = () => { const el = cellEl(p); if (el) setEditing({ pos: p, rect: el.getBoundingClientRect(), seed }) }
    // open at once when the cell is drawn (typing must not be lost); otherwise on the next frame
    if (cellEl(p)) open(); else requestAnimationFrame(open)
  }, [rows, cols, store, ensureVisible])

  const startEditRef = useRef(startEdit)
  startEditRef.current = startEdit
  const selectCell = useCallback((r: number, c: number) => { setSel({ r, c }); scroller.current?.focus({ preventScroll: true }) }, [])
  const editCell = useCallback((r: number, c: number) => startEditRef.current({ r, c }), [])

  const move = (p: Pos) => {
    const n = { r: Math.max(0, Math.min(rows.length - 1, p.r)), c: Math.max(0, Math.min(cols.length - 1, p.c)) }
    setSel(n); ensureVisible(n)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (editing || !sel || (e.target as HTMLElement).closest('input,textarea')) return
    const k = e.key
    if (k === 'ArrowDown') { e.preventDefault(); move({ ...sel, r: sel.r + 1 }) }
    else if (k === 'ArrowUp') { e.preventDefault(); move({ ...sel, r: sel.r - 1 }) }
    else if (k === 'ArrowRight' || (k === 'Tab' && !e.shiftKey)) { e.preventDefault(); move({ ...sel, c: sel.c + 1 }) }
    else if (k === 'ArrowLeft' || (k === 'Tab' && e.shiftKey)) { e.preventDefault(); move({ ...sel, c: sel.c - 1 }) }
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); if (e.metaKey || e.ctrlKey) { const r = rows[sel.r]; if (r) openRow(r.id) } else startEdit(sel) }
    else if (k === ' ' && cols[sel.c]?.type === 'checkbox') { e.preventDefault(); startEdit(sel) }
    else if (k === 'Escape') setSel(null)
    else if (k === 'Backspace' || k === 'Delete') {
      const r = rows[sel.r], p = cols[sel.c]
      if (r && p && !COMPUTED_TYPES.has(p.type)) { e.preventDefault(); store.setCell(r.id, p.id, p.type === 'checkbox' ? false : null) }
    } else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const p = cols[sel.c]
      if (p && ['title', 'text', 'number', 'url', 'email', 'phone', 'select', 'multi_select', 'status'].includes(p.type)) { e.preventDefault(); startEdit(sel, k) }
    }
  }

  // a row deleted or filtered away under the selection
  useEffect(() => { if (sel && sel.r >= rows.length) setSel(rows.length ? { r: rows.length - 1, c: sel.c } : null) }, [rows.length, sel])

  /* column resize */
  const resizing = useRef<{ id: string; x: number; w: number } | null>(null)
  const onResizeDown = (e: React.PointerEvent, p: DbProperty) => {
    e.preventDefault(); e.stopPropagation()
    resizing.current = { id: p.id, x: e.clientX, w: width(p) }
    const mv = (ev: PointerEvent) => { const r = resizing.current; if (r) setLiveW(w => ({ ...w, [r.id]: clampWidth(r.w + ev.clientX - r.x) })) }
    const up = (ev: PointerEvent) => {
      const r = resizing.current
      resizing.current = null
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up)
      if (r) {
        const w = clampWidth(r.w + ev.clientX - r.x)
        op({ op: 'updateView', viewId: view.id, patch: { widths: { ...view.widths, [r.id]: w } } })
        setLiveW(x => { const n = { ...x }; delete n[r.id]; return n })
      }
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }

  /* column reorder (drag a header) */
  const [dragCol, setDragCol] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const [propMenu, setPropMenu] = useState<{ prop: DbProperty; rect: DOMRect } | null>(null)
  const [addMenu, setAddMenu] = useState<DOMRect | null>(null)

  const addRowAndEdit = () => {
    const vals = ctx.newRowValues()
    const r = store.addRow({ values: vals })
    requestAnimationFrame(() => {
      const idx = ctx.rowsRef.current.findIndex(x => x.id === r.id)
      if (idx >= 0) { setSel({ r: idx, c: 0 }); startEditLater({ r: idx, c: 0 }) }
    })
  }
  const startEditLater = (p: Pos) => { ensureVisible(p); setTimeout(() => { const el = cellEl(p); if (el) setEditing({ pos: p, rect: el.getBoundingClientRect() }) }, 30) }

  const editRow = editing ? rows[editing.pos.r] : null
  const editProp = editing ? cols[editing.pos.c] : null

  return (
    <div
      ref={scroller}
      className="docs-table relative overflow-auto outline-none"
      style={{ maxHeight: maxHeight ?? '100%', height: maxHeight ? undefined : '100%' }}
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={onKey}
      role="grid"
      aria-rowcount={rows.length}
      aria-label={`${view.name} table`}
    >
      <div style={{ width: totalW + 120, minWidth: '100%' }}>
        {/* header */}
        <div className="sticky top-0 z-10 flex border-b border-neutral-200 bg-white text-[13px] text-neutral-500" style={{ height: HEAD }} role="row">
          {cols.map((p, i) => (
            <div
              key={p.id}
              role="columnheader"
              className={`group relative flex shrink-0 items-center border-r border-neutral-200/70 ${dropAt === i && dragCol ? 'shadow-[inset_3px_0_0_#2383E2]' : ''}`}
              style={{ width: width(p) }}
              draggable={p.type !== 'title'}
              onDragStart={e => { setDragCol(p.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-docs-col', p.id) }}
              onDragOver={e => { if (dragCol) { e.preventDefault(); setDropAt(i === 0 ? 1 : i) } }}
              onDragEnd={() => { setDragCol(null); setDropAt(null) }}
              onDrop={e => {
                e.preventDefault()
                if (dragCol && dropAt != null) op({ op: 'updateView', viewId: view.id, patch: { order: moveColumn(schema, view, dragCol, dropAt - 1 - (cols.findIndex(c => c.id === dragCol) < dropAt ? 1 : 0)) } })
                setDragCol(null); setDropAt(null)
              }}
            >
              <button className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left hover:bg-neutral-100" onClick={e => setPropMenu({ prop: p, rect: e.currentTarget.getBoundingClientRect() })}>
                <PropIcon type={p.type} /><span className="truncate">{p.name}</span>
              </button>
              <span className="absolute -right-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize hover:bg-[#2383E2]/40" onPointerDown={e => onResizeDown(e, p)} aria-hidden />
            </div>
          ))}
          <button className="grid w-10 shrink-0 place-items-center hover:bg-neutral-100" aria-label="Add a property" onClick={e => setAddMenu(e.currentTarget.getBoundingClientRect())}><Plus className="h-4 w-4" /></button>
        </div>
        {/* body: only the rows in sight */}
        <div style={{ height: rows.length * ROW_H, position: 'relative' }}>
          {rows.slice(first, last).map((r, k) => {
            const ri = first + k
            return (
              <TableRow key={r.id} row={r} ri={ri} cols={cols} widths={widths} ctx={ctx}
                selC={sel?.r === ri ? sel.c : -1}
                onSelect={selectCell}
                onEdit={editCell}
              />
            )
          })}
        </div>
        <button className="flex h-[34px] w-full items-center gap-1.5 border-b border-neutral-100 px-2 text-[14px] text-neutral-400 hover:bg-neutral-50" onClick={addRowAndEdit}>
          <Plus className="h-4 w-4" />New
        </button>
        <div className="px-2 py-1.5 text-[12px] text-neutral-400">{rows.length} {rows.length === 1 ? 'row' : 'rows'}</div>
      </div>

      {editing && editRow && editProp && (
        <Floating anchor={editing.rect} onClose={() => { setEditing(null); scroller.current?.focus({ preventScroll: true }) }}>
          <CellEditor row={editRow} prop={editProp} lk={ctx.lk} people={ctx.people} clients={ctx.clients} seed={editing.seed}
            onSet={v => store.setCell(editRow.id, editProp.id, v)}
            onAddOption={o => op({ op: 'addOption', propId: editProp.id, option: o })}
            onDone={() => { setEditing(null); scroller.current?.focus({ preventScroll: true }) }} />
        </Floating>
      )}
      {propMenu && (
        <Floating anchor={propMenu.rect} onClose={() => setPropMenu(null)}>
          <PropertyMenu ctx={ctx} prop={propMenu.prop} onClose={() => setPropMenu(null)} />
        </Floating>
      )}
      {addMenu && (
        <Floating anchor={addMenu} onClose={() => setAddMenu(null)}>
          <AddPropertyMenu ctx={ctx} onDone={() => setAddMenu(null)} />
        </Floating>
      )}
    </div>
  )
}

const TableRow = memo(function TableRow({ row, ri, cols, widths, ctx, selC, onSelect, onEdit }: {
  row: DbRow; ri: number; cols: DbProperty[]; widths: number[]; ctx: ViewCtx; selC: number
  onSelect: (r: number, c: number) => void; onEdit: (r: number, c: number) => void
}) {
  return (
    <div className="group/row absolute left-0 flex border-b border-neutral-100 text-[14px] hover:bg-neutral-50/70" style={{ top: ri * ROW_H, height: ROW_H }} role="row" aria-rowindex={ri + 1}>
      {cols.map((p, c) => (
        <div
          key={p.id}
          data-cell={`${ri}:${c}`}
          role="gridcell"
          className={`relative flex shrink-0 items-center overflow-hidden border-r border-neutral-100 px-2 ${selC === c ? 'shadow-[inset_0_0_0_2px_rgba(35,131,226,0.6)]' : ''}`}
          style={{ width: widths[c] }}
          onClick={() => onSelect(ri, c)}
          onDoubleClick={() => onEdit(ri, c)}
        >
          {p.type === 'title' ? (
            <>
              {row.icon && <span className="mr-1.5">{row.icon}</span>}
              <span className={`truncate font-medium ${row.title ? 'text-neutral-800' : 'text-neutral-400'}`}>{row.title || 'Untitled'}</span>
              <button
                className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded border border-neutral-200 bg-white px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-neutral-500 opacity-0 shadow-sm hover:bg-neutral-100 group-hover/row:opacity-100 max-sm:opacity-100"
                onClick={e => { e.stopPropagation(); ctx.openRow(row.id) }}
              ><Maximize2 className="h-3 w-3" />Open</button>
            </>
          ) : (
            <CellView row={row} prop={p} lk={ctx.lk} onToggle={v => ctx.store.setCell(row.id, p.id, v)} />
          )}
        </div>
      ))}
    </div>
  )
})
