import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  dueWords, groupInPlace, groupTodos, showsInStatus, mayDeleteTodo, mayEditTodo, mayFilterByPerson, sanitiseTodoPatch, sortTodos, todoFilesOf, todoGroupOf, todosEmptyWords, visibleTodos,
} from '../app/lib/todo-core'

const rows = [
  { id: 'a', owner_id: 'am', created_by: 'super', status: 'open', due_date: '2026-09-17', created_at: '1' },
  { id: 'b', owner_id: 'ed', created_by: 'am', status: 'open', due_date: null, created_at: '2' },
  { id: 'c', owner_id: 'sc', created_by: 'sc', status: 'done', due_date: '2026-09-01', created_at: '3', done_at: '9' },
  { id: 'd', owner_id: 'ed', created_by: 'ed', status: 'open', due_date: '2026-09-10', created_at: '4' },
]

describe('todo-core — who sees and changes what (17 Sep 2026)', () => {
  it('a super admin sees all; everyone else what they hold or wrote; a client nothing', () => {
    expect(visibleTodos({ id: 'super', role: 'super_admin' }, rows).map(r => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(visibleTodos({ id: 'am', role: 'account_manager' }, rows).map(r => r.id)).toEqual(['a', 'b'])
    expect(visibleTodos({ id: 'ed', role: 'editor' }, rows).map(r => r.id)).toEqual(['b', 'd'])
    expect(visibleTodos({ id: 'sc', role: 'scheduler' }, rows).map(r => r.id)).toEqual(['c'])
    expect(visibleTodos({ id: 'x', role: 'client' }, rows)).toEqual([])
    expect(visibleTodos(null, rows)).toEqual([])
  })
  it('the person filter is a manager’s; editing is the holder’s or the writer’s; deleting the writer’s or a super admin’s', () => {
    expect(mayFilterByPerson({ id: 'x', role: 'super_admin' })).toBe(true)
    expect(mayFilterByPerson({ id: 'x', role: 'account_manager' })).toBe(true)
    expect(mayFilterByPerson({ id: 'x', role: 'editor' })).toBe(false)
    expect(mayEditTodo({ id: 'ed', role: 'editor' }, rows[1])).toBe(true)
    expect(mayEditTodo({ id: 'am', role: 'account_manager' }, rows[1])).toBe(true)
    expect(mayEditTodo({ id: 'sc', role: 'scheduler' }, rows[1])).toBe(false)
    expect(mayEditTodo({ id: 'super', role: 'super_admin' }, rows[1])).toBe(true)
    expect(mayDeleteTodo({ id: 'ed', role: 'editor' }, rows[1])).toBe(true)   // its assignee (2 Dec 2026)
    expect(mayDeleteTodo({ id: 'sc', role: 'editor' }, rows[1])).toBe(false)
    expect(mayDeleteTodo({ id: 'am', role: 'account_manager' }, rows[1])).toBe(true)
    expect(mayDeleteTodo({ id: 'super', role: 'super_admin' }, rows[1])).toBe(true)
  })
  it('a patch is cleaned and refused with a reason', () => {
    expect(sanitiseTodoPatch({ title: '  Send captions ', note: '', status: 'done', due_date: '2026-09-20', owner_id: ' u1 ', client_id: '', files: [{ url: 'https://m/a.png', name: 'a.png', mime: 'image/png', size: 5 }, { url: 'nope', name: 'x' }], junk: 1 }))
      .toEqual({ ok: true, patch: { title: 'Send captions', note: null, status: 'done', due_date: '2026-09-20', owner_id: 'u1', assignee_ids: ['u1'], client_id: null, files: [{ url: 'https://m/a.png', name: 'a.png', mime: 'image/png', size: 5 }] } })
    expect(sanitiseTodoPatch({ title: '   ' })).toEqual({ ok: false, reason: 'Say what the to-do is' })
    expect(sanitiseTodoPatch({ status: 'maybe' })).toEqual({ ok: false, reason: 'A to-do is open or done' })
    expect(sanitiseTodoPatch({ due_date: 'tomorrow' })).toEqual({ ok: false, reason: 'The date is not a date' })
    expect(sanitiseTodoPatch({})).toEqual({ ok: true, patch: {} })
    expect(todoFilesOf('x')).toEqual([])
  })
  it('sorted open-first and dated-first; grouped by when it is due', () => {
    expect(sortTodos(rows).map(r => r.id)).toEqual(['d', 'a', 'b', 'c'])
    expect(todoGroupOf({ status: 'open', due_date: '2026-09-10' }, '2026-09-17')).toBe('overdue')
    expect(todoGroupOf({ status: 'open', due_date: '2026-09-17' }, '2026-09-17')).toBe('today')
    expect(todoGroupOf({ status: 'open', due_date: '2026-09-23' }, '2026-09-17')).toBe('week')
    expect(todoGroupOf({ status: 'open', due_date: '2026-09-24' }, '2026-09-17')).toBe('later')
    expect(todoGroupOf({ status: 'open', due_date: null }, '2026-09-17')).toBe('undated')
    expect(todoGroupOf({ status: 'done', due_date: '2026-09-17' }, '2026-09-17')).toBe('done')
    expect(groupTodos(rows, '2026-09-17').map(g => `${g.key}:${g.rows.map(r => r.id).join('')}`)).toEqual(['overdue:d', 'today:a', 'week:', 'later:', 'undated:b', 'done:c'])
    expect(dueWords('2026-09-17', '2026-09-17')).toBe('Due today')
    expect(dueWords('2026-09-10', '2026-09-17')).toBe('Overdue · 09/10')
    expect(dueWords('2026-10-02', '2026-09-17')).toBe('Due 2 Oct')
    expect(dueWords('2027-01-05', '2026-09-17')).toBe('Due 5 Jan 2027')
    expect(dueWords(null, '2026-09-17')).toBeNull()
    expect(todosEmptyWords({ status: 'open', person: 'p', client: null }, 'Cath')).toBe('Nothing to do for Cath — add one.')
    expect(todosEmptyWords({ status: 'done', person: null, client: null }, null)).toBe('Nothing done yet.')
  })
  it('the page, the routes and the nav carry it', () => {
    const page = readFileSync('app/dashboard/todos/page.tsx', 'utf8')
    expect(page).toContain("useTable<TodoRow>('todos')")
    // 18 Oct 2026: collaborators see a to-do too, and the uploads moved into the task panel
    expect(page).toContain('visibleWithFollowers(viewer, raw as never[])')
    // the person picker: a manager's, and anyone's inside a client project — never on My tasks (20 Oct 2026)
    expect(page).toContain("{(canFilterPeople || !!projectId) && place !== 'mine' && (")
    const panel = readFileSync('app/dashboard/todos/TodoPanel.tsx', 'utf8')
    expect(panel).toContain("uploadFiles(picked, { purpose: 'social' })")
    expect(panel).toContain('<UploadRows uploads={uploading} compact />')
    for (const f of ['app/api/todos/route.ts', 'app/api/todos/[id]/route.ts']) {
      const s = readFileSync(f, 'utf8')
      expect(s).toContain("requireRole('scheduler')   // any team role")
    }
    expect(readFileSync('app/api/todos/[id]/route.ts', 'utf8')).toContain('if (!mayEditTodo({ id: user.id, role: user.role }, row as never))')
    const middleware = readFileSync('middleware.ts', 'utf8')
    expect(middleware).toContain("'/api/todos(.*)'")
    expect(middleware).toContain("'/api/todos/:path*'")
    const access = readFileSync('app/lib/page-access-core.ts', 'utf8')
    expect(access).toContain("'/dashboard/todos'")
    const shell = readFileSync('app/dashboard/ui/Shell.tsx', 'utf8')
    expect(shell).toContain("{ href: '/dashboard/todos',")
  })
})

/**
 * A TO-DO JUST MARKED COMPLETE STAYS WHERE IT IS (the owner, 25 Nov 2026: "under my tasks when I mark complete it
 * shouldn't disappear"). The Incomplete list dropped it the instant it was ticked, so the tick looked like it had
 * not taken — and on a repeating to-do the next copy slid into its place and was ticked again, four times over.
 */
describe('a to-do just marked complete stays in the Incomplete list', () => {
  const just = new Set(['b'])
  it('the Incomplete list keeps the ones ticked on this visit, and no other done ones', () => {
    expect(showsInStatus({ id: 'a', status: 'open' }, 'open', just)).toBe(true)
    expect(showsInStatus({ id: 'b', status: 'done' }, 'open', just)).toBe(true)
    expect(showsInStatus({ id: 'c', status: 'done' }, 'open', just)).toBe(false)
  })
  it('Completed and All tasks are as they were', () => {
    expect(showsInStatus({ id: 'a', status: 'open' }, 'done', just)).toBe(false)
    expect(showsInStatus({ id: 'c', status: 'done' }, 'done', just)).toBe(true)
    expect(showsInStatus({ id: 'a', status: 'open' }, 'all', just)).toBe(true)
    expect(showsInStatus({ id: 'c', status: 'done' }, 'all', just)).toBe(true)
  })
  it('it stays in its own date section, in its own place — not moved down to Done', () => {
    const rows = [
      { id: 'a', status: 'open', due_date: '2026-11-25', created_at: '2026-11-01T00:00:00Z' },
      { id: 'b', status: 'done', due_date: '2026-11-25', created_at: '2026-11-02T00:00:00Z', done_at: '2026-11-25T01:00:00Z' },
      { id: 'd', status: 'open', due_date: '2026-11-25', created_at: '2026-11-03T00:00:00Z' },
    ]
    const groups = groupInPlace(rows, just, r => groupTodos(r, '2026-11-25'))
    const today = groups.find(g => g.key === 'today')!
    expect(today.rows.map(r => r.id)).toEqual(['a', 'b', 'd'])
    expect(groups.find(g => g.key === 'done')!.rows).toEqual([])
    // and it is still the done to-do it was: the row draws ticked
    expect(today.rows[1]).toBe(rows[1])
  })
  it('with nothing just ticked the groups are exactly the usual ones', () => {
    const rows = [{ id: 'c', status: 'done', due_date: '2026-11-25', done_at: '2026-11-25T01:00:00Z' }]
    expect(groupInPlace(rows, new Set(), r => groupTodos(r, '2026-11-25'))).toEqual(groupTodos(rows, '2026-11-25'))
  })
})

describe('a long description is kept whole (4 Dec 2026: stories and three carousel copies were cut off at 4,000 characters)', () => {
  it('keeps 12,000 characters', async () => {
    const { sanitiseTodoPatch } = await import('../app/lib/todo-core')
    const long = 'copy '.repeat(2400)
    const r = sanitiseTodoPatch({ note: long })
    expect(r.ok && r.patch.note?.length).toBe(long.trim().length)
  })
})
