'use client'

import { useState } from 'react'
import {
  Type, AlignLeft, Hash, ChevronDownCircle, List, Loader, Calendar, User, CheckSquare, Link2, AtSign, Phone, Building2,
  Clock, UserCircle, ArrowUp, ArrowDown, EyeOff, Eye, Trash2, Filter, X, Plus, Table2, Columns3, CalendarDays, LayoutGrid, Rows3,
} from 'lucide-react'
import {
  PROP_TYPES, PROP_TYPE_LABEL, NUMBER_FORMATS, OPTION_COLORS, FILTER_OPS, opKind, opNeedsValue, defaultFilter, newProperty,
  orderedProps, groupableTypes, VIEW_TYPES, VIEW_LABEL,
  type DbProperty, type PropType, type DbFilter, type NumberFormat, type ViewType, type DbView,
} from '@/app/lib/docs-db-core'
import { COLOR, OptionChip } from './cells'
import type { ViewCtx } from './DatabaseView'

const ICONS: Record<PropType, typeof Type> = {
  title: Type, text: AlignLeft, number: Hash, select: ChevronDownCircle, multi_select: List, status: Loader, date: Calendar,
  person: User, checkbox: CheckSquare, url: Link2, email: AtSign, phone: Phone, client: Building2, created_time: Clock,
  created_by: UserCircle, edited_time: Clock, edited_by: UserCircle,
}

export function PropIcon({ type, className = 'h-3.5 w-3.5 shrink-0 text-neutral-400' }: { type: PropType; className?: string }) {
  const I = ICONS[type]
  return <I className={className} aria-hidden />
}

export const VIEW_ICONS: Record<ViewType, typeof Table2> = { table: Table2, board: Columns3, calendar: CalendarDays, gallery: LayoutGrid, list: Rows3 }

const Item = ({ icon, label, onClick, danger, right }: { icon?: React.ReactNode; label: string; onClick: () => void; danger?: boolean; right?: React.ReactNode }) => (
  <button type="button" className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-neutral-100 ${danger ? 'text-red-600' : 'text-neutral-700'}`} onClick={onClick}>
    {icon}<span className="flex-1 truncate">{label}</span>{right}
  </button>
)
const Sep = () => <div className="my-1 border-t border-neutral-100" />
const Label = ({ children }: { children: React.ReactNode }) => <p className="px-3 pb-1 pt-2 text-[11px] font-medium text-neutral-400">{children}</p>

const ADDABLE = PROP_TYPES.filter(t => t !== 'title')

/** Pick a type for a new property. */
export function AddPropertyMenu({ ctx, onDone }: { ctx: ViewCtx; onDone: () => void }) {
  return (
    <div className="w-60 py-1">
      <Label>New property</Label>
      {ADDABLE.map(t => (
        <Item key={t} icon={<PropIcon type={t} />} label={PROP_TYPE_LABEL[t]} onClick={() => {
          ctx.op({ op: 'addProperty', prop: newProperty(t), viewId: ctx.view.id })
          onDone()
        }} />
      ))}
    </div>
  )
}

/** A property's menu: rename, change type, number format, options, sort, filter, hide, delete. */
export function PropertyMenu({ ctx, prop, onClose }: { ctx: ViewCtx; prop: DbProperty; onClose: () => void }) {
  const { op, view } = ctx
  const [name, setName] = useState(prop.name)
  const [mode, setMode] = useState<'main' | 'type'>('main')
  const live = ctx.schema.properties.find(p => p.id === prop.id) ?? prop
  const rename = () => { if (name.trim() && name !== live.name) op({ op: 'updateProperty', propId: prop.id, name }) }
  if (mode === 'type') {
    return (
      <div className="w-60 py-1">
        <Label>Change type</Label>
        {ADDABLE.map(t => <Item key={t} icon={<PropIcon type={t} />} label={PROP_TYPE_LABEL[t]} right={live.type === t ? <span className="text-neutral-400">✓</span> : null}
          onClick={() => { if (t !== live.type) op({ op: 'retypeProperty', propId: prop.id, type: t }); onClose() }} />)}
      </div>
    )
  }
  const computed = ['created_time', 'created_by', 'edited_time', 'edited_by'].includes(live.type)
  return (
    <div className="w-64 py-1">
      <div className="px-2 pb-1 pt-1">
        <input value={name} onChange={e => setName(e.target.value)} onBlur={rename} aria-label="Property name"
          onKeyDown={e => { if (e.key === 'Enter') { rename(); onClose() } }}
          className="w-full rounded border border-neutral-200 bg-neutral-50 px-2 py-1 text-[13px] outline-none focus:border-[#2383E2]" />
      </div>
      {live.type !== 'title' && <Item icon={<PropIcon type={live.type} />} label={`Type: ${PROP_TYPE_LABEL[live.type]}`} onClick={() => setMode('type')} />}
      {live.type === 'number' && (
        <div className="flex items-center gap-2 px-3 py-1.5">
          <span className="text-neutral-500">Format</span>
          <select className="flex-1 rounded border border-neutral-200 px-1 py-0.5 text-[13px]" value={live.numberFormat ?? 'plain'} aria-label="Number format"
            onChange={e => op({ op: 'updateProperty', propId: prop.id, numberFormat: e.target.value as NumberFormat })}>
            {NUMBER_FORMATS.map(f => <option key={f} value={f}>{({ plain: 'Number', comma: 'Number with commas', percent: 'Percent', aud: 'Australian dollar', usd: 'US dollar' })[f]}</option>)}
          </select>
        </div>
      )}
      {(live.type === 'select' || live.type === 'multi_select' || live.type === 'status') && (
        <>
          <Label>Options</Label>
          <div className="max-h-48 overflow-y-auto">
            {(live.options ?? []).map(o => (
              <div key={o.id} className="group flex items-center gap-2 px-3 py-1">
                <button type="button" className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: COLOR[o.color].dot }} title="Change colour" aria-label={`Change the colour of ${o.name}`}
                  onClick={() => op({ op: 'updateOption', propId: prop.id, optionId: o.id, color: OPTION_COLORS[(OPTION_COLORS.indexOf(o.color) + 1) % OPTION_COLORS.length] })} />
                <span className="min-w-0 flex-1"><OptionChip o={o} /></span>
                <button type="button" className="text-neutral-300 hover:text-red-600" aria-label={`Delete option ${o.name}`} onClick={() => op({ op: 'deleteOption', propId: prop.id, optionId: o.id })}><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            {!(live.options ?? []).length && <p className="px-3 py-1 text-neutral-400">Type in a cell to make options</p>}
          </div>
        </>
      )}
      <Sep />
      <Item icon={<ArrowUp className="h-3.5 w-3.5 text-neutral-400" />} label="Sort ascending" onClick={() => { op({ op: 'updateView', viewId: view.id, patch: { sorts: [{ prop: prop.id, dir: 'asc' }] } }); onClose() }} />
      <Item icon={<ArrowDown className="h-3.5 w-3.5 text-neutral-400" />} label="Sort descending" onClick={() => { op({ op: 'updateView', viewId: view.id, patch: { sorts: [{ prop: prop.id, dir: 'desc' }] } }); onClose() }} />
      <Item icon={<Filter className="h-3.5 w-3.5 text-neutral-400" />} label="Filter" onClick={() => { op({ op: 'updateView', viewId: view.id, patch: { filters: [...view.filters, defaultFilter(live)] } }); ctx.showFilters(); onClose() }} />
      {live.type !== 'title' && <Item icon={<EyeOff className="h-3.5 w-3.5 text-neutral-400" />} label="Hide in this view" onClick={() => { op({ op: 'updateView', viewId: view.id, patch: { hidden: [...view.hidden, prop.id] } }); onClose() }} />}
      {live.type !== 'title' && <Item icon={<Trash2 className="h-3.5 w-3.5" />} danger label="Delete property" onClick={() => {
        if (window.confirm(`Delete the property "${live.name}"? Its values go with it.`)) { op({ op: 'deleteProperty', propId: prop.id }); onClose() }
      }} />}
      {computed && <p className="px-3 pb-1 pt-1 text-[11px] text-neutral-400">Filled in for you on every row.</p>}
    </div>
  )
}

/* ── filter ── */

function FilterValue({ ctx, prop, f, onChange }: { ctx: ViewCtx; prop: DbProperty; f: DbFilter; onChange: (v: unknown) => void }) {
  const k = opKind(prop.type)
  const cls = 'min-w-0 flex-1 rounded border border-neutral-200 px-2 py-1 text-[13px] outline-none focus:border-[#2383E2]'
  if (!opNeedsValue(f.op)) return <span className="flex-1" />
  if (k === 'option' || k === 'list' || k === 'who') {
    const choices = prop.type === 'person' || k === 'who' ? ctx.people : prop.type === 'client' ? ctx.clients : (prop.options ?? []).map(o => ({ id: o.id, name: o.name }))
    return (
      <select className={cls} value={String(f.value ?? '')} onChange={e => onChange(e.target.value || undefined)} aria-label="Filter value">
        <option value="">Pick…</option>
        {choices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    )
  }
  if (k === 'date') return <input type="date" className={cls} value={String(f.value ?? '')} onChange={e => onChange(e.target.value || undefined)} aria-label="Filter date" />
  return <input type={k === 'number' ? 'number' : 'text'} className={cls} value={String(f.value ?? '')} placeholder="Value" onChange={e => onChange(e.target.value)} aria-label="Filter value" autoFocus />
}

export function FilterMenu({ ctx }: { ctx: ViewCtx }) {
  const { schema, view, op } = ctx
  const props = new Map(schema.properties.map(p => [p.id, p]))
  const set = (filters: DbFilter[]) => op({ op: 'updateView', viewId: view.id, patch: { filters } })
  const [adding, setAdding] = useState(view.filters.length === 0)
  return (
    <div className="w-[min(460px,92vw)] py-1">
      {view.filters.map(f => {
        const p = props.get(f.prop)
        if (!p) return null
        return (
          <div key={f.id} className="flex items-center gap-1.5 px-2 py-1">
            <span className="flex w-28 shrink-0 items-center gap-1 truncate text-neutral-600"><PropIcon type={p.type} />{p.name}</span>
            <select className="w-32 shrink-0 rounded border border-neutral-200 px-1 py-1 text-[13px]" value={f.op} aria-label="Condition"
              onChange={e => set(view.filters.map(x => (x.id === f.id ? { ...x, op: e.target.value as DbFilter['op'] } : x)))}>
              {FILTER_OPS[opKind(p.type)].map(o => <option key={o.op} value={o.op}>{o.label}</option>)}
            </select>
            <FilterValue ctx={ctx} prop={p} f={f} onChange={v => set(view.filters.map(x => (x.id === f.id ? { ...x, value: v } : x)))} />
            <button type="button" className="shrink-0 text-neutral-400 hover:text-neutral-800" aria-label="Remove filter" onClick={() => set(view.filters.filter(x => x.id !== f.id))}><X className="h-4 w-4" /></button>
          </div>
        )
      })}
      {view.filters.length > 1 && <p className="px-3 text-[11px] text-neutral-400">Rows must match every filter.</p>}
      {adding ? (
        <>
          <Label>Filter by</Label>
          <div className="max-h-56 overflow-y-auto">
            {orderedProps(schema, view).map(p => <Item key={p.id} icon={<PropIcon type={p.type} />} label={p.name} onClick={() => { set([...view.filters, defaultFilter(p)]); setAdding(false) }} />)}
          </div>
        </>
      ) : (
        <Item icon={<Plus className="h-3.5 w-3.5 text-neutral-400" />} label="Add a filter" onClick={() => setAdding(true)} />
      )}
    </div>
  )
}

export function SortMenu({ ctx }: { ctx: ViewCtx }) {
  const { schema, view, op } = ctx
  const props = new Map(schema.properties.map(p => [p.id, p]))
  const set = (sorts: DbView['sorts']) => op({ op: 'updateView', viewId: view.id, patch: { sorts } })
  const [adding, setAdding] = useState(view.sorts.length === 0)
  const unused = orderedProps(schema, view).filter(p => !view.sorts.some(s => s.prop === p.id))
  return (
    <div className="w-[min(360px,92vw)] py-1">
      {view.sorts.map((s, i) => {
        const p = props.get(s.prop)
        if (!p) return null
        return (
          <div key={s.prop} className="flex items-center gap-1.5 px-2 py-1">
            <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-neutral-600"><PropIcon type={p.type} />{p.name}</span>
            <select className="rounded border border-neutral-200 px-1 py-1 text-[13px]" value={s.dir} aria-label="Direction"
              onChange={e => set(view.sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as 'asc' | 'desc' } : x)))}>
              <option value="asc">Ascending</option><option value="desc">Descending</option>
            </select>
            <button type="button" className="text-neutral-400 hover:text-neutral-800" aria-label="Remove sort" onClick={() => set(view.sorts.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>
          </div>
        )
      })}
      {view.sorts.length > 1 && <p className="px-3 text-[11px] text-neutral-400">The first sort counts most.</p>}
      {adding ? (
        <>
          <Label>Sort by</Label>
          <div className="max-h-56 overflow-y-auto">{unused.map(p => <Item key={p.id} icon={<PropIcon type={p.type} />} label={p.name} onClick={() => { set([...view.sorts, { prop: p.id, dir: 'asc' }]); setAdding(false) }} />)}</div>
        </>
      ) : unused.length > 0 && <Item icon={<Plus className="h-3.5 w-3.5 text-neutral-400" />} label="Add a sort" onClick={() => setAdding(true)} />}
    </div>
  )
}

/** Show / hide properties in this view. */
export function PropertiesMenu({ ctx }: { ctx: ViewCtx }) {
  const { schema, view, op } = ctx
  return (
    <div className="w-64 py-1">
      <Label>Shown in this view</Label>
      {orderedProps(schema, view).map(p => {
        const hidden = view.hidden.includes(p.id)
        return (
          <Item key={p.id} icon={<PropIcon type={p.type} />} label={p.name}
            right={p.type === 'title' ? null : hidden ? <EyeOff className="h-3.5 w-3.5 text-neutral-300" /> : <Eye className="h-3.5 w-3.5 text-neutral-500" />}
            onClick={() => { if (p.type !== 'title') op({ op: 'updateView', viewId: view.id, patch: { hidden: hidden ? view.hidden.filter(h => h !== p.id) : [...view.hidden, p.id] } }) }} />
        )
      })}
      <Sep />
      <AddInline ctx={ctx} />
    </div>
  )
}

function AddInline({ ctx }: { ctx: ViewCtx }) {
  const [open, setOpen] = useState(false)
  if (open) return <AddPropertyMenu ctx={ctx} onDone={() => setOpen(false)} />
  return <Item icon={<Plus className="h-3.5 w-3.5 text-neutral-400" />} label="New property" onClick={() => setOpen(true)} />
}

/** A view's own menu: name, layout, what a board groups by or a calendar dates by, delete. */
export function ViewMenu({ ctx, view, onClose }: { ctx: ViewCtx; view: DbView; onClose: () => void }) {
  const { op, schema } = ctx
  const [name, setName] = useState(view.name)
  const save = () => { if (name.trim() && name !== view.name) op({ op: 'updateView', viewId: view.id, patch: { name: name.trim() } }) }
  return (
    <div className="w-64 py-1">
      <div className="px-2 pb-1 pt-1">
        <input value={name} onChange={e => setName(e.target.value)} onBlur={save} aria-label="View name" onKeyDown={e => { if (e.key === 'Enter') { save(); onClose() } }}
          className="w-full rounded border border-neutral-200 bg-neutral-50 px-2 py-1 text-[13px] outline-none focus:border-[#2383E2]" />
      </div>
      <Label>Layout</Label>
      <div className="grid grid-cols-5 gap-1 px-2 pb-1">
        {VIEW_TYPES.map(t => {
          const I = VIEW_ICONS[t]
          return (
            <button key={t} type="button" title={VIEW_LABEL[t]} className={`flex flex-col items-center gap-0.5 rounded border px-1 py-1.5 text-[10.5px] ${view.type === t ? 'border-[#2383E2] bg-[#2383E2]/5 text-[#2383E2]' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
              onClick={() => {
                const patch: Partial<DbView> = { type: t }
                if (t === 'board' && !view.groupBy) patch.groupBy = schema.properties.find(p => p.type === 'status')?.id ?? schema.properties.find(p => p.type === 'select')?.id ?? null
                if (t === 'calendar' && !view.dateProp) patch.dateProp = schema.properties.find(p => p.type === 'date')?.id ?? null
                op({ op: 'updateView', viewId: view.id, patch })
              }}>
              <I className="h-4 w-4" />{VIEW_LABEL[t]}
            </button>
          )
        })}
      </div>
      {view.type === 'board' && (
        <div className="flex items-center gap-2 px-3 py-1.5">
          <span className="text-neutral-500">Group by</span>
          <select className="min-w-0 flex-1 rounded border border-neutral-200 px-1 py-0.5 text-[13px]" value={view.groupBy ?? ''} aria-label="Group by"
            onChange={e => op({ op: 'updateView', viewId: view.id, patch: { groupBy: e.target.value || null } })}>
            <option value="">Pick a property</option>
            {schema.properties.filter(p => groupableTypes.has(p.type)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      {view.type === 'calendar' && (
        <div className="flex items-center gap-2 px-3 py-1.5">
          <span className="text-neutral-500">Show by</span>
          <select className="min-w-0 flex-1 rounded border border-neutral-200 px-1 py-0.5 text-[13px]" value={view.dateProp ?? ''} aria-label="Calendar date"
            onChange={e => op({ op: 'updateView', viewId: view.id, patch: { dateProp: e.target.value || null } })}>
            <option value="">Pick a date property</option>
            {schema.properties.filter(p => opKind(p.type) === 'date').map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      <Sep />
      {ctx.schema.views.length > 1 && <Item icon={<Trash2 className="h-3.5 w-3.5" />} danger label="Delete view" onClick={() => { op({ op: 'deleteView', viewId: view.id }); onClose() }} />}
    </div>
  )
}
