import { describe, expect, it } from 'vitest'
import { takenWith } from '../app/lib/shoot-board-core'
import { applyCanvasOp } from '../app/lib/batch-brief-core'

/**
 * A COLUMN DELETED AND UNDONE COMES BACK WITH ITS CARDS (2 Dec 2026). On Basfoods' December brief a column was
 * deleted and Undo brought back the column alone — the server had dropped the cards in it, and Undo had only
 * remembered the column, so two cards were lost for good. Delete now lists a column's cards, so Undo returns them.
 */
const board = [
  { id: 'col2', kind: 'column', name: 'VID 2', x: 360, y: 224, w: 300, z: 1 },
  { id: 'a', kind: 'note', col: 'col2', ord: 0, text: 'card one', x: 0, y: 0, w: 208, z: 2 },
  { id: 'b', kind: 'note', col: 'col2', ord: 1, text: 'card two', x: 0, y: 0, w: 208, z: 3 },
  { id: 'tile', kind: 'board', name: 'Refs', col: 'col2', ord: 2, x: 0, y: 0, w: 208, z: 4 },
  { id: 'inTile', kind: 'note', parent: 'tile', text: 'inside the tile', x: 0, y: 0, w: 208, z: 5 },
  { id: 'other', kind: 'note', text: 'elsewhere', x: 900, y: 0, w: 208, z: 6 },
]

describe('takenWith', () => {
  it('a column takes the cards in it, and what is inside a board tile in it', () => {
    expect(takenWith(board, board[0]).sort()).toEqual(['a', 'b', 'inTile', 'tile'])
  })
  it('a board takes what is nested in it', () => {
    expect(takenWith(board, board[3])).toEqual(['inTile'])
  })
  it('a plain card takes nothing else', () => {
    expect(takenWith(board, board[5])).toEqual([])
  })
})

describe('delete a column, then Undo, through the server merge', () => {
  it('brings back the column and every card that was in it', () => {
    const gone = new Set(['col2', ...takenWith(board, board[0])])
    const afterDelete = applyCanvasOp(board, { remove: [...gone] })
    expect(afterDelete.map(c => c.id)).toEqual(['other'])
    const restore = board.filter(c => gone.has(c.id))
    const afterUndo = applyCanvasOp(afterDelete, { upsert: restore })
    expect(afterUndo.map(c => c.id).sort()).toEqual(['a', 'b', 'col2', 'inTile', 'other', 'tile'])
  })
})
