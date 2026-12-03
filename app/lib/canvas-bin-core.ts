import type { CanvasCard } from './batch-brief-core'

/**
 * REMOVED CARDS ARE KEPT FOR 30 DAYS — the pure half (the owner, 3 Dec 2026).
 *
 * On 2 Dec 2026 two cards went from a Basfoods shoot brief and could not be brought back: a board kept only the cards
 * on it, so a card removed from the array was gone from everywhere — no log, no copy, no backup the app could read.
 * Undo lives in one browser tab and dies with it.
 *
 * Now every card that leaves a board — deleted by a person, or taken with its column or its board — is kept beside
 * the board (`canvas_removed`) with who removed it and when, for 30 days, and anyone who can edit the board can bring
 * it back. Worked out on the SERVER from the cards before and after a change, so it holds whichever page, tab or
 * shortcut did the removing, and a card nobody listed (one that went with its column) is kept too.
 */

export const BIN_DAYS = 30
/** the most a board keeps; past it the oldest go first */
export const BIN_MAX = 300

export type BinEntry = { card: CanvasCard; at: string; by: string | null; by_name: string | null }

const DAY_MS = 86_400_000

/** What is stored, made safe to read: entries with a card and a time, nothing else. */
export function readBin(raw: unknown): BinEntry[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw as Record<string, unknown>) : []
  const out: BinEntry[] = []
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    const e = r as Record<string, unknown>
    const card = e.card as CanvasCard | undefined
    if (!card || typeof card !== 'object' || typeof card.id !== 'string' || !card.id || typeof card.kind !== 'string') continue
    if (typeof e.at !== 'string' || Number.isNaN(new Date(e.at).getTime())) continue
    out.push({ card, at: e.at, by: typeof e.by === 'string' && e.by ? e.by : null, by_name: typeof e.by_name === 'string' && e.by_name ? e.by_name : null })
  }
  return out
}

/**
 * The kept cards after one change to the board.
 *  - every card that was on the board before and is not on it now is kept (an arrow is not: it is a line between two
 *    cards and comes back with nothing to join);
 *  - a card that is back on the board (Undo, or Bring back) leaves the kept list;
 *  - anything older than 30 days goes, and past `BIN_MAX` the oldest go first.
 */
export function binAfter(
  bin: unknown, before: readonly CanvasCard[], after: readonly CanvasCard[],
  who: { id: string | null; name: string | null }, now: string,
): BinEntry[] {
  const onBoard = new Set(after.map(c => c.id))
  const cutoff = new Date(now).getTime() - BIN_DAYS * DAY_MS
  const kept = readBin(bin).filter(e => !onBoard.has(e.card.id) && new Date(e.at).getTime() >= cutoff)
  const gone = before.filter(c => !onBoard.has(c.id) && c.kind !== 'arrow')
  const goneIds = new Set(gone.map(c => c.id))
  // removed again after being kept once: the newest copy is the one worth having
  const next = [...kept.filter(e => !goneIds.has(e.card.id)), ...gone.map(card => ({ card, at: now, by: who.id, by_name: who.name }))]
  return next.slice(-BIN_MAX)
}

/**
 * The cards to put back for these ids, ready to go onto the board.
 *  - a COLUMN or a BOARD brings back what was removed with it (the cards in it, to any depth);
 *  - a card whose column is not on the board and is not coming back with it comes back loose, where it last sat;
 *  - a card whose board is gone the same way comes back on the top board.
 * Without those two rules the server would drop the card again the moment it landed (a card needs its column and its
 * board to exist), and Bring back would appear to do nothing.
 */
export function cardsToRestore(bin: unknown, ids: readonly string[], board: readonly CanvasCard[]): CanvasCard[] {
  const entries = readBin(bin)
  const byId = new Map(entries.map(e => [e.card.id, e.card]))
  const picked = new Map<string, CanvasCard>()
  const take = (id: string) => {
    const card = byId.get(id)
    if (!card || picked.has(id)) return
    picked.set(id, card)
    if (card.kind === 'column') for (const c of byId.values()) if (c.col === id) take(c.id)
    if (card.kind === 'board') for (const c of byId.values()) if ((c as { parent?: string }).parent === id) take(c.id)
  }
  for (const id of ids) take(String(id))
  const columns = new Set([...board, ...picked.values()].filter(c => c.kind === 'column').map(c => c.id))
  const boards = new Set([...board, ...picked.values()].filter(c => c.kind === 'board').map(c => c.id))
  return [...picked.values()].map(card => {
    const c = { ...card } as CanvasCard & { parent?: string; ord?: number }
    if (c.col && !columns.has(c.col)) { delete c.col; delete c.ord }
    if (c.parent && !boards.has(c.parent)) delete c.parent
    return c
  })
}

/** What one kept card says in the list: its words, or what kind of thing it is. */
export function binLabel(card: CanvasCard): string {
  const kind = card.kind as string
  const words = String(card.text ?? card.name ?? '').replace(/<[^>]+>/g, ' ').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim()
  if (words) return words.length > 140 ? `${words.slice(0, 140)}…` : words
  if (kind === 'image') return 'A picture'
  if (kind === 'column') return 'A column'
  if (kind === 'board') return 'A board'
  if (kind === 'mockup') return 'A post preview'
  if (kind === 'file') return (card as { file?: { name?: string } }).file?.name ?? 'A file'
  if (kind === 'link' || kind === 'video') return String(card.url ?? 'A link')
  if (kind === 'todo') return 'A to-do list'
  if (kind === 'table') return 'A table'
  return 'A card'
}

const KIND_WORDS: Record<string, string> = {
  note: 'Note', label: 'Heading', heading: 'Heading', image: 'Picture', column: 'Column', board: 'Board', mockup: 'Post preview',
  file: 'File', link: 'Link', video: 'Video', todo: 'To-do list', table: 'Table', boardlink: 'Board link',
}
export const binKindWords = (card: CanvasCard) => KIND_WORDS[card.kind as string] ?? 'Card'

/** "today", "yesterday", "5 days ago" — and how long it is still kept. */
export function binWhenWords(at: string, now: string): { ago: string; left: string } {
  const days = Math.max(0, Math.floor((new Date(now).getTime() - new Date(at).getTime()) / DAY_MS))
  const left = Math.max(0, BIN_DAYS - days)
  return {
    ago: days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`,
    left: left <= 1 ? 'goes for good tomorrow' : `kept ${left} more days`,
  }
}
