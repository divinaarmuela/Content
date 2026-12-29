/**
 * DOCS, EDITED LIVE — the pure half (app/dashboard/docs/ui/live/firebaseYProvider.ts is the browser half).
 * No I/O: tested in tests/docs-collab-core.test.ts.
 */

/** where a page's live state lives, for one generation (`epoch`: a restore from history starts a new one) */
export function liveRoot(pageId: string, epoch: string): string {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(pageId) || !/^[A-Za-z0-9_-]{1,40}$/.test(epoch)) throw new Error('Bad live path')
  return `/mdm/live/docs_edit/${pageId}/e/${epoch}`
}
export const livePage = (pageId: string) => `/mdm/live/docs_edit/${pageId}`
/** the switch: under /mdm/meta, which the database rules already let the app write (no rule changes) */
export const LIVE_SWITCH_PATH = '/mdm/meta/docs_live'

/** a browser that claimed the first conversion and went quiet for this long is taken over */
export const SEED_STALE_MS = 15_000
/** changes a snapshot already holds are deleted only once they are this old (someone may be loading right now) */
export const OLD_UPDATE_MS = 60 * 60 * 1000
/** a new snapshot every this many changes applied, so opening a page stays quick */
export const COMPACT_EVERY = 300
export const shouldCompact = (applied: number) => applied >= COMPACT_EVERY

/**
 * LOOK BACK ON LOAD. Change keys are made in each browser from its own clock, so two people's changes can be stored
 * slightly out of order. Opening a page therefore reads from a minute BEFORE the snapshot's last key: applying a
 * change twice does nothing in Yjs, missing one would lose it.
 */
export const LOOK_BACK_MS = 60_000
const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz'

/** the time a Realtime Database push key was made (its first 8 characters), or null if it is not one */
export function pushKeyTime(key: string): number | null {
  if (key.length < 8) return null
  let t = 0
  for (let i = 0; i < 8; i++) {
    const n = PUSH_CHARS.indexOf(key[i])
    if (n < 0) return null
    t = t * 64 + n
  }
  return t
}

/** the 8-character prefix every push key made at `ms` or later sorts after */
export function pushKeyPrefix(ms: number): string {
  let t = Math.max(0, Math.floor(ms))
  let s = ''
  for (let i = 0; i < 8; i++) { s = PUSH_CHARS[t % 64] + s; t = Math.floor(t / 64) }
  return s
}

/** where to start reading changes after a snapshot whose last key is `upto` */
export function readFrom(upto: string | null): string | null {
  if (!upto) return null
  const t = pushKeyTime(upto)
  return t === null ? null : pushKeyPrefix(t - LOOK_BACK_MS)
}

/** Uint8Array ↔ base64, for storing Yjs updates as text */
export function toB64(u: Uint8Array): string {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromB64(b: string): Uint8Array {
  const s = atob(b)
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u
}

/**
 * THE SWITCH (LIVE_SWITCH_PATH, /mdm/meta/docs_live): true = every page is edited live; { pages: { <id>: true } } = only those
 * (for trying it on a test page first); anything else = off, and Docs saves as it always has.
 */
export type LiveSwitch = boolean | { pages?: Record<string, boolean> } | null | undefined
export function liveOn(sw: LiveSwitch, pageId: string): boolean {
  if (sw === true) return true
  if (sw && typeof sw === 'object') return sw.pages?.[pageId] === true
  return false
}

/**
 * A SAVE OF THE WHOLE PAGE that did not come from a live editor (a tab opened before the change, still on the old
 * code). While the page is live it would overwrite what others typed since, so it is refused and the person is asked
 * to refresh. While the page is NOT live it is accepted, and any old live state is dropped so the next time the page
 * goes live it starts from what was saved.
 */
export function plainSaveVerdict(opts: { live: boolean; switchOn: boolean; liveStateExists: boolean }): 'save' | 'refuse' | 'save-and-reset' {
  if (opts.live) return 'save'
  if (opts.switchOn && opts.liveStateExists) return 'refuse'
  return opts.liveStateExists ? 'save-and-reset' : 'save'
}

/** a cursor colour per person, steady between visits */
const COLOURS = ['#e11d48', '#2563eb', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f']
export function personColour(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return COLOURS[h % COLOURS.length]
}

/** a new generation name: time first, so they sort */
export function newEpoch(now = Date.now()): string {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
