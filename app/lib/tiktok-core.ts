/**
 * TIKTOK, DIRECT — the pure half (15 Dec 2026). No I/O: everything here is decided from values handed in.
 *
 * The owner, 15 Dec 2026: a TikTok card on the client's Social tab "like how we have done for Meta" — connect,
 * publish, insights and comments straight with TikTok, beside Zernio, for TikTok's app review.
 *
 * WRITTEN FROM TIKTOK'S DOCUMENTATION, NOT YET RUN AGAINST TIKTOK. The Accounts API (TikTok API for Business,
 * open_api v1.3) gives no access until the developer app is approved ("Once the app is approved, you can use the
 * authorization code to get a long-term access token" — Create a developer app, read 15 Dec 2026), and the app
 * cannot be approved before the access form's screen recordings exist. So every request shape below is the one the
 * reference pages state, and the first real call happens after approval. Until then the card can show SAMPLE DATA
 * (`TIKTOK_SAMPLE`), always labelled as such.
 *
 * Read on 15 Dec 2026, business-api.tiktok.com/portal/docs:
 *   token      POST /tt_user/oauth2/token/          { client_id, client_secret, grant_type: 'authorization_code', auth_code, redirect_uri }
 *   refresh    POST /tt_user/oauth2/refresh_token/  { client_id, client_secret, grant_type: 'refresh_token', refresh_token }
 *   revoke     POST /tt_user/oauth2/revoke/         { client_id, client_secret, access_token }
 *   → data { access_token (1 day), refresh_token (1 year), expires_in, refresh_token_expires_in, open_id, scope }
 *   Every other call carries the header `Access-Token` and `business_id` = that open_id.
 *   profile    GET  /business/get/                  fields[], start_date, end_date
 *   posts      GET  /business/video/list/           fields[], cursor, max_count (≤ 20)
 *   settings   GET  /business/video/settings/       → privacy_level_options, comment_disabled, duet_disabled, stitch_disabled, max_video_post_duration_sec
 *   video      POST /business/video/publish/        video_url, post_info { caption, is_brand_organic, is_branded_content, disable_*, upload_to_draft }
 *   photo      POST /business/photo/publish/        photo_images[], photo_cover_index, post_info { privacy_level, title, caption, is_brand_organic, is_branded_content, is_draft, disable_comment }
 *   status     GET  /business/publish/status/       publish_id (= share_id) → status, post_ids, reason
 *   comments   GET  /business/comment/list/         video_id, include_replies, status, cursor
 *   reply      POST /business/comment/reply/create/ video_id, comment_id, text
 *   like       POST /business/comment/like/         comment_id, action LIKE | UNLIKE
 *   hide       POST /business/comment/hide/         video_id, comment_id, action HIDE | UNHIDE
 *   delete     POST /business/comment/delete/       comment_id   (own comments only — others' can only be hidden)
 *   webhook    header `Tiktok-Signature: t=<unix>,s=<hex>`; HMAC-SHA256 of `${t}.${body}` with the app secret
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const TIKTOK_API = 'https://business-api.tiktok.com/open_api/v1.3'
/** TikTok's rule: absolute, https, ends with `/`, no query, no `#`, no port (Authorization guide) */
export const TIKTOK_DEFAULT_REDIRECT_URI = 'https://app.mdmmarketing.com.au/api/tiktok/callback/'
export const TIKTOK_STATE_PREFIX = 'tt1.'
export const TIKTOK_STATE_TTL_MS = 10 * 60 * 1000

/* ── set-up ───────────────────────────────────────────────────────────── */

export type TikTokEnv = { appId: string | null; appSecret: string | null; authUrl: string | null; redirectUri: string }

export function readTikTokEnv(): TikTokEnv {
  return {
    appId: process.env.TIKTOK_APP_ID?.trim() || null,
    appSecret: process.env.TIKTOK_APP_SECRET?.trim() || null,
    // "TikTok account holder authorization URL", copied from My Apps → App Detail → Basic Information
    authUrl: process.env.TIKTOK_AUTH_URL?.trim() || null,
    redirectUri: process.env.TIKTOK_REDIRECT_URI?.trim() || TIKTOK_DEFAULT_REDIRECT_URI,
  }
}

export type TikTokReady =
  | { ok: true; env: { appId: string; appSecret: string; authUrl: string; redirectUri: string } }
  | { ok: false; reason: string }

/** The three values only exist once TikTok has approved the developer app — the reason says so in plain words. */
export function tiktokReadiness(env: TikTokEnv, credentialsKeySet: boolean): TikTokReady {
  const missing = [!env.appId && 'TIKTOK_APP_ID', !env.appSecret && 'TIKTOK_APP_SECRET', !env.authUrl && 'TIKTOK_AUTH_URL'].filter(Boolean)
  if (missing.length) {
    return { ok: false, reason: `TikTok is not switched on yet. TikTok gives the app its details once it has approved it (${missing.join(', ')} not set).` }
  }
  if (!credentialsKeySet) return { ok: false, reason: 'TikTok is not switched on yet: CREDENTIALS_KEY is not set, so the login could not be stored safely.' }
  if (!redirectUriProblem(env.redirectUri)) return { ok: true, env: { appId: env.appId!, appSecret: env.appSecret!, authUrl: env.authUrl!, redirectUri: env.redirectUri } }
  return { ok: false, reason: `TikTok is not switched on yet: the return address is not one TikTok accepts (${redirectUriProblem(env.redirectUri)}).` }
}

/** TikTok's six formatting rules for a redirect URL; null when it passes */
export function redirectUriProblem(uri: string): string | null {
  let u: URL
  try { u = new URL(uri) } catch { return 'it is not a full address' }
  if (u.protocol !== 'https:') return 'it must start with https://'
  if (u.port) return 'it must not name a port'
  if (u.search || uri.includes('?')) return 'it must not carry a ?'
  if (u.hash || uri.includes('#')) return 'it must not carry a #'
  if (!uri.endsWith('/')) return 'it must end with /'
  if (uri.length < 10 || uri.length > 512) return 'it must be 10 to 512 characters'
  return null
}

/* ── signed state (own prefix + own HMAC label, so no other connect's state passes) ── */

export type TikTokStatePayload = { clientId: string; userId: string; exp: number; n: string }
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const stateSig = (body: string, secret: string) => b64url(createHmac('sha256', secret).update(`tiktok-state.${body}`).digest())
const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function signTikTokState(input: { clientId: string; userId: string; now: number; ttlMs?: number; nonce?: string }, secret: string): string {
  const payload: TikTokStatePayload = {
    clientId: input.clientId, userId: input.userId,
    exp: input.now + (input.ttlMs ?? TIKTOK_STATE_TTL_MS), n: input.nonce ?? randomBytes(8).toString('hex'),
  }
  const body = b64url(JSON.stringify(payload))
  return `${TIKTOK_STATE_PREFIX}${body}.${stateSig(body, secret)}`
}

export type TikTokStateCheck = { ok: true; payload: TikTokStatePayload } | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' }

export function verifyTikTokState(state: unknown, secret: string, now: number): TikTokStateCheck {
  if (typeof state !== 'string' || state.length > 2048 || !state.startsWith(TIKTOK_STATE_PREFIX)) return { ok: false, reason: 'malformed' }
  const parts = state.slice(TIKTOK_STATE_PREFIX.length).split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' }
  if (!safeEqual(parts[1], stateSig(parts[0], secret))) return { ok: false, reason: 'bad_signature' }
  let p: TikTokStatePayload
  try { p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) } catch { return { ok: false, reason: 'malformed' } }
  if (!p || typeof p.clientId !== 'string' || !p.clientId || typeof p.userId !== 'string' || typeof p.exp !== 'number') return { ok: false, reason: 'malformed' }
  if (p.exp <= now) return { ok: false, reason: 'expired' }
  return { ok: true, payload: p }
}

/**
 * The address the person is sent to. TikTok's own URL from the portal, with our `state` and
 * `disable_auto_auth=1` — without that, TikTok skips its permission screen for an account that has said yes before,
 * and the screen is what a person (and TikTok's reviewer) must see.
 */
export function tiktokAuthUrl(authUrl: string, state: string): string {
  const u = new URL(authUrl)
  u.searchParams.set('state', state)
  u.searchParams.set('disable_auto_auth', '1')
  return u.toString()
}

/* ── answers ──────────────────────────────────────────────────────────── */

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** TikTok answers 200 with `code: 0` when it worked; anything else is a refusal with a `message` */
export function tiktokOk(json: unknown): boolean {
  return obj(json).code === 0
}

/** One plain sentence for a refusal. Never carries a token. */
export function tiktokErrorMessage(json: unknown, status?: number): string {
  const j = obj(json)
  const message = str(j.message)
  const code = num(j.code)
  if (message && !/^ok$/i.test(message)) return `TikTok said: ${message.slice(0, 240)}${code != null ? ` (code ${code})` : ''}`
  if (status && status >= 400) return `TikTok did not answer (HTTP ${status}).`
  return 'TikTok did not answer in a way we could read.'
}

export type TikTokTokens = {
  accessToken: string; refreshToken: string; openId: string; scope: string | null
  accessExpiresAt: string; refreshExpiresAt: string | null
}

/** the token answer (first connect or a renewal) → what is stored; `openId` falls back to the one already held */
export function parseTikTokTokens(json: unknown, now: number, heldOpenId?: string | null): { ok: true; tokens: TikTokTokens } | { ok: false; error: string } {
  if (!tiktokOk(json)) return { ok: false, error: tiktokErrorMessage(json) }
  const d = obj(obj(json).data)
  const accessToken = str(d.access_token), refreshToken = str(d.refresh_token), openId = str(d.open_id) ?? heldOpenId ?? null
  if (!accessToken || !refreshToken || !openId) return { ok: false, error: 'TikTok answered without a login we could keep.' }
  const expiresIn = num(d.expires_in) ?? 86_400 // "valid for one day"
  const refreshIn = num(d.refresh_token_expires_in)
  return {
    ok: true,
    tokens: {
      accessToken, refreshToken, openId, scope: str(d.scope),
      accessExpiresAt: new Date(now + expiresIn * 1000).toISOString(),
      refreshExpiresAt: refreshIn != null ? new Date(now + refreshIn * 1000).toISOString() : null,
    },
  }
}

/** the access token lasts a day: renew it once it is inside this margin */
export const TIKTOK_REFRESH_MARGIN_MS = 60 * 60 * 1000

export function tokenState(conn: { access_expires_at?: string | null; refresh_expires_at?: string | null }, now: number): 'fresh' | 'renew' | 'reconnect' {
  const refreshAt = conn.refresh_expires_at ? Date.parse(conn.refresh_expires_at) : NaN
  if (Number.isFinite(refreshAt) && refreshAt <= now) return 'reconnect'
  const accessAt = conn.access_expires_at ? Date.parse(conn.access_expires_at) : NaN
  if (!Number.isFinite(accessAt) || accessAt - now <= TIKTOK_REFRESH_MARGIN_MS) return 'renew'
  return 'fresh'
}

/* ── the account's own posting settings ───────────────────────────────── */

export const PRIVACY_LEVELS = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'] as const
export type PrivacyLevel = typeof PRIVACY_LEVELS[number]
export const PRIVACY_WORDS: Record<PrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  MUTUAL_FOLLOW_FRIENDS: 'Friends (followers you follow back)',
  FOLLOWER_OF_CREATOR: 'Followers',
  SELF_ONLY: 'Only you',
}
export const isPrivacyLevel = (v: unknown): v is PrivacyLevel => PRIVACY_LEVELS.includes(v as PrivacyLevel)

export type TikTokSettings = {
  privacyOptions: PrivacyLevel[]; commentsOff: boolean; duetOff: boolean; stitchOff: boolean; maxVideoSeconds: number | null
}

export function parseTikTokSettings(json: unknown): TikTokSettings {
  const d = obj(obj(json).data)
  return {
    privacyOptions: arr(d.privacy_level_options).filter(isPrivacyLevel),
    commentsOff: d.comment_disabled === true, duetOff: d.duet_disabled === true, stitchOff: d.stitch_disabled === true,
    maxVideoSeconds: num(d.max_video_post_duration_sec),
  }
}

/* ── publishing ───────────────────────────────────────────────────────── */

/** how a post is disclosed: nothing, the business's own promotion, or a paid partnership */
export type Promotion = 'none' | 'own_brand' | 'paid_partnership'

export type TikTokPublishRequest =
  | { kind: 'video'; videoUrl: string; caption: string; promotion: Promotion; allowComments: boolean; allowDuet: boolean; allowStitch: boolean; draft: boolean }
  | { kind: 'photo'; photoUrls: string[]; coverIndex: number; title: string; caption: string; privacy: PrivacyLevel | null; promotion: Promotion; allowComments: boolean; draft: boolean }

export const PHOTO_TITLE_MAX = 90
export const CAPTION_MAX = 4000
export const PHOTO_MAX = 35
/** "six … per minute with an upper limit of 15 per day", per account, for videos and for photo posts */
export const PUBLISH_DAILY_LIMIT = 15
const PHOTO_TYPES = /\.(jpe?g|webp)(\?|#|$)/i
const VIDEO_TYPES = /\.(mp4|mov|webm)(\?|#|$)/i
const isHttps = (u: string) => { try { return new URL(u).protocol === 'https:' } catch { return false } }

/** What is wrong with this post, in the words the Publish tab shows — or null when TikTok's stated rules are met. */
export function validateTikTokPublish(r: TikTokPublishRequest, settings: TikTokSettings | null): string | null {
  if (r.caption.length > CAPTION_MAX) return `The caption is ${r.caption.length} characters. TikTok takes ${CAPTION_MAX.toLocaleString('en-AU')} at most.`
  if (r.kind === 'video') {
    if (!isHttps(r.videoUrl)) return 'Choose a video first.'
    if (!VIDEO_TYPES.test(r.videoUrl)) return 'TikTok takes an .mp4, .mov or .webm video.'
    if (settings) {
      if (!r.draft && r.allowComments && settings.commentsOff) return 'This account has comments switched off in TikTok, so they cannot be allowed here.'
      if (!r.draft && r.allowDuet && settings.duetOff) return 'This account has Duet switched off in TikTok, so it cannot be allowed here.'
      if (!r.draft && r.allowStitch && settings.stitchOff) return 'This account has Stitch switched off in TikTok, so it cannot be allowed here.'
    }
    return null
  }
  if (r.photoUrls.length === 0) return 'Choose at least one picture.'
  if (r.photoUrls.length > PHOTO_MAX) return `TikTok takes ${PHOTO_MAX} pictures at most in one post.`
  if (r.photoUrls.some(u => !isHttps(u))) return 'One of the pictures has no address TikTok can read.'
  if (r.photoUrls.some(u => !PHOTO_TYPES.test(u))) return 'TikTok takes JPG or WebP pictures. Save PNG pictures as JPG first.'
  if (r.coverIndex < 0 || r.coverIndex >= r.photoUrls.length) return 'Pick which picture is the cover.'
  if (r.title.length > PHOTO_TITLE_MAX) return `The title is ${r.title.length} characters. TikTok takes ${PHOTO_TITLE_MAX} at most.`
  if (!r.draft) {
    if (!r.privacy) return 'Choose who can see this post.'
    if (settings && !settings.privacyOptions.includes(r.privacy)) return `This account cannot post to "${PRIVACY_WORDS[r.privacy]}". Choose one of its own options.`
    // TikTok's own rule for branded content: a paid partnership cannot be private
    if (r.promotion === 'paid_partnership' && r.privacy === 'SELF_ONLY') return 'A paid partnership cannot be set to "Only you".'
    if (settings && r.allowComments && settings.commentsOff) return 'This account has comments switched off in TikTok, so they cannot be allowed here.'
  }
  return null
}

const promotionFlags = (p: Promotion) => ({ is_brand_organic: p === 'own_brand', is_branded_content: p === 'paid_partnership' })

/** the JSON body TikTok's publish endpoints take */
export function tiktokPublishBody(openId: string, r: TikTokPublishRequest): { path: '/business/video/publish/' | '/business/photo/publish/'; body: Json } {
  if (r.kind === 'video') {
    return {
      path: '/business/video/publish/',
      body: {
        business_id: openId, video_url: r.videoUrl,
        post_info: r.draft
          // "If you set this field to true, all the other fields within post_info will be ignored"
          ? { upload_to_draft: true, ...promotionFlags('none') }
          : { caption: r.caption, ...promotionFlags(r.promotion), disable_comment: !r.allowComments, disable_duet: !r.allowDuet, disable_stitch: !r.allowStitch },
      },
    }
  }
  return {
    path: '/business/photo/publish/',
    body: {
      business_id: openId, photo_images: r.photoUrls, photo_cover_index: r.coverIndex,
      post_info: {
        title: r.title, caption: r.caption, ...promotionFlags(r.draft ? 'none' : r.promotion),
        // privacy_level is required by the endpoint even for a draft, where TikTok ignores it
        privacy_level: r.privacy ?? 'SELF_ONLY',
        ...(r.draft ? { is_draft: true } : { disable_comment: !r.allowComments }),
      },
    },
  }
}

export function parseShareId(json: unknown): string | null {
  return str(obj(obj(json).data).share_id)
}

export type PublishStatus = { state: 'working' | 'live' | 'draft' | 'failed' | 'unknown'; words: string; postIds: string[]; reason: string | null }

/**
 * TikTok's failure reasons in plain words. ONLY the two the reference pages showed on 15 Dec 2026 are worded here; the
 * rest of TikTok's list was not read, so any other reason is shown as TikTok's own code rather than guessed at.
 */
const FAILURE_WORDS: Record<string, string> = {
  file_format_check_failed: 'TikTok could not use this file type.',
  frame_rate_check_failed: 'TikTok did not accept the video’s frame rate.',
}

export function parsePublishStatus(json: unknown): PublishStatus {
  const d = obj(obj(json).data)
  const status = str(d.status) ?? ''
  const postIds = arr(d.post_ids).map(str).filter((s): s is string => !!s)
  const reason = str(d.reason)
  switch (status) {
    case 'PROCESSING_DOWNLOAD': return { state: 'working', words: 'TikTok is fetching the file…', postIds, reason: null }
    case 'PUBLISH_COMPLETE':
      // "Post IDs require up to three minutes of processing time"
      return postIds.length
        ? { state: 'live', words: 'It is live on TikTok.', postIds, reason: null }
        : { state: 'working', words: 'Posted. TikTok is still checking it — it can take a few minutes to appear.', postIds, reason: null }
    case 'SEND_TO_USER_INBOX': return { state: 'draft', words: 'Sent as a draft. It is waiting in the TikTok app’s inbox.', postIds, reason: null }
    case 'FAILED': return { state: 'failed', words: reason ? FAILURE_WORDS[reason] ?? `TikTok did not publish it. TikTok’s code for why: ${reason}` : 'TikTok did not publish it.', postIds, reason }
    default: return { state: 'unknown', words: 'TikTok has not said yet.', postIds, reason: null }
  }
}

/* ── insights ─────────────────────────────────────────────────────────── */

export const PROFILE_FIELDS = ['username', 'display_name', 'profile_image', 'profile_deep_link', 'is_business_account', 'followers_count', 'following_count', 'total_likes', 'videos_count', 'video_views', 'profile_views', 'likes', 'comments', 'shares'] as const
export const POST_FIELDS = ['item_id', 'media_type', 'thumbnail_url', 'share_url', 'caption', 'create_time', 'video_views', 'likes', 'comments', 'shares', 'reach'] as const

export type TikTokProfile = {
  username: string | null; displayName: string | null; avatarUrl: string | null; profileUrl: string | null
  followers: number | null; totalLikes: number | null; videos: number | null
  /** summed over the days TikTok returned (its default is the last 7 complete days) */
  period: { days: number; videoViews: number; profileViews: number; likes: number; comments: number; shares: number }
}

export function parseTikTokProfile(json: unknown): TikTokProfile {
  const d = obj(obj(json).data)
  const days = arr(d.metrics).map(obj)
  const sum = (k: string) => days.reduce((n, m) => n + (num(m[k]) ?? 0), 0)
  return {
    username: str(d.username), displayName: str(d.display_name), avatarUrl: str(d.profile_image), profileUrl: str(d.profile_deep_link),
    followers: num(d.followers_count), totalLikes: num(d.total_likes), videos: num(d.videos_count),
    period: { days: days.length, videoViews: sum('video_views'), profileViews: sum('profile_views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares') },
  }
}

export type TikTokPost = {
  id: string; kind: 'video' | 'photo'; caption: string; thumbnailUrl: string | null; shareUrl: string | null; postedAt: string | null
  views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null
}

export function parseTikTokPosts(json: unknown): { posts: TikTokPost[]; cursor: number | null; hasMore: boolean } {
  const d = obj(obj(json).data)
  const posts = arr(d.videos).map(obj).flatMap((v): TikTokPost[] => {
    const id = str(v.item_id)
    if (!id) return []
    const created = num(v.create_time)
    return [{
      id, kind: str(v.media_type) === 'PHOTO' ? 'photo' : 'video', caption: str(v.caption) ?? '',
      thumbnailUrl: str(v.thumbnail_url), shareUrl: str(v.share_url),
      postedAt: created != null ? new Date(created * 1000).toISOString() : null,
      views: num(v.video_views), likes: num(v.likes), comments: num(v.comments), shares: num(v.shares), reach: num(v.reach),
    }]
  })
  return { posts, cursor: num(d.cursor), hasMore: d.has_more === true }
}

/* ── comments ─────────────────────────────────────────────────────────── */

export type TikTokComment = {
  id: string; videoId: string; parentId: string | null; text: string; at: string | null
  username: string | null; displayName: string | null; avatarUrl: string | null
  likes: number; replyCount: number; hidden: boolean
  /** written by the account itself — the only kind TikTok lets us delete */
  ours: boolean; likedByUs: boolean
  replies: TikTokComment[]
}

function oneComment(raw: Json, fallbackVideoId: string): TikTokComment | null {
  const id = str(raw.comment_id)
  if (!id) return null
  const created = num(raw.create_time)
  return {
    id, videoId: str(raw.video_id) ?? fallbackVideoId, parentId: str(raw.parent_comment_id), text: str(raw.text) ?? '',
    at: created != null ? new Date(created * 1000).toISOString() : null,
    username: str(raw.username), displayName: str(raw.display_name), avatarUrl: str(raw.profile_image),
    likes: num(raw.likes) ?? 0, replyCount: num(raw.replies) ?? 0, hidden: str(raw.status) === 'HIDDEN',
    ours: raw.owner === true, likedByUs: raw.liked === true,
    replies: arr(raw.reply_list).map(obj).map(r => oneComment(r, fallbackVideoId)).filter((c): c is TikTokComment => !!c),
  }
}

export function parseTikTokComments(json: unknown, videoId: string): { comments: TikTokComment[]; cursor: number | null; hasMore: boolean } {
  const d = obj(obj(json).data)
  const comments = arr(d.comments).map(obj).map(c => oneComment(c, videoId)).filter((c): c is TikTokComment => !!c)
  return { comments, cursor: num(d.cursor), hasMore: d.has_more === true }
}

export const COMMENT_REPLY_MAX = 1200
export const COMMENT_ACTIONS = ['reply', 'hide', 'unhide', 'delete', 'like', 'unlike'] as const
export type CommentAction = typeof COMMENT_ACTIONS[number]
export const isCommentAction = (v: unknown): v is CommentAction => COMMENT_ACTIONS.includes(v as CommentAction)

/** the endpoint and body for one press on a comment — or the reason it cannot be done */
export function commentCall(
  openId: string,
  a: { action: CommentAction; videoId: string; commentId: string; text?: string; ours?: boolean },
): { ok: true; path: string; body: Json } | { ok: false; error: string } {
  if (!a.commentId || !a.videoId) return { ok: false, error: 'Pick a comment first.' }
  const base = { business_id: openId, comment_id: a.commentId }
  switch (a.action) {
    case 'reply': {
      const text = (a.text ?? '').trim()
      if (!text) return { ok: false, error: 'Write a reply first.' }
      if (text.length > COMMENT_REPLY_MAX) return { ok: false, error: `The reply is ${text.length} characters. TikTok takes ${COMMENT_REPLY_MAX.toLocaleString('en-AU')} at most.` }
      return { ok: true, path: '/business/comment/reply/create/', body: { ...base, video_id: a.videoId, text } }
    }
    case 'hide': case 'unhide':
      return { ok: true, path: '/business/comment/hide/', body: { ...base, video_id: a.videoId, action: a.action === 'hide' ? 'HIDE' : 'UNHIDE' } }
    case 'like': case 'unlike':
      return { ok: true, path: '/business/comment/like/', body: { ...base, action: a.action === 'like' ? 'LIKE' : 'UNLIKE' } }
    case 'delete':
      // "Comments made by other users cannot be deleted, and can only be hidden."
      if (a.ours === false) return { ok: false, error: 'TikTok only lets an account delete its own comments. Hide this one instead.' }
      return { ok: true, path: '/business/comment/delete/', body: base }
  }
}

/* ── live updates ─────────────────────────────────────────────────────── */

/** how old a webhook's own timestamp may be before it is treated as a replay */
export const WEBHOOK_TOLERANCE_S = 5 * 60

/**
 * `Tiktok-Signature: t=<unix seconds>,s=<hex>` — the signature is HMAC-SHA256, keyed with the app secret, of
 * `<t>.<the request body exactly as received>` (Webhook verification). Checked against the raw text, never a
 * re-serialised copy, which would not match byte for byte.
 */
export function verifyTikTokSignature(header: string | null | undefined, rawBody: string, secret: string, nowSeconds: number): boolean {
  if (!header) return false
  const parts = Object.fromEntries(header.split(',').map(p => p.trim().split('=')).filter(p => p.length === 2)) as Record<string, string>
  const t = Number(parts.t)
  if (!parts.s || !Number.isFinite(t)) return false
  if (Math.abs(nowSeconds - t) > WEBHOOK_TOLERANCE_S) return false
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex')
  return safeEqual(parts.s.toLowerCase(), expected)
}

export type TikTokEvent = { key: string; event: string; openId: string | null; occurredAt: string | null; content: Json }

/** one webhook body → the event we keep (its `content` arrives as a JSON string) */
export function parseTikTokWebhook(body: unknown): TikTokEvent | null {
  const b = obj(body)
  const event = str(b.event)
  if (!event) return null
  let content: Json = {}
  if (typeof b.content === 'string') { try { content = obj(JSON.parse(b.content)) } catch { content = {} } } else content = obj(b.content)
  const created = num(b.create_time)
  const openId = str(b.user_openid)
  const subject = str(content.comment_id) ?? str(content.publish_id) ?? str(content.post_id) ?? ''
  const action = str(content.comment_action) ?? ''
  return {
    key: [event, openId ?? '', subject, action, created ?? ''].join(':').replace(/[.#$[\]/]/g, '_'),
    event, openId, occurredAt: created != null ? new Date(created * 1000).toISOString() : null, content,
  }
}

/** the one line the card shows when an update arrives, or null for an event it does not announce */
export function liveLine(e: Pick<TikTokEvent, 'event' | 'content'>): string | null {
  if (e.event === 'comment.update') {
    const what = { insert: 'A new comment came in', delete: 'A comment was deleted', set_to_hidden: 'A comment was hidden', set_to_public: 'A comment was shown again' }[String(e.content.comment_action)]
    return what ? `${what}${e.content.comment_type === 'reply' ? ' (a reply)' : ''}.` : null
  }
  if (e.event === 'post.publish.publicly_available') return 'A post is now live on TikTok.'
  if (e.event === 'post.publish.complete') return 'TikTok has the post and is checking it.'
  if (e.event === 'post.publish.failed') return 'TikTok did not publish a post.'
  if (e.event === 'post.publish.no_longer_publicly_available') return 'A post is no longer public on TikTok.'
  return null
}

/* ── the card, before TikTok has approved the app ─────────────────────── */

/** the words on every screen that is showing sample data — said once, the same everywhere */
export const SAMPLE_NOTE = 'Sample data. This shows how the screen works; nothing here is read from or sent to TikTok until TikTok has approved the app.'

const SAMPLE_DAY = Date.UTC(2026, 11, 14, 2, 0, 0)
const sampleAt = (hoursAgo: number) => new Date(SAMPLE_DAY - hoursAgo * 3_600_000).toISOString()

/**
 * What the card draws in sample mode. Made-up figures on a made-up handle, so nobody can take them for a client's
 * real results; the shapes are exactly what the parsers above return for TikTok's documented answers.
 */
export const TIKTOK_SAMPLE: {
  account: { username: string; displayName: string }
  settings: TikTokSettings
  profile: TikTokProfile
  posts: TikTokPost[]
  comments: Record<string, TikTokComment[]>
} = {
  account: { username: 'sample.account', displayName: 'Sample account' },
  settings: { privacyOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'], commentsOff: false, duetOff: false, stitchOff: true, maxVideoSeconds: 600 },
  profile: {
    username: 'sample.account', displayName: 'Sample account', avatarUrl: null, profileUrl: null,
    followers: 1284, totalLikes: 9620, videos: 3,
    period: { days: 7, videoViews: 18450, profileViews: 412, likes: 936, comments: 58, shares: 41 },
  },
  posts: [
    { id: 'sample-1', kind: 'video', caption: 'Behind the scenes of this week’s shoot', thumbnailUrl: null, shareUrl: null, postedAt: sampleAt(20), views: 9120, likes: 512, comments: 31, shares: 22, reach: 7480 },
    { id: 'sample-2', kind: 'photo', caption: 'Three things we check before every post goes out', thumbnailUrl: null, shareUrl: null, postedAt: sampleAt(68), views: 5730, likes: 288, comments: 19, shares: 14, reach: 4410 },
    { id: 'sample-3', kind: 'video', caption: 'A quick tour of the studio', thumbnailUrl: null, shareUrl: null, postedAt: sampleAt(140), views: 3600, likes: 136, comments: 8, shares: 5, reach: 2950 },
  ],
  comments: {
    'sample-1': [
      { id: 'sc-1', videoId: 'sample-1', parentId: null, text: 'Love this! Where is the studio?', at: sampleAt(18), username: 'sample.viewer.one', displayName: 'Sample viewer one', avatarUrl: null, likes: 4, replyCount: 1, hidden: false, ours: false, likedByUs: false,
        replies: [{ id: 'sc-1r', videoId: 'sample-1', parentId: 'sc-1', text: 'Thank you! We are in Melbourne.', at: sampleAt(17), username: 'sample.account', displayName: 'Sample account', avatarUrl: null, likes: 1, replyCount: 0, hidden: false, ours: true, likedByUs: false, replies: [] }] },
      { id: 'sc-2', videoId: 'sample-1', parentId: null, text: 'Can you show the lighting set-up next?', at: sampleAt(9), username: 'sample.viewer.two', displayName: 'Sample viewer two', avatarUrl: null, likes: 2, replyCount: 0, hidden: false, ours: false, likedByUs: false, replies: [] },
      { id: 'sc-3', videoId: 'sample-1', parentId: null, text: 'Check my profile for a discount code', at: sampleAt(3), username: 'sample.viewer.three', displayName: 'Sample viewer three', avatarUrl: null, likes: 0, replyCount: 0, hidden: true, ours: false, likedByUs: false, replies: [] },
    ],
    'sample-2': [
      { id: 'sc-4', videoId: 'sample-2', parentId: null, text: 'Saving this one.', at: sampleAt(60), username: 'sample.viewer.two', displayName: 'Sample viewer two', avatarUrl: null, likes: 1, replyCount: 0, hidden: false, ours: false, likedByUs: true, replies: [] },
    ],
    'sample-3': [],
  },
}

/** sample mode: what one press on a comment does to the list the browser is holding (nothing leaves the page) */
export function applySampleComment(list: readonly TikTokComment[], a: { action: CommentAction; commentId: string; text?: string }, now: number): TikTokComment[] {
  const edit = (c: TikTokComment): TikTokComment | null => {
    if (c.id === a.commentId) {
      if (a.action === 'delete') return null
      if (a.action === 'hide') return { ...c, hidden: true }
      if (a.action === 'unhide') return { ...c, hidden: false }
      if (a.action === 'like') return { ...c, likedByUs: true, likes: c.likedByUs ? c.likes : c.likes + 1 }
      if (a.action === 'unlike') return { ...c, likedByUs: false, likes: c.likedByUs ? Math.max(0, c.likes - 1) : c.likes }
      if (a.action === 'reply') {
        const reply: TikTokComment = {
          id: `sample-reply-${now}`, videoId: c.videoId, parentId: c.id, text: (a.text ?? '').trim(), at: new Date(now).toISOString(),
          username: TIKTOK_SAMPLE.account.username, displayName: TIKTOK_SAMPLE.account.displayName, avatarUrl: null,
          likes: 0, replyCount: 0, hidden: false, ours: true, likedByUs: false, replies: [],
        }
        return { ...c, replyCount: c.replyCount + 1, replies: [...c.replies, reply] }
      }
    }
    return { ...c, replies: c.replies.map(edit).filter((r): r is TikTokComment => !!r) }
  }
  return list.map(edit).filter((c): c is TikTokComment => !!c)
}
