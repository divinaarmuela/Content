import 'server-only'
import {
  OFFICE_ALIVE, OFFICE_BLOCK, OFFICE_REQ, OFFICE_STOPPED, REEL_PLAYS_KEPT_S, USER_ID_KEPT_S,
  officeCap, officeDayKey, officeRequest, officeRes, officeState, parseStored, pendingKey, profileFrom, reelPlaysFrom, reelPlaysKey, userIdKey,
  type OfficeAnswer, type OfficeOp, type OfficeState,
} from './office-reader-core'

/**
 * THE OFFICE INSTAGRAM READER, the half that asks (office-reader-core.ts has what it is and the rules).
 *
 * It talks to the same Redis the `auto` project's reader listens on, over Upstash's REST API with plain fetch (this
 * app has no Redis client and needs none for five commands). The address and token are the auto project's own
 * `KV_REST_API_URL` / `KV_REST_API_TOKEN`, set here as `IG_OFFICE_KV_URL` / `IG_OFFICE_KV_TOKEN`.
 *
 * NOTHING HERE MAY BREAK A REPORT: not set up, the office computer off, the daily ceiling reached, a slow answer,
 * all read as "no numbers from the office", and the report keeps what it had.
 */
const kvUrl = () => (process.env.IG_OFFICE_KV_URL ?? process.env.KV_REST_API_URL ?? '').trim().replace(/\/$/, '')
const kvToken = () => (process.env.IG_OFFICE_KV_TOKEN ?? process.env.KV_REST_API_TOKEN ?? '').trim()
export const officeConfigured = () => !!kvUrl() && !!kvToken()

/** one Redis command over REST; null when it could not be run */
async function kv<T = unknown>(...command: (string | number)[]): Promise<T | null> {
  try {
    const res = await fetch(kvUrl(), {
      method: 'POST', headers: { Authorization: `Bearer ${kvToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(command), cache: 'no-store', signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const j = await res.json().catch(() => null) as { result?: T } | null
    return j?.result ?? null
  } catch { return null }
}

export type OfficeStatus = { state: OfficeState; words: string; usedToday: number; cap: number }

export async function officeStatus(now = new Date()): Promise<OfficeStatus> {
  const cap = officeCap(now, process.env.IG_OFFICE_DAILY_CAP)
  if (!officeConfigured()) return { ...officeState({ configured: false, alive: null, stopped: null, block: null, usedToday: 0, cap }), usedToday: 0, cap }
  const [alive, stopped, block, used] = await Promise.all([kv(`GET`, OFFICE_ALIVE), kv('GET', OFFICE_STOPPED), kv('GET', OFFICE_BLOCK), kv('GET', officeDayKey(now))])
  const usedToday = Number(used) || 0
  return { ...officeState({ configured: true, alive, stopped, block, usedToday, cap }), usedToday, cap }
}

/** count one read against the day, exactly as unlk.ai's guard does (INCR, and two days' life on a new key) */
async function countRead(now: Date): Promise<void> {
  const key = officeDayKey(now)
  const n = await kv<number>('INCR', key)
  if (n === 1) await kv('EXPIRE', key, 2 * 86400)
}

/** wait for the answer the reader leaves under a request's key */
async function waitFor(id: string, untilMs: number): Promise<OfficeAnswer | null> {
  while (Date.now() < untilMs) {
    await new Promise(r => setTimeout(r, 900))
    const a = parseStored<OfficeAnswer>(await kv('GET', officeRes(id)))
    if (a && typeof a === 'object' && 'ok' in a) { await kv('DEL', officeRes(id)); return a }
  }
  return null
}

/** leave one request for the reader (counted), and wait for its answer until `untilMs`. The id comes back either way. */
async function ask(op: OfficeOp, args: unknown[], untilMs: number): Promise<{ id: string; answer: OfficeAnswer | null }> {
  const now = new Date()
  const req = officeRequest(op, args, now.getTime())
  await countRead(now)
  await kv('RPUSH', OFFICE_REQ, JSON.stringify(req))
  return { id: req.id, answer: await waitFor(req.id, untilMs) }
}

export type ReelPlays = { ok: true; plays: Record<string, number>; from: 'kept' | 'read'; readAt: string } | { ok: false; why: string; state: OfficeState | 'no_answer' | 'refused' }

/**
 * EVERY REEL'S EXACT PLAYS FOR ONE ACCOUNT, in at most two reads (its id, then its Reels tab), usually one, and none
 * when the answer of the last six hours is still held. A read that outlasts `budgetMs` is not lost: its request is
 * remembered, and the next call picks the answer up instead of asking again.
 */
export async function officeReelPlays(usernameRaw: string, budgetMs = 75_000): Promise<ReelPlays> {
  const username = usernameRaw.trim().replace(/^@/, '').toLowerCase()
  if (!username || /\s/.test(username)) return { ok: false, why: 'no Instagram handle', state: 'refused' }
  if (!officeConfigured()) return { ok: false, why: 'The office reader is not connected to this app yet', state: 'not_set_up' }
  const until = Date.now() + budgetMs

  const kept = parseStored<{ plays: Record<string, number>; at: string }>(await kv('GET', reelPlaysKey(username)))
  if (kept?.plays && Object.keys(kept.plays).length) return { ok: true, plays: kept.plays, from: 'kept', readAt: kept.at }

  const keep = async (value: unknown): Promise<ReelPlays> => {
    const plays = reelPlaysFrom(value)
    const at = new Date().toISOString()
    if (Object.keys(plays).length) await kv('SET', reelPlaysKey(username), JSON.stringify({ plays, at }), 'EX', REEL_PLAYS_KEPT_S)
    await kv('DEL', pendingKey(username))
    return { ok: true, plays, from: 'read', readAt: at }
  }

  // a read from a moment ago that had not answered in time: its answer first
  const pending = parseStored<string>(await kv('GET', pendingKey(username)))
  if (typeof pending === 'string' && pending) {
    const late = await waitFor(pending, Math.min(until, Date.now() + 20_000))
    if (late?.ok) return keep(late.value)
    if (late && !late.ok) { await kv('DEL', pendingKey(username)); return { ok: false, why: late.message, state: 'refused' } }
    return { ok: false, why: 'The office reader is still reading this account; read the figures again in a minute', state: 'no_answer' }
  }

  const status = await officeStatus()
  if (status.state !== 'ready') return { ok: false, why: status.words, state: status.state }

  // the account's id: kept for a month; the reader forgets which account an id is after a week, so a refusal
  // that says so is answered by asking for the profile again
  let userId = parseStored<string | number>(await kv('GET', userIdKey(username)))
  const readProfile = async (): Promise<string | null> => {
    const { answer } = await ask('profile', [username], until)
    const p = answer?.ok ? profileFrom(answer.value) : null
    if (p) await kv('SET', userIdKey(username), p.id, 'EX', USER_ID_KEPT_S)
    return p?.id ?? null
  }
  if (!userId) { userId = await readProfile(); if (!userId) return { ok: false, why: 'The office reader could not open the account', state: 'no_answer' } }

  for (let attempt = 0; attempt < 2; attempt++) {
    const { id, answer } = await ask('clips', [String(userId), null], until)
    if (answer?.ok) return keep(answer.value)
    if (!answer) {
      // the reader may still be scrolling the tab: remember the request so the next call collects it (it lives 5 min)
      await kv('SET', pendingKey(username), id, 'EX', 280)
      return { ok: false, why: 'The office reader is still reading this account; read the figures again in a minute', state: 'no_answer' }
    }
    if (attempt === 0 && /does not know which account/i.test(answer.message)) { userId = await readProfile(); if (userId) continue }
    return { ok: false, why: answer.message, state: 'refused' }
  }
  return { ok: false, why: 'The office reader could not read the account’s reels', state: 'refused' }
}
