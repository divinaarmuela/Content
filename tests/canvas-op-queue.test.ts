import { describe, it, expect, vi } from 'vitest'
import { createOpQueue, mergeOps, reuseUnchanged } from '../app/lib/canvas-op-queue'
import { canvasCardList, canvasCardPaths, canvasCardsForStorage, sanitiseCanvasCards, applyCanvasOp, type CanvasCard } from '../app/lib/batch-brief-core'
import { cardCount } from '../app/lib/team-board-core'

type C = { id: string; x?: number }
const note = (id: string, z: number, x = 0): CanvasCard => sanitiseCanvasCards([{ id, kind: 'note', x, y: 0, w: 200, z, text: id }])[0]

describe('boards save card by card (29 Dec 2026, "laggy when uploading images")', () => {
  it('merges changes: the later word on a card wins, remove and upsert cancel each other', () => {
    expect(mergeOps<C>({ upsert: [{ id: 'a', x: 1 }] }, { upsert: [{ id: 'a', x: 2 }, { id: 'b' }] }))
      .toEqual({ upsert: [{ id: 'a', x: 2 }, { id: 'b' }] })
    expect(mergeOps<C>({ upsert: [{ id: 'a' }] }, { remove: ['a'] })).toEqual({ remove: ['a'] })
    expect(mergeOps<C>({ remove: ['a'] }, { upsert: [{ id: 'a' }] })).toEqual({ upsert: [{ id: 'a' }] })
  })

  it('sends one save at a time and gathers what arrives meanwhile', async () => {
    vi.useFakeTimers()
    const sent: unknown[] = []
    let release: (ok: boolean) => void = () => {}
    const q = createOpQueue<C>(op => { sent.push(op); return new Promise(r => { release = r }) }, 100)
    const p1 = q.push({ upsert: [{ id: 'a' }] })
    const p2 = q.push({ upsert: [{ id: 'b' }] })
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toEqual([{ upsert: [{ id: 'a' }, { id: 'b' }] }])
    const p3 = q.push({ upsert: [{ id: 'c' }] })
    const p4 = q.push({ remove: ['a'] })
    await vi.advanceTimersByTimeAsync(500)
    expect(sent).toHaveLength(1) // the first is still on its way
    release(true)
    expect(await p1).toBe(true); expect(await p2).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(sent[1]).toEqual({ upsert: [{ id: 'c' }], remove: ['a'] })
    release(false)
    expect(await p3).toBe(false); expect(await p4).toBe(false)
    expect(q.busy()).toBe(false)
    vi.useRealTimers()
  })

  it('keeps every unchanged card as the same object, and the same list when nothing changed', () => {
    const prev = [note('a', 1), note('b', 2)]
    expect(reuseUnchanged(prev, prev.map(c => ({ ...c })))).toBe(prev)
    const next = reuseUnchanged(prev, [{ ...prev[0] }, { ...prev[1], x: 50 }])
    expect(next[0]).toBe(prev[0])
    expect(next[1]).not.toBe(prev[1])
  })

  it('reads cards kept as an array or keyed by id, in painting order', () => {
    const keyed = { b: note('b', 2), a: note('a', 1), c: note('c', 1) }
    expect(sanitiseCanvasCards(keyed).map(c => c.id)).toEqual(['a', 'c', 'b'])
    expect(canvasCardList([note('x', 0)])).toHaveLength(1)
    expect(cardCount(keyed)).toBe(3)
  })

  it('stores a board keyed by id and paints it exactly as the array did, ties included', () => {
    const arr = [note('late', 5), note('t2', 1), note('t1', 1)]
    const stored = canvasCardsForStorage(arr)
    expect(sanitiseCanvasCards(stored).map(c => c.id)).toEqual(['t2', 't1', 'late'])
  })

  it('writes only the cards that changed', () => {
    const before = [note('a', 1), note('b', 2), note('c', 3)]
    const after = applyCanvasOp(canvasCardsForStorage(before), { upsert: [{ ...before[1], x: 99 }, note('d', 4)], remove: ['c'] })
    const paths = canvasCardPaths(sanitiseCanvasCards(canvasCardsForStorage(before)), after)
    expect(Object.keys(paths).sort()).toEqual(['canvas_cards/b', 'canvas_cards/c', 'canvas_cards/d'])
    expect(paths['canvas_cards/c']).toBeNull()
  })
})
