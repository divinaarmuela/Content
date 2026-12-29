'use client'
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  getDatabase, ref, push, set, get, onValue, onChildAdded, onChildChanged, onChildRemoved, onDisconnect, query,
  orderByKey, startAfter, runTransaction, remove, serverTimestamp, type Unsubscribe,
} from 'firebase/database'
import { firebaseConfig } from '@/lib/firebase-config'
import { fromB64, toB64, liveRoot, readFrom, shouldCompact, SEED_STALE_MS, OLD_UPDATE_MS } from '@/app/lib/docs-collab-core'

/**
 * DOCS, EDITED LIVE (the owner, 29 Dec 2026: "i want realtime … the mini 'Abby is editing' near their mouse").
 *
 * A Yjs provider over OUR Realtime Database, the way the community providers do it over Firestore (y-fire,
 * yjs-firestore-provider). No new service: the browser already talks to this database live (Boards, the page list).
 *
 *   /mdm/live/docs_edit/{page}/epoch          which generation of the live state is current (a restore starts a new one)
 *   /mdm/live/docs_edit/{page}/e/{epoch}/snap the whole document as one Yjs update, and the last update key it holds
 *   /mdm/live/docs_edit/{page}/e/{epoch}/u/*  each change after that, appended (push keys sort by time)
 *   /mdm/live/docs_edit/{page}/e/{epoch}/aw/* who is here and where their cursor is (gone when their tab closes)
 *   /mdm/live/docs_edit/{page}/e/{epoch}/seed who is turning the saved page into the live state, the first time
 *
 * WHY IT CANNOT LOSE OR DOUBLE A CHANGE:
 *  - Yjs merges: every person's change applies on top of everyone else's in any order, and applying one twice is a
 *    no-op. Nothing here is "last write wins".
 *  - Changes are appended, never rewritten. The snapshot is only a shortcut; updates it covers are deleted only once
 *    they are an hour old, so somebody opening the page while a new snapshot is written still finds every change.
 *  - The first time a page goes live, exactly one browser converts its saved content (a transaction on `seed`), so
 *    two people opening an old page at once cannot each insert the content and double it.
 *  - Offline, the database client keeps the writes and sends them when the connection is back.
 */

const REMOTE = Symbol('docs-live-remote')

function db() {
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig())
  return getDatabase(app)
}

export type LiveUser = { name: string; color: string }

export class FirebaseYProvider {
  readonly awareness: Awareness
  private offs: Unsubscribe[] = []
  private outbox: Uint8Array[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private awTimer: ReturnType<typeof setTimeout> | null = null
  /** the newest change key seen, and every key applied (keys can arrive out of order: see readFrom) */
  private lastKey: string | null = null
  private seen = new Set<string>()
  private applied = 0
  private destroyed = false
  private readonly root: string
  private readonly me: string

  /** `synced` resolves once the document holds everything stored so far: only then is the editor shown */
  readonly synced: Promise<void>

  constructor(
    readonly doc: Y.Doc,
    readonly pageId: string,
    readonly epoch: string,
    /** the saved page, for the very first time it goes live; called only by the browser that wins `seed` */
    seed: () => Promise<Y.Doc>,
    user: LiveUser,
  ) {
    this.root = liveRoot(pageId, epoch)
    this.me = String(doc.clientID)
    this.awareness = new Awareness(doc)
    this.awareness.setLocalStateField('user', user)
    this.synced = this.start(seed)
  }

  private async start(seed: () => Promise<Y.Doc>): Promise<void> {
    const d = db()
    // 1. the snapshot; the first time, one browser makes it from the saved page
    let snap = (await get(ref(d, `${this.root}/snap`))).val() as { state: string; upto: string | null } | null
    if (!snap) snap = await this.seedOnce(seed)
    if (this.destroyed) return
    if (snap?.state) Y.applyUpdate(this.doc, fromB64(snap.state), REMOTE)
    this.lastKey = snap?.upto ?? null

    // 2. every change after it (from a minute before, see readFrom), now and as they come
    const u = ref(d, `${this.root}/u`)
    const from = readFrom(this.lastKey)
    const q = from ? query(u, orderByKey(), startAfter(from)) : query(u, orderByKey())
    const first = await get(q)
    if (this.destroyed) return
    first.forEach(c => { this.take(c.key!, c.val()) })
    this.offs.push(onChildAdded(q, c => this.take(c.key!, c.val())))

    // 3. my changes go out; theirs come in
    this.doc.on('update', this.onLocal)
    // 4. who is here: my cursor out (and removed when the tab goes), everyone else's in
    const aw = ref(d, `${this.root}/aw`)
    const mine = ref(d, `${this.root}/aw/${this.me}`)
    void onDisconnect(mine).remove()
    this.awareness.on('update', this.onAwareness)
    this.sendAwareness()
    const fromRemote = (key: string | null, v: unknown) => {
      if (!key || key === this.me || typeof v !== 'object' || !v) return
      const b = (v as { b?: string }).b
      if (b) try { applyAwarenessUpdate(this.awareness, fromB64(b), REMOTE) } catch { /* a malformed entry is ignored */ }
    }
    this.offs.push(onChildAdded(aw, c => fromRemote(c.key, c.val())))
    this.offs.push(onChildChanged(aw, c => fromRemote(c.key, c.val())))
    this.offs.push(onChildRemoved(aw, c => { if (c.key && c.key !== this.me) removeAwarenessStates(this.awareness, [Number(c.key)], REMOTE) }))
  }

  /** The first time this page goes live: exactly one browser turns the saved content into the snapshot. */
  private async seedOnce(seed: () => Promise<Y.Doc>): Promise<{ state: string; upto: string | null } | null> {
    const d = db()
    const claim = await runTransaction(ref(d, `${this.root}/seed`), cur => {
      if (cur && typeof cur === 'object' && Date.now() - Number((cur as { at?: number }).at ?? 0) < SEED_STALE_MS) return undefined // someone else is on it
      return { by: this.me, at: Date.now() }
    })
    if (claim.committed) {
      const seeded = await seed()
      const state = toB64(Y.encodeStateAsUpdate(seeded))
      // only if nobody wrote one meanwhile (a claim that went stale and was retaken)
      const wrote = await runTransaction(ref(d, `${this.root}/snap`), cur => (cur ? undefined : { state, upto: null, at: Date.now() }))
      const v = wrote.snapshot.val() as { state: string; upto: string | null } | null
      return v
    }
    // someone else is converting it: wait for their snapshot
    return new Promise(resolve => {
      const off = onValue(ref(d, `${this.root}/snap`), s => {
        const v = s.val() as { state: string; upto: string | null } | null
        if (v) { off(); resolve(v) }
      })
      this.offs.push(off)
      // they went away half way: try again (the claim will be stale by then)
      setTimeout(() => { if (!this.destroyed) { off(); void this.seedOnce(seed).then(resolve) } }, SEED_STALE_MS + 1000)
    })
  }

  private take(key: string, v: unknown) {
    if (this.seen.has(key)) return
    this.seen.add(key)
    if (!this.lastKey || key > this.lastKey) this.lastKey = key
    const d = (v as { d?: string } | null)?.d
    if (!d) return
    try { Y.applyUpdate(this.doc, fromB64(d), REMOTE) } catch (e) { console.warn('docs live: an update did not apply', e) }
    this.applied++
    if (shouldCompact(this.applied)) { this.applied = 0; void this.compact() }
  }

  private onLocal = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE || this.destroyed) return
    this.outbox.push(update)
    // a burst of typing goes as one write, at most every 80 ms
    if (!this.timer) this.timer = setTimeout(() => this.flush(), 80)
  }

  /** send what is waiting now (leaving the page, hiding the tab) */
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (!this.outbox.length) return
    const merged = Y.mergeUpdates(this.outbox)
    this.outbox = []
    void push(ref(db(), `${this.root}/u`), { d: toB64(merged), by: this.me, at: serverTimestamp() })
  }

  private onAwareness = (_: unknown, origin: unknown) => {
    if (origin === REMOTE || this.destroyed) return
    if (!this.awTimer) this.awTimer = setTimeout(() => { this.awTimer = null; this.sendAwareness() }, 100)
  }

  private sendAwareness() {
    if (this.destroyed) return
    const b = toB64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID]))
    void set(ref(db(), `${this.root}/aw/${this.me}`), { b, at: serverTimestamp() })
  }

  /** a new snapshot, so opening the page stays one read; updates it covers go once they are an hour old */
  private async compact() {
    const d = db()
    const upto = this.lastKey
    if (!upto) return
    const state = toB64(Y.encodeStateAsUpdate(this.doc))
    let before: string | null = null
    const r = await runTransaction(ref(d, `${this.root}/snap`), cur => {
      const c = cur as { upto?: string | null } | null
      if (c?.upto && c.upto >= upto) return undefined // a newer one is there
      before = c?.upto ?? null
      return { state, upto, at: Date.now() }
    })
    if (!r.committed || !before) return
    // the updates the PREVIOUS snapshot already held, older than an hour, are safe to drop
    const old = await get(query(ref(d, `${this.root}/u`), orderByKey()))
    const cut = Date.now() - OLD_UPDATE_MS
    old.forEach(c => {
      const at = Number((c.val() as { at?: number })?.at ?? 0)
      if (c.key! <= before! && at && at < cut) void remove(c.ref)
    })
  }

  destroy() {
    if (this.destroyed) return
    this.flush()
    this.destroyed = true
    this.doc.off('update', this.onLocal)
    this.awareness.off('update', this.onAwareness)
    for (const off of this.offs) off()
    this.offs = []
    void remove(ref(db(), `${this.root}/aw/${this.me}`))
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy')
    this.awareness.destroy()
  }
}
