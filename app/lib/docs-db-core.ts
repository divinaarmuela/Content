/**
 * DOCS DATABASES — the pure rules (stage 2; the owner, 21 Dec 2026: "exactly like Notion").
 *
 * A database is a Docs page (docs_pages.kind = 'database') with a schema (its properties and saved views) in
 * docs_databases, and one docs_rows record per row. Every row is a page too: its body lives in docs_bodies under the
 * row's id, exactly like a normal page.
 *
 * Nothing here does I/O, so every rule is unit-tested (tests/docs-db-core.test.ts):
 *  - property types, their values, how a value is shown and how it is coerced when a property changes type
 *  - filters, sorts, search, grouping (board) and the month grid (calendar) — the "view engine"
 *  - schema operations (add / rename / retype / delete a property, add / change / delete a view) applied server-side
 *    one at a time inside claim(), so two people changing the schema never overwrite each other
 *  - the per-cell save counters: an older save from the same tab never overwrites a newer one; between tabs the last
 *    write wins, cell by cell, so two people editing different cells (or rows) never clobber each other
 *  - the client's per-row save queue (debounced, one save in flight per row, failures retried)
 *
 * Storage: the schema and each row's values are JSON STRINGS, because the Realtime Database drops empty arrays and
 * objects and refuses `. # $ [ ] /` in keys — inside a string neither matters.
 */

import { keyBetween, isValidKey, FIRST_KEY } from './docs-core'

/* ── types ────────────────────────────────────────────────────────────────── */

export const PROP_TYPES = [
  'title', 'text', 'number', 'select', 'multi_select', 'status', 'date', 'person', 'checkbox', 'url', 'email', 'phone',
  'client', 'created_time', 'created_by', 'edited_time', 'edited_by',
] as const
export type PropType = (typeof PROP_TYPES)[number]

/** The names people see in the "type" menu, in Notion's words. */
export const PROP_TYPE_LABEL: Record<PropType, string> = {
  title: 'Title', text: 'Text', number: 'Number', select: 'Select', multi_select: 'Multi-select', status: 'Status',
  date: 'Date', person: 'Person', checkbox: 'Checkbox', url: 'URL', email: 'Email', phone: 'Phone', client: 'Client',
  created_time: 'Created time', created_by: 'Created by', edited_time: 'Last edited time', edited_by: 'Last edited by',
}

/** Types whose value the app fills in; nobody types into them. */
export const COMPUTED_TYPES: ReadonlySet<PropType> = new Set(['created_time', 'created_by', 'edited_time', 'edited_by'])

export const OPTION_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const
export type OptionColor = (typeof OPTION_COLORS)[number]

export type StatusGroup = 'todo' | 'doing' | 'done'
export type SelectOption = { id: string; name: string; color: OptionColor; group?: StatusGroup }

export const NUMBER_FORMATS = ['plain', 'comma', 'percent', 'aud', 'usd'] as const
export type NumberFormat = (typeof NUMBER_FORMATS)[number]

export type DbProperty = {
  id: string
  name: string
  type: PropType
  /** select / multi_select / status. Kept when the type changes, so a later change back (or to text) knows the names */
  options?: SelectOption[]
  numberFormat?: NumberFormat
}

export const VIEW_TYPES = ['table', 'board', 'calendar', 'gallery', 'list'] as const
export type ViewType = (typeof VIEW_TYPES)[number]

export type DbFilter = { id: string; prop: string; op: FilterOp; value?: unknown }
export type DbSort = { prop: string; dir: 'asc' | 'desc' }

export type DbView = {
  id: string
  name: string
  type: ViewType
  filters: DbFilter[]
  sorts: DbSort[]
  /** properties NOT shown in this view (the title is always shown) */
  hidden: string[]
  /** column order for this view; properties missing from it follow in schema order */
  order: string[]
  /** table column widths in px */
  widths: Record<string, number>
  /** board: the property cards are grouped by */
  groupBy: string | null
  /** calendar: the date property items sit on */
  dateProp: string | null
}

export type DbSchema = { properties: DbProperty[]; views: DbView[] }

export type DateValue = { start: string; end: string | null }

export type DbRow = {
  id: string
  database_id: string
  sort_key: string
  title: string
  icon: string | null
  /** the first picture in the row's body (gallery cards) */
  cover?: string | null
  values: Record<string, unknown>
  created_by: string
  created_by_name: string | null
  created_at: string
  updated_by: string | null
  updated_by_name: string | null
  updated_at: string
  archived_at: string | null
}

/** Names for ids (people, clients) — the screen and the server both have them. */
export type Lookup = { people: Map<string, string>; clients: Map<string, string> }
export const emptyLookup = (): Lookup => ({ people: new Map(), clients: new Map() })

/* ── ids ──────────────────────────────────────────────────────────────────── */

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'
export function newId(prefix = ''): string {
  let s = ''
  const buf = new Uint8Array(12)
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) crypto.getRandomValues(buf)
  else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256)
  for (const b of buf) s += ID_CHARS[b % ID_CHARS.length]
  return prefix + s
}

/** Ids a browser may choose itself (rows are made on the screen first, so adding one is instant). RTDB-key safe. */
export const isSafeId = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(s)

/* ── defaults ─────────────────────────────────────────────────────────────── */

export function defaultView(type: ViewType, name?: string, schema?: DbSchema): DbView {
  const v: DbView = {
    id: newId('v'), name: name ?? VIEW_LABEL[type], type, filters: [], sorts: [], hidden: [], order: [], widths: {},
    groupBy: null, dateProp: null,
  }
  if (schema) {
    if (type === 'board') v.groupBy = schema.properties.find(p => p.type === 'status')?.id ?? schema.properties.find(p => p.type === 'select')?.id ?? null
    if (type === 'calendar') v.dateProp = schema.properties.find(p => p.type === 'date')?.id ?? null
  }
  return v
}

export const VIEW_LABEL: Record<ViewType, string> = { table: 'Table', board: 'Board', calendar: 'Calendar', gallery: 'Gallery', list: 'List' }

export const STATUS_DEFAULT_OPTIONS = (): SelectOption[] => [
  { id: newId('o'), name: 'Not started', color: 'gray', group: 'todo' },
  { id: newId('o'), name: 'In progress', color: 'blue', group: 'doing' },
  { id: newId('o'), name: 'Done', color: 'green', group: 'done' },
]

export function newDatabaseSchema(): DbSchema {
  const schema: DbSchema = {
    properties: [
      { id: 'title', name: 'Name', type: 'title' },
      { id: newId('p'), name: 'Tags', type: 'multi_select', options: [] },
    ],
    views: [],
  }
  schema.views.push(defaultView('table', 'Table', schema))
  return schema
}

export function newProperty(type: PropType, name?: string): DbProperty {
  const p: DbProperty = { id: newId('p'), name: name ?? PROP_TYPE_LABEL[type], type }
  if (type === 'select' || type === 'multi_select') p.options = []
  if (type === 'status') p.options = STATUS_DEFAULT_OPTIONS()
  if (type === 'number') p.numberFormat = 'plain'
  return p
}

/* ── reading a schema safely (it arrives as a JSON string) ────────────────── */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max)

function cleanOption(raw: unknown): SelectOption | null {
  if (!isObj(raw) || !isSafeId(raw.id)) return null
  const color = (OPTION_COLORS as readonly string[]).includes(String(raw.color)) ? raw.color as OptionColor : 'gray'
  const o: SelectOption = { id: raw.id, name: str(raw.name, 100), color }
  if (raw.group === 'todo' || raw.group === 'doing' || raw.group === 'done') o.group = raw.group
  return o
}

function cleanProperty(raw: unknown): DbProperty | null {
  if (!isObj(raw)) return null
  const type = (PROP_TYPES as readonly string[]).includes(String(raw.type)) ? raw.type as PropType : null
  if (!type || !(raw.id === 'title' || isSafeId(raw.id))) return null
  const p: DbProperty = { id: raw.id as string, name: str(raw.name, 100) || PROP_TYPE_LABEL[type], type }
  if (Array.isArray(raw.options)) p.options = raw.options.map(cleanOption).filter((o): o is SelectOption => !!o).slice(0, 500)
  else if (type === 'select' || type === 'multi_select' || type === 'status') p.options = []
  if ((NUMBER_FORMATS as readonly string[]).includes(String(raw.numberFormat))) p.numberFormat = raw.numberFormat as NumberFormat
  return p
}

function cleanView(raw: unknown): DbView | null {
  if (!isObj(raw) || !isSafeId(raw.id)) return null
  const type = (VIEW_TYPES as readonly string[]).includes(String(raw.type)) ? raw.type as ViewType : 'table'
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : [])
  const widths: Record<string, number> = {}
  if (isObj(raw.widths)) for (const [k, w] of Object.entries(raw.widths)) { const n = Number(w); if (Number.isFinite(n)) widths[k] = clampWidth(n) }
  return {
    id: raw.id, name: str(raw.name, 100) || VIEW_LABEL[type], type,
    filters: Array.isArray(raw.filters) ? raw.filters.filter(isObj).filter(f => typeof f.prop === 'string' && typeof f.op === 'string')
      .map(f => ({ id: isSafeId(f.id) ? f.id : newId('f'), prop: f.prop as string, op: f.op as FilterOp, value: f.value })).slice(0, 30) : [],
    sorts: Array.isArray(raw.sorts) ? raw.sorts.filter(isObj).filter(s => typeof s.prop === 'string')
      .map(s => ({ prop: s.prop as string, dir: s.dir === 'desc' ? 'desc' as const : 'asc' as const })).slice(0, 10) : [],
    hidden: ids(raw.hidden), order: ids(raw.order), widths,
    groupBy: typeof raw.groupBy === 'string' ? raw.groupBy : null,
    dateProp: typeof raw.dateProp === 'string' ? raw.dateProp : null,
  }
}

export const MIN_COL = 60
export const MAX_COL = 800
export const clampWidth = (n: number) => Math.round(Math.max(MIN_COL, Math.min(MAX_COL, n)))

/** Parse a stored schema; anything broken is dropped and the result is always usable (a title, at least one view). */
export function parseSchema(json: string | null | undefined): DbSchema {
  let raw: unknown = null
  try { raw = json ? JSON.parse(json) : null } catch { raw = null }
  const r = isObj(raw) ? raw : {}
  const props = (Array.isArray(r.properties) ? r.properties : []).map(cleanProperty).filter((p): p is DbProperty => !!p)
  const seen = new Set<string>()
  const properties = props.filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true)))
  if (!properties.some(p => p.type === 'title')) properties.unshift({ id: 'title', name: 'Name', type: 'title' })
  const views = (Array.isArray(r.views) ? r.views : []).map(cleanView).filter((v): v is DbView => !!v)
  const schema = { properties, views }
  if (!views.length) views.push({ ...defaultView('table', 'Table', schema) })
  return schema
}

export const titleProp = (s: DbSchema): DbProperty => s.properties.find(p => p.type === 'title') ?? { id: 'title', name: 'Name', type: 'title' }

/* ── values ───────────────────────────────────────────────────────────────── */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** A YYYY-MM-DD from anything that reads as a date, else null. */
export function toDay(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).trim()
  if (DAY_RE.test(s)) { const d = new Date(`${s}T00:00:00Z`); return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s }
  const t = Date.parse(s)
  if (!Number.isFinite(t) || !s) return null
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const optionByName = (p: DbProperty, name: string) => p.options?.find(o => o.name.toLowerCase() === name.trim().toLowerCase())
const optionName = (p: DbProperty, id: unknown) => (typeof id === 'string' ? p.options?.find(o => o.id === id)?.name ?? '' : '')

/** Every scalar a raw value holds, as text — for coercing to another type. Option ids become their names. */
function rawTexts(p: DbProperty, raw: unknown, lk: Lookup): string[] {
  if (raw == null || raw === '') return []
  if (Array.isArray(raw)) return raw.flatMap(x => rawTexts(p, x, lk))
  if (isObj(raw)) {
    if (typeof raw.start === 'string') return [raw.end ? `${raw.start} → ${raw.end}` : raw.start]
    return []
  }
  if (typeof raw === 'boolean') return [raw ? 'Yes' : '']
  const s = String(raw)
  const opt = p.options?.find(o => o.id === s)
  if (opt) return [opt.name]
  if (lk.people.has(s)) return [lk.people.get(s)!]
  if (lk.clients.has(s)) return [lk.clients.get(s)!]
  return [s]
}

/**
 * The value a property holds, in the shape its CURRENT type expects. Stored values are never rewritten when a type
 * changes (a 2,000-row rewrite on one click); they are read through this instead, and the next edit stores the
 * coerced value. `p.options` survive a type change, so option ids still turn back into names.
 */
export function coerceValue(p: DbProperty, raw: unknown, lk: Lookup = emptyLookup()): unknown {
  switch (p.type) {
    case 'title': case 'text': case 'url': case 'email': case 'phone':
      return rawTexts(p, raw, lk).filter(Boolean).join(', ')
    case 'number': {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
      const t = rawTexts(p, raw, lk)[0]
      if (t == null) return null
      const n = Number(String(t).replace(/[,$%\s]/g, ''))
      return t.trim() && Number.isFinite(n) ? n : null
    }
    case 'checkbox':
      if (typeof raw === 'boolean') return raw
      return rawTexts(p, raw, lk).some(t => /^(true|yes|y|1|✓|x|done)$/i.test(t.trim()))
    case 'select': case 'status': {
      const first = Array.isArray(raw) ? raw[0] : raw
      if (typeof first === 'string' && p.options?.some(o => o.id === first)) return first
      const t = rawTexts(p, first, lk)[0]
      return (t && optionByName(p, t)?.id) ?? null
    }
    case 'multi_select': {
      const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw]
      const out: string[] = []
      for (const x of list) {
        if (typeof x === 'string' && p.options?.some(o => o.id === x)) { out.push(x); continue }
        for (const t of rawTexts(p, x, lk).flatMap(s => s.split(','))) { const o = optionByName(p, t); if (o) out.push(o.id) }
      }
      return [...new Set(out)]
    }
    case 'person': case 'client': {
      const list = (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).filter((x): x is string => typeof x === 'string')
      const known = p.type === 'person' ? lk.people : lk.clients
      // ids we do not know (yet) are kept: the lookup may simply not have loaded them
      return [...new Set(list.filter(x => known.size === 0 || known.has(x) || isSafeId(x)))]
    }
    case 'date': {
      if (isObj(raw) && typeof raw.start === 'string') {
        const start = toDay(raw.start)
        if (!start) return null
        const end = toDay(raw.end)
        return { start, end: end && end > start ? end : null }
      }
      const t = rawTexts(p, raw, lk)[0]
      const d = t ? toDay(t.split('→')[0]) : null
      return d ? { start: d, end: null } : null
    }
    default:
      return null
  }
}

/** The value of one cell of a row, including the ones the app fills in. */
export function cellValue(row: DbRow, p: DbProperty, lk: Lookup = emptyLookup()): unknown {
  switch (p.type) {
    case 'title': return row.title
    case 'created_time': return row.created_at
    case 'edited_time': return row.updated_at
    case 'created_by': return row.created_by
    case 'edited_by': return row.updated_by
    default: return coerceValue(p, row.values[p.id], lk)
  }
}

export function isEmptyValue(v: unknown): boolean {
  return v == null || v === '' || (Array.isArray(v) && v.length === 0)
}

export function formatNumber(n: number | null | undefined, fmt: NumberFormat = 'plain'): string {
  if (n == null || !Number.isFinite(n)) return ''
  switch (fmt) {
    case 'comma': return n.toLocaleString('en-AU', { maximumFractionDigits: 6 })
    case 'percent': return `${(n * 100).toLocaleString('en-AU', { maximumFractionDigits: 4 })}%`
    case 'aud': return n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' })
    case 'usd': return `US${n.toLocaleString('en-AU', { style: 'currency', currency: 'USD' })}`
    default: return String(n)
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatDay(day: string): string {
  if (!DAY_RE.test(day)) return day
  const [y, m, d] = day.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** A cell as plain words — search, gallery captions, copy, sorting text. */
export function displayText(row: DbRow, p: DbProperty, lk: Lookup = emptyLookup()): string {
  const v = cellValue(row, p, lk)
  switch (p.type) {
    case 'number': return formatNumber(v as number | null, p.numberFormat)
    case 'checkbox': return v ? 'Yes' : ''
    case 'select': case 'status': return optionName(p, v)
    case 'multi_select': return (v as string[]).map(id => optionName(p, id)).filter(Boolean).join(', ')
    case 'person': return (v as string[]).map(id => lk.people.get(id) ?? '').filter(Boolean).join(', ')
    case 'client': return (v as string[]).map(id => lk.clients.get(id) ?? '').filter(Boolean).join(', ')
    case 'created_by': case 'edited_by': return v ? (p.type === 'created_by' ? row.created_by_name : row.updated_by_name) ?? lk.people.get(String(v)) ?? '' : ''
    case 'created_time': case 'edited_time': return v ? formatDay(String(v).slice(0, 10)) : ''
    case 'date': { const d = v as DateValue | null; return d ? (d.end ? `${formatDay(d.start)} → ${formatDay(d.end)}` : formatDay(d.start)) : '' }
    default: return String(v ?? '')
  }
}

/**
 * Validate what a person typed into a cell, for the type the property has now. Returns `{ value }` (null clears the
 * cell) or `{ error }` in plain words.
 */
export function validateCell(p: DbProperty, raw: unknown): { value: unknown } | { error: string } {
  if (COMPUTED_TYPES.has(p.type)) return { error: 'This is filled in for you' }
  if (raw == null || raw === '') return { value: null }
  switch (p.type) {
    case 'title': case 'text': return { value: str(raw, p.type === 'title' ? 300 : 10_000) }
    case 'url': {
      const s = str(raw, 2000).trim()
      return /^(https?:\/\/|mailto:)/i.test(s) || !/\s/.test(s) ? { value: s } : { error: 'That is not a web address' }
    }
    case 'email': {
      const s = str(raw, 320).trim()
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { value: s } : { error: 'That is not an email address' }
    }
    case 'phone': {
      const s = str(raw, 40).trim()
      return /^[+()\d\s.-]{3,40}$/.test(s) ? { value: s } : { error: 'That is not a phone number' }
    }
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,$\s]/g, ''))
      return Number.isFinite(n) ? { value: n } : { error: 'Type a number' }
    }
    case 'checkbox': return { value: raw === true || raw === 'true' }
    case 'select': case 'status':
      return typeof raw === 'string' && p.options?.some(o => o.id === raw) ? { value: raw } : { error: 'Pick one of the options' }
    case 'multi_select': {
      if (!Array.isArray(raw)) return { error: 'Pick options' }
      const ok = raw.filter((x): x is string => typeof x === 'string' && !!p.options?.some(o => o.id === x))
      return { value: [...new Set(ok)] }
    }
    case 'person': case 'client': {
      if (!Array.isArray(raw)) return { error: 'Pick from the list' }
      return { value: [...new Set(raw.filter(isSafeId))].slice(0, 50) }
    }
    case 'date': {
      if (!isObj(raw)) return { error: 'Pick a date' }
      const start = toDay(raw.start)
      if (!start) return { error: 'Pick a date' }
      const end = raw.end ? toDay(raw.end) : null
      if (raw.end && !end) return { error: 'Pick an end date' }
      if (end && end < start) return { error: 'The end is before the start' }
      return { value: { start, end: end && end !== start ? end : null } }
    }
    default: return { error: 'Unknown property' }
  }
}

/* ── filters ──────────────────────────────────────────────────────────────── */

export type FilterOp =
  | 'contains' | 'not_contains' | 'is' | 'is_not' | 'starts_with' | 'ends_with'
  | 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte'
  | 'before' | 'after' | 'on_or_before' | 'on_or_after'
  | 'checked' | 'unchecked'
  | 'empty' | 'not_empty'

type OpKind = 'text' | 'number' | 'option' | 'list' | 'checkbox' | 'date' | 'who'
export function opKind(t: PropType): OpKind {
  switch (t) {
    case 'number': return 'number'
    case 'select': case 'status': return 'option'
    case 'multi_select': case 'person': case 'client': return 'list'
    case 'checkbox': return 'checkbox'
    case 'date': case 'created_time': case 'edited_time': return 'date'
    case 'created_by': case 'edited_by': return 'who'
    default: return 'text'
  }
}

/** The operators the filter menu offers for a type, with their words. */
export const FILTER_OPS: Record<OpKind, { op: FilterOp; label: string }[]> = {
  text: [
    { op: 'contains', label: 'contains' }, { op: 'not_contains', label: 'does not contain' }, { op: 'is', label: 'is' },
    { op: 'is_not', label: 'is not' }, { op: 'starts_with', label: 'starts with' }, { op: 'ends_with', label: 'ends with' },
    { op: 'empty', label: 'is empty' }, { op: 'not_empty', label: 'is not empty' },
  ],
  number: [
    { op: 'eq', label: '=' }, { op: 'neq', label: '≠' }, { op: 'gt', label: '>' }, { op: 'lt', label: '<' },
    { op: 'gte', label: '≥' }, { op: 'lte', label: '≤' }, { op: 'empty', label: 'is empty' }, { op: 'not_empty', label: 'is not empty' },
  ],
  option: [{ op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' }, { op: 'empty', label: 'is empty' }, { op: 'not_empty', label: 'is not empty' }],
  list: [
    { op: 'contains', label: 'contains' }, { op: 'not_contains', label: 'does not contain' },
    { op: 'empty', label: 'is empty' }, { op: 'not_empty', label: 'is not empty' },
  ],
  checkbox: [{ op: 'checked', label: 'is ticked' }, { op: 'unchecked', label: 'is not ticked' }],
  date: [
    { op: 'is', label: 'is' }, { op: 'before', label: 'is before' }, { op: 'after', label: 'is after' },
    { op: 'on_or_before', label: 'is on or before' }, { op: 'on_or_after', label: 'is on or after' },
    { op: 'empty', label: 'is empty' }, { op: 'not_empty', label: 'is not empty' },
  ],
  who: [{ op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' }],
}

export const opNeedsValue = (op: FilterOp) => !['empty', 'not_empty', 'checked', 'unchecked'].includes(op)

const lc = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')

/** Does one row pass one filter? A filter still being set up (no value yet) lets every row through, as Notion does. */
export function matchFilter(row: DbRow, p: DbProperty, f: DbFilter, lk: Lookup = emptyLookup()): boolean {
  const v = cellValue(row, p, lk)
  if (f.op === 'empty') return p.type === 'checkbox' ? !v : isEmptyValue(v)
  if (f.op === 'not_empty') return p.type === 'checkbox' ? !!v : !isEmptyValue(v)
  if (f.op === 'checked') return !!v
  if (f.op === 'unchecked') return !v
  const fv = f.value
  if (fv == null || fv === '' || (Array.isArray(fv) && !fv.length)) return true
  switch (opKind(p.type)) {
    case 'text': {
      const a = lc(displayText(row, p, lk)), b = lc(String(fv))
      switch (f.op) {
        case 'contains': return a.includes(b)
        case 'not_contains': return !a.includes(b)
        case 'is': return a === b
        case 'is_not': return a !== b
        case 'starts_with': return a.startsWith(b)
        case 'ends_with': return a.endsWith(b)
        default: return true
      }
    }
    case 'number': {
      const n = Number(fv)
      if (!Number.isFinite(n)) return true
      if (v == null) return f.op === 'neq'
      const x = v as number
      switch (f.op) {
        case 'eq': return x === n
        case 'neq': return x !== n
        case 'gt': return x > n
        case 'lt': return x < n
        case 'gte': return x >= n
        case 'lte': return x <= n
        default: return true
      }
    }
    case 'option': {
      const want = Array.isArray(fv) ? fv.map(String) : [String(fv)]
      const hit = typeof v === 'string' && want.includes(v)
      return f.op === 'is_not' ? !hit : hit
    }
    case 'list': {
      const want = Array.isArray(fv) ? fv.map(String) : [String(fv)]
      const have = v as string[]
      const hit = want.some(w => have.includes(w))
      return f.op === 'not_contains' ? !hit : hit
    }
    case 'who': {
      const hit = String(fv) === String(v ?? '')
      return f.op === 'is_not' ? !hit : hit
    }
    case 'date': {
      const want = toDay(fv)
      if (!want) return true
      const d = p.type === 'date' ? (v as DateValue | null) : v ? { start: toDay(v) ?? '', end: null } : null
      if (!d) return false
      const start = d.start, end = d.end ?? d.start
      switch (f.op) {
        case 'is': return start <= want && want <= end
        case 'before': return start < want
        case 'after': return end > want
        case 'on_or_before': return start <= want
        case 'on_or_after': return end >= want
        default: return true
      }
    }
    default: return true
  }
}

/** A filter's starting operator for a property. */
export function defaultFilter(p: DbProperty): DbFilter {
  const op = FILTER_OPS[opKind(p.type)][0].op
  return { id: newId('f'), prop: p.id, op, value: undefined }
}

/* ── sorting ──────────────────────────────────────────────────────────────── */

function sortValue(row: DbRow, p: DbProperty, lk: Lookup): string | number | null {
  const v = cellValue(row, p, lk)
  switch (p.type) {
    case 'number': return (v as number | null) ?? null
    case 'checkbox': return v ? 1 : 0
    case 'select': case 'status': {
      const i = p.options?.findIndex(o => o.id === v) ?? -1
      return i < 0 ? null : i
    }
    case 'date': return (v as DateValue | null)?.start ?? null
    case 'created_time': case 'edited_time': return (v as string) || null
    default: { const t = displayText(row, p, lk); return t ? lc(t) : null }
  }
}

/** Order rows by the view's sorts (empties always last), then by their manual order. Stable. */
export function sortRows(rows: DbRow[], sorts: DbSort[], schema: DbSchema, lk: Lookup = emptyLookup()): DbRow[] {
  const props = new Map(schema.properties.map(p => [p.id, p]))
  const active = sorts.map(s => ({ s, p: props.get(s.prop) })).filter((x): x is { s: DbSort; p: DbProperty } => !!x.p)
  const keyed = rows.map(r => ({ r, k: active.map(({ p }) => sortValue(r, p, lk)) }))
  keyed.sort((a, b) => {
    for (let i = 0; i < active.length; i++) {
      const x = a.k[i], y = b.k[i]
      if (x === y) continue
      if (x == null) return 1
      if (y == null) return -1
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })
      if (c !== 0) return active[i].s.dir === 'desc' ? -c : c
    }
    return byOrder(a.r, b.r)
  })
  return keyed.map(x => x.r)
}

export const byOrder = (a: DbRow, b: DbRow) =>
  a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1

/* ── the view engine ──────────────────────────────────────────────────────── */

export function matchSearch(row: DbRow, schema: DbSchema, q: string, lk: Lookup = emptyLookup()): boolean {
  const words = lc(q.trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = lc(schema.properties.map(p => displayText(row, p, lk)).join(' \u0001 '))
  return words.every(w => hay.includes(w))
}

/** The rows a view shows: live rows, through every filter (AND) and the search box, in the view's order. */
export function applyView(rows: DbRow[], schema: DbSchema, view: DbView, lk: Lookup = emptyLookup(), search = ''): DbRow[] {
  const props = new Map(schema.properties.map(p => [p.id, p]))
  const filters = view.filters.map(f => ({ f, p: props.get(f.prop) })).filter((x): x is { f: DbFilter; p: DbProperty } => !!x.p)
  const kept = rows.filter(r => !r.archived_at && filters.every(({ f, p }) => matchFilter(r, p, f, lk)) && matchSearch(r, schema, search, lk))
  return sortRows(kept, view.sorts, schema, lk)
}

/** The properties a view shows, in its column order; the title always first. */
export function visibleProps(schema: DbSchema, view: DbView): DbProperty[] {
  return orderedProps(schema, view).filter(p => p.type === 'title' || !view.hidden.includes(p.id))
}

export function orderedProps(schema: DbSchema, view: DbView): DbProperty[] {
  const byId = new Map(schema.properties.map(p => [p.id, p]))
  const out: DbProperty[] = []
  const t = titleProp(schema)
  out.push(t)
  for (const id of view.order) { const p = byId.get(id); if (p && p.type !== 'title' && !out.includes(p)) out.push(p) }
  for (const p of schema.properties) if (!out.includes(p)) out.push(p)
  return out
}

/** Move a column: returns the new `order` for the view. */
export function moveColumn(schema: DbSchema, view: DbView, propId: string, toIndex: number): string[] {
  const ids = orderedProps(schema, view).map(p => p.id).filter(id => id !== titleProp(schema).id)
  const from = ids.indexOf(propId)
  if (from < 0) return ids
  ids.splice(from, 1)
  ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, propId)
  return ids
}

/* ── board ────────────────────────────────────────────────────────────────── */

export type BoardGroup = { key: string | null; label: string; color: OptionColor; rows: DbRow[] }

export const groupableTypes: ReadonlySet<PropType> = new Set(['select', 'status', 'person'])

/**
 * Columns for a board: one per option (or person), in option order, with "No <property>" first. Rows keep the view's
 * order inside each column.
 */
export function groupRows(rows: DbRow[], p: DbProperty | undefined, lk: Lookup = emptyLookup()): BoardGroup[] {
  if (!p || !groupableTypes.has(p.type)) return [{ key: null, label: 'All', color: 'gray', rows }]
  const groups: BoardGroup[] = [{ key: null, label: `No ${p.name}`, color: 'gray', rows: [] }]
  const at = new Map<string, BoardGroup>()
  if (p.type === 'person') {
    for (const [id, name] of [...lk.people.entries()].sort((a, b) => a[1].localeCompare(b[1]))) {
      const g: BoardGroup = { key: id, label: name, color: 'gray', rows: [] }
      groups.push(g); at.set(id, g)
    }
  } else {
    for (const o of p.options ?? []) { const g: BoardGroup = { key: o.id, label: o.name, color: o.color, rows: [] }; groups.push(g); at.set(o.id, g) }
  }
  for (const r of rows) {
    const v = cellValue(r, p, lk)
    const key = p.type === 'person' ? ((v as string[])[0] ?? null) : (v as string | null)
    let g = key ? at.get(key) : groups[0]
    if (!g && key) { g = { key, label: lk.people.get(key) ?? 'Someone', color: 'gray', rows: [] }; groups.push(g); at.set(key, g) }
    g!.rows.push(r)
  }
  // a person board shows only people who have cards (and "No one"), as Notion does
  return p.type === 'person' ? groups.filter((g, i) => i === 0 || g.rows.length) : groups
}

/** The value to store when a card is dropped into a board column. */
export function valueForGroup(p: DbProperty, key: string | null): unknown {
  if (p.type === 'person') return key ? [key] : []
  return key
}

const KEY_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/**
 * A key after `a` that stays SHORT when rows are added at the end again and again (keyBetween(a, null) jumps half the
 * remaining room, so 2,000 appends would make 400-character keys). This steps the last digit that can still go up:
 * about 60 appends per extra character, so 2,000 rows need ~35-character keys.
 */
export function keyAfter(a: string | null): string {
  if (!a || !isValidKey(a)) return FIRST_KEY
  for (let i = a.length - 1; i >= 0; i--) {
    const d = KEY_DIGITS.indexOf(a[i])
    if (d < KEY_DIGITS.length - 1) return a.slice(0, i) + KEY_DIGITS[d + 1]
  }
  return `${a}1`
}

/** The order key for a card dropped at `index` of a column (other cards listed in their shown order). */
export function orderKeyAt(list: { sort_key: string }[], index: number): string {
  const i = Math.max(0, Math.min(index, list.length))
  let before = i > 0 ? list[i - 1].sort_key : null
  let after = i < list.length ? list[i].sort_key : null
  if (before !== null && !isValidKey(before)) before = null
  if (after !== null && !isValidKey(after)) after = null
  if (before !== null && after !== null && before >= after) return keyAfter(before)
  if (after === null) return keyAfter(before)
  return keyBetween(before, after)
}

/* ── calendar ─────────────────────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, '0')
export const dayOf = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

/** Six weeks of days (Monday first) covering a month; `month` is 0-11. */
export function monthGrid(year: number, month: number): string[][] {
  const first = new Date(Date.UTC(year, month, 1))
  const lead = (first.getUTCDay() + 6) % 7 // days since Monday
  const weeks: string[][] = []
  for (let w = 0; w < 6; w++) {
    const week: string[] = []
    for (let d = 0; d < 7; d++) week.push(dayOf(year, month, 1 - lead + w * 7 + d))
    weeks.push(week)
  }
  return weeks
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return dayOf(y, m - 1, d + n)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** Rows on each day of a range: a row with an end date shows on every day it covers. */
export function rowsByDay(rows: DbRow[], p: DbProperty | undefined, from: string, to: string, lk: Lookup = emptyLookup()): Map<string, DbRow[]> {
  const out = new Map<string, DbRow[]>()
  if (!p) return out
  for (const r of rows) {
    const v = cellValue(r, p, lk)
    const d: DateValue | null = p.type === 'date' ? (v as DateValue | null) : v ? { start: toDay(v) ?? '', end: null } : null
    if (!d?.start) continue
    const s = d.start < from ? from : d.start
    const e = (d.end ?? d.start) > to ? to : (d.end ?? d.start)
    for (let day = s, n = 0; day <= e && n < 62; day = addDays(day, 1), n++) {
      const list = out.get(day)
      if (list) list.push(r); else out.set(day, [r])
    }
  }
  return out
}

/** Move a date to start on `toDay`, keeping its length. */
export function moveDate(v: DateValue | null, to: string): DateValue {
  if (!v) return { start: to, end: null }
  if (!v.end) return { start: to, end: null }
  return { start: to, end: addDays(to, daysBetween(v.start, v.end)) }
}

/* ── changing the schema: operations applied one at a time on the server ─── */

export type SchemaOp =
  | { op: 'addProperty'; prop: DbProperty; viewId?: string }
  | { op: 'updateProperty'; propId: string; name?: string; numberFormat?: NumberFormat }
  | { op: 'retypeProperty'; propId: string; type: PropType; options?: SelectOption[] }
  | { op: 'deleteProperty'; propId: string }
  | { op: 'addOption'; propId: string; option: SelectOption }
  | { op: 'updateOption'; propId: string; optionId: string; name?: string; color?: OptionColor }
  | { op: 'deleteOption'; propId: string; optionId: string }
  | { op: 'addView'; view: DbView }
  | { op: 'updateView'; viewId: string; patch: Partial<Omit<DbView, 'id'>> }
  | { op: 'deleteView'; viewId: string }

export const MAX_PROPERTIES = 100
export const MAX_VIEWS = 30

/** Check and clean one operation a browser sent. */
export function cleanSchemaOp(raw: unknown): SchemaOp | { error: string } {
  if (!isObj(raw)) return { error: 'Bad change' }
  switch (raw.op) {
    case 'addProperty': {
      const p = cleanProperty(raw.prop)
      if (!p || p.type === 'title' || p.id === 'title') return { error: 'Bad property' }
      return { op: 'addProperty', prop: p, viewId: isSafeId(raw.viewId) ? raw.viewId : undefined }
    }
    case 'updateProperty': {
      if (typeof raw.propId !== 'string') return { error: 'Bad property' }
      const o: SchemaOp = { op: 'updateProperty', propId: raw.propId }
      if ('name' in raw) o.name = str(raw.name, 100).replace(/[\r\n]+/g, ' ')
      if ((NUMBER_FORMATS as readonly string[]).includes(String(raw.numberFormat))) o.numberFormat = raw.numberFormat as NumberFormat
      return o
    }
    case 'retypeProperty': {
      if (typeof raw.propId !== 'string' || !(PROP_TYPES as readonly string[]).includes(String(raw.type)) || raw.type === 'title') return { error: 'Bad type' }
      return { op: 'retypeProperty', propId: raw.propId, type: raw.type as PropType }
    }
    case 'deleteProperty':
      return typeof raw.propId === 'string' ? { op: 'deleteProperty', propId: raw.propId } : { error: 'Bad property' }
    case 'addOption': {
      const o = cleanOption(raw.option)
      if (typeof raw.propId !== 'string' || !o || !o.name.trim()) return { error: 'Bad option' }
      return { op: 'addOption', propId: raw.propId, option: o }
    }
    case 'updateOption': {
      if (typeof raw.propId !== 'string' || typeof raw.optionId !== 'string') return { error: 'Bad option' }
      const o: SchemaOp = { op: 'updateOption', propId: raw.propId, optionId: raw.optionId }
      if ('name' in raw) o.name = str(raw.name, 100)
      if ((OPTION_COLORS as readonly string[]).includes(String(raw.color))) o.color = raw.color as OptionColor
      return o
    }
    case 'deleteOption':
      return typeof raw.propId === 'string' && typeof raw.optionId === 'string' ? { op: 'deleteOption', propId: raw.propId, optionId: raw.optionId } : { error: 'Bad option' }
    case 'addView': {
      const v = cleanView(raw.view)
      return v ? { op: 'addView', view: v } : { error: 'Bad view' }
    }
    case 'updateView': {
      if (typeof raw.viewId !== 'string' || !isObj(raw.patch)) return { error: 'Bad view' }
      // run the patch through the same cleaner as a whole view, then keep only the keys that were sent
      const full = cleanView({ id: raw.viewId, type: raw.patch.type ?? 'table', ...raw.patch })
      if (!full) return { error: 'Bad view' }
      const patch: Partial<DbView> = {}
      for (const k of Object.keys(raw.patch) as (keyof DbView)[]) if (k !== 'id' && k in full) (patch as Record<string, unknown>)[k] = full[k]
      return { op: 'updateView', viewId: raw.viewId, patch }
    }
    case 'deleteView':
      return typeof raw.viewId === 'string' ? { op: 'deleteView', viewId: raw.viewId } : { error: 'Bad view' }
    default: return { error: 'Unknown change' }
  }
}

/**
 * Apply one operation. Returns the new schema, or `{ error }` when it cannot apply (nothing changes). Pure: the
 * server runs it inside claim() on the schema record, so concurrent changes are applied one after another.
 */
export function applySchemaOp(schema: DbSchema, op: SchemaOp): DbSchema | { error: string } {
  const s: DbSchema = { properties: schema.properties.map(p => ({ ...p, options: p.options?.map(o => ({ ...o })) })), views: schema.views.map(v => ({ ...v })) }
  const prop = 'propId' in op ? s.properties.find(p => p.id === op.propId) : undefined
  switch (op.op) {
    case 'addProperty': {
      if (s.properties.length >= MAX_PROPERTIES) return { error: 'A database can have up to 100 properties' }
      if (s.properties.some(p => p.id === op.prop.id)) return s // a repeat of the same request
      s.properties.push(op.prop)
      return s
    }
    case 'updateProperty': {
      if (!prop) return { error: 'That property is gone' }
      if (op.name !== undefined) prop.name = op.name.trim() || prop.name
      if (op.numberFormat) prop.numberFormat = op.numberFormat
      return s
    }
    case 'retypeProperty': {
      if (!prop) return { error: 'That property is gone' }
      if (prop.type === 'title') return { error: 'The title stays a title' }
      prop.type = op.type
      if (op.type === 'status' && !(prop.options ?? []).some(o => o.group)) {
        const made = op.options ?? []
        prop.options = [...STATUS_DEFAULT_OPTIONS(), ...made.filter(o => !STATUS_NAMES.has(o.name.toLowerCase())).map(o => ({ ...o, group: 'todo' as const }))]
      } else if (op.options) {
        const have = new Set((prop.options ?? []).map(o => o.name.toLowerCase()))
        prop.options = [...(prop.options ?? []), ...op.options.filter(o => !have.has(o.name.toLowerCase()))]
      }
      if ((op.type === 'select' || op.type === 'multi_select') && !prop.options) prop.options = []
      if (op.type === 'number' && !prop.numberFormat) prop.numberFormat = 'plain'
      // views that grouped or dated by it may no longer can
      for (const v of s.views) {
        if (v.groupBy === prop.id && !groupableTypes.has(op.type)) v.groupBy = null
        if (v.dateProp === prop.id && opKind(op.type) !== 'date') v.dateProp = null
        v.filters = v.filters.filter(f => f.prop !== prop.id)
      }
      return s
    }
    case 'deleteProperty': {
      if (!prop) return s
      if (prop.type === 'title') return { error: 'The title cannot be deleted' }
      s.properties = s.properties.filter(p => p.id !== prop.id)
      for (const v of s.views) {
        v.filters = v.filters.filter(f => f.prop !== prop.id)
        v.sorts = v.sorts.filter(x => x.prop !== prop.id)
        v.hidden = v.hidden.filter(h => h !== prop.id)
        v.order = v.order.filter(h => h !== prop.id)
        if (v.groupBy === prop.id) v.groupBy = null
        if (v.dateProp === prop.id) v.dateProp = null
      }
      return s
    }
    case 'addOption': {
      if (!prop) return { error: 'That property is gone' }
      const list = prop.options ?? (prop.options = [])
      if (list.some(o => o.id === op.option.id)) return s
      // someone else made the same name a moment ago: keep theirs
      if (list.some(o => o.name.toLowerCase() === op.option.name.trim().toLowerCase())) return s
      if (list.length >= 500) return { error: 'Too many options' }
      if (prop.type === 'status' && !op.option.group) op.option.group = 'todo'
      list.push(op.option)
      return s
    }
    case 'updateOption': {
      const o = prop?.options?.find(x => x.id === op.optionId)
      if (!o) return { error: 'That option is gone' }
      if (op.name !== undefined && op.name.trim()) o.name = op.name.trim()
      if (op.color) o.color = op.color
      return s
    }
    case 'deleteOption': {
      if (!prop?.options) return s
      prop.options = prop.options.filter(o => o.id !== op.optionId)
      return s
    }
    case 'addView': {
      if (s.views.length >= MAX_VIEWS) return { error: 'A database can have up to 30 views' }
      if (s.views.some(v => v.id === op.view.id)) return s
      s.views.push(op.view)
      return s
    }
    case 'updateView': {
      const i = s.views.findIndex(v => v.id === op.viewId)
      if (i < 0) return { error: 'That view is gone' }
      s.views[i] = { ...s.views[i], ...op.patch, id: s.views[i].id }
      return s
    }
    case 'deleteView': {
      if (s.views.length <= 1) return { error: 'A database keeps at least one view' }
      s.views = s.views.filter(v => v.id !== op.viewId)
      return s
    }
  }
}

const STATUS_NAMES = new Set(['not started', 'in progress', 'done'])

/** Options to create when a property becomes a select / multi-select / status: one per distinct word in its cells. */
export function optionsForRetype(p: DbProperty, to: PropType, raws: unknown[], lk: Lookup = emptyLookup()): SelectOption[] {
  if (to !== 'select' && to !== 'multi_select' && to !== 'status') return []
  const have = new Set((p.options ?? []).map(o => o.name.toLowerCase()))
  const names: string[] = []
  for (const raw of raws) {
    for (const t of rawTexts(p, raw, lk)) {
      for (const part of (to === 'multi_select' ? t.split(',') : [t])) {
        const n = part.trim().slice(0, 100)
        if (n && !have.has(n.toLowerCase())) { have.add(n.toLowerCase()); names.push(n) }
      }
    }
    if (names.length >= 200) break
  }
  return names.map((name, i) => ({ id: newId('o'), name, color: OPTION_COLORS[(i + 1) % OPTION_COLORS.length] }))
}

/* ── per-cell saves ───────────────────────────────────────────────────────── */

/** `cell id → "<session>:<seq>"` — the newest save stored for each cell. Title is the cell 'title', order '_order'. */
export type CellSeqs = Record<string, string>

export type RowPatch = { title?: string; icon?: string | null; values?: Record<string, unknown>; sort_key?: string }

const cellsOf = (patch: RowPatch): string[] => [
  ...('title' in patch ? ['title'] : []), ...('icon' in patch ? ['_icon'] : []), ...('sort_key' in patch ? ['_order'] : []),
  ...Object.keys(patch.values ?? {}),
]

/**
 * Merge a save into a stored row, cell by cell. A cell whose stored counter is from the same tab and not older than
 * this save is left alone (an older save arriving late); every other cell takes the new value. Returns the cells
 * taken; an empty list means nothing changed.
 */
export function mergeRowPatch(
  stored: { title: string; icon: string | null; sort_key: string; values: Record<string, unknown>; seqs: CellSeqs },
  patch: RowPatch, save: { session: string; seq: number },
): { title: string; icon: string | null; sort_key: string; values: Record<string, unknown>; seqs: CellSeqs; taken: string[] } {
  const out = { title: stored.title, icon: stored.icon, sort_key: stored.sort_key, values: { ...stored.values }, seqs: { ...stored.seqs }, taken: [] as string[] }
  for (const cell of cellsOf(patch)) {
    const prev = out.seqs[cell]
    if (prev) {
      const at = prev.lastIndexOf(':')
      const ps = prev.slice(0, at), pn = Number(prev.slice(at + 1))
      if (ps === save.session && Number.isFinite(pn) && save.seq <= pn) continue
    }
    out.seqs[cell] = `${save.session}:${save.seq}`
    out.taken.push(cell)
    if (cell === 'title') out.title = patch.title ?? ''
    else if (cell === '_icon') out.icon = patch.icon ?? null
    else if (cell === '_order') out.sort_key = patch.sort_key!
    else {
      const v = patch.values![cell]
      if (v == null || (Array.isArray(v) && !v.length)) delete out.values[cell]
      else out.values[cell] = v
    }
  }
  return out
}

/** Check a row save from a browser against the schema. Unknown or computed properties are an error. */
export function cleanRowPatch(schema: DbSchema, raw: unknown): { patch: RowPatch } | { error: string } {
  if (!isObj(raw)) return { error: 'Nothing to save' }
  const patch: RowPatch = {}
  if ('title' in raw) patch.title = str(raw.title, 300).replace(/[\r\n]+/g, ' ')
  if ('icon' in raw) {
    const v = raw.icon == null ? null : String(raw.icon).trim()
    if (v !== null && (!v || [...v].length > 8)) return { error: 'Pick one emoji for the icon' }
    patch.icon = v
  }
  if ('sort_key' in raw) {
    if (!isValidKey(String(raw.sort_key))) return { error: 'Bad order' }
    patch.sort_key = String(raw.sort_key)
  }
  if ('values' in raw) {
    if (!isObj(raw.values)) return { error: 'Bad values' }
    const props = new Map(schema.properties.map(p => [p.id, p]))
    patch.values = {}
    for (const [k, v] of Object.entries(raw.values)) {
      const p = props.get(k)
      if (!p) return { error: 'That property is gone. Refresh the page.' }
      if (p.type === 'title') { patch.title = str(v, 300); continue }
      const r = validateCell(p, v)
      if ('error' in r) return { error: `${p.name}: ${r.error}` }
      patch.values[k] = r.value
    }
  }
  return { patch }
}

export function mergeLocal(a: RowPatch, b: RowPatch): RowPatch {
  return { ...a, ...b, ...(a.values || b.values ? { values: { ...a.values, ...b.values } } : {}) }
}

/* ── the browser's per-row save queue ─────────────────────────────────────── */

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void }
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) }

/**
 * Edits to rows are merged per row and sent `delay` ms after the last one; one save in flight per row; edits made
 * meanwhile go in the next save; a failed save is put back (under anything newer) and retried. Every save carries a
 * rising number for this tab (seq), which the server uses in mergeRowPatch.
 */
export class RowSaveQueue {
  private pending = new Map<string, RowPatch>()
  private flying = new Map<string, Promise<void>>()
  private timers = new Map<string, unknown>()
  private seq = 0
  private readonly t: Timers
  onIdle?: () => void

  constructor(private readonly opts: {
    delay: number
    send: (rowId: string, patch: RowPatch, seq: number) => Promise<void>
    onError?: (rowId: string, e: unknown) => void
    retryMs?: number
    timers?: Timers
  }) { this.t = opts.timers ?? realTimers }

  get dirty(): boolean { return this.pending.size > 0 || this.flying.size > 0 }

  change(rowId: string, patch: RowPatch): void {
    this.pending.set(rowId, mergeLocal(this.pending.get(rowId) ?? {}, patch))
    this.schedule(rowId, this.opts.delay)
  }

  private schedule(rowId: string, ms: number) {
    const h = this.timers.get(rowId)
    if (h !== undefined) this.t.clear(h)
    this.timers.set(rowId, this.t.set(() => { this.timers.delete(rowId); void this.run(rowId) }, ms))
  }

  private run(rowId: string): Promise<void> {
    const going = this.flying.get(rowId)
    if (going) return going
    const patch = this.pending.get(rowId)
    if (!patch) return Promise.resolve()
    this.pending.delete(rowId)
    const seq = ++this.seq
    const p = this.opts.send(rowId, patch, seq).then(
      () => {
        this.flying.delete(rowId)
        if (this.pending.has(rowId)) void this.run(rowId)
        else if (!this.dirty) this.onIdle?.()
      },
      e => {
        this.flying.delete(rowId)
        // put it back under anything typed since
        this.pending.set(rowId, mergeLocal(patch, this.pending.get(rowId) ?? {}))
        this.opts.onError?.(rowId, e)
        this.schedule(rowId, this.opts.retryMs ?? 3000)
      },
    )
    this.flying.set(rowId, p)
    return p
  }

  /** Send everything now; resolves when what was known has been tried once. */
  async flush(): Promise<void> {
    for (const [id, h] of this.timers) { this.t.clear(h); this.timers.delete(id) }
    await Promise.all([...new Set([...this.pending.keys(), ...this.flying.keys()])].map(id => this.run(id)))
    // anything queued behind a save that was in flight
    if (this.pending.size) await Promise.all([...this.pending.keys()].map(id => this.run(id)))
  }

  dispose(): void {
    for (const h of this.timers.values()) this.t.clear(h)
    this.timers.clear()
  }
}

/* ── row search for the quick finder ──────────────────────────────────────── */

/** The first picture in a page's blocks (a gallery card's cover). */
export function firstImage(blocks: unknown): string | null {
  const walk = (list: unknown): string | null => {
    if (!Array.isArray(list)) return null
    for (const b of list) {
      if (!isObj(b)) continue
      const url = isObj(b.props) ? b.props.url : null
      if (b.type === 'image' && typeof url === 'string' && /^https:\/\//.test(url)) return url.slice(0, 2000)
      const inner = walk(b.children)
      if (inner) return inner
    }
    return null
  }
  return walk(blocks)
}

export type RowHit = { id: string; title: string; icon: string | null; database_id: string; database_title: string }
