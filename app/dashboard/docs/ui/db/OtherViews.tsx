'use client'

import { useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Plus, ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import {
  groupRows, valueForGroup, orderKeyAt, monthGrid, rowsByDay, moveDate, cellValue, visibleProps, isEmptyValue, newProperty,
  type DbProperty, type DbRow, type DateValue,
} from '@/app/lib/docs-db-core'
import { CellView, COLOR } from './cells'
import type { ViewCtx } from './DatabaseView'

/* ── shared bits ── */

function CardProps({ ctx, row, props }: { ctx: ViewCtx; row: DbRow; props: DbProperty[] }) {
  const shown = props.filter(p => p.type !== 'title' && !isEmptyValue(cellValue(row, p, ctx.lk)) && !(p.type === 'checkbox' && !cellValue(row, p, ctx.lk)))
  if (!shown.length) return null
  return (
    <div className="mt-1 space-y-1 text-[12.5px] text-neutral-600">
      {shown.map(p => <div key={p.id} className="flex min-w-0 items-center" title={p.name}><CellView row={row} prop={p} lk={ctx.lk} onToggle={v => ctx.store.setCell(row.id, p.id, v)} /></div>)}
    </div>
  )
}

const Title = ({ row }: { row: DbRow }) => (
  <span className={`block break-words text-[14px] font-medium ${row.title ? 'text-neutral-800' : 'text-neutral-400'}`}>{row.icon ? `${row.icon} ` : ''}{row.title || 'Untitled'}</span>
)

/* ── board ── */

const DRAG_TYPE = 'text/x-docs-row'

export function BoardView({ ctx, inline }: { ctx: ViewCtx; inline: boolean }) {
  const { schema, view, rows, op, store } = ctx
  const prop = schema.properties.find(p => p.id === view.groupBy)
  const groups = useMemo(() => groupRows(rows, prop, ctx.lk), [rows, prop, ctx.lk])
  const props = useMemo(() => visibleProps(schema, view), [schema, view])
  const [drag, setDragState] = useState<string | null>(null)
  // a ref as well: the first dragover can arrive before React has drawn the new state
  const dragRef = useRef<string | null>(null)
  const setDrag = (v: string | null) => { dragRef.current = v; setDragState(v) }
  const [over, setOver] = useState<{ g: number; i: number } | null>(null)
  // a long column shows its first cards and a "show more", as Notion's does (2,000 cards at once is slow to draw)
  const [shown, setShown] = useState<Record<string, number>>({})

  if (!prop) {
    const candidates = schema.properties.filter(p => p.type === 'select' || p.type === 'status' || p.type === 'person')
    return (
      <div className="px-2 py-8 text-center text-[14px] text-neutral-500">
        <p>A board puts cards in columns by a Status, Select or Person property.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {candidates.map(p => <button key={p.id} className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50" onClick={() => op({ op: 'updateView', viewId: view.id, patch: { groupBy: p.id } })}>Group by {p.name}</button>)}
          <button className="rounded bg-[#2383E2] px-2 py-1 text-white" onClick={() => {
            const p = newProperty('status')
            op({ op: 'addProperty', prop: p }); op({ op: 'updateView', viewId: view.id, patch: { groupBy: p.id } })
          }}>Add a Status property</button>
        </div>
      </div>
    )
  }

  const indexAt = (col: HTMLElement, y: number) => {
    const cards = [...col.querySelectorAll<HTMLElement>('[data-card]')].filter(c => c.dataset.card !== dragRef.current)
    let i = 0
    for (const c of cards) { const r = c.getBoundingClientRect(); if (y > r.top + r.height / 2) i++ }
    return i
  }

  const drop = (g: number, i: number) => {
    const drag = dragRef.current
    if (!drag) return
    const row = rows.find(r => r.id === drag)
    const group = groups[g]
    if (!row || !group) return
    const patch: { values?: Record<string, unknown>; sort_key?: string } = {}
    const cur = cellValue(row, prop, ctx.lk)
    const curKey = prop.type === 'person' ? (cur as string[])[0] ?? null : (cur as string | null)
    if (curKey !== group.key) patch.values = { [prop.id]: valueForGroup(prop, group.key) }
    // manual order only matters when the view is not sorted
    if (!view.sorts.length) patch.sort_key = orderKeyAt(group.rows.filter(r => r.id !== drag), i)
    if (patch.values || patch.sort_key) store.edit(row.id, patch)
  }

  return (
    <div className={`flex gap-3 overflow-x-auto pb-3 pt-2 ${inline ? 'max-h-[560px]' : 'h-full'}`} role="list" aria-label="Board">
      {groups.map((g, gi) => (
        <div key={g.key ?? 'none'} className="flex w-[260px] shrink-0 flex-col rounded-lg" style={{ background: g.key ? `${COLOR[g.color].bg}66` : '#F7F7F5' }}
          data-group={g.label}
          onDragOver={e => { if (!dragRef.current) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const i = indexAt(e.currentTarget, e.clientY); setOver(o => (o?.g === gi && o.i === i ? o : { g: gi, i })) }}
          onDrop={e => { e.preventDefault(); drop(gi, indexAt(e.currentTarget, e.clientY)); setDrag(null); setOver(null) }}>
          <div className="flex items-center gap-2 px-2 py-2 text-[13px]">
            <span className="rounded px-1.5 font-medium" style={{ background: COLOR[g.color].bg, color: COLOR[g.color].fg }}>{g.label}</span>
            <span className="text-neutral-400">{g.rows.length}</span>
          </div>
          <div className="flex min-h-[40px] flex-1 flex-col gap-1.5 overflow-y-auto px-1.5 pb-1.5">
            {g.rows.slice(0, shown[g.key ?? ''] ?? 50).map((r, i) => (
              <div key={r.id}>
                {over?.g === gi && over.i === i && drag && <div className="mb-1.5 h-0.5 rounded bg-[#2383E2]" />}
                <div data-card={r.id} draggable role="listitem"
                  onDragStart={e => { setDrag(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(DRAG_TYPE, r.id) }}
                  onDragEnd={() => { setDrag(null); setOver(null) }}
                  onClick={() => ctx.openRow(r.id)}
                  className={`cursor-pointer rounded-md border border-neutral-200 bg-white px-2.5 py-2 shadow-[0_1px_2px_rgba(15,15,15,0.06)] hover:bg-neutral-50 ${drag === r.id ? 'opacity-40' : ''}`}>
                  <Title row={r} />
                  <CardProps ctx={ctx} row={r} props={props} />
                </div>
              </div>
            ))}
            {g.rows.length > (shown[g.key ?? ''] ?? 50) && (
              <button className="rounded px-1.5 py-1 text-left text-[13px] text-neutral-500 hover:bg-black/5" onClick={() => setShown(m => ({ ...m, [g.key ?? '']: (m[g.key ?? ''] ?? 50) + 100 }))}>
                Show {Math.min(100, g.rows.length - (shown[g.key ?? ''] ?? 50))} more
              </button>
            )}
            {over?.g === gi && over.i >= Math.min(g.rows.filter(r => r.id !== drag).length, shown[g.key ?? ''] ?? 50) && drag && <div className="h-0.5 rounded bg-[#2383E2]" />}
            <button className="flex items-center gap-1 rounded px-1.5 py-1 text-[13px] text-neutral-400 hover:bg-black/5" onClick={() => {
              const r = store.addRow({ values: { ...ctx.newRowValues(), ...(g.key || prop.type === 'person' ? { [prop.id]: valueForGroup(prop, g.key) } : {}) } })
              ctx.openRow(r.id)
            }}><Plus className="h-3.5 w-3.5" />New</button>
          </div>
        </div>
      ))}
    </div>
  )
}

/* ── calendar ── */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const todayDay = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }

export function CalendarView({ ctx }: { ctx: ViewCtx }) {
  const { schema, view, rows, op, store } = ctx
  const prop = schema.properties.find(p => p.id === view.dateProp)
  const [ym, setYm] = useState(() => { const t = new Date(); return { y: t.getFullYear(), m: t.getMonth() } })
  const weeks = useMemo(() => monthGrid(ym.y, ym.m), [ym])
  const byDay = useMemo(() => rowsByDay(rows, prop, weeks[0][0], weeks[5][6], ctx.lk), [rows, prop, weeks, ctx.lk])
  const [drag, setDragState] = useState<string | null>(null)
  const dragRef = useRef<string | null>(null)
  const setDrag = (v: string | null) => { dragRef.current = v; setDragState(v) }
  const [overDay, setOverDay] = useState<string | null>(null)
  const today = todayDay()
  const editable = prop?.type === 'date'

  if (!prop) {
    const candidates = schema.properties.filter(p => p.type === 'date' || p.type === 'created_time' || p.type === 'edited_time')
    return (
      <div className="px-2 py-8 text-center text-[14px] text-neutral-500">
        <p>A calendar puts rows on the days of a Date property.</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {candidates.map(p => <button key={p.id} className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50" onClick={() => op({ op: 'updateView', viewId: view.id, patch: { dateProp: p.id } })}>Show by {p.name}</button>)}
          <button className="rounded bg-[#2383E2] px-2 py-1 text-white" onClick={() => {
            const p = newProperty('date')
            op({ op: 'addProperty', prop: p }); op({ op: 'updateView', viewId: view.id, patch: { dateProp: p.id } })
          }}>Add a Date property</button>
        </div>
      </div>
    )
  }

  const shift = (n: number) => setYm(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() } })
  return (
    <div className="pt-2">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1 text-[15px] font-semibold text-neutral-800">{MONTH_NAMES[ym.m]} {ym.y}</h3>
        <button className="grid h-7 w-7 place-items-center rounded hover:bg-neutral-100" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></button>
        <button className="h-7 rounded px-2 text-[13px] hover:bg-neutral-100" onClick={() => { const t = new Date(); setYm({ y: t.getFullYear(), m: t.getMonth() }) }}>Today</button>
        <button className="grid h-7 w-7 place-items-center rounded hover:bg-neutral-100" aria-label="Next month" onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="grid grid-cols-7 border-l border-t border-neutral-200 text-[12px]" role="grid" aria-label={`${MONTH_NAMES[ym.m]} ${ym.y}`}>
        {WEEKDAYS.map(d => <div key={d} className="border-b border-r border-neutral-200 px-1.5 py-1 text-neutral-400">{d}</div>)}
        {weeks.flat().map(day => {
          const inMonth = Number(day.slice(5, 7)) - 1 === ym.m
          const items = byDay.get(day) ?? []
          return (
            <div key={day} data-day={day} role="gridcell"
              className={`group relative min-h-[64px] border-b border-r border-neutral-200 p-1 sm:min-h-[104px] ${inMonth ? '' : 'bg-neutral-50/70'} ${overDay === day ? 'bg-[#2383E2]/10' : ''}`}
              onDragOver={e => { if (dragRef.current && editable) { e.preventDefault(); setOverDay(day) } }}
              onDragLeave={() => setOverDay(d => (d === day ? null : d))}
              onDrop={e => {
                e.preventDefault()
                const r = rows.find(x => x.id === dragRef.current)
                if (r && editable) store.setCell(r.id, prop.id, moveDate(cellValue(r, prop, ctx.lk) as DateValue | null, day))
                setDrag(null); setOverDay(null)
              }}>
              <div className="flex items-center justify-between">
                <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11.5px] ${day === today ? 'bg-[#EB5757] text-white' : inMonth ? 'text-neutral-600' : 'text-neutral-300'}`}>{Number(day.slice(8))}</span>
                {editable && <button className="grid h-5 w-5 place-items-center rounded text-neutral-400 opacity-0 hover:bg-neutral-100 group-hover:opacity-100 max-sm:hidden" aria-label={`Add on ${day}`}
                  onClick={() => { const r = store.addRow({ values: { ...ctx.newRowValues(), [prop.id]: { start: day, end: null } } }); ctx.openRow(r.id) }}><Plus className="h-3.5 w-3.5" /></button>}
              </div>
              <div className="mt-0.5 space-y-0.5">
                {items.slice(0, 4).map(r => (
                  <div key={r.id} draggable={editable} data-item={r.id}
                    onDragStart={e => { setDrag(r.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(DRAG_TYPE, r.id) }}
                    onDragEnd={() => { setDrag(null); setOverDay(null) }}
                    onClick={() => ctx.openRow(r.id)}
                    className={`cursor-pointer truncate rounded border border-neutral-200 bg-white px-1 py-0.5 text-[12px] text-neutral-800 shadow-sm hover:bg-neutral-50 ${drag === r.id ? 'opacity-40' : ''}`}>
                    {r.icon ? `${r.icon} ` : ''}{r.title || 'Untitled'}
                  </div>
                ))}
                {items.length > 4 && <p className="px-1 text-[11px] text-neutral-400">{items.length - 4} more</p>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ── gallery ── */

export function GalleryView({ ctx, inline }: { ctx: ViewCtx; inline: boolean }) {
  const { schema, view, rows, store } = ctx
  const props = useMemo(() => visibleProps(schema, view), [schema, view])
  const [limit, setLimit] = useState(120)
  return (
    <div className={`overflow-y-auto pt-3 ${inline ? 'max-h-[620px]' : 'h-full'}`}>
      <div className="grid grid-cols-1 gap-3 pb-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {rows.slice(0, limit).map(r => (
          <div key={r.id} role="button" tabIndex={0} className="cursor-pointer overflow-hidden rounded-lg border border-neutral-200 bg-white text-left shadow-[0_1px_2px_rgba(15,15,15,0.06)] transition-shadow hover:shadow-md" onClick={() => ctx.openRow(r.id)} onKeyDown={e => { if (e.key === 'Enter') ctx.openRow(r.id) }}>
            <div className="grid h-32 place-items-center bg-neutral-50" style={r.cover ? { background: `center / cover no-repeat url("${r.cover.replace(/["\\]/g, '')}")` } : undefined}>
              {!r.cover && (r.icon ? <span className="text-[40px]">{r.icon}</span> : <FileText className="h-8 w-8 text-neutral-200" />)}
            </div>
            <div className="px-3 py-2">
              <Title row={r} />
              <CardProps ctx={ctx} row={r} props={props} />
            </div>
          </div>
        ))}
        <button className="grid h-[180px] place-items-center rounded-lg border border-dashed border-neutral-200 text-[13px] text-neutral-400 hover:bg-neutral-50"
          onClick={() => { const r = store.addRow({ values: ctx.newRowValues() }); ctx.openRow(r.id) }}><span className="flex items-center gap-1"><Plus className="h-4 w-4" />New</span></button>
      </div>
      {rows.length > limit && <button className="mb-4 w-full rounded border border-neutral-200 py-1.5 text-[13px] text-neutral-500 hover:bg-neutral-50" onClick={() => setLimit(l => l + 120)}>Show more ({rows.length - limit} left)</button>}
    </div>
  )
}

/* ── list (virtualised like the table) ── */

const LIST_H = 38

export function ListView({ ctx, maxHeight }: { ctx: ViewCtx; maxHeight?: number }) {
  const { schema, view, rows, store } = ctx
  const props = useMemo(() => visibleProps(schema, view).filter(p => p.type !== 'title'), [schema, view])
  const ref = useRef<HTMLDivElement>(null)
  const [s, setS] = useState({ top: 0, h: 600 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const m = () => setS({ top: el.scrollTop, h: el.clientHeight })
    m()
    const ro = new ResizeObserver(m); ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const onScroll = useCallback(() => { const el = ref.current; if (el) setS({ top: el.scrollTop, h: el.clientHeight }) }, [])
  const first = Math.max(0, Math.floor(s.top / LIST_H) - 10)
  const last = Math.min(rows.length, Math.ceil((s.top + s.h) / LIST_H) + 10)
  return (
    <div ref={ref} onScroll={onScroll} className="overflow-y-auto pt-1" style={{ maxHeight: maxHeight ?? '100%', height: maxHeight ? undefined : '100%' }} role="list" aria-label={`${view.name} list`}>
      <div style={{ height: rows.length * LIST_H, position: 'relative' }}>
        {rows.slice(first, last).map((r, k) => (
          <div key={r.id} role="listitem" tabIndex={0} className="absolute left-0 right-0 flex cursor-pointer items-center gap-3 rounded px-2 text-left hover:bg-neutral-50" style={{ top: (first + k) * LIST_H, height: LIST_H }} onClick={() => ctx.openRow(r.id)} onKeyDown={e => { if (e.key === 'Enter') ctx.openRow(r.id) }}>
            <span className="w-5 text-center">{r.icon ?? <FileText className="inline h-4 w-4 text-neutral-400" />}</span>
            <span className={`min-w-0 flex-1 truncate text-[14px] font-medium ${r.title ? 'text-neutral-800' : 'text-neutral-400'}`}>{r.title || 'Untitled'}</span>
            <span className="hidden max-w-[55%] items-center gap-3 overflow-hidden text-[12.5px] text-neutral-500 sm:flex">
              {props.filter(p => !isEmptyValue(cellValue(r, p, ctx.lk))).slice(0, 4).map(p => <span key={p.id} className="flex min-w-0 max-w-[180px] items-center"><CellView row={r} prop={p} lk={ctx.lk} onToggle={v => store.setCell(r.id, p.id, v)} /></span>)}
            </span>
          </div>
        ))}
      </div>
      <button className="flex h-9 w-full items-center gap-1.5 px-2 text-[14px] text-neutral-400 hover:bg-neutral-50" onClick={() => { const r = store.addRow({ values: ctx.newRowValues() }); ctx.openRow(r.id) }}><Plus className="h-4 w-4" />New</button>
    </div>
  )
}
