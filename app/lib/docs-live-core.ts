import type { DocMeta } from './docs-core'

/**
 * DOCS, LIVE (the owner, 29 Dec 2026: "when another user adds something do i have to refresh … i want realtime").
 *
 * The sidebar's page list follows the database as it changes: a page someone else makes, renames, moves, trashes or
 * deletes shows up here without a refresh. What arrives must never undo what THIS person is doing, so a field with a
 * change of ours still on its way to the server (`held`) keeps our value until the server has it:
 *   - a title being typed (its save queue is not empty),
 *   - a move, a rename from the menu, an icon, trash or restore, while the request is in flight,
 *   - a page we have just made (HOLD_ALL): kept even if a snapshot taken a moment before it existed arrives late.
 *
 * Pure: no I/O, tested in tests/docs-live-core.test.ts.
 */

export const HOLD_ALL = '*'
/** page id → field → how many changes of ours to that field are still in flight */
export type Held = ReadonlyMap<string, ReadonlyMap<string, number>>

export function mergeLivePages(local: readonly DocMeta[], live: readonly DocMeta[], held: Held): DocMeta[] {
  const mine = new Map(local.map(p => [p.id, p]))
  const seen = new Set<string>()
  const out: DocMeta[] = []
  for (const row of live) {
    seen.add(row.id)
    const had = mine.get(row.id)
    const keep = held.get(row.id)
    let next: DocMeta = row
    if (had && keep?.size) {
      if (keep.has(HOLD_ALL)) next = had
      else {
        next = { ...row }
        for (const k of keep.keys()) (next as Record<string, unknown>)[k] = (had as Record<string, unknown>)[k]
      }
    }
    // the same contents stay the same object, so a row that did not change does not draw again
    out.push(had && sameRow(had, next) ? had : next)
  }
  // a page not in the database any more is gone (deleted for ever by someone) — unless it is one of ours in flight
  for (const p of local) if (!seen.has(p.id) && held.get(p.id)?.has(HOLD_ALL)) out.push(p)
  return out
}

function sameRow(a: DocMeta, b: DocMeta): boolean {
  if (a === b) return true
  const ka = Object.keys(a).filter(k => (a as Record<string, unknown>)[k] != null)
  const kb = Object.keys(b).filter(k => (b as Record<string, unknown>)[k] != null)
  if (ka.length !== kb.length) return false
  return ka.every(k => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k])
}

/** Is the merged list the same as before (same objects in the same order)? Then nothing needs to draw. */
export function samePages(a: readonly DocMeta[], b: readonly DocMeta[]): boolean {
  return a.length === b.length && a.every((p, i) => p === b[i])
}

/** Hold-list bookkeeping. Counted, so two moves in a row each hold until THEIR request is answered. */
export function hold(held: Map<string, Map<string, number>>, id: string, fields: Iterable<string>): void {
  const m = held.get(id) ?? new Map<string, number>()
  for (const f of fields) m.set(f, (m.get(f) ?? 0) + 1)
  held.set(id, m)
}
export function release(held: Map<string, Map<string, number>>, id: string, fields: Iterable<string>): void {
  const m = held.get(id)
  if (!m) return
  for (const f of fields) { const n = (m.get(f) ?? 0) - 1; if (n > 0) m.set(f, n); else m.delete(f) }
  if (!m.size) held.delete(id)
}
