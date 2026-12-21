import { describe, expect, it, vi } from 'vitest'
import {
  parseSchema, newDatabaseSchema, newProperty, coerceValue, cellValue, displayText, validateCell, matchFilter, sortRows,
  applyView, groupRows, valueForGroup, orderKeyAt, monthGrid, rowsByDay, moveDate, addDays, applySchemaOp, cleanSchemaOp,
  optionsForRetype, mergeRowPatch, keyAfter, cleanRowPatch, RowSaveQueue, visibleProps, moveColumn, defaultView, formatNumber, toDay,
  type DbRow, type DbSchema, type DbProperty, type Lookup,
} from '../app/lib/docs-db-core'

const lk: Lookup = { people: new Map([['u1', 'Ana'], ['u2', 'Ben']]), clients: new Map([['c1', 'Acme']]) }

const row = (id: string, key: string, title: string, values: Record<string, unknown> = {}, extra: Partial<DbRow> = {}): DbRow => ({
  id, database_id: 'db', sort_key: key, title, icon: null, values, created_by: 'u1', created_by_name: 'Ana',
  created_at: '2026-12-01T00:00:00Z', updated_by: 'u2', updated_by_name: 'Ben', updated_at: '2026-12-02T00:00:00Z', archived_at: null, ...extra,
})

function schemaWith(...props: DbProperty[]): DbSchema {
  const s = newDatabaseSchema()
  s.properties = [s.properties[0], ...props]
  return s
}

const sel: DbProperty = { id: 'psel', name: 'Stage', type: 'select', options: [
  { id: 'o1', name: 'Idea', color: 'gray' }, { id: 'o2', name: 'Live', color: 'green' },
] }
const num: DbProperty = { id: 'pnum', name: 'Budget', type: 'number', numberFormat: 'plain' }
const txt: DbProperty = { id: 'ptxt', name: 'Notes', type: 'text' }
const dat: DbProperty = { id: 'pdat', name: 'Due', type: 'date' }
const multi: DbProperty = { id: 'pmul', name: 'Tags', type: 'multi_select', options: [
  { id: 't1', name: 'Reel', color: 'blue' }, { id: 't2', name: 'Story', color: 'pink' },
] }
const person: DbProperty = { id: 'pper', name: 'Owner', type: 'person' }
const check: DbProperty = { id: 'pchk', name: 'Done', type: 'checkbox' }

describe('parseSchema', () => {
  it('always gives a title and a view, even from junk', () => {
    const s = parseSchema('not json')
    expect(s.properties[0].type).toBe('title')
    expect(s.views).toHaveLength(1)
  })
  it('drops broken properties and duplicate ids, keeps good ones', () => {
    const s = parseSchema(JSON.stringify({ properties: [{ id: 'title', type: 'title', name: 'N' }, { id: 'pa1x', type: 'bogus' }, { id: 'pnum', type: 'number' }, { id: 'pnum', type: 'text' }], views: [] }))
    expect(s.properties.map(p => p.id)).toEqual(['title', 'pnum'])
  })
  it('round-trips a fresh schema', () => {
    const s = newDatabaseSchema()
    expect(parseSchema(JSON.stringify(s))).toEqual(s)
  })
})

describe('values and type changes', () => {
  it('turns select ids into names when a property becomes text', () => {
    expect(coerceValue({ ...sel, type: 'text' }, 'o2')).toBe('Live')
  })
  it('reads text as a number, a date, a checkbox', () => {
    expect(coerceValue(num, '1,200')).toBe(1200)
    expect(coerceValue(num, 'abc')).toBeNull()
    expect(coerceValue(dat, '2026-12-25')).toEqual({ start: '2026-12-25', end: null })
    expect(coerceValue(check, 'yes')).toBe(true)
  })
  it('matches text to an option by name when a property becomes a select', () => {
    expect(coerceValue(sel, 'live')).toBe('o2')
    expect(coerceValue(multi, 'Reel, Story')).toEqual(['t1', 't2'])
    expect(coerceValue(sel, ['o1', 'o2'])).toBe('o1')
  })
  it('makes options from distinct cell words when retyping', () => {
    const o = optionsForRetype(txt, 'multi_select', ['a, b', 'B', null, 'c'])
    expect(o.map(x => x.name)).toEqual(['a', 'b', 'c'])
  })
  it('fills computed cells from the row', () => {
    const r = row('r', 'V', 'x')
    expect(cellValue(r, { id: 'c', name: 'C', type: 'created_by' })).toBe('u1')
    expect(displayText(r, { id: 'c', name: 'C', type: 'edited_by' }, lk)).toBe('Ben')
  })
  it('shows values as words', () => {
    const r = row('r', 'V', 'x', { psel: 'o2', pmul: ['t1', 't2'], pper: ['u2'], pnum: 0.5, pdat: { start: '2026-12-01', end: '2026-12-03' } })
    expect(displayText(r, sel)).toBe('Live')
    expect(displayText(r, multi)).toBe('Reel, Story')
    expect(displayText(r, person, lk)).toBe('Ben')
    expect(displayText(r, { ...num, numberFormat: 'percent' })).toBe('50%')
    expect(displayText(r, dat)).toBe('1 Dec 2026 → 3 Dec 2026')
  })
  it('formats numbers', () => {
    expect(formatNumber(1234.5, 'comma')).toBe('1,234.5')
    expect(formatNumber(10, 'aud')).toBe('$10.00')
  })
  it('validates cells', () => {
    expect(validateCell({ id: 'e', name: 'E', type: 'email' }, 'nope')).toHaveProperty('error')
    expect(validateCell({ id: 'e', name: 'E', type: 'email' }, 'a@b.co')).toEqual({ value: 'a@b.co' })
    expect(validateCell(sel, 'o9')).toHaveProperty('error')
    expect(validateCell(dat, { start: '2026-12-05', end: '2026-12-01' })).toHaveProperty('error')
    expect(validateCell(dat, { start: '2026-12-05', end: '2026-12-05' })).toEqual({ value: { start: '2026-12-05', end: null } })
    expect(validateCell({ id: 'c', name: 'C', type: 'created_time' }, 'x')).toHaveProperty('error')
    expect(toDay('2026-02-30')).toBeNull()
  })
})

describe('filters, sorts, search', () => {
  const rows = [
    row('a', 'V', 'Apple', { pnum: 5, psel: 'o1', pmul: ['t1'], pdat: { start: '2026-12-10', end: null }, pchk: true }),
    row('b', 'W', 'banana', { pnum: 1, psel: 'o2', pdat: { start: '2026-12-01', end: '2026-12-20' } }),
    row('c', 'X', 'Cherry', {}),
  ]
  it('applies each operator family', () => {
    const f = (p: DbProperty, op: string, value?: unknown) => rows.filter(r => matchFilter(r, p, { id: 'f', prop: p.id, op: op as never, value })).map(r => r.id)
    const title = newDatabaseSchema().properties[0]
    expect(f(title, 'contains', 'an')).toEqual(['b'])
    expect(f(num, 'gt', 2)).toEqual(['a'])
    expect(f(num, 'empty')).toEqual(['c'])
    expect(f(sel, 'is', 'o2')).toEqual(['b'])
    expect(f(sel, 'is_not', 'o2')).toEqual(['a', 'c'])
    expect(f(multi, 'contains', 't1')).toEqual(['a'])
    expect(f(check, 'checked')).toEqual(['a'])
    expect(f(dat, 'is', '2026-12-15')).toEqual(['b'])
    expect(f(dat, 'before', '2026-12-05')).toEqual(['b'])
    expect(f(title, 'contains', '')).toEqual(['a', 'b', 'c']) // not set up yet: lets everything through
  })
  it('sorts with empties last and falls back to manual order', () => {
    const s = schemaWith(num, sel)
    expect(sortRows(rows, [{ prop: 'pnum', dir: 'asc' }], s).map(r => r.id)).toEqual(['b', 'a', 'c'])
    expect(sortRows(rows, [{ prop: 'pnum', dir: 'desc' }], s).map(r => r.id)).toEqual(['a', 'b', 'c'])
    expect(sortRows(rows, [{ prop: 'title', dir: 'desc' }], s).map(r => r.id)).toEqual(['c', 'b', 'a'])
    expect(sortRows(rows, [{ prop: 'psel', dir: 'desc' }], s).map(r => r.id)).toEqual(['b', 'a', 'c'])
    expect(sortRows([...rows].reverse(), [], s).map(r => r.id)).toEqual(['a', 'b', 'c'])
  })
  it('a view filters (AND), searches and hides deleted rows', () => {
    const s = schemaWith(num, sel)
    const v = { ...s.views[0], filters: [{ id: 'f1', prop: 'pnum', op: 'gte' as const, value: 1 }, { id: 'f2', prop: 'psel', op: 'is' as const, value: 'o2' }] }
    expect(applyView(rows, s, v).map(r => r.id)).toEqual(['b'])
    expect(applyView(rows, s, s.views[0], lk, 'live').map(r => r.id)).toEqual(['b'])
    expect(applyView([...rows, row('d', 'Y', 'gone', {}, { archived_at: 'x' })], s, s.views[0]).map(r => r.id)).toEqual(['a', 'b', 'c'])
  })
  it('handles 2,000 rows quickly', () => {
    const s = schemaWith(num, sel)
    const many = Array.from({ length: 2000 }, (_, i) => row(`r${i}`, `V${String(i).padStart(4, '1')}`, `Row ${i}`, { pnum: i % 97, psel: i % 2 ? 'o1' : 'o2' }))
    const v = { ...s.views[0], sorts: [{ prop: 'pnum', dir: 'desc' as const }], filters: [{ id: 'f', prop: 'psel', op: 'is' as const, value: 'o1' }] }
    const t = performance.now()
    const out = applyView(many, s, v, lk, 'row')
    expect(out).toHaveLength(1000)
    expect(performance.now() - t).toBeLessThan(500)
  })
})

describe('columns', () => {
  it('orders and hides per view, title first', () => {
    const s = schemaWith(num, sel, txt)
    const v = { ...s.views[0], order: ['ptxt', 'pnum'], hidden: ['psel'] }
    expect(visibleProps(s, v).map(p => p.id)).toEqual(['title', 'ptxt', 'pnum'])
    expect(moveColumn(s, v, 'psel', 0)).toEqual(['psel', 'ptxt', 'pnum'])
  })
})

describe('board', () => {
  it('groups by select with "No" first, and maps drops back to values', () => {
    const g = groupRows([row('a', 'V', 'a', { psel: 'o2' }), row('b', 'W', 'b')], sel)
    expect(g.map(x => [x.label, x.rows.map(r => r.id)])).toEqual([['No Stage', ['b']], ['Idea', []], ['Live', ['a']]])
    expect(valueForGroup(person, 'u1')).toEqual(['u1'])
    expect(valueForGroup(sel, null)).toBeNull()
  })
  it('groups by person, showing only people with cards', () => {
    const g = groupRows([row('a', 'V', 'a', { pper: ['u2'] })], person, lk)
    expect(g.map(x => x.label)).toEqual(['No Owner', 'Ben'])
  })
  it('makes order keys between neighbours', () => {
    const list = [{ sort_key: 'V' }, { sort_key: 'X' }]
    const k = orderKeyAt(list, 1)
    expect(k > 'V' && k < 'X').toBe(true)
    expect(orderKeyAt(list, 0) < 'V').toBe(true)
    expect(orderKeyAt(list, 2) > 'X').toBe(true)
    expect(orderKeyAt([], 0)).toBeTruthy()
  })
})

describe('keyAfter', () => {
  it('keeps keys short and ordered over 2,000 appends', () => {
    let k: string | null = null
    const keys: string[] = []
    for (let i = 0; i < 2000; i++) { k = keyAfter(k); keys.push(k) }
    expect([...keys].sort()).toEqual(keys)
    expect(new Set(keys).size).toBe(2000)
    expect(keys.at(-1)!.length).toBeLessThan(60)
    expect(keys.every(x => !x.endsWith('0'))).toBe(true)
  })
})

describe('calendar', () => {
  it('builds six Monday-first weeks', () => {
    const g = monthGrid(2026, 11) // December 2026 starts on a Tuesday
    expect(g).toHaveLength(6)
    expect(g[0][0]).toBe('2026-11-30')
    expect(g[0][1]).toBe('2026-12-01')
  })
  it('puts ranged rows on every day they cover, and moves keep the length', () => {
    const m = rowsByDay([row('a', 'V', 'a', { pdat: { start: '2026-12-30', end: '2027-01-02' } })], dat, '2026-12-01', '2026-12-31')
    expect([...m.keys()]).toEqual(['2026-12-30', '2026-12-31'])
    expect(moveDate({ start: '2026-12-30', end: '2027-01-02' }, '2026-12-01')).toEqual({ start: '2026-12-01', end: '2026-12-04' })
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('schema operations', () => {
  it('adds, renames, retypes and deletes a property, cleaning views', () => {
    let s: DbSchema = newDatabaseSchema()
    const p = newProperty('select', 'Stage')
    s = applySchemaOp(s, { op: 'addProperty', prop: p }) as DbSchema
    s = applySchemaOp(s, { op: 'addView', view: { ...defaultView('board', 'Board', s) } }) as DbSchema
    expect(s.views[1].groupBy).toBe(p.id)
    s = applySchemaOp(s, { op: 'updateProperty', propId: p.id, name: 'Phase' }) as DbSchema
    expect(s.properties.find(x => x.id === p.id)?.name).toBe('Phase')
    s = applySchemaOp(s, { op: 'retypeProperty', propId: p.id, type: 'text' }) as DbSchema
    expect(s.views[1].groupBy).toBeNull()
    s = applySchemaOp(s, { op: 'deleteProperty', propId: p.id }) as DbSchema
    expect(s.properties.some(x => x.id === p.id)).toBe(false)
  })
  it('refuses to delete the title or the last view', () => {
    const s = newDatabaseSchema()
    expect(applySchemaOp(s, { op: 'deleteProperty', propId: 'title' })).toHaveProperty('error')
    expect(applySchemaOp(s, { op: 'deleteView', viewId: s.views[0].id })).toHaveProperty('error')
  })
  it('an option made twice under the same name keeps the first', () => {
    let s = schemaWith({ ...sel })
    s = applySchemaOp(s, { op: 'addOption', propId: 'psel', option: { id: 'oa1', name: 'New', color: 'red' } }) as DbSchema
    s = applySchemaOp(s, { op: 'addOption', propId: 'psel', option: { id: 'ob1', name: 'new', color: 'blue' } }) as DbSchema
    expect(s.properties[1].options?.filter(o => o.name.toLowerCase() === 'new').map(o => o.id)).toEqual(['oa1'])
  })
  it('retyping to status adds the three groups', () => {
    const s = applySchemaOp(schemaWith(txt), { op: 'retypeProperty', propId: 'ptxt', type: 'status' }) as DbSchema
    expect(s.properties[1].options?.map(o => o.group)).toEqual(['todo', 'doing', 'done'])
  })
  it('cleans what a browser sends', () => {
    expect(cleanSchemaOp({ op: 'nuke' })).toHaveProperty('error')
    expect(cleanSchemaOp({ op: 'addProperty', prop: { id: 'title', type: 'title' } })).toHaveProperty('error')
    const u = cleanSchemaOp({ op: 'updateView', viewId: 'vabc1', patch: { widths: { title: 5000 }, evil: 1 } })
    expect(u).toEqual({ op: 'updateView', viewId: 'vabc1', patch: { widths: { title: 800 } } })
  })
})

describe('per-cell saves', () => {
  const base = { title: 'T', icon: null, sort_key: 'V', values: { a: 1, b: 2 }, seqs: {} }
  it('two people editing different cells both win', () => {
    const one = mergeRowPatch(base, { values: { a: 10 } }, { session: 'tab-one-1', seq: 1 })
    const two = mergeRowPatch(one, { values: { b: 20 } }, { session: 'tab-two-2', seq: 1 })
    expect(two.values).toEqual({ a: 10, b: 20 })
  })
  it('an older save from the same tab never overwrites a newer one', () => {
    const newer = mergeRowPatch(base, { values: { a: 3 } }, { session: 'tab-one-1', seq: 5 })
    const late = mergeRowPatch(newer, { values: { a: 2 }, title: 'X' }, { session: 'tab-one-1', seq: 4 })
    expect(late.values.a).toBe(3)
    expect(late.title).toBe('X') // the title had no newer save, so it is taken
    expect(late.taken).toEqual(['title'])
  })
  it('the same cell from another tab: last write wins; clearing removes the value', () => {
    const a = mergeRowPatch(base, { values: { a: 3 } }, { session: 'tab-one-1', seq: 9 })
    const b = mergeRowPatch(a, { values: { a: null } }, { session: 'tab-two-2', seq: 1 })
    expect('a' in b.values).toBe(false)
  })
  it('checks a save against the schema', () => {
    const s = schemaWith(num)
    expect(cleanRowPatch(s, { values: { pnum: 'x' } })).toHaveProperty('error')
    expect(cleanRowPatch(s, { values: { nope: 1 } })).toHaveProperty('error')
    expect(cleanRowPatch(s, { values: { pnum: '7' }, title: 'Hi' })).toEqual({ patch: { title: 'Hi', values: { pnum: 7 } } })
  })
})

describe('RowSaveQueue', () => {
  it('merges edits per row, one save in flight, retries failures', async () => {
    vi.useFakeTimers()
    const sent: [string, unknown, number][] = []
    let fail = true
    let release: () => void = () => {}
    const q = new RowSaveQueue({
      delay: 300, retryMs: 1000,
      send: (id, patch, seq) => { sent.push([id, patch, seq]); if (fail) { fail = false; return Promise.reject(new Error('net')) } return new Promise<void>(r => { release = r }) },
    })
    q.change('r1', { values: { a: 1 } })
    q.change('r1', { values: { b: 2 } })
    q.change('r2', { title: 'x' })
    await vi.advanceTimersByTimeAsync(300)
    expect(sent.map(s => s[0]).sort()).toEqual(['r1', 'r2'])
    const r1 = sent.find(s => s[0] === 'r1')!
    expect(r1[1]).toEqual({ values: { a: 1, b: 2 } })
    // whichever failed is retried with the same patch
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toHaveLength(3)
    expect(sent[2][1]).toEqual(sent[0][1])
    expect(sent[2][2]).toBeGreaterThan(sent[0][2])
    release()
    vi.useRealTimers()
  })
})
