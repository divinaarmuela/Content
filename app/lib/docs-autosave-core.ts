/**
 * DOCS AUTOSAVE — the queue that makes typing feel instant and never loses an edit.
 *
 *  - Every change is held locally at once (the editor IS the local state) and the queue is told `change(value)`.
 *  - A save goes out `delay` ms after the last change, or at once on `flush()` (blur, leaving the page, closing the tab).
 *  - Only ONE save is in flight per page. Changes made meanwhile wait and go as a single save of the newest value.
 *  - Each save carries a sequence number from this tab (`session`, `seq`). The server refuses a save whose seq is not
 *    newer than the last one it stored from the same tab (`acceptSave`), so an old save that arrives late can never
 *    overwrite a newer one. Between tabs it is last write wins (stage 1).
 *
 * Pure: timers and the sender are injected, so tests drive it with fake time (tests/docs-autosave-core.test.ts).
 */

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

export type Timers = {
  set: (fn: () => void, ms: number) => unknown
  clear: (h: unknown) => void
}

export type SaveQueueOptions<V> = {
  delay: number
  send: (value: V, seq: number) => Promise<void>
  onStatus?: (s: SaveStatus, error?: string) => void
  timers?: Timers
  /** wait before trying a failed save again */
  retryMs?: number
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: h => clearTimeout(h as ReturnType<typeof setTimeout>),
}

export class SaveQueue<V> {
  private pending: { value: V } | null = null
  private inFlight: Promise<void> | null = null
  private timer: unknown = null
  private seq = 0
  private status: SaveStatus = 'idle'
  private readonly timers: Timers

  constructor(private readonly opts: SaveQueueOptions<V>) {
    this.timers = opts.timers ?? realTimers
  }

  get state(): SaveStatus { return this.status }
  /** true while something is not yet stored */
  get dirty(): boolean { return this.pending !== null || this.inFlight !== null }

  private setStatus(s: SaveStatus, err?: string) {
    this.status = s
    this.opts.onStatus?.(s, err)
  }

  change(value: V): void {
    this.pending = { value }
    if (this.status !== 'saving') this.setStatus('pending')
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = this.timers.set(() => { this.timer = null; void this.run() }, this.opts.delay)
  }

  /** Send now whatever is waiting, and resolve once everything known so far is stored (or failed). */
  async flush(): Promise<void> {
    if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null }
    // wait for the save in flight, then send what queued behind it
    while (this.inFlight || this.pending) {
      if (this.inFlight) { await this.inFlight; continue }
      await this.run()
      if (this.status === 'error') return
    }
  }

  private run(): Promise<void> {
    if (this.inFlight) return this.inFlight // the finishing save picks up `pending`
    if (!this.pending) return Promise.resolve()
    const { value } = this.pending
    this.pending = null
    const seq = ++this.seq
    this.setStatus('saving')
    this.inFlight = this.opts.send(value, seq).then(
      () => {
        this.inFlight = null
        if (this.pending) { void this.run(); return }
        this.setStatus('saved')
      },
      (e: unknown) => {
        this.inFlight = null
        // put the value back unless something newer arrived; try again later
        if (!this.pending) this.pending = { value }
        this.setStatus('error', e instanceof Error ? e.message : 'Could not save')
        if (this.timer === null) this.timer = this.timers.set(() => { this.timer = null; void this.run() }, this.opts.retryMs ?? 3000)
      },
    )
    return this.inFlight
  }

  dispose(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = null
  }
}

/**
 * The server's half: may this save replace what is stored? Refuse an older or repeated save from the same tab.
 * A save from a different tab (or a row with no counters yet) is accepted.
 */
export function acceptSave(
  stored: { last_session?: string | null; last_seq?: number | null } | null,
  incoming: { session: string; seq: number },
): boolean {
  if (!stored || !stored.last_session || stored.last_session !== incoming.session) return true
  return incoming.seq > (stored.last_seq ?? 0)
}

/** A tab's id for acceptSave: random, unguessable by another tab. */
export function newSessionId(): string {
  const a = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  return a.replace(/[^a-zA-Z0-9-]/g, '')
}

/**
 * One SaveQueue per key (a page's TITLE uses this: key = page id). Same promises as SaveQueue, per key: one save in
 * flight at a time, typing meanwhile goes as a single newer save after it, so an older title can never land after a
 * newer one and overwrite it. `flushAll()` is for leaving the page, hiding the tab or closing it.
 */
export class KeyedSaveQueues<V> {
  private readonly qs = new Map<string, SaveQueue<V>>()
  constructor(private readonly make: (key: string) => SaveQueueOptions<V>) {}

  change(key: string, value: V): void {
    let q = this.qs.get(key)
    if (!q) { q = new SaveQueue<V>(this.make(key)); this.qs.set(key, q) }
    q.change(value)
  }

  flush(key: string): Promise<void> { return this.qs.get(key)?.flush() ?? Promise.resolve() }

  async flushAll(): Promise<void> { await Promise.all([...this.qs.values()].map(q => q.flush())) }

  get dirty(): boolean { return [...this.qs.values()].some(q => q.dirty) }

  /** is this key's newest value not yet stored? */
  isDirty(key: string): boolean { return this.qs.get(key)?.dirty ?? false }

  dispose(): void { for (const q of this.qs.values()) q.dispose() }
}
