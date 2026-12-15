import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SAMPLE_NOTE, TIKTOK_DEFAULT_REDIRECT_URI, TIKTOK_SAMPLE, applySampleComment, commentCall, liveLine, parsePublishStatus, parseTikTokComments,
  parseTikTokPosts, parseTikTokProfile, parseTikTokSettings, parseTikTokTokens, parseTikTokWebhook, redirectUriProblem, signTikTokState,
  tiktokAuthUrl, tiktokErrorMessage, tiktokPublishBody, tiktokReadiness, tokenState, validateTikTokPublish, verifyTikTokSignature,
  verifyTikTokState, type TikTokPublishRequest, type TikTokSettings,
} from '../app/lib/tiktok-core'

/* TikTok, direct (15 Dec 2026). Every shape here is the one TikTok's reference pages state — see tiktok-core.ts. */

const NOW = Date.UTC(2026, 11, 15, 4, 0, 0)
const SETTINGS: TikTokSettings = { privacyOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'], commentsOff: false, duetOff: false, stitchOff: true, maxVideoSeconds: 600 }

describe('set-up: nothing runs until TikTok has approved the app', () => {
  const env = { appId: null, appSecret: null, authUrl: null, redirectUri: TIKTOK_DEFAULT_REDIRECT_URI }
  it('says in plain words what is missing', () => {
    const r = tiktokReadiness(env, true)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.reason).toMatch(/TikTok is not switched on yet\. TikTok gives the app its details once it has approved it \(TIKTOK_APP_ID, TIKTOK_APP_SECRET, TIKTOK_AUTH_URL not set\)/)
  })
  it('is ready with all three and the key, and refuses without the key', () => {
    const full = { ...env, appId: 'a', appSecret: 's', authUrl: 'https://www.tiktok.com/v2/auth/authorize?client_key=a' }
    expect(tiktokReadiness(full, true).ok).toBe(true)
    expect(tiktokReadiness(full, false).ok).toBe(false)
  })
  it('holds the return address to TikTok’s six rules', () => {
    expect(redirectUriProblem(TIKTOK_DEFAULT_REDIRECT_URI)).toBeNull()
    expect(redirectUriProblem('https://app.mdmmarketing.com.au/api/tiktok/callback')).toBe('it must end with /')
    expect(redirectUriProblem('http://app.mdmmarketing.com.au/api/tiktok/callback/')).toBe('it must start with https://')
    expect(redirectUriProblem('https://app.mdmmarketing.com.au:3000/api/tiktok/callback/')).toBe('it must not name a port')
    expect(redirectUriProblem('https://app.mdmmarketing.com.au/api/tiktok/callback/?id=1')).toBe('it must not carry a ?')
    expect(redirectUriProblem('https://app.mdmmarketing.com.au/api/tiktok/callback/#1')).toBe('it must not carry a #')
  })
})

describe('the signed state is the callback’s only authority', () => {
  const state = signTikTokState({ clientId: 'c1', userId: 'u1', now: NOW, nonce: 'n' }, 'secret')
  it('passes for ten minutes with the right secret, and only then', () => {
    expect(verifyTikTokState(state, 'secret', NOW + 60_000)).toMatchObject({ ok: true, payload: { clientId: 'c1', userId: 'u1' } })
    expect(verifyTikTokState(state, 'secret', NOW + 11 * 60_000)).toEqual({ ok: false, reason: 'expired' })
    expect(verifyTikTokState(state, 'other', NOW)).toEqual({ ok: false, reason: 'bad_signature' })
    expect(verifyTikTokState(state.replace('tt1.', 'mdapp1.'), 'secret', NOW)).toEqual({ ok: false, reason: 'malformed' })
    expect(verifyTikTokState(null, 'secret', NOW)).toEqual({ ok: false, reason: 'malformed' })
  })
  it('the address keeps TikTok’s own parameters and always shows the permission screen', () => {
    const u = new URL(tiktokAuthUrl('https://www.tiktok.com/v2/auth/authorize?client_key=abc&scope=x&response_type=code', state))
    expect(u.searchParams.get('client_key')).toBe('abc')
    expect(u.searchParams.get('state')).toBe(state)
    expect(u.searchParams.get('disable_auto_auth')).toBe('1')
  })
})

describe('tokens: a day for the access token, a year for the refresh token', () => {
  const answer = { code: 0, message: 'OK', data: { access_token: 'A', refresh_token: 'R', open_id: 'O', scope: 'x,y', expires_in: 86400, refresh_token_expires_in: 31536000 } }
  it('reads the pair and when each runs out', () => {
    const r = parseTikTokTokens(answer, NOW)
    expect(r).toMatchObject({ ok: true, tokens: { accessToken: 'A', refreshToken: 'R', openId: 'O', accessExpiresAt: new Date(NOW + 86_400_000).toISOString() } })
  })
  it('a renewal that names no account keeps the one already held', () => {
    const r = parseTikTokTokens({ code: 0, data: { access_token: 'A2', refresh_token: 'R2' } }, NOW, 'O')
    expect(r.ok && r.tokens.openId).toBe('O')
  })
  it('a refusal is said in words and never carries a token', () => {
    const r = parseTikTokTokens({ code: 40105, message: 'Access token is incorrect or has been revoked.' }, NOW)
    expect(r).toEqual({ ok: false, error: 'TikTok said: Access token is incorrect or has been revoked. (code 40105)' })
    expect(tiktokErrorMessage(null, 502)).toBe('TikTok did not answer (HTTP 502).')
  })
  it('renews inside the last hour, and asks to reconnect when the year is up', () => {
    const at = (ms: number) => new Date(NOW + ms).toISOString()
    expect(tokenState({ access_expires_at: at(5 * 3_600_000), refresh_expires_at: at(9e9) }, NOW)).toBe('fresh')
    expect(tokenState({ access_expires_at: at(30 * 60_000), refresh_expires_at: at(9e9) }, NOW)).toBe('renew')
    expect(tokenState({ access_expires_at: at(-1), refresh_expires_at: at(9e9) }, NOW)).toBe('renew')
    expect(tokenState({ access_expires_at: at(5 * 3_600_000), refresh_expires_at: at(-1) }, NOW)).toBe('reconnect')
  })
})

describe('publishing', () => {
  const video: TikTokPublishRequest = { kind: 'video', videoUrl: 'https://media.example.com/a.mp4', caption: 'Hello', promotion: 'none', allowComments: true, allowDuet: false, allowStitch: false, draft: false }
  const photo: TikTokPublishRequest = { kind: 'photo', photoUrls: ['https://media.example.com/a.jpg', 'https://media.example.com/b.webp'], coverIndex: 1, title: 'T', caption: 'C', privacy: 'PUBLIC_TO_EVERYONE', promotion: 'own_brand', allowComments: true, draft: false }
  it('reads the account’s own settings', () => {
    expect(parseTikTokSettings({ code: 0, data: { privacy_level_options: ['PUBLIC_TO_EVERYONE', 'NOPE', 'SELF_ONLY'], comment_disabled: false, duet_disabled: true, stitch_disabled: true, max_video_post_duration_sec: 600 } }))
      .toEqual({ privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'], commentsOff: false, duetOff: true, stitchOff: true, maxVideoSeconds: 600 })
  })
  it('passes a post that meets TikTok’s stated rules', () => {
    expect(validateTikTokPublish(video, SETTINGS)).toBeNull()
    expect(validateTikTokPublish(photo, SETTINGS)).toBeNull()
  })
  it('refuses, in words, what the account or TikTok does not allow', () => {
    expect(validateTikTokPublish({ ...video, videoUrl: '' }, SETTINGS)).toBe('Choose a video first.')
    expect(validateTikTokPublish({ ...video, videoUrl: 'https://media.example.com/a.avi' }, SETTINGS)).toBe('TikTok takes an .mp4, .mov or .webm video.')
    expect(validateTikTokPublish({ ...video, allowStitch: true }, SETTINGS)).toMatch(/Stitch switched off/)
    expect(validateTikTokPublish({ ...photo, privacy: null }, SETTINGS)).toBe('Choose who can see this post.')
    expect(validateTikTokPublish({ ...photo, privacy: 'FOLLOWER_OF_CREATOR' }, SETTINGS)).toMatch(/cannot post to "Followers"/)
    expect(validateTikTokPublish({ ...photo, promotion: 'paid_partnership', privacy: 'SELF_ONLY' }, SETTINGS)).toBe('A paid partnership cannot be set to "Only you".')
    expect(validateTikTokPublish({ ...photo, photoUrls: ['https://media.example.com/a.png'], coverIndex: 0 }, SETTINGS)).toMatch(/JPG or WebP/)
    expect(validateTikTokPublish({ ...photo, title: 'x'.repeat(91) }, SETTINGS)).toMatch(/90 at most/)
  })
  it('a draft is not held to the choices TikTok ignores for a draft', () => {
    expect(validateTikTokPublish({ ...video, allowStitch: true, draft: true }, SETTINGS)).toBeNull()
    expect(validateTikTokPublish({ ...photo, privacy: null, draft: true }, SETTINGS)).toBeNull()
  })
  it('builds the body each endpoint takes', () => {
    expect(tiktokPublishBody('O', video)).toEqual({
      path: '/business/video/publish/',
      body: { business_id: 'O', video_url: 'https://media.example.com/a.mp4', post_info: { caption: 'Hello', is_brand_organic: false, is_branded_content: false, disable_comment: false, disable_duet: true, disable_stitch: true } },
    })
    expect(tiktokPublishBody('O', { ...video, draft: true }).body.post_info).toEqual({ upload_to_draft: true, is_brand_organic: false, is_branded_content: false })
    expect(tiktokPublishBody('O', photo)).toEqual({
      path: '/business/photo/publish/',
      body: { business_id: 'O', photo_images: photo.kind === 'photo' ? photo.photoUrls : [], photo_cover_index: 1, post_info: { title: 'T', caption: 'C', is_brand_organic: true, is_branded_content: false, privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false } },
    })
  })
  it('says where a post is up to', () => {
    expect(parsePublishStatus({ code: 0, data: { status: 'PROCESSING_DOWNLOAD' } }).state).toBe('working')
    expect(parsePublishStatus({ code: 0, data: { status: 'PUBLISH_COMPLETE' } })).toMatchObject({ state: 'working', words: expect.stringContaining('a few minutes to appear') })
    expect(parsePublishStatus({ code: 0, data: { status: 'PUBLISH_COMPLETE', post_ids: ['7'] } })).toMatchObject({ state: 'live', postIds: ['7'] })
    expect(parsePublishStatus({ code: 0, data: { status: 'SEND_TO_USER_INBOX' } }).state).toBe('draft')
    expect(parsePublishStatus({ code: 0, data: { status: 'FAILED', reason: 'frame_rate_check_failed' } })).toMatchObject({ state: 'failed', words: 'TikTok did not accept the video’s frame rate.' })
    expect(parsePublishStatus({ code: 0, data: { status: 'FAILED', reason: 'something_new' } }).words).toBe('TikTok did not publish it. TikTok’s code for why: something_new')
  })
})

describe('insights', () => {
  it('reads the profile and sums the days TikTok returned', () => {
    const p = parseTikTokProfile({ code: 0, data: { username: 'u', display_name: 'U', followers_count: 10, total_likes: 5, videos_count: 2, metrics: [{ date: '2026-12-13', video_views: 3, likes: 1 }, { date: '2026-12-14', video_views: 4, profile_views: 2 }] } })
    expect(p).toMatchObject({ username: 'u', followers: 10, totalLikes: 5, videos: 2, period: { days: 2, videoViews: 7, profileViews: 2, likes: 1, comments: 0, shares: 0 } })
  })
  it('reads the posts, with a figure TikTok left out kept as unknown rather than zero', () => {
    const r = parseTikTokPosts({ code: 0, data: { videos: [{ item_id: '1', media_type: 'PHOTO', caption: 'c', create_time: '1765771200', video_views: 9, likes: 2 }, { caption: 'no id' }], has_more: true, cursor: 20 } })
    expect(r.posts).toEqual([{ id: '1', kind: 'photo', caption: 'c', thumbnailUrl: null, shareUrl: null, postedAt: new Date(1765771200000).toISOString(), views: 9, likes: 2, comments: null, shares: null, reach: null }])
    expect(r).toMatchObject({ hasMore: true, cursor: 20 })
  })
})

describe('comments', () => {
  it('reads comments with their replies, hidden ones marked', () => {
    const r = parseTikTokComments({ code: 0, data: { comments: [{ comment_id: 'a', text: 'hi', status: 'HIDDEN', owner: false, liked: true, likes: 2, replies: 1, username: 'x', create_time: '1765771200', reply_list: [{ comment_id: 'b', text: 'yo', owner: true, parent_comment_id: 'a' }] }] } }, 'v1')
    expect(r.comments[0]).toMatchObject({ id: 'a', videoId: 'v1', hidden: true, ours: false, likedByUs: true, likes: 2, replyCount: 1 })
    expect(r.comments[0].replies[0]).toMatchObject({ id: 'b', parentId: 'a', ours: true, videoId: 'v1' })
  })
  it('plans the one call each press makes', () => {
    expect(commentCall('O', { action: 'reply', videoId: 'v', commentId: 'c', text: ' thanks ' })).toEqual({ ok: true, path: '/business/comment/reply/create/', body: { business_id: 'O', comment_id: 'c', video_id: 'v', text: 'thanks' } })
    expect(commentCall('O', { action: 'hide', videoId: 'v', commentId: 'c' })).toMatchObject({ ok: true, path: '/business/comment/hide/', body: { action: 'HIDE', video_id: 'v' } })
    expect(commentCall('O', { action: 'unhide', videoId: 'v', commentId: 'c' })).toMatchObject({ body: { action: 'UNHIDE' } })
    expect(commentCall('O', { action: 'like', videoId: 'v', commentId: 'c' })).toMatchObject({ path: '/business/comment/like/', body: { action: 'LIKE' } })
    expect(commentCall('O', { action: 'delete', videoId: 'v', commentId: 'c', ours: true })).toEqual({ ok: true, path: '/business/comment/delete/', body: { business_id: 'O', comment_id: 'c' } })
  })
  it('refuses an empty reply, and deleting somebody else’s comment', () => {
    expect(commentCall('O', { action: 'reply', videoId: 'v', commentId: 'c', text: '  ' })).toEqual({ ok: false, error: 'Write a reply first.' })
    expect(commentCall('O', { action: 'delete', videoId: 'v', commentId: 'c', ours: false })).toEqual({ ok: false, error: 'TikTok only lets an account delete its own comments. Hide this one instead.' })
  })
})

describe('live updates', () => {
  const secret = 'app-secret'
  const raw = JSON.stringify({ client_key: 'k', event: 'comment.update', create_time: 1765771200, user_openid: 'O', content: JSON.stringify({ comment_id: 7, video_id: 9, comment_type: 'reply', comment_action: 'insert' }) })
  const sign = (t: number, body = raw) => `t=${t},s=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`
  it('accepts TikTok’s signature over the body exactly as it arrived', () => {
    expect(verifyTikTokSignature(sign(1765771200), raw, secret, 1765771230)).toBe(true)
  })
  it('refuses a wrong secret, a changed body, an old delivery and a missing header', () => {
    expect(verifyTikTokSignature(sign(1765771200), raw, 'other', 1765771230)).toBe(false)
    expect(verifyTikTokSignature(sign(1765771200), raw + ' ', secret, 1765771230)).toBe(false)
    expect(verifyTikTokSignature(sign(1765771200), raw, secret, 1765771200 + 3600)).toBe(false)
    expect(verifyTikTokSignature(null, raw, secret, 1765771230)).toBe(false)
  })
  it('reads the event, with a key that can be a database id, and says it in one line', () => {
    const e = parseTikTokWebhook(JSON.parse(raw))!
    expect(e).toMatchObject({ event: 'comment.update', openId: 'O', content: { comment_action: 'insert' } })
    expect(e.key).not.toMatch(/[.#$[\]/]/)
    expect(liveLine(e)).toBe('A new comment came in (a reply).')
    expect(liveLine({ event: 'post.publish.publicly_available', content: {} })).toBe('A post is now live on TikTok.')
    expect(liveLine({ event: 'something.else', content: {} })).toBeNull()
    expect(parseTikTokWebhook({})).toBeNull()
  })
})

describe('sample data: honest, and nothing leaves the page', () => {
  it('is labelled, and carries no real handle or address', () => {
    expect(SAMPLE_NOTE).toMatch(/^Sample data\./)
    expect(TIKTOK_SAMPLE.account.username).toBe('sample.account')
    expect(JSON.stringify(TIKTOK_SAMPLE)).not.toMatch(/https?:\/\//)
  })
  it('a press changes only the list the browser holds', () => {
    const list = TIKTOK_SAMPLE.comments['sample-1']
    expect(applySampleComment(list, { action: 'hide', commentId: 'sc-2' }, NOW).find(c => c.id === 'sc-2')!.hidden).toBe(true)
    expect(applySampleComment(list, { action: 'unhide', commentId: 'sc-3' }, NOW).find(c => c.id === 'sc-3')!.hidden).toBe(false)
    const replied = applySampleComment(list, { action: 'reply', commentId: 'sc-2', text: ' Soon! ' }, NOW).find(c => c.id === 'sc-2')!
    expect(replied.replies.at(-1)).toMatchObject({ text: 'Soon!', ours: true, parentId: 'sc-2' })
    expect(applySampleComment(list, { action: 'delete', commentId: 'sc-1r' }, NOW).find(c => c.id === 'sc-1')!.replies).toEqual([])
    expect(list.find(c => c.id === 'sc-2')!.hidden).toBe(false) // the sample itself is never changed
  })
  it('the card never asks the server for anything while it shows the sample', () => {
    const src = readFileSync('app/dashboard/clients/TikTokDirect.tsx', 'utf8')
    expect(src).toContain('data-tiktok-sample-note')
    // every fetch of the three screens sits behind an `if (sample)` that returns first
    for (const guard of ['if (sample) { setSettings(TIKTOK_SAMPLE.settings)', 'if (sample) { setData({ profile: TIKTOK_SAMPLE.profile', 'if (sample) return', 'if (sample) {\n        // sample data: the same three steps']) {
      expect(src.replace(/\r\n/g, '\n'), guard).toContain(guard)
    }
  })
})

describe('the routes a person presses are gated; the two TikTok calls back are public by signature', () => {
  const mw = readFileSync('middleware.ts', 'utf8')
  it('middleware lists the pressed routes and leaves the callback and webhook out', () => {
    for (const p of ['/api/tiktok', '/api/tiktok/connect', '/api/tiktok/publish', '/api/tiktok/insights', '/api/tiktok/comments']) expect(mw).toContain(`'${p}'`)
    expect(mw).not.toMatch(/'\/api\/tiktok\/callback/)
    expect(mw).not.toMatch(/'\/api\/tiktok\/webhook/)
  })
  it('every pressed route checks the person and the client itself', () => {
    for (const r of ['route.ts', 'connect/route.ts', 'publish/route.ts', 'insights/route.ts', 'comments/route.ts']) {
      expect(readFileSync(`app/api/tiktok/${r}`, 'utf8'), r).toContain('requireClient(')
    }
    expect(readFileSync('app/api/tiktok/webhook/route.ts', 'utf8')).toContain('verifyTikTokSignature(')
    expect(readFileSync('app/api/tiktok/callback/route.ts', 'utf8')).toContain('verifyTikTokState(')
  })
})
