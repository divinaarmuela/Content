import { describe, it, expect } from 'vitest'
import {
  clientAccess, clientPages, visibleComments, checkNewComment, mayResolve, threadsOf, openCount, mergePending, settlePending,
  retryDelay, draftKey, showToast, liveToasts, dropToast, afterTrash, UNDO_MS, type CommentRow, type PageLite, type ShareRow,
} from '@/app/lib/docs-share-core'

const p = (id: string, parent_id: string | null = null, archived_at: string | null = null): PageLite => ({ id, parent_id, archived_at, updated_at: '2026-12-01' })
const pages = [p('a'), p('a1', 'a'), p('a11', 'a1'), p('b'), p('b1', 'b'), p('t', null, '2026-12-20'), p('t1', 't')]
const share = (page_id: string, client_id: string, access = 'view', include_subpages = true): ShareRow => ({ id: page_id, page_id, client_id, access, include_subpages })

describe('share access', () => {
  it('the shared page and its sub-pages, for that client only', () => {
    const s = [share('a', 'C1', 'comment')]
    expect(clientAccess('a', 'C1', pages, s)).toBe('comment')
    expect(clientAccess('a11', 'C1', pages, s)).toBe('comment')
    expect(clientAccess('a', 'C2', pages, s)).toBeNull()
    expect(clientAccess('b', 'C1', pages, s)).toBeNull()
  })
  it('sub-pages off keeps them out', () => {
    const s = [share('a', 'C1', 'view', false)]
    expect(clientAccess('a', 'C1', pages, s)).toBe('view')
    expect(clientAccess('a1', 'C1', pages, s)).toBeNull()
  })
  it('the nearest share decides', () => {
    expect(clientAccess('a11', 'C1', pages, [share('a', 'C1', 'view'), share('a1', 'C1', 'comment')])).toBe('comment')
    expect(clientAccess('a11', 'C1', pages, [share('a', 'C1'), share('a1', 'C2')])).toBeNull()
  })
  it('unshared or in the trash = nothing', () => {
    expect(clientAccess('a', 'C1', pages, [])).toBeNull()
    expect(clientAccess('t1', 'C1', pages, [share('t', 'C1')])).toBeNull()
    expect(clientAccess('zz', 'C1', pages, [share('a', 'C1')])).toBeNull()
    expect(clientAccess('a', '', pages, [share('a', '')])).toBeNull()
  })
  it('lists roots only once', () => {
    const r = clientPages('C1', pages, [share('a', 'C1'), share('a11', 'C1'), share('b1', 'C1')])
    expect(r.roots.map(x => x.id).sort()).toEqual(['a', 'b1'])
    expect(r.all.map(x => x.id).sort()).toEqual(['a', 'a1', 'a11', 'b1'])
  })
})

const c = (id: string, extra: Partial<CommentRow> = {}): CommentRow => ({
  id, page_id: 'a', parent_id: null, block_id: null, quote: null, body: 'hi', author_kind: 'team', author_id: 'u', author_name: 'Sam',
  client_id: null, internal: false, resolved: false, resolved_by_name: null, client_key: null, created_at: `2026-12-0${id.length}`, ...extra,
})

describe('comments', () => {
  const all = [c('r1'), c('r2x', { internal: true }), c('rep', { parent_id: 'r2x' }), c('rep2', { parent_id: 'r1' })]
  it('a client never sees internal notes or their replies', () => {
    expect(visibleComments(all, { kind: 'client', clientId: 'C1', access: 'comment' }).map(x => x.id)).toEqual(['r1', 'rep2'])
    expect(visibleComments(all, { kind: 'team' })).toHaveLength(4)
  })
  it('who may post', () => {
    const view = { kind: 'client' as const, clientId: 'C1', access: 'view' as const }
    const com = { kind: 'client' as const, clientId: 'C1', access: 'comment' as const }
    expect(checkNewComment({ body: 'x' }, view, all)).toMatchObject({ ok: false, status: 403 })
    expect(checkNewComment({ body: 'x' }, { ...com, access: null }, all)).toMatchObject({ ok: false, status: 404 })
    expect(checkNewComment({ body: 'x' }, com, all)).toEqual({ ok: true })
    expect(checkNewComment({ body: ' ' }, com, all)).toMatchObject({ ok: false, status: 400 })
    expect(checkNewComment({ body: 'x', internal: true }, com, all)).toMatchObject({ ok: false })
    expect(checkNewComment({ body: 'x', parent_id: 'r2x' }, com, all)).toMatchObject({ ok: false, status: 404 })
    expect(checkNewComment({ body: 'x', parent_id: 'rep2' }, com, all)).toMatchObject({ ok: false })
    expect(checkNewComment({ body: 'x', parent_id: 'r2x', internal: true }, { kind: 'team' }, all)).toEqual({ ok: true })
  })
  it('only the team resolves', () => {
    expect(mayResolve({ kind: 'team' })).toBe(true)
    expect(mayResolve({ kind: 'client', clientId: 'C', access: 'comment' })).toBe(false)
  })
  it('threads and the open count', () => {
    expect(threadsOf(all).map(x => [x.root.id, x.replies.map(r => r.id)])).toEqual([['r1', ['rep2']], ['r2x', ['rep']]])
    expect(openCount([...all, c('r3', { resolved: true })])).toBe(2)
  })
  it('optimistic comments show at once and settle once the server has them', () => {
    const pend = [{ key: 'k1', input: { body: 'new' }, state: 'sending' as const, tries: 0 }]
    expect(mergePending([c('r1')], pend, { name: 'Me', kind: 'client' }, 'a').map(x => x.body)).toEqual(['hi', 'new'])
    expect(settlePending([c('r1', { client_key: 'k1' })], pend)).toEqual([])
    expect(mergePending([c('r1', { client_key: 'k1' })], pend, { name: 'Me', kind: 'client' }, 'a')).toHaveLength(1)
  })
  it('retry waits grow and stop at 30s; drafts are per page and thread', () => {
    expect([1, 2, 3, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 30000])
    expect(draftKey('a', null)).toBe('docs.draft.a.new')
    expect(draftKey('a', 'r1')).toBe('docs.draft.a.r1')
  })
})

describe('undo toast and where to go after the trash', () => {
  it('one toast, gone after 6s', () => {
    let l = showToast([], 'Moved to Trash', 0, 1)
    l = showToast(l, 'Row deleted', 10, 2)
    expect(l.map(t => t.id)).toEqual([2])
    expect(liveToasts(l, 10 + UNDO_MS - 1)).toHaveLength(1)
    expect(liveToasts(l, 10 + UNDO_MS)).toHaveLength(0)
    expect(dropToast(l, 2)).toEqual([])
  })
  it('goes to the parent, or home', () => {
    expect(afterTrash('a1', 'a1', pages)).toEqual({ go: 'a' })
    expect(afterTrash('a', 'a11', pages)).toEqual({ go: null })
    expect(afterTrash('a1', 'b', pages)).toBeNull()
    expect(afterTrash('a1', null, pages)).toBeNull()
    expect(afterTrash('t1', 't1', pages)).toEqual({ go: null })
  })
})
