/**
 * ONE SAVE AT A TIME, CHANGES GATHERED (29 Dec 2026, "the board is laggy when we upload pictures").
 *
 * A board sent one request per change, all at once: ten pictures were ten requests racing for the same
 * board, and the losers came back "Board not found". This is the outbox collaborative editors (Figma,
 * tldraw, Excalidraw) keep: changes made within a moment of each other are merged into one op, and only one
 * op is on its way to the server at any time; what arrives meanwhile waits and goes next, merged.
 *
 * Pure apart from the timer, so it is tested without a server (tests/canvas-op-queue.test.ts).
 */

export type QueueOp<C extends { id: string }> = { upsert?: C[]; remove?: string[] }

/** b applied after a: the later word on a card wins, an upsert brings a card back, a remove takes it away. */
export function mergeOps<C extends { id: string }>(a: QueueOp<C> | null, b: QueueOp<C>): QueueOp<C> {
  const up = new Map<string, C>()
  const gone = new Set<string>()
  for (const op of a ? [a, b] : [b]) {
    for (const c of op.upsert ?? []) { up.set(c.id, c); gone.delete(c.id) }
    for (const id of op.remove ?? []) { gone.add(id); up.delete(id) }
  }
  return {
    ...(up.size ? { upsert: [...up.values()] } : {}),
    ...(gone.size ? { remove: [...gone] } : {}),
  }
}

export type OpQueue<C extends { id: string }> = {
  /** resolves true once the change is saved (with whatever was merged into it), false if that save failed */
  push(op: QueueOp<C>): Promise<boolean>
  /** send what is waiting now, without the short gather delay (the page is being left) */
  flushNow(): void
  /** something is waiting or on its way */
  busy(): boolean
}

export function createOpQueue<C extends { id: string }>(
  send: (op: QueueOp<C>) => Promise<boolean>,
  gatherMs = 120,
): OpQueue<C> {
  let pending: QueueOp<C> | null = null
  let waiters: ((ok: boolean) => void)[] = []
  let inFlight = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const flush = async () => {
    timer = null
    if (inFlight || !pending) return
    const op = pending
    const done = waiters
    pending = null
    waiters = []
    inFlight = true
    let ok = false
    try { ok = await send(op) } catch { ok = false }
    inFlight = false
    for (const w of done) w(ok)
    if (pending) timer = setTimeout(flush, 0)
  }

  return {
    push(op) {
      if (!(op.upsert?.length || op.remove?.length)) return Promise.resolve(true)
      pending = mergeOps(pending, op)
      const p = new Promise<boolean>(resolve => { waiters.push(resolve) })
      if (!inFlight && !timer) timer = setTimeout(flush, gatherMs)
      return p
    },
    flushNow() {
      if (timer) { clearTimeout(timer); timer = null }
      void flush()
    },
    busy: () => inFlight || pending !== null,
  }
}

/**
 * A NEW COPY OF THE BOARD FROM THE SERVER, KEEPING WHAT DID NOT CHANGE (29 Dec 2026). Every card that is
 * the same as before keeps its very object, so the memoised card views skip it: a picture saved on a
 * 1,500-card board redraws that one card, not the board. Same cards in the same order give `prev` back.
 */
export function reuseUnchanged<C extends { id: string }>(prev: readonly C[], next: readonly C[]): C[] {
  const was = new Map(prev.map(c => [c.id, c]))
  let same = prev.length === next.length
  const out = next.map((c, i) => {
    const old = was.get(c.id)
    if (old && (old === c || JSON.stringify(old) === JSON.stringify(c))) {
      if (prev[i] !== old) same = false
      return old
    }
    same = false
    return c
  })
  return same ? (prev as C[]) : out
}
