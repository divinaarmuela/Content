import { breadcrumbs, countLabel, type Crumb, type Inside } from './board-canvas-core'

/**
 * Boards inside a shoot's board — the pure half.
 *
 * A shoot's board is one flat array of cards (`canvas_cards`). A board tile
 * is a card of kind `board`, and the cards inside it are the cards whose
 * `parent` is that tile's id. Nothing else: no second table, no claim, no
 * id to race for — the board exists the moment its tile does, and two people
 * who open the same tile see the same children because they read the same
 * array. Depth is unlimited; every walk here carries a `seen` set so a cycle
 * in the data stops the walk, never the page.
 */

export type BoardCard = {
  id: string
  kind: string
  name?: string
  parent?: string
}

/** The shoot's own board, the one with no tile. */
export const ROOT_BOARD_NAME = 'Shoot brief'

const parentOf = (c: BoardCard) => c.parent ?? null

/** The cards shown when this board is open (`null` = the shoot's own board). */
export function childrenOf<T extends BoardCard>(cards: readonly T[], boardId: string | null): T[] {
  return cards.filter(c => parentOf(c) === boardId)
}

/** What a tile says: one level down, arrows are lines not cards. */
export function insideOf(cards: readonly BoardCard[], boardId: string): Inside {
  let n = 0
  let boards = 0
  for (const c of cards) {
    if (parentOf(c) !== boardId) continue
    if (c.kind === 'board') boards += 1
    else if (c.kind !== 'arrow') n += 1
  }
  return { cards: n, boards }
}

/** "3 cards", "2 boards", "3 cards · 2 boards", "Empty". */
export const insideLabel = (cards: readonly BoardCard[], boardId: string) => countLabel(insideOf(cards, boardId))

/** Every card nested under a board, to any depth — the tile itself excluded. */
export function descendantsOf(cards: readonly BoardCard[], boardId: string): string[] {
  const byParent = new Map<string, BoardCard[]>()
  for (const c of cards) {
    const p = parentOf(c)
    if (!p) continue
    const list = byParent.get(p)
    if (list) list.push(c); else byParent.set(p, [c])
  }
  const out: string[] = []
  const seen = new Set<string>([boardId])
  const stack = [boardId]
  while (stack.length) {
    for (const c of byParent.get(stack.pop()!) ?? []) {
      if (seen.has(c.id)) continue
      seen.add(c.id)
      out.push(c.id)
      if (c.kind === 'board') stack.push(c.id)
    }
  }
  return out
}

/**
 * Every card that goes when this card is deleted — the card itself excluded. A board takes everything nested in it;
 * a COLUMN takes the cards in it (the server drops a card whose column is gone, batch-brief-core `applyCanvasOp`),
 * and anything inside a board tile that sits in it. Listing them is what lets Undo bring them back: on 2 Dec 2026 a
 * column deleted and undone on Basfoods' December brief came back empty and its two cards were lost for good.
 */
export function takenWith(cards: readonly (BoardCard & { col?: string })[], card: BoardCard): string[] {
  if (card.kind === 'board') return descendantsOf(cards, card.id)
  if (card.kind !== 'column') return []
  const out: string[] = []
  for (const c of cards) {
    if (c.col !== card.id || c.id === card.id) continue
    out.push(c.id)
    if (c.kind === 'board') out.push(...descendantsOf(cards, c.id))
  }
  return [...new Set(out)]
}

export type TrailCrumb =Omit<Crumb, 'id'> & { id: string | null }

/** Root first, the open board last. The root is always there, so the strip
 *  has somewhere to go back to; an unknown board id shows as just the root. */
export function boardTrail(cards: readonly BoardCard[], boardId: string | null): TrailCrumb[] {
  const root: TrailCrumb = { id: null, name: ROOT_BOARD_NAME }
  if (!boardId) return [root]
  const tiles = cards
    .filter(c => c.kind === 'board')
    .map(c => ({ id: c.id, name: c.name || 'Board', parent_board_id: c.parent ?? null }))
  return [root, ...breadcrumbs(boardId, tiles)]
}

/** Deleting a tile deletes what is inside it. Say so, in numbers, before
 *  it happens; `null` means nothing is inside and no question is needed. */
export function deleteWarning(cards: readonly BoardCard[], tile: BoardCard): string | null {
  if (tile.kind !== 'board') return null
  const ids = new Set(descendantsOf(cards, tile.id))
  let n = 0
  let boards = 0
  for (const c of cards) {
    if (!ids.has(c.id)) continue
    if (c.kind === 'board') boards += 1
    else if (c.kind !== 'arrow') n += 1
  }
  if (n === 0 && boards === 0) return null
  return `Everything inside “${tile.name || 'Board'}” goes with it: ${countLabel({ cards: n, boards }).toLowerCase()}.`
}

/** Drop every card whose board is gone — a card pointing at a tile that no
 *  longer exists, or at something that is not a tile, has nowhere to be
 *  shown. Cascades to any depth. */
export function pruneOrphans<T extends BoardCard>(cards: readonly T[]): T[] {
  const byId = new Map(cards.map(c => [c.id, c]))
  const alive = new Map<string, boolean>()
  const isAlive = (c: T): boolean => {
    const p = parentOf(c)
    if (!p) return true
    const cached = alive.get(c.id)
    if (cached !== undefined) return cached
    alive.set(c.id, false) // a cycle resolves to "gone"
    const tile = byId.get(p)
    const ok = !!tile && tile.kind === 'board' && isAlive(tile)
    alive.set(c.id, ok)
    return ok
  }
  return cards.filter(isAlive)
}

/** Where to stand after the cards change: the board you were in if it still
 *  exists, otherwise the shoot's own board. */
export function stillThere(cards: readonly BoardCard[], boardId: string | null): string | null {
  if (!boardId) return null
  return cards.some(c => c.id === boardId && c.kind === 'board') ? boardId : null
}

export type Box = { x: number; y: number; w: number; h: number }

/** How far apart two cards sit when one is placed beside the other. */
export const PLACE_GAP = 16

const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y

/**
 * Where a new card goes: the spot the person is looking at (`want`) if it is
 * free, otherwise the nearest free spot around it, searched in rings on the
 * board's 8px grid. This is what let "Board" appear to make only one board:
 * every tile landed on the centre of the screen, on top of the last one,
 * and the pile looked like a single tile. Pure — the caller measures the
 * cards that are on the board and hands their boxes in.
 */
export function freeSpot(want: { x: number; y: number }, size: { w: number; h: number }, taken: readonly Box[], gap = PLACE_GAP): { x: number; y: number } {
  const snap = (n: number) => Math.round(n / 8) * 8
  const fits = (x: number, y: number) => !taken.some(t => overlaps({ x, y, w: size.w, h: size.h }, t, gap))
  const start = { x: snap(want.x), y: snap(want.y) }
  if (fits(start.x, start.y)) return start
  // rings of candidates, nearest first; the step is a card's width or
  // height so the search lands beside a neighbour, not a pixel past it
  const stepX = size.w + gap
  const stepY = size.h + gap
  for (let ring = 1; ring <= 12; ring++) {
    const cands: { x: number; y: number; d: number }[] = []
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
        const x = snap(start.x + i * stepX)
        const y = snap(start.y + j * stepY)
        cands.push({ x, y, d: Math.hypot(i * stepX, j * stepY) })
      }
    }
    // to the right and below before up and left: the way a page reads
    cands.sort((a, b) => a.d - b.d || (a.x + a.y) - (b.x + b.y))
    for (const c of cands) if (fits(c.x, c.y)) return { x: c.x, y: c.y }
  }
  return start
}

/**
 * DROP CARDS INTO A BOARD (Jasmine's request, 4 Nov 2026: "drag-and-drop
 * notes into folders on the board, and select multiple at once").
 *
 * The cards keep their layout relative to each other and land to the right of
 * whatever the board already holds, so nothing inside is covered. Null when
 * the move is impossible: a board dropped into itself or into one of its own
 * boards would make a loop and vanish from every view.
 */
/** a free line has no x/y of its own — its points move instead */
type LinePts = { fx?: number; fy?: number; tx?: number; ty?: number; cx?: number; cy?: number }
function shiftLine<T>(c: T, dx: number, dy: number): T {
  const l = (c as { line?: LinePts }).line
  if (!l) return c
  const sh = (v: number | undefined, d: number) => v === undefined ? undefined : Math.round(v + d)
  return { ...c, line: { ...l, fx: sh(l.fx, dx), fy: sh(l.fy, dy), tx: sh(l.tx, dx), ty: sh(l.ty, dy), cx: sh(l.cx, dx), cy: sh(l.cy, dy) } }
}
/** the top-left of a group, lines counted by their points */
function groupCorner(cs: readonly (BoardCard & { x: number; y: number })[]): { x: number; y: number } {
  const xs: number[] = [], ys: number[] = []
  for (const c of cs) {
    const l = (c as { line?: LinePts }).line
    if (c.kind === 'arrow') {
      if (l?.fx !== undefined) { xs.push(l.fx); ys.push(l.fy ?? 0) }
      if (l?.tx !== undefined) { xs.push(l.tx); ys.push(l.ty ?? 0) }
    } else { xs.push(c.x); ys.push(c.y) }
  }
  return { x: xs.length ? Math.min(...xs) : 0, y: ys.length ? Math.min(...ys) : 0 }
}

/** BACK UP A LEVEL (12 Nov 2026: "there is no way for me to put it back to the other page"): cards dropped on a
 *  breadcrumb go onto that board (`null` = the top), kept together, to the right of what is already there.
 *  Lines drawn on their own move with them; `null` back means nothing could move. */
export function moveToLevel<T extends BoardCard & { x: number; y: number; w: number; h?: number }>(
  cards: readonly T[], ids: readonly string[], target: string | null, gap = 48,
): T[] | null {
  const moving = cards.filter(c => ids.includes(c.id) && c.id !== target && (c.parent ?? null) !== target)
  if (moving.length === 0) return null
  if (target) for (const m of moving) {
    if (m.kind === 'board' && descendantsOf(cards, m.id).includes(target)) return null
  }
  const inside = childrenOf(cards, target).filter(c => !ids.includes(c.id) && c.kind !== 'arrow')
  const { x: gx, y: gy } = groupCorner(moving)
  const ox = inside.length ? Math.max(...inside.map(c => c.x + (c.w || 200))) + gap : 0
  const oy = inside.length ? Math.min(...inside.map(c => c.y)) : 0
  return moving.map(c => {
    const { parent: _old, ...rest } = c
    void _old
    const base = { ...(rest as T), ...(target ? { parent: target } : {}) } as T
    return c.kind === 'arrow' ? shiftLine(base, ox - gx, oy - gy) : { ...base, x: Math.round(ox + (c.x - gx)), y: Math.round(oy + (c.y - gy)) }
  })
}

export function moveIntoBoard<T extends BoardCard & { x: number; y: number; w: number; h?: number }>(
  cards: readonly T[], ids: readonly string[], boardId: string, gap = 48,
): T[] | null {
  const moving = cards.filter(c => ids.includes(c.id) && c.id !== boardId)
  if (moving.length === 0) return null
  for (const m of moving) {
    if (m.kind === 'board' && (m.id === boardId || descendantsOf(cards, m.id).includes(boardId))) return null
  }
  const inside = childrenOf(cards, boardId).filter(c => !ids.includes(c.id) && c.kind !== 'arrow')
  const { x: gx, y: gy } = groupCorner(moving)
  const ox = inside.length ? Math.max(...inside.map(c => c.x + (c.w || 200))) + gap : 0
  const oy = inside.length ? Math.min(...inside.map(c => c.y)) : 0
  return moving.map(c => c.kind === 'arrow'
    ? shiftLine({ ...c, parent: boardId }, ox - gx, oy - gy)
    : ({ ...c, parent: boardId, x: Math.round(ox + (c.x - gx)), y: Math.round(oy + (c.y - gy)) }))
}
