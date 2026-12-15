import 'server-only'
import { table } from '@/lib/db'
import type { TiktokConnection, TiktokEvent } from '@/lib/db-types'
import { credentialsKeyConfigured, decryptSecret, encryptSecret } from './secret-box'
import {
  POST_FIELDS, PROFILE_FIELDS, TIKTOK_API, commentCall, parsePublishStatus, parseShareId, parseTikTokComments, parseTikTokPosts,
  parseTikTokProfile, parseTikTokSettings, parseTikTokTokens, parseTikTokWebhook, readTikTokEnv, tiktokErrorMessage, tiktokOk,
  tiktokPublishBody, tiktokReadiness, tokenState, validateTikTokPublish,
  type CommentAction, type PublishStatus, type TikTokComment, type TikTokPost, type TikTokProfile, type TikTokPublishRequest,
  type TikTokReady, type TikTokSettings,
} from './tiktok-core'

/**
 * TIKTOK, DIRECT — the server half (15 Dec 2026). See tiktok-core.ts for the endpoints and where they were read.
 * One connection per client (`tiktok_connections`, id = client id). The access + refresh tokens are stored
 * encrypted and never returned, logged or put in a URL. Nothing here runs until TikTok has approved the developer
 * app and its details are in the environment — `tiktokReady()` says so in plain words until then.
 */

export class TikTokError extends Error {
  constructor(message: string, public status?: number) { super(message); this.name = 'TikTokError' }
}

export function tiktokReady(): TikTokReady {
  return tiktokReadiness(readTikTokEnv(), credentialsKeyConfigured())
}

const connections = () => table<TiktokConnection>('tiktok_connections')
const events = () => table<TiktokEvent>('tiktok_events')

type Ready = TikTokReady & { ok: true }
type Stored = { access: string; refresh: string }

/* ── one request to TikTok ────────────────────────────────────────────── */

async function call(path: string, init: { method: 'GET' | 'POST'; token?: string; query?: Record<string, string | number | boolean | undefined>; body?: Record<string, unknown> }): Promise<unknown> {
  const url = new URL(`${TIKTOK_API}${path}`)
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
  let res: Response
  try {
    res = await fetch(url, {
      method: init.method,
      headers: { ...(init.token ? { 'Access-Token': init.token } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    })
  } catch {
    throw new TikTokError('TikTok could not be reached. Try again in a minute.', 502)
  }
  const json = await res.json().catch(() => null)
  if (!res.ok || !tiktokOk(json)) throw new TikTokError(tiktokErrorMessage(json, res.status), res.ok ? 502 : res.status)
  return json
}

/* ── connect, renew, disconnect ───────────────────────────────────────── */

export type PublicTikTokConnection = Omit<TiktokConnection, 'tokens_encrypted'>
export function publicConnection(r: TiktokConnection): PublicTikTokConnection {
  const { tokens_encrypted: _never, ...rest } = r
  void _never
  return rest
}

/** Code → tokens (stored encrypted, one per client) → the account's name and picture for the card. */
export async function connectTikTok(ready: Ready, input: { code: string; clientId: string; userId: string; now: number }): Promise<{ username: string | null }> {
  const answer = await call('/tt_user/oauth2/token/', {
    method: 'POST',
    body: { client_id: ready.env.appId, client_secret: ready.env.appSecret, grant_type: 'authorization_code', auth_code: input.code, redirect_uri: ready.env.redirectUri },
  })
  const parsed = parseTikTokTokens(answer, input.now)
  if (!parsed.ok) throw new TikTokError(parsed.error)
  const t = parsed.tokens
  // the name and picture are for the card only; a connection that cannot read them is still a connection
  const profile = await call('/business/get/', { method: 'GET', token: t.accessToken, query: { business_id: t.openId, fields: JSON.stringify(['username', 'display_name', 'profile_image']) } })
    .then(parseTikTokProfile).catch(() => null)
  const stored: Stored = { access: t.accessToken, refresh: t.refreshToken }
  await connections().claim(input.clientId, () => ({
    id: input.clientId, client_id: input.clientId, open_id: t.openId,
    username: profile?.username ?? null, display_name: profile?.displayName ?? null, avatar_url: profile?.avatarUrl ?? null,
    tokens_encrypted: encryptSecret(JSON.stringify(stored)),
    access_expires_at: t.accessExpiresAt, refresh_expires_at: t.refreshExpiresAt, scope: t.scope,
    connected_by: input.userId, connected_at: new Date(input.now).toISOString(), last_error: null,
  }))
  return { username: profile?.username ?? null }
}

/**
 * The client's access token, renewed first when it is inside its last hour (it lasts one day). A renewal writes the
 * new pair back with claim(), so two requests renewing at once leave one stored pair, not a mix of two.
 */
async function authFor(clientId: string, now: number): Promise<{ token: string; openId: string }> {
  const ready = tiktokReady()
  if (!ready.ok) throw new TikTokError(ready.reason, 503)
  const conn = await connections().get(clientId, { fresh: true })
  if (!conn) throw new TikTokError('This client’s TikTok is not connected yet. Press Connect first.', 409)
  const state = tokenState(conn, now)
  if (state === 'reconnect') throw new TikTokError('TikTok’s login for this account has run out. Press Connect again.', 409)
  const held = JSON.parse(decryptSecret(conn.tokens_encrypted)) as Stored
  if (state === 'fresh') return { token: held.access, openId: conn.open_id }
  let answer: unknown
  try {
    answer = await call('/tt_user/oauth2/refresh_token/', {
      method: 'POST',
      body: { client_id: ready.env.appId, client_secret: ready.env.appSecret, grant_type: 'refresh_token', refresh_token: held.refresh },
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'The login could not be renewed.'
    await connections().claim(clientId, cur => (cur ? { ...cur, last_error: message.slice(0, 300) } : null)).catch(() => undefined)
    throw new TikTokError(`${message} Press Connect again if this keeps happening.`, 409)
  }
  const parsed = parseTikTokTokens(answer, now, conn.open_id)
  if (!parsed.ok) throw new TikTokError(parsed.error, 409)
  const t = parsed.tokens
  await connections().claim(clientId, cur => (cur ? {
    ...cur, tokens_encrypted: encryptSecret(JSON.stringify({ access: t.accessToken, refresh: t.refreshToken } satisfies Stored)),
    access_expires_at: t.accessExpiresAt, refresh_expires_at: t.refreshExpiresAt ?? cur.refresh_expires_at, scope: t.scope ?? cur.scope, last_error: null,
  } : null))
  return { token: t.accessToken, openId: conn.open_id }
}

export async function statusFor(clientId: string): Promise<{ connection: PublicTikTokConnection | null }> {
  const conn = await connections().get(clientId, { fresh: true })
  return { connection: conn ? publicConnection(conn) : null }
}

/**
 * Disconnect: TikTok is told to revoke the token, and our copy is deleted whether or not TikTok answered — a
 * connection we cannot revoke must still stop existing here.
 */
export async function disconnectTikTok(clientId: string): Promise<{ removed: boolean; revoked: boolean }> {
  const conn = await connections().get(clientId, { fresh: true })
  if (!conn) return { removed: false, revoked: false }
  let revoked = false
  const ready = tiktokReady()
  if (ready.ok) {
    try {
      const held = JSON.parse(decryptSecret(conn.tokens_encrypted)) as Stored
      await call('/tt_user/oauth2/revoke/', { method: 'POST', body: { client_id: ready.env.appId, client_secret: ready.env.appSecret, access_token: held.access } })
      revoked = true
    } catch { revoked = false }
  }
  await connections().remove(clientId)
  return { removed: true, revoked }
}

/* ── publish ──────────────────────────────────────────────────────────── */

export async function tiktokSettings(clientId: string, now: number): Promise<TikTokSettings> {
  const a = await authFor(clientId, now)
  return parseTikTokSettings(await call('/business/video/settings/', { method: 'GET', token: a.token, query: { business_id: a.openId } }))
}

/** One post. The account's own settings are read first, so a choice the account does not allow is refused here, in words. */
export async function tiktokPublish(clientId: string, request: TikTokPublishRequest, now: number): Promise<{ publishId: string }> {
  const a = await authFor(clientId, now)
  const settings = parseTikTokSettings(await call('/business/video/settings/', { method: 'GET', token: a.token, query: { business_id: a.openId } }))
  const problem = validateTikTokPublish(request, settings)
  if (problem) throw new TikTokError(problem, 400)
  const { path, body } = tiktokPublishBody(a.openId, request)
  const publishId = parseShareId(await call(path, { method: 'POST', token: a.token, body }))
  if (!publishId) throw new TikTokError('TikTok took the post but gave no reference to follow it by. Check the account in the TikTok app before sending it again.', 502)
  return { publishId }
}

export async function tiktokPublishStatus(clientId: string, publishId: string, now: number): Promise<PublishStatus> {
  const a = await authFor(clientId, now)
  return parsePublishStatus(await call('/business/publish/status/', { method: 'GET', token: a.token, query: { business_id: a.openId, publish_id: publishId } }))
}

/* ── insights ─────────────────────────────────────────────────────────── */

export async function tiktokInsights(clientId: string, now: number): Promise<{ profile: TikTokProfile; posts: TikTokPost[] }> {
  const a = await authFor(clientId, now)
  const [profile, posts] = await Promise.all([
    call('/business/get/', { method: 'GET', token: a.token, query: { business_id: a.openId, fields: JSON.stringify(PROFILE_FIELDS) } }).then(parseTikTokProfile),
    call('/business/video/list/', { method: 'GET', token: a.token, query: { business_id: a.openId, fields: JSON.stringify(POST_FIELDS), max_count: 20 } }).then(parseTikTokPosts),
  ])
  return { profile, posts: posts.posts }
}

/* ── comments ─────────────────────────────────────────────────────────── */

export async function tiktokComments(clientId: string, videoId: string, now: number): Promise<TikTokComment[]> {
  const a = await authFor(clientId, now)
  const answer = await call('/business/comment/list/', {
    method: 'GET', token: a.token,
    // ALL: the hidden ones too, so a hidden comment can be shown again from here
    query: { business_id: a.openId, video_id: videoId, include_replies: true, status: 'ALL', sort_field: 'create_time', sort_order: 'desc', max_count: 30 },
  })
  return parseTikTokComments(answer, videoId).comments
}

export async function tiktokCommentAct(clientId: string, a: { action: CommentAction; videoId: string; commentId: string; text?: string; ours?: boolean }, now: number): Promise<void> {
  const auth = await authFor(clientId, now)
  const planned = commentCall(auth.openId, a)
  if (!planned.ok) throw new TikTokError(planned.error, 400)
  await call(planned.path, { method: 'POST', token: auth.token, body: planned.body })
}

/* ── live updates ─────────────────────────────────────────────────────── */

/** Keep one webhook delivery, once (its own key is the id), under the client whose account it names. */
export async function recordTikTokEvent(body: unknown, now: number): Promise<{ stored: boolean }> {
  const e = parseTikTokWebhook(body)
  if (!e) return { stored: false }
  const owner = e.openId ? (await connections().list({ where: c => c.open_id === e.openId })).at(0) : undefined
  const res = await events().claim(e.key, cur => (cur ? null : {
    id: e.key, event: e.event, open_id: e.openId, client_id: owner?.client_id ?? null,
    content: e.content, occurred_at: e.occurredAt, received_at: new Date(now).toISOString(),
  }))
  return { stored: res.claimed }
}

export async function recentTikTokEvents(clientId: string, limit = 10): Promise<TiktokEvent[]> {
  const rows = await events().list({ by: { client_id: clientId } })
  return rows.sort((a, b) => String(b.received_at).localeCompare(String(a.received_at))).slice(0, limit)
}
