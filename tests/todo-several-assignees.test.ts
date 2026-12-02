import { describe, expect, it } from 'vitest'
import {
  activityWords, assigneesOf, isAssignee, isOnTodo, mayEditTodo, sanitiseTodoPatch, todoAudience, todoChanges, visibleTodos,
} from '../app/lib/todo-core'
import { overdueByOwner, overdueToRemind } from '../app/lib/todo-overdue-core'

/** SEVERAL ASSIGNEES on a to-do (the owner, 2 Dec 2026: "the todos page assigned allow more than one"). */
describe('several assignees on a to-do', () => {
  const two = { id: 't', owner_id: 'sam', assignee_ids: ['sam', 'kim'], created_by: 'boss', followers: [] }
  const old = { id: 'o', owner_id: 'sam', created_by: 'boss' }

  it('reads the list, or the one owner on a to-do made before', () => {
    expect(assigneesOf(two)).toEqual(['sam', 'kim'])
    expect(assigneesOf(old)).toEqual(['sam'])
    expect(assigneesOf({ owner_id: null })).toEqual([])
    expect(isAssignee(two, 'kim')).toBe(true)
    expect(isAssignee(two, 'boss')).toBe(false)
  })

  it('every assignee sees it, may change it, and is on it', () => {
    const kim = { id: 'kim', role: 'editor' }
    expect(visibleTodos(kim, [two, old]).map(r => r.id)).toEqual(['t'])
    expect(mayEditTodo(kim, two)).toBe(true)
    expect(isOnTodo('kim', two)).toBe(true)
  })

  it('everyone assigned hears about a change, never the person who made it', () => {
    expect(todoAudience(two, 'sam')).toEqual(['kim', 'boss'])
  })

  it('a list sets owner_id to its first; owner_id alone means that one person', () => {
    const list = sanitiseTodoPatch({ assignee_ids: ['kim', 'sam', 'kim', ''] })
    expect(list.ok && list.patch).toEqual({ assignee_ids: ['kim', 'sam'], owner_id: 'kim' })
    const one = sanitiseTodoPatch({ owner_id: 'ed' })
    expect(one.ok && one.patch).toEqual({ owner_id: 'ed', assignee_ids: ['ed'] })
    const none = sanitiseTodoPatch({ assignee_ids: [] })
    expect(none.ok && none.patch).toEqual({ assignee_ids: [], owner_id: null })
  })

  it('the activity says who was added and who was taken off', () => {
    const changes = todoChanges(two, { assignee_ids: ['kim', 'ed'], owner_id: 'kim' })
    expect(changes).toEqual([{ field: 'assignee_ids', from: 'sam', to: 'ed' }])
    const nameOf = (id: string | null) => ({ sam: 'Sam', ed: 'Ed' } as Record<string, string>)[id ?? ''] ?? '?'
    expect(activityWords({ action: 'todo_changed:assignee_ids', old_value: 'sam', new_value: 'ed' }, nameOf, () => '')).toBe('assigned this task to Ed and unassigned Sam')
  })

  it('an overdue to-do is on every assignee\'s reminder', () => {
    const late = { ...two, title: 'Late', status: 'open', done_at: null, due_date: '2026-12-01' }
    const by = overdueByOwner(overdueToRemind([late], '2026-12-02'))
    expect([...by.keys()].sort()).toEqual(['kim', 'sam'])
  })
})

/** WHO MAY DELETE (the owner, 2 Dec 2026: assignees and account managers too) */
describe('deleting a to-do', async () => {
  const { mayDeleteTodo } = await import('../app/lib/todo-core')
  const t = { id: 't', owner_id: 'sam', assignee_ids: ['sam', 'kim'], created_by: 'boss', client_id: 'c1', followers: [] }
  it('the maker, every assignee and a super admin', () => {
    expect(mayDeleteTodo({ id: 'boss', role: 'editor' }, t)).toBe(true)
    expect(mayDeleteTodo({ id: 'kim', role: 'editor' }, t)).toBe(true)
    expect(mayDeleteTodo({ id: 'x', role: 'super_admin' }, t)).toBe(true)
  })
  it('an account manager on one they can see — theirs, or on a client they are on', () => {
    expect(mayDeleteTodo({ id: 'am', role: 'account_manager', clientIds: ['c1'] }, t)).toBe(true)
    expect(mayDeleteTodo({ id: 'am', role: 'account_manager', clientIds: ['c2'] }, t)).toBe(false)
    expect(mayDeleteTodo({ id: 'am', role: 'account_manager' }, { ...t, followers: ['am'] })).toBe(true)
    expect(mayDeleteTodo({ id: 'am', role: 'account_manager', clientIds: ['c1'], hiddenProjects: ['c1'] }, t)).toBe(false)
  })
  it('nobody else, and never a client', () => {
    expect(mayDeleteTodo({ id: 'ed', role: 'editor', clientIds: ['c1'] }, t)).toBe(false)
    expect(mayDeleteTodo({ id: 'kim', role: 'client' }, t)).toBe(false)
  })
})
