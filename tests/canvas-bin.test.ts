import { describe, expect, it } from 'vitest'
import { applyCanvasOp, type CanvasCard } from '../app/lib/batch-brief-core'
import { BIN_DAYS, BIN_MAX, binAfter, binLabel, binWhenWords, cardsToRestore, readBin } from '../app/lib/canvas-bin-core'

/**
 * REMOVED CARDS ARE KEPT FOR 30 DAYS (the owner, 3 Dec 2026). Two cards went from a Basfoods shoot brief on 2 Dec and
 * nothing anywhere held a copy. These replay a removal and a bring-back through the same merge the server runs.
 */
const NOW = '2026-12-03T02:00:00.000Z'
const renee = { id: 'u1', name: 'Renée' }
const col = (id: string, name: string): CanvasCard => ({ id, kind: 'column', name, x: 0, y: 0, w: 300, z: 1 } as CanvasCard)
const note = (id: string, text: string, inCol?: string, ord = 0): CanvasCard =>
  ({ id, kind: 'note', text, x: 10, y: 20, w: 240, z: 2, ...(inCol ? { col: inCol, ord } : {}) } as CanvasCard)

const board = [col('c2', 'VID 2'), note('n1', '**Christmas Gift Basket Ideas (Baran)**', 'c2', 0), note('n2', 'EDITORS NOTES', 'c2', 1), note('n3', 'loose note')]

describe('what leaves a board is kept', () => {
  it('keeps a card a person deleted, with who and when', () => {
    const after = applyCanvasOp(board, { remove: ['n3'] })
    const bin = binAfter(undefined, board, after, renee, NOW)
    expect(bin.map(e => e.card.id)).toEqual(['n3'])
    expect(bin[0]).toMatchObject({ at: NOW, by: 'u1', by_name: 'Renée' })
    expect(bin[0].card.text).toBe('loose note')
  })

  it('keeps the cards that went with their column, though nobody listed them', () => {
    const after = applyCanvasOp(board, { remove: ['c2'] })
    expect(after.map(c => c.id)).toEqual(['n3'])
    const bin = binAfter(undefined, board, after, renee, NOW)
    expect(bin.map(e => e.card.id).sort()).toEqual(['c2', 'n1', 'n2'])
  })

  it('keeps what was inside a deleted board tile, to any depth', () => {
    const cards = [
      { id: 'b1', kind: 'board', name: 'GRAPHICS', x: 0, y: 0, w: 260, z: 1 },
      { id: 'b2', kind: 'board', name: 'inner', parent: 'b1', x: 0, y: 0, w: 260, z: 1 },
      { id: 'deep', kind: 'note', text: 'deep', parent: 'b2', x: 0, y: 0, w: 240, z: 1 },
    ] as CanvasCard[]
    const after = applyCanvasOp(cards, { remove: ['b1'] })
    expect(binAfter(undefined, cards, after, renee, NOW).map(e => e.card.id).sort()).toEqual(['b1', 'b2', 'deep'])
  })

  it('does not keep a moved or edited card, and does not keep arrows', () => {
    const withArrow = [...board, { id: 'a1', kind: 'arrow', from: 'n3', to: 'n1', x: 0, y: 0, w: 0, z: 0 } as CanvasCard]
    const moved = applyCanvasOp(withArrow, { upsert: [{ ...note('n3', 'loose note, edited'), x: 500 }] })
    expect(binAfter(undefined, withArrow, moved, renee, NOW)).toEqual([])
    const after = applyCanvasOp(withArrow, { remove: ['n3'] })
    expect(binAfter(undefined, withArrow, after, renee, NOW).map(e => e.card.id)).toEqual(['n3'])
  })

  it('a card that is back on the board (Undo) leaves the kept list', () => {
    const after = applyCanvasOp(board, { remove: ['n3'] })
    const bin = binAfter(undefined, board, after, renee, NOW)
    const undone = applyCanvasOp(after, { upsert: [note('n3', 'loose note')] })
    expect(binAfter(bin, after, undone, renee, NOW)).toEqual([])
  })

  it('lets go after 30 days, and keeps no more than the cap', () => {
    const old = [{ card: note('old', 'old'), at: '2026-11-01T00:00:00.000Z', by: null, by_name: null }, { card: note('new', 'new'), at: '2026-11-20T00:00:00.000Z', by: null, by_name: null }]
    expect(binAfter(old, board, board, renee, NOW).map(e => e.card.id)).toEqual(['new'])
    const many = Array.from({ length: BIN_MAX + 20 }, (_, i) => ({ card: note(`k${i}`, 'x'), at: NOW, by: null, by_name: null }))
    const kept = binAfter(many, board, board, renee, NOW)
    expect(kept).toHaveLength(BIN_MAX)
    expect(kept[0].card.id).toBe('k20')
    expect(BIN_DAYS).toBe(30)
  })

  it('reads a stored list safely — junk is skipped, a keyed object is read as a list', () => {
    expect(readBin(null)).toEqual([])
    expect(readBin([{ nope: 1 }, { card: { id: 'x', kind: 'note' }, at: 'not a date' }])).toEqual([])
    expect(readBin({ 0: { card: note('n9', 'hi'), at: NOW, by: 'u1', by_name: 'Renée' } }).map(e => e.card.id)).toEqual(['n9'])
  })
})

describe('bringing a card back', () => {
  it('a column comes back with the cards that went with it, in their places', () => {
    const after = applyCanvasOp(board, { remove: ['c2'] })
    const bin = binAfter(undefined, board, after, renee, NOW)
    const back = cardsToRestore(bin, ['c2'], after)
    expect(back.map(c => c.id).sort()).toEqual(['c2', 'n1', 'n2'])
    const restored = applyCanvasOp(after, { upsert: back })
    expect(restored.map(c => c.id).sort()).toEqual(['c2', 'n1', 'n2', 'n3'])
    expect(restored.find(c => c.id === 'n2')).toMatchObject({ col: 'c2', ord: 1 })
    expect(binAfter(bin, after, restored, renee, NOW)).toEqual([])
  })

  it('one card whose column is still gone comes back loose — the server would drop it otherwise', () => {
    const after = applyCanvasOp(board, { remove: ['c2'] })
    const bin = binAfter(undefined, board, after, renee, NOW)
    const back = cardsToRestore(bin, ['n1'], after)
    expect(back).toHaveLength(1)
    expect(back[0].col).toBeUndefined()
    const restored = applyCanvasOp(after, { upsert: back })
    expect(restored.map(c => c.id).sort()).toEqual(['n1', 'n3'])
    // the column and the other card are still kept
    expect(binAfter(bin, after, restored, renee, NOW).map(e => e.card.id).sort()).toEqual(['c2', 'n2'])
  })

  it('one card whose column is on the board goes back into it', () => {
    const after = applyCanvasOp(board, { remove: ['n2'] })
    const bin = binAfter(undefined, board, after, renee, NOW)
    expect(cardsToRestore(bin, ['n2'], after)[0]).toMatchObject({ col: 'c2', ord: 1 })
  })

  it('a card whose board tile is gone comes back on the top board', () => {
    const cards = [{ id: 'b1', kind: 'board', name: 'GRAPHICS', x: 0, y: 0, w: 260, z: 1 }, { id: 'in', kind: 'note', text: 'inside', parent: 'b1', x: 0, y: 0, w: 240, z: 1 }] as CanvasCard[]
    const after = applyCanvasOp(cards, { remove: ['b1'] })
    const bin = binAfter(undefined, cards, after, renee, NOW)
    const back = cardsToRestore(bin, ['in'], after)
    expect(back[0].parent).toBeUndefined()
    expect(applyCanvasOp(after, { upsert: back }).map(c => c.id)).toEqual(['in'])
    // the board itself brings what was inside back inside it
    const both = cardsToRestore(bin, ['b1'], after)
    expect(both.find(c => c.id === 'in')?.parent).toBe('b1')
  })

  it('an id that is not kept brings nothing back', () => {
    expect(cardsToRestore([], ['zzz'], board)).toEqual([])
  })
})

describe('the words in the list', () => {
  it('shows the card’s words without the markdown, cut short', () => {
    expect(binLabel(note('n', '**Christmas Gift Basket Ideas (Baran)**\n\n**Purpose**'))).toBe('Christmas Gift Basket Ideas (Baran) Purpose')
    expect(binLabel(note('n', 'x'.repeat(300)))).toHaveLength(141)
    expect(binLabel({ id: 'i', kind: 'image', x: 0, y: 0, w: 1, z: 1 } as CanvasCard)).toBe('A picture')
  })
  it('says when, and how long is left', () => {
    expect(binWhenWords(NOW, NOW)).toEqual({ ago: 'today', left: 'kept 30 more days' })
    expect(binWhenWords('2026-11-28T02:00:00.000Z', NOW)).toEqual({ ago: '5 days ago', left: 'kept 25 more days' })
    expect(binWhenWords('2026-11-04T02:00:00.000Z', NOW).left).toBe('goes for good tomorrow')
  })
})
