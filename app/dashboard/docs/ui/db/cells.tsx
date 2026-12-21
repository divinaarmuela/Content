'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, X, Plus, ExternalLink, Mail, Phone } from 'lucide-react'
import {
  cellValue, displayText, formatNumber, formatDay, newId, OPTION_COLORS, COMPUTED_TYPES, validateCell,
  type DbProperty, type DbRow, type Lookup, type OptionColor, type DateValue, type SelectOption,
} from '@/app/lib/docs-db-core'

/** Notion's option colours (background, text). */
export const COLOR: Record<OptionColor, { bg: string; fg: string; dot: string }> = {
  gray: { bg: '#E3E2E0', fg: '#32302C', dot: '#9B9A97' },
  brown: { bg: '#EEE0DA', fg: '#442A1E', dot: '#A27763' },
  orange: { bg: '#FADEC9', fg: '#49290E', dot: '#D9730D' },
  yellow: { bg: '#FDECC8', fg: '#402C1B', dot: '#CB912F' },
  green: { bg: '#DBEDDB', fg: '#1C3829', dot: '#448361' },
  blue: { bg: '#D3E5EF', fg: '#183347', dot: '#337EA9' },
  purple: { bg: '#E8DEEE', fg: '#412454', dot: '#9065B0' },
  pink: { bg: '#F5E0E9', fg: '#4C2337', dot: '#C14C8A' },
  red: { bg: '#FFE2DD', fg: '#5D1715', dot: '#D44C47' },
}


export function OptionChip({ o, onRemove }: { o: SelectOption; onRemove?: () => void }) {
  const c = COLOR[o.color] ?? COLOR.gray
  return (
    <span className="inline-flex max-w-full items-center gap-1 truncate rounded px-1.5 text-[12.5px] leading-[20px]" style={{ background: c.bg, color: c.fg }}>
      <span className="truncate">{o.name || 'Untitled'}</span>
      {onRemove && <button type="button" className="opacity-60 hover:opacity-100" onClick={e => { e.stopPropagation(); onRemove() }} aria-label={`Remove ${o.name}`}><X className="h-3 w-3" /></button>}
    </span>
  )
}

export function StatusChip({ o }: { o: SelectOption }) {
  const c = COLOR[o.color] ?? COLOR.gray
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2 text-[12.5px] leading-[20px]" style={{ background: c.bg, color: c.fg }}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.dot }} />
      <span className="truncate">{o.name}</span>
    </span>
  )
}

export function Avatar({ name }: { name: string }) {
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neutral-200 text-[10px] font-semibold text-neutral-600">{(name || '?').slice(0, 1).toUpperCase()}</span>
}

/** A cell as it shows when not being edited. `wrap` = gallery/board (can take more lines). */
export function CellView({ row, prop, lk, onToggle }: { row: DbRow; prop: DbProperty; lk: Lookup; onToggle?: (v: boolean) => void }) {
  const v = cellValue(row, prop, lk)
  switch (prop.type) {
    case 'checkbox':
      return (
        <button type="button" role="checkbox" aria-checked={!!v} aria-label={prop.name}
          className={`grid h-4 w-4 place-items-center rounded-[3px] border ${v ? 'border-[#2383E2] bg-[#2383E2] text-white' : 'border-neutral-400 bg-white'}`}
          onClick={e => { e.stopPropagation(); onToggle?.(!v) }}>
          {v ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
        </button>
      )
    case 'select': {
      const o = prop.options?.find(x => x.id === v)
      return o ? <OptionChip o={o} /> : null
    }
    case 'status': {
      const o = prop.options?.find(x => x.id === v)
      return o ? <StatusChip o={o} /> : null
    }
    case 'multi_select': {
      const os = (v as string[]).map(id => prop.options?.find(x => x.id === id)).filter((x): x is SelectOption => !!x)
      return <span className="flex min-w-0 flex-wrap gap-1 overflow-hidden">{os.map(o => <OptionChip key={o.id} o={o} />)}</span>
    }
    case 'person': case 'created_by': case 'edited_by': {
      const ids = prop.type === 'person' ? (v as string[]) : v ? [String(v)] : []
      const names = prop.type === 'person' ? ids.map(id => lk.people.get(id) ?? 'Someone') : [displayText(row, prop, lk)].filter(Boolean)
      return <span className="flex min-w-0 items-center gap-2 overflow-hidden">{names.map((n, i) => <span key={i} className="flex min-w-0 items-center gap-1"><Avatar name={n} /><span className="truncate">{n}</span></span>)}</span>
    }
    case 'client': {
      const names = (v as string[]).map(id => lk.clients.get(id) ?? 'Client')
      return <span className="flex min-w-0 flex-wrap gap-1 overflow-hidden">{names.map((n, i) => <span key={i} className="truncate rounded bg-neutral-100 px-1.5 text-[12.5px] leading-[20px] text-neutral-700">🏢 {n}</span>)}</span>
    }
    case 'url': case 'email': case 'phone': {
      const s = String(v ?? '')
      if (!s) return null
      const href = prop.type === 'email' ? `mailto:${s}` : prop.type === 'phone' ? `tel:${s.replace(/[^+\d]/g, '')}` : /^https?:\/\//i.test(s) ? s : `https://${s}`
      return (
        <span className="flex min-w-0 items-center gap-1">
          <span className="truncate underline decoration-neutral-300 underline-offset-2">{s}</span>
          <a href={href} target="_blank" rel="noreferrer noopener" onClick={e => e.stopPropagation()} className="shrink-0 text-neutral-400 hover:text-neutral-700" aria-label={`Open ${s}`}>
            {prop.type === 'email' ? <Mail className="h-3.5 w-3.5" /> : prop.type === 'phone' ? <Phone className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
          </a>
        </span>
      )
    }
    case 'number': return <span className="block w-full truncate text-right tabular-nums">{formatNumber(v as number | null, prop.numberFormat)}</span>
    default: return <span className="truncate">{displayText(row, prop, lk)}</span>
  }
}

/* ── a panel that floats over everything (escapes scroll containers) ─────── */

export function Floating({ anchor, onClose, children, width }: { anchor: DOMRect | null; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    const w = el.offsetWidth, h = el.offsetHeight
    let left = Math.min(anchor.left, window.innerWidth - w - 8)
    left = Math.max(8, left)
    let top = anchor.bottom + 4
    if (top + h > window.innerHeight - 8) top = Math.max(8, anchor.top - h - 4)
    setPos({ left, top })
  }, [anchor])
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    const t = setTimeout(() => document.addEventListener('mousedown', down))
    document.addEventListener('keydown', key, true)
    return () => { clearTimeout(t); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true) }
  }, [onClose])
  if (typeof document === 'undefined') return null
  return createPortal(
    <div ref={ref} className="dbx docs-root docs-floating fixed z-[70] overflow-hidden rounded-lg border border-neutral-200 bg-white text-[13px] text-neutral-800 shadow-[0_8px_30px_rgba(15,15,15,0.16)]"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width, maxHeight: '70vh', overflowY: 'auto' }}
      onMouseDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  )
}

/* ── editing one cell ─────────────────────────────────────────────────────── */

export type EditorProps = {
  row: DbRow
  prop: DbProperty
  lk: Lookup
  people: { id: string; name: string }[]
  clients: { id: string; name: string }[]
  onSet: (v: unknown) => void
  onAddOption: (o: SelectOption) => void
  onDone: () => void
  /** a key typed on a selected cell that started the edit */
  seed?: string
}

export function CellEditor(p: EditorProps) {
  const { prop } = p
  if (COMPUTED_TYPES.has(prop.type)) return <p className="w-60 px-3 py-2 text-neutral-500">Filled in for you: {displayText(p.row, prop, p.lk) || 'empty'}</p>
  switch (prop.type) {
    case 'select': case 'status': case 'multi_select': return <OptionEditor {...p} />
    case 'person': return <PickEditor {...p} list={p.people} />
    case 'client': return <PickEditor {...p} list={p.clients} />
    case 'date': return <DateEditor {...p} />
    case 'checkbox': return null
    default: return <TextEditor {...p} />
  }
}

function TextEditor({ row, prop, lk, onSet, onDone, seed }: EditorProps) {
  const start = prop.type === 'number' ? (cellValue(row, prop, lk) == null ? '' : String(cellValue(row, prop, lk))) : String(cellValue(row, prop, lk) ?? '')
  const [v, setV] = useState(seed ?? start)
  const [err, setErr] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const el = ref.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } }, [])
  const commit = (close: boolean) => {
    const r = validateCell(prop, v.trim() === '' ? null : prop.type === 'text' || prop.type === 'title' ? v : v.trim())
    if ('error' in r) { setErr(r.error); return false }
    onSet(r.value)
    if (close) onDone()
    return true
  }
  return (
    <div className="w-[min(320px,90vw)] p-1.5">
      <textarea ref={ref} value={v} rows={prop.type === 'text' ? 3 : 1} aria-label={prop.name}
        className="block w-full resize-none rounded border border-transparent bg-neutral-50 px-2 py-1.5 text-[14px] outline-none focus:border-[#2383E2]/50"
        inputMode={prop.type === 'number' ? 'decimal' : prop.type === 'phone' ? 'tel' : prop.type === 'email' ? 'email' : undefined}
        onChange={e => { setErr(null); setV(prop.type === 'text' ? e.target.value : e.target.value.replace(/[\r\n]+/g, ' ')) }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !(prop.type === 'text' && e.shiftKey)) { e.preventDefault(); commit(true) }
          if (e.key === 'Escape') { e.preventDefault(); onDone() }
        }}
        onBlur={() => { commit(false) }}
      />
      {err && <p className="px-1 pt-1 text-[12px] text-red-600">{err}</p>}
    </div>
  )
}

function OptionEditor({ row, prop, lk, onSet, onAddOption, onDone, seed }: EditorProps) {
  const multi = prop.type === 'multi_select'
  const v = cellValue(row, prop, lk)
  const chosen: string[] = multi ? (v as string[]) : v ? [String(v)] : []
  const [q, setQ] = useState(seed ?? '')
  const [sel, setSel] = useState(0)
  const opts = prop.options ?? []
  const list = opts.filter(o => o.name.toLowerCase().includes(q.trim().toLowerCase()))
  const exact = opts.some(o => o.name.toLowerCase() === q.trim().toLowerCase())
  const canCreate = !!q.trim() && !exact
  const pick = (id: string) => {
    if (multi) onSet(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id])
    else { onSet(chosen[0] === id ? null : id); onDone() }
    setQ('')
  }
  const create = () => {
    const o: SelectOption = { id: newId('o'), name: q.trim().slice(0, 100), color: OPTION_COLORS[(opts.length + 1) % OPTION_COLORS.length] }
    if (prop.type === 'status') o.group = 'todo'
    onAddOption(o)
    pick(o.id)
  }
  const total = list.length + (canCreate ? 1 : 0)
  return (
    <div className="w-[min(300px,90vw)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-neutral-100 bg-neutral-50 px-2 py-1.5">
        {chosen.map(id => { const o = opts.find(x => x.id === id); return o ? <OptionChip key={id} o={o} onRemove={() => onSet(multi ? chosen.filter(x => x !== id) : null)} /> : null })}
        <input autoFocus value={q} onChange={e => { setQ(e.target.value); setSel(0) }} placeholder={opts.length ? 'Search or make an option' : 'Type to make an option'}
          className="min-w-[80px] flex-1 bg-transparent py-0.5 text-[13px] outline-none"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, total - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)) }
            if (e.key === 'Enter') { e.preventDefault(); if (sel < list.length) pick(list[sel].id); else if (canCreate) create() }
            if (e.key === 'Backspace' && !q && chosen.length) onSet(multi ? chosen.slice(0, -1) : null)
            if (e.key === 'Escape') onDone()
          }} />
      </div>
      <p className="px-3 pb-1 pt-2 text-[11px] text-neutral-400">{multi ? 'Pick one or more' : 'Pick one'}</p>
      <div className="max-h-64 overflow-y-auto pb-1">
        {list.map((o, i) => (
          <button key={o.id} type="button" className={`flex w-full items-center justify-between px-3 py-1 text-left ${i === sel ? 'bg-neutral-100' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => pick(o.id)}>
            {prop.type === 'status' ? <StatusChip o={o} /> : <OptionChip o={o} />}
            {chosen.includes(o.id) && <Check className="h-3.5 w-3.5 text-neutral-500" />}
          </button>
        ))}
        {canCreate && (
          <button type="button" className={`flex w-full items-center gap-2 px-3 py-1.5 text-left ${sel === list.length ? 'bg-neutral-100' : ''}`} onMouseEnter={() => setSel(list.length)} onClick={create}>
            <Plus className="h-3.5 w-3.5 text-neutral-500" />Make <OptionChip o={{ id: 'x', name: q.trim(), color: OPTION_COLORS[(opts.length + 1) % OPTION_COLORS.length] }} />
          </button>
        )}
        {!total && <p className="px-3 py-2 text-neutral-400">No options yet</p>}
      </div>
    </div>
  )
}

function PickEditor({ row, prop, lk, onSet, list }: EditorProps & { list: { id: string; name: string }[] }) {
  const chosen = cellValue(row, prop, lk) as string[]
  const [q, setQ] = useState('')
  const shown = useMemo(() => list.filter(x => x.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60), [list, q])
  return (
    <div className="w-[min(280px,90vw)]">
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={prop.type === 'person' ? 'Find a person…' : 'Find a client…'}
        className="w-full border-b border-neutral-100 bg-neutral-50 px-3 py-2 text-[13px] outline-none" />
      <div className="max-h-64 overflow-y-auto py-1">
        {shown.map(x => (
          <button key={x.id} type="button" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-neutral-100"
            onClick={() => onSet(chosen.includes(x.id) ? chosen.filter(c => c !== x.id) : [...chosen, x.id])}>
            {prop.type === 'person' ? <Avatar name={x.name} /> : <span>🏢</span>}
            <span className="flex-1 truncate">{x.name}</span>
            {chosen.includes(x.id) && <Check className="h-3.5 w-3.5 text-neutral-500" />}
          </button>
        ))}
        {!shown.length && <p className="px-3 py-2 text-neutral-400">Nobody by that name</p>}
      </div>
    </div>
  )
}

function DateEditor({ row, prop, lk, onSet, onDone }: EditorProps) {
  const v = cellValue(row, prop, lk) as DateValue | null
  const [start, setStart] = useState(v?.start ?? '')
  const [end, setEnd] = useState(v?.end ?? '')
  const [hasEnd, setHasEnd] = useState(!!v?.end)
  const save = (s: string, e: string, he: boolean) => {
    if (!s) { onSet(null); return }
    const r = validateCell(prop, { start: s, end: he && e ? e : null })
    if (!('error' in r)) onSet(r.value)
  }
  return (
    <div className="w-[min(280px,90vw)] space-y-2 p-3">
      <label className="block text-[12px] text-neutral-500">{hasEnd ? 'Start' : 'Date'}
        <input type="date" autoFocus value={start} onChange={e => { setStart(e.target.value); save(e.target.value, end, hasEnd) }}
          className="mt-1 block w-full rounded border border-neutral-200 px-2 py-1.5 text-[13px] text-neutral-800 outline-none focus:border-[#2383E2]" aria-label="Date" />
      </label>
      {hasEnd && (
        <label className="block text-[12px] text-neutral-500">End
          <input type="date" value={end} min={start || undefined} onChange={e => { setEnd(e.target.value); save(start, e.target.value, true) }}
            className="mt-1 block w-full rounded border border-neutral-200 px-2 py-1.5 text-[13px] text-neutral-800 outline-none focus:border-[#2383E2]" aria-label="End date" />
        </label>
      )}
      <label className="flex items-center justify-between text-[13px] text-neutral-700">End date
        <input type="checkbox" checked={hasEnd} onChange={e => { setHasEnd(e.target.checked); save(start, end, e.target.checked) }} />
      </label>
      <div className="flex justify-between border-t border-neutral-100 pt-2">
        <button type="button" className="text-[13px] text-neutral-500 hover:text-neutral-800" onClick={() => { onSet(null); onDone() }}>Clear</button>
        <button type="button" className="text-[13px] text-neutral-500 hover:text-neutral-800" onClick={() => { const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; setStart(d); save(d, end, hasEnd) }}>Today</button>
      </div>
      {start && <p className="text-[11px] text-neutral-400">{formatDay(start)}{hasEnd && end ? ` → ${formatDay(end)}` : ''}</p>}
    </div>
  )
}
