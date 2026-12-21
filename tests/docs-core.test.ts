import { describe, expect, it } from 'vitest'
import {
  placePopover, keyBetween, isValidKey, keyForIndex, buildTree, descendantIds, canMoveUnder, breadcrumbs, trashList, restoreParent,
  planMove, blocksToPlainText, linkedPageIds, searchPages, cleanMetaPatch, uploadProblem, mayUseDocs, coverStyle,
  flattenVisible, lastChildKey, editedAgo, type DocMeta,
} from '../app/lib/docs-core'

const page = (id: string, parent: string | null, key: string, extra: Partial<DocMeta> = {}): DocMeta => ({
  id, parent_id: parent, sort_key: key, title: id, icon: null, cover: null, cover_y: null, client_id: null,
  full_width: false, small_text: false, created_by: 'u', created_by_name: null, created_at: '2026-12-01T00:00:00Z',
  updated_by: null, updated_by_name: null, updated_at: '2026-12-01T00:00:00Z', archived_at: null, ...extra,
})

describe('keyBetween — fractional order keys', () => {
  it('makes keys that sort between their neighbours', () => {
    const a = keyBetween(null, null)
    const b = keyBetween(a, null)
    const c = keyBetween(null, a)
    const d = keyBetween(a, b)
    expect(c < a && a < d && d < b).toBe(true)
    for (const k of [a, b, c, d]) expect(isValidKey(k)).toBe(true)
  })
  it('never runs out of room inserting again and again at the same spot', () => {
    let lo = keyBetween(null, null)
    const hi = keyBetween(lo, null)
    for (let i = 0; i < 200; i++) {
      const m = keyBetween(lo, hi)
      expect(lo < m && m < hi).toBe(true)
      lo = m
    }
    let top = keyBetween(null, null)
    for (let i = 0; i < 200; i++) { const m = keyBetween(null, top); expect(m < top).toBe(true); top = m }
  })
  it('handles adjacent digits', () => {
    const m = keyBetween('a', 'b')
    expect('a' < m && m < 'b').toBe(true)
    const n = keyBetween('az', 'b')
    expect('az' < n && n < 'b').toBe(true)
  })
  it('refuses out-of-order or invalid bounds', () => {
    expect(() => keyBetween('b', 'a')).toThrow()
    expect(() => keyBetween('a0', null)).toThrow()
  })
  it('keyForIndex puts a page at the start, middle and end', () => {
    const sibs = [{ sort_key: 'V' }, { sort_key: 'k' }]
    expect(keyForIndex(sibs, 0) < 'V').toBe(true)
    const mid = keyForIndex(sibs, 1)
    expect('V' < mid && mid < 'k').toBe(true)
    expect(keyForIndex(sibs, 2) > 'k').toBe(true)
    expect(isValidKey(keyForIndex([], 0))).toBe(true)
  })
})

describe('the tree', () => {
  const pages = [
    page('a', null, 'V'), page('b', null, 'k'), page('a1', 'a', 'V'), page('a0', 'a', 'G'),
    page('x', 'gone', 'V'), page('t', 'a', 'z', { archived_at: '2026-12-02T00:00:00Z' }), page('t1', 't', 'V'),
  ]
  it('nests children in key order, lifts orphans to the top, and leaves the trash out', () => {
    const tree = buildTree(pages)
    expect(tree.map(n => n.id)).toEqual(['a', 'x', 'b'])
    expect(tree[0].children.map(n => n.id)).toEqual(['a0', 'a1'])
  })
  it('breaks a parent loop instead of hanging', () => {
    const loop = [page('p', 'q', 'V'), page('q', 'p', 'k')]
    const tree = buildTree(loop)
    // both are shown at the top level: nothing is lost
    expect(tree.map(n => n.id).sort()).toEqual(['p', 'q'])
  })
  it('descendants, moves and breadcrumbs', () => {
    expect(descendantIds('a', pages).sort()).toEqual(['a0', 'a1', 't', 't1'])
    expect(canMoveUnder('a', 'a1', pages)).toBe(false)
    expect(canMoveUnder('a', 'a', pages)).toBe(false)
    expect(canMoveUnder('a1', 'b', pages)).toBe(true)
    expect(canMoveUnder('a1', null, pages)).toBe(true)
    expect(canMoveUnder('a1', 'nope', pages)).toBe(false)
    expect(breadcrumbs('t1', pages).map(p => p.id)).toEqual(['a', 't'])
  })
  it('the trash lists what was put there directly, and a restore goes home or to the top', () => {
    const more = [...pages, page('r', 't', 'k', { archived_at: '2026-12-03T00:00:00Z' })]
    expect(trashList(more).map(p => p.id)).toEqual(['t'])
    expect(restoreParent(pages.find(p => p.id === 't')!, pages)).toBe('a')
    expect(restoreParent(page('r', 't', 'k'), pages)).toBe(null)
  })
  it('planMove: before, after, inside, and never into itself', () => {
    const m = planMove('b', 'a0', 'before', pages)!
    expect(m.parent_id).toBe('a')
    expect(m.sort_key < 'G').toBe(true)
    const after = planMove('b', 'a0', 'after', pages)!
    expect('G' < after.sort_key && after.sort_key < 'V').toBe(true)
    const inside = planMove('b', 'a1', 'inside', pages)!
    expect(inside.parent_id).toBe('a1')
    expect(planMove('a', 'a1', 'inside', pages)).toBeNull()
    expect(planMove('a', 'a', 'after', pages)).toBeNull()
  })
  it('flattenVisible goes only into open pages; lastChildKey skips the trash', () => {
    const tree = buildTree(pages)
    expect(flattenVisible(tree, new Set()).length).toBe(3)
    expect(flattenVisible(tree, new Set(['a'])).map(r => r.depth)).toEqual([0, 1, 1, 0, 0])
    expect(lastChildKey('a', pages)).toBe('V')
  })
})

describe('plain text and links', () => {
  const blocks = [
    { type: 'heading', content: [{ type: 'text', text: 'Shoot plan', styles: {} }], children: [] },
    { type: 'paragraph', content: [
      { type: 'text', text: 'Ask ', styles: {} },
      { type: 'mention', props: { id: 'u1', name: 'Joy' } },
      { type: 'text', text: ' about ', styles: {} },
      { type: 'pageLink', props: { pageId: 'p9', title: 'Brand rules' } },
      { type: 'link', href: 'https://x', content: [{ type: 'text', text: 'site', styles: {} }] },
    ], children: [{ type: 'paragraph', content: [{ type: 'text', text: 'nested', styles: {} }], children: [] }] },
    { type: 'image', props: { url: 'https://x/a.png', caption: 'Hero shot' }, children: [] },
    { type: 'table', content: { type: 'tableContent', rows: [{ cells: [[{ type: 'text', text: 'A1', styles: {} }], { type: 'tableCell', content: [{ type: 'text', text: 'B1', styles: {} }] }] }] }, children: [] },
  ]
  it('collects every word, one block a line', () => {
    expect(blocksToPlainText(blocks)).toBe('Shoot plan\nAsk @Joy about Brand rulessite\nnested\nHero shot\nA1 B1')
  })
  it('caps the size and copes with junk', () => {
    expect(blocksToPlainText(blocks, 5).length).toBeLessThanOrEqual(5)
    expect(blocksToPlainText(null)).toBe('')
    expect(blocksToPlainText([{}, 3, null])).toBe('')
  })
  it('finds linked pages', () => {
    expect(linkedPageIds(blocks)).toEqual(['p9'])
  })
})

describe('searchPages', () => {
  const pages = [
    { id: '1', title: 'Shoot checklist', icon: null, updated_at: '2026-12-01T00:00:00Z' },
    { id: '2', title: 'Brand rules', icon: '📘', updated_at: '2026-12-02T00:00:00Z' },
    { id: '3', title: 'Café notes', icon: null, updated_at: '2026-12-03T00:00:00Z' },
  ]
  const texts = new Map([['2', 'Always bring the shoot lights and spare batteries'], ['3', 'menu']])
  it('title beats text, every word must match, accents ignored', () => {
    expect(searchPages('shoot', pages, texts).map(h => h.id)).toEqual(['1', '2'])
    expect(searchPages('shoot lights', pages, texts).map(h => h.id)).toEqual(['2'])
    expect(searchPages('cafe', pages, texts).map(h => h.id)).toEqual(['3'])
    expect(searchPages('  ', pages, texts)).toEqual([])
    expect(searchPages('lights', pages, texts)[0].snippet).toContain('lights')
  })
})

describe('cleaning input', () => {
  it('keeps only known fields in shapes we accept', () => {
    const r = cleanMetaPatch({ title: 'Hi\nthere', icon: '🎬', full_width: 1, evil: 'x', cover: 'gradient:ocean', cover_y: 140 })
    expect(r).toEqual({ patch: { title: 'Hi there', icon: '🎬', full_width: true, cover: 'gradient:ocean', cover_y: 100 } })
    expect(cleanMetaPatch({ cover: 'javascript:alert(1)' })).toHaveProperty('error')
    expect(cleanMetaPatch({ cover: 'https://cdn.x/a.png' })).toEqual({ patch: { cover: 'https://cdn.x/a.png' } })
    expect(cleanMetaPatch({ icon: 'a very long icon' })).toHaveProperty('error')
    expect(cleanMetaPatch({ sort_key: 'a0' })).toHaveProperty('error')
    expect(cleanMetaPatch({ icon: null, client_id: '' })).toEqual({ patch: { icon: null, client_id: null } })
  })
  it('uploads: no web pages or programs, nothing huge', () => {
    expect(uploadProblem('a.png', 'image/png', 10)).toBeNull()
    expect(uploadProblem('a.svg', 'image/svg+xml', 10)).not.toBeNull()
    expect(uploadProblem('a.pdf', 'text/html', 10)).not.toBeNull()
    expect(uploadProblem('a.mov', 'video/quicktime', 500 * 1024 * 1024)).not.toBeNull()
    expect(uploadProblem('a.txt', 'text/plain', 0)).not.toBeNull()
  })
  it('covers and roles', () => {
    expect(coverStyle('color:sky')).toEqual({ background: '#D6E6F5' })
    expect(coverStyle('nope')).toBeNull()
    expect(mayUseDocs('editor')).toBe(true)
    expect(mayUseDocs('client')).toBe(false)
    expect(mayUseDocs(null)).toBe(false)
  })
  it('edited words', () => {
    const now = Date.parse('2026-12-21T10:00:00Z')
    expect(editedAgo('2026-12-21T09:59:50Z', now)).toBe('just now')
    expect(editedAgo('2026-12-21T09:55:00Z', now)).toBe('5 minutes ago')
    expect(editedAgo('2026-12-21T07:00:00Z', now)).toBe('3 hours ago')
  })
})

describe('placePopover — menus stay inside the window', () => {
  const view = { w: 1400, h: 900 }
  it('goes under the trigger, lined up left or right', () => {
    expect(placePopover({ left: 100, right: 120, top: 50, bottom: 70 }, { w: 200, h: 100 }, view)).toEqual({ left: 100, top: 74 })
    expect(placePopover({ left: 100, right: 320, top: 50, bottom: 70 }, { w: 200, h: 100 }, view, 'right')).toEqual({ left: 120, top: 74 })
  })
  it('slides in from the edges and flips above near the bottom', () => {
    expect(placePopover({ left: 1350, right: 1370, top: 50, bottom: 70 }, { w: 200, h: 100 }, view).left).toBe(1192)
    expect(placePopover({ left: 0, right: 20, top: 50, bottom: 70 }, { w: 200, h: 100 }, view, 'right').left).toBe(8)
    expect(placePopover({ left: 10, right: 30, top: 850, bottom: 870 }, { w: 200, h: 300 }, view).top).toBe(546)
    // too tall for either side: pinned inside
    expect(placePopover({ left: 10, right: 30, top: 100, bottom: 120 }, { w: 200, h: 850 }, view).top).toBe(42)
  })
})
