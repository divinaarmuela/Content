import { describe, expect, it } from 'vitest'
import type { DocMeta } from '../app/lib/docs-core'
import { HOLD_ALL, hold, mergeLivePages, release, samePages } from '../app/lib/docs-live-core'

const page = (id: string, over: Partial<DocMeta> = {}): DocMeta => ({
  id, parent_id: null, sort_key: 'a', title: id, icon: null, cover: null, cover_y: null, client_id: null,
  full_width: false, small_text: false, created_by: 'u', created_by_name: null, created_at: 't', updated_by: null,
  updated_by_name: null, updated_at: 't', archived_at: null, ...over,
})

describe('docs: the page list follows the database live', () => {
  it('shows a page someone else made, renamed or deleted', () => {
    const local = [page('a'), page('b')]
    const live = [page('a', { title: 'Renamed' }), page('c')]
    const out = mergeLivePages(local, live, new Map())
    expect(out.map(p => [p.id, p.title])).toEqual([['a', 'Renamed'], ['c', 'c']])
  })

  it('never undoes a title being typed or a move in flight', () => {
    const held = new Map<string, Map<string, number>>()
    hold(held, 'a', ['title'])
    hold(held, 'b', ['parent_id', 'sort_key'])
    const local = [page('a', { title: 'Typing…' }), page('b', { parent_id: 'a', sort_key: 'z' })]
    const live = [page('a', { title: 'old', icon: '📄' }), page('b', { title: 'B2' })]
    const out = mergeLivePages(local, live, held)
    expect(out[0].title).toBe('Typing…')
    expect(out[0].icon).toBe('📄') // someone else's change to another field still arrives
    expect(out[1]).toMatchObject({ parent_id: 'a', sort_key: 'z', title: 'B2' })
  })

  it('keeps a page we just made even if an older snapshot arrives without it', () => {
    const held = new Map<string, Map<string, number>>()
    hold(held, 'new', [HOLD_ALL])
    const out = mergeLivePages([page('a'), page('new')], [page('a')], held)
    expect(out.map(p => p.id)).toEqual(['a', 'new'])
  })

  it('holds are counted: the first answer of two moves does not release the second', () => {
    const held = new Map<string, Map<string, number>>()
    hold(held, 'a', ['sort_key']); hold(held, 'a', ['sort_key'])
    release(held, 'a', ['sort_key'])
    expect(held.get('a')?.get('sort_key')).toBe(1)
    release(held, 'a', ['sort_key'])
    expect(held.has('a')).toBe(false)
  })

  it('an unchanged row stays the same object, so nothing redraws for nothing', () => {
    const a = page('a')
    const out = mergeLivePages([a], [page('a')], new Map())
    expect(out[0]).toBe(a)
    expect(samePages([a], out)).toBe(true)
  })
})
