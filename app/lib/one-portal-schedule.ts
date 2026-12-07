import 'server-only'
import { isArchived } from './archive-core'
import { table } from '@/lib/db'
import { rowsByIds } from './portal-reads'
import type { ContentItem, PostVersion, SocialAccount, SocialPost } from '@/lib/db-types'
import { getPublisher } from './publisher'
import { avatarStale, refreshAvatars } from './account-avatars'
import { liveTiles, type LiveTile } from './feed-preview-core'
import { clientPostNotes, ownCaptions, readFrozenPost, reviewFiles, type FrozenPost, type PortalPostNote } from './portal-core'
import { optionsFromExtras, readPerChannel } from './schedule-compose-core'
import { buildPostPreview, clientPreviews, type ClientPreview } from './post-preview-core'
import { postVersionId, readPostState, type PostState } from './post-stage-core'
import { scheduledWhen } from './portal-words'
import { approvedChannels, clientIsAsked, earlierNo, ifNoAnswerOf, insideLastSlot, postOnPortal, reviewState, type ReviewState } from './one-portal-core'
import type { PortalScope } from './portal-owner-core'
import { pickPoster, type PreviewRow } from './stream-core'

/**
 * THE SCHEDULING TAB (docs/ONE_PORTAL_SPEC.md R10, R11): per connected network, the client's profile — their
 * booked posts (as each network will show them, the frozen version they answer) above what is already posted
 * (Zernio's 25 newest per account, including posts made outside the app). Server only; the page hands the client
 * only what it draws.
 */

/** the networks the tab draws, in its order — Facebook since 2 Nov 2026 (the owner: "client portal doesnt include fb?") */
export const SCHEDULING_NETWORKS = ['instagram', 'facebook', 'linkedin', 'tiktok'] as const
export type SchedulingNetwork = (typeof SCHEDULING_NETWORKS)[number]

export type ScheduledTile = {
  kind: 'booked'
  post_id: string
  /** the piece of work it came from (its card) — the Scheduling tab's mini pages; 'other' when there is none */
  work_id: string
  work_title: string
  /** the version the client answers — the act route refuses any other */
  version: number
  title: string
  when: string | null
  scheduled_for: string | null
  /** a video's poster is its Cloudflare Stream still — a camera .mov paints no frame in many browsers (3 Oct 2026) */
  cover: { url: string; type: 'image' | 'video'; poster?: string | null } | null
  files: number
  caption: string
  /** the networks with words of their own (`customContent`), shown beside the caption */
  own_captions: { platform: string; network: string; caption: string }[]
  state: ReviewState
  /** the client may answer now (booked, or a "wait" post that came off unanswered) */
  answerable: boolean
  /** the team marked it "No approval needed": scheduled, in the feed, and the client is not asked about it */
  no_approval?: boolean
  /** inside the last 15 minutes: an answer moves it to the next free slot first (R8) */
  last_slot: boolean
  waiting_for_them: boolean
  note: string | null
  preview: ClientPreview[]
  /** the post's client thread — the client's comments and the team's replies there, every version */
  notes: (PortalPostNote & { version: number | null })[]
  /** the client may add a comment now (anything still to go out) */
  may_comment: boolean
  /**
   * ONE ANSWER PER PLATFORM (the owner, 1 Dec 2026): each platform this post goes to, and whether the client has
   * approved it there. One entry for a post on one platform — the page then asks one question, as it always did.
   */
  platforms: { channel_id: string; platform: string; handle: string | null; approved: boolean }[]
  /**
   * THIS IS THE POST THEY SAID NO TO, CHANGED (Paula, Senorita, via the owner, 1 Dec 2026: "she approved but it keeps
   * on coming back" — the posts she had refused were fixed and booked again, and came back looking like new posts she
   * had never seen). What they asked for last time, so the page can say why it is in front of them again.
   */
  updated_after_no: { note: string | null } | null
  /**
   * THE PLATFORMS THAT LEFT THIS POST (1 Dec 2026): `changing` — the client asked for a change there, and the team is
   * on it; `waiting` — it came off unanswered and still wants their answer. So the post's page can say where EVERY
   * platform stands, not only the ones still on it.
   */
  siblings: { platform: string; state: 'changing' | 'waiting' }[]
}

export type PostedTile = LiveTile & {
  /** the numbers we keep for posts that went out through us (post_analytics), when there are some */
  stats: { views: number | null; reach: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null } | null
}

export type NetworkProfile = {
  network: SchedulingNetwork
  account_id: string
  handle: string | null
  name: string | null
  avatar_url: string | null
  booked: ScheduledTile[]
  /** taken off: Not approved, or a "wait" post that came off unanswered */
  off: ScheduledTile[]
  posted: PostedTile[]
  /** the feed could not be read this time — the page says so instead of drawing an empty profile */
  feed_problem: string | null
}

const FEED_FRESH_MS = 15 * 60 * 1000

type FeedRow = { id: string; client_id: string; platform: string; tiles: LiveTile[]; fetched_at: string; error: string | null }

/** One account's posted feed: the stored copy, refreshed from Zernio when older than 15 minutes. The portal's
 *  "Your feed" AND the dashboard's feed route (/api/social/schedule/feed) both read it — one source, one cache. */
/** the cover chosen for a post's video, as its feed tile shows it: Instagram's, else TikTok's, else any channel's */
export function chosenCoverOf(perChannel: unknown, platformOf: (id: string) => string | undefined): string | null {
  const entries = Object.entries((perChannel ?? {}) as Record<string, { thumbnailUrl?: string; videoCoverImageUrl?: string }>)
  const urlOf = (x: { thumbnailUrl?: string; videoCoverImageUrl?: string }) => (x.thumbnailUrl ?? x.videoCoverImageUrl ?? '').trim()
  const by = (pf: string) => entries.find(([id, x]) => platformOf(id) === pf && urlOf(x))
  const hit = by('instagram') ?? by('tiktok') ?? entries.find(([, x]) => urlOf(x))
  return hit ? urlOf(hit[1]) : null
}
export async function feedFor(account: SocialAccount, now: Date): Promise<{ tiles: LiveTile[]; problem: string | null }> {
  const feeds = table<FeedRow>('portal_feeds')
  const stored = await feeds.get(account.id).catch(() => null)
  const fresh = stored && now.getTime() - Date.parse(stored.fetched_at) < FEED_FRESH_MS
  if (fresh) return { tiles: Array.isArray(stored.tiles) ? stored.tiles : [], problem: stored.error }
  try {
    const raw = account.provider_account_id ? await getPublisher().accountPosts(account.provider_account_id) : null
    if (!raw) throw new Error('Zernio did not answer')
    const tiles = liveTiles(raw, 25)
    const row: FeedRow = { id: account.id, client_id: String(account.client_id), platform: String(account.platform), tiles, fetched_at: now.toISOString(), error: null }
    // one writer: only replace a copy that is still the stale one we read
    await feeds.claim(account.id, cur => (!cur || cur.fetched_at === stored?.fetched_at ? row : null)).catch(() => undefined)
    return { tiles, problem: null }
  } catch (e) {
    const problem = 'Your posted posts could not be loaded just now — they will show again shortly.'
    console.error('[one portal] feed', account.id, e instanceof Error ? e.message : e)
    // keep the last good copy if there is one, and say why it is old
    return { tiles: stored && Array.isArray(stored.tiles) ? stored.tiles : [], problem: stored?.tiles?.length ? null : problem }
  }
}

const sameUrl = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()

/** Not answered for the version they were sent — an old no on an earlier version does not count (2 Oct 2026, the live hold test). */
const unanswered = (p: PostState) => { const s = reviewState(p); return s === 'not_reviewed' || s === 'asked_again' }

export async function loadScheduling(
  clientId: string, scope: PortalScope, tz: string, now = new Date(),
  /** false: the booked posts only (the tab's badge on another tab) — no feed is read, Zernio is not called */
  withFeeds = true,
): Promise<NetworkProfile[]> {
  const [accounts, rows, items] = await Promise.all([
    // each by the client's index, not the whole table kept down to one client. IN THE ORDER THE WHOLE TABLE GAVE THEM
    // (by id): two accounts on one network are told apart by which comes first, and an indexed read comes back in
    // no promised order — unsorted, one client's profile showed 0 booked where it had 7 (caught before release)
    // EVERY ACCOUNT ON FILE, connected or not (the owner, 8 Dec 2026: "approval only"): a post booked for an account that
    // is disconnected must still reach the client to approve. A disconnected account is drawn only when it has such a
    // post and the network has no connected account (below) — never an empty profile, and its feed is never asked for.
    table<SocialAccount>('social_accounts').list({ by: { client_id: clientId }, orderBy: [['id', 'asc']] }),
    table<SocialPost>('social_posts').list({ by: { client_id: clientId }, where: r => r.stage === 'booked' || r.stage === 'ready' || r.stage === 'draft', orderBy: [['id', 'asc']] }),
    table<ContentItem>('content_items').list({ by: { client_id: clientId }, orderBy: [['id', 'asc']] }),
  ])
  // A DEAD PROFILE PICTURE IS READ AGAIN, HERE (5 Oct 2026): Instagram's signed link lasts about four days. Only
  // when one is stale, only with the feeds (never for a tab's badge), and never longer than four seconds.
  if (withFeeds && accounts.some(a => avatarStale(a.avatar_url, now.getTime()))) {
    const fresh = await Promise.race([
      refreshAvatars(clientId).catch(() => new Map<string, string>()),
      new Promise<Map<string, string>>(resolve => setTimeout(() => resolve(new Map()), 4000)),
    ])
    for (const a of accounts) { const url = fresh.get(a.id); if (url) (a as { avatar_url?: string | null }).avatar_url = url }
  }
  const itemById = new Map(items.map(i => [i.id, i]))
  const contactOf = (p: PostState) => {
    const it = p.source_item_id ? itemById.get(p.source_item_id) : null
    return it ? ((it as { for_contact_id?: string | null }).for_contact_id ?? null) : null
  }
  // the posts this tab draws: booked; a "wait" post that came off unanswered; one the client said no to
  const posts = rows
    .map(r => readPostState(r as unknown as Record<string, unknown>))
    .filter((p): p is PostState => !!p && postOnPortal(contactOf(p), scope))
    // a post from an archived card is off the portal with its card (20 Oct 2026)
    .filter(p => !(p.source_item_id && isArchived(itemById.get(p.source_item_id))))
    .filter(p => p.stage === 'booked'
      || (p.stage === 'ready' && ifNoAnswerOf(p) === 'wait' && unanswered(p) && p.sent_version != null)
      || (p.stage === 'draft' && p.client_review?.verdict === 'not_approved'))
  const versionIds = posts.flatMap(p => (p.stage === 'draft' && p.client_review?.verdict === 'not_approved' ? [p.client_review.version] : p.sent_version != null ? [p.sent_version] : [])
    .map(n => postVersionId(p.id, n)))
  const versions = versionIds.length
    ? await rowsByIds<PostVersion>('post_versions', versionIds)
    : []
  const versionById = new Map(versions.map(v => [v.id, v]))
  const accountById = new Map(accounts.map(a => [a.id, a]))
  const siblingsOf = new Map<string, { platform: string; state: 'changing' | 'waiting' }[]>()
  for (const s of posts) {
    const state = !s.split_from ? null : s.stage === 'draft' ? 'changing' as const : s.stage === 'ready' ? 'waiting' as const : null
    if (!state || !s.split_from) continue
    const list = siblingsOf.get(s.split_from) ?? []
    for (const id of s.channels) { const a = accountById.get(id); if (a) list.push({ platform: String(a.platform), state }) }
    siblingsOf.set(s.split_from, list)
  }
  const postIds = new Set(posts.map(p => p.id))
  const noteRows = postIds.size
    ? await table<{ id: string; post_id: string; version?: number | null; visibility?: string | null; author_role?: string | null; author_name?: string | null; body?: string | null; created_at?: string | null; file_url?: string | null }>('post_comments')
      .list({ where: r => postIds.has(String(r.post_id)) }).catch(() => [])
    : []
  const versionOfNote = new Map(noteRows.map(r => [r.id, typeof r.version === 'number' ? r.version : null]))

  const tileOf = (p: PostState): ScheduledTile | null => {
    // the version the client sees: the one they said no to while it is off (Draft); otherwise the one booked
    const n = p.stage === 'draft' && p.client_review?.verdict === 'not_approved' ? p.client_review.version : p.sent_version
    const raw = n != null ? versionById.get(postVersionId(p.id, n)) : null
    const v: FrozenPost | null = raw ? readFrozenPost(raw as unknown as Record<string, unknown>) : null
    if (!v || n == null) return null
    const files = reviewFiles(v)
    // THE COVER IS READ FROM THE VERSION'S OWN ROW, NOT FROM `v` (Abby, 27 Nov 2026: "Karly updated the cover reels
    // but it's not reflecting here"). `readFrozenPost` keeps only each channel's files and words, so the chosen cover
    // (thumbnailUrl / videoCoverImageUrl) was gone before `chosenCoverOf` looked for it: the portal has drawn every
    // video's automatic one-second still, whatever cover was picked — checked on the live Senorita feed, where none
    // of the three chosen covers was in the page.
    const perChannel = readPerChannel((raw as unknown as Record<string, unknown>)?.per_channel)
    let preview: ClientPreview[] = []
    try {
      const built = buildPostPreview({
        caption: v.caption,
        media: v.slides.map(sl => ({ url: sl.url, type: sl.type, name: sl.name })),
        channels: v.channels.flatMap(id => {
          const a = accountById.get(id)
          if (!a) return []
          const own = v.per_channel[id]?.slides ?? []
          return [{
            id: a.id, platform: String(a.platform), handle: a.username, name: a.name, avatarUrl: a.avatar_url,
            options: optionsFromExtras(perChannel[id]),
            media: own.length ? own.map(sl => ({ url: sl.url, type: sl.type, name: sl.name })) : null,
            placeName: null,
          }]
        }),
      })
      preview = clientPreviews(built)
    } catch { preview = [] }
    const item = p.source_item_id ? itemById.get(p.source_item_id) : null
    const state = reviewState(p as never)
    const okChannels = new Set(state === 'not_approved' ? [] : approvedChannels(p))
    // NO APPROVAL NEEDED (25 Nov 2026): the post is in their feed as scheduled and there is nothing to answer
    const answerable = clientIsAsked(p) && (p.stage === 'booked' || (p.stage === 'ready' && ifNoAnswerOf(p) === 'wait' && unanswered(p)))
    return {
      kind: 'booked',
      post_id: p.id,
      work_id: item ? item.id : 'other',
      work_title: item ? (String(item.title ?? '').trim() || 'Untitled work') : 'Other posts',
      version: n,
      title: String(item?.title ?? '').trim() || 'Your post',
      when: scheduledWhen(p.scheduled_for, tz),
      scheduled_for: p.scheduled_for,
      // a video's CHOSEN COVER is its still on the client's feed (the owner, 2 Nov 2026): Instagram's first, else any channel's
      cover: files[0] ? { url: files[0].url, type: files[0].type === 'video' ? 'video' : 'image', ...(files[0].type === 'video' ? { poster: chosenCoverOf((raw as unknown as Record<string, unknown>)?.per_channel, id => accountById.get(id)?.platform as string | undefined) } : {}) } : null,
      files: files.length,
      caption: v.caption,
      own_captions: ownCaptions(v, id => accountById.get(id)?.platform as string | undefined),
      state,
      answerable,
      no_approval: !clientIsAsked(p),
      last_slot: p.stage === 'booked' && insideLastSlot(p.scheduled_for, now.getTime()),
      waiting_for_them: ifNoAnswerOf(p) === 'wait',
      note: state === 'not_approved' ? p.client_review?.note ?? null : null,
      preview,
      notes: clientPostNotes(noteRows as never, p.id, null, 'You').map(n => ({ ...n, version: versionOfNote.get(n.id) ?? null })),
      may_comment: p.stage === 'booked' || p.stage === 'ready' || p.stage === 'draft',
      updated_after_no: p.stage !== 'draft' && earlierNo(p as never) != null ? { note: p.client_review?.note ?? null } : null,
      siblings: siblingsOf.get(p.id) ?? [],
      // the frozen version's channels, in its order — the ones the client is looking at
      platforms: v.channels.flatMap(id => {
        const a = accountById.get(id)
        return a ? [{ channel_id: a.id, platform: String(a.platform), handle: a.username ?? a.name ?? null, approved: okChannels.has(a.id) }] : []
      }),
    }
  }

  // the numbers we keep for posts that went out through us, matched to a feed tile by its link
  const analytics = !withFeeds ? [] : await table<{ id: string; platform_post_url?: string | null; views?: number | null; reach?: number | null; likes?: number | null; comments?: number | null; shares?: number | null; saves?: number | null }>('post_analytics')
    .list({ where: r => !!r.platform_post_url }).catch(() => [])

  const out: NetworkProfile[] = []
  for (const network of SCHEDULING_NETWORKS) {
    // the connected account of this network; else a disconnected one that has a post waiting on the client
    const account = accounts.find(a => String(a.platform) === network && a.active !== false)
      ?? accounts.find(a => String(a.platform) === network && posts.some(p => p.channels.includes(a.id)))
    if (!account) continue
    const connected = account.active !== false
    const mine = posts.filter(p => p.channels.includes(account.id))
    const tiles = mine.map(p => ({ p, t: tileOf(p) })).filter((x): x is { p: PostState; t: ScheduledTile } => !!x.t)
    const byTime = (a: { p: PostState }, b: { p: PostState }) => String(b.p.scheduled_for ?? '').localeCompare(String(a.p.scheduled_for ?? ''))
    // a disconnected account has no feed to read: its booked posts are drawn alone, with no "could not be loaded" line
    const noFeed = { tiles: [] as LiveTile[], problem: null as string | null }
    const { tiles: live, problem } = !connected ? noFeed : withFeeds ? await feedFor(account, now) : noFeed
    out.push({
      network,
      account_id: account.id,
      handle: account.username ?? null,
      name: account.name ?? null,
      avatar_url: account.avatar_url ?? null,
      booked: tiles.filter(x => x.p.stage === 'booked').sort(byTime).map(x => x.t),
      off: tiles.filter(x => x.p.stage !== 'booked').sort(byTime).map(x => x.t),
      posted: live.map(t => {
        const s = analytics.find(r => sameUrl(r.platform_post_url, t.permalink))
        return {
          ...t,
          stats: s ? { views: s.views ?? null, reach: s.reach ?? null, likes: s.likes ?? t.likes, comments: s.comments ?? t.comments, shares: s.shares ?? null, saves: s.saves ?? null } : null,
        }
      }),
      feed_problem: problem,
    })
  }
  // A STILL FOR EVERY VIDEO TILE (3 Oct 2026, the Safari check: Justin's booked .mov drew an empty tile): the encode's
  // thumbnail from video_previews, when Cloudflare has made one; otherwise the video as before
  const videoUrls = new Set(out.flatMap(p => [...p.booked, ...p.off]).filter(t => t.cover?.type === 'video').map(t => t.cover!.url))
  if (videoUrls.size) {
    const previews = await table<PreviewRow & { id: string; source_url: string }>('video_previews' as never).list({ where: r => videoUrls.has(r.source_url) }).catch(() => [])
    const posterOf = new Map(previews.map(r => [r.source_url, pickPoster(r)]))
    for (const t of out.flatMap(p => [...p.booked, ...p.off])) {
      if (t.cover?.type === 'video') t.cover = { ...t.cover, poster: t.cover.poster ?? posterOf.get(t.cover.url) ?? null }
    }
  }
  return out
}

/** THE WORKS (the owner, 2 Oct 2026: "each tab has mini pages… by the work"): one entry per piece the booked
 *  posts came from, with how many are booked, wait on the client, and came off; "Other posts" last.
 *
 *  THE NEXT ONE TO GO OUT IS AT THE TOP, then each later one in turn (the owner, 27 Nov 2026: "date to post date is
 *  there and make the next post soon latest at top and gradually"). It used to put what waits on the client first,
 *  which read as no order at all; the chip on each row still says what waits. A work with nothing booked sits after
 *  the booked ones. `next_when` is that post's time in the client's own words ("Fri 27 Nov, 3:00 pm"). */
export type SchedulingWork = { id: string; title: string; booked: number; waiting: number; off: number; next: string | null; next_when: string | null }
export function schedulingWorks(profiles: readonly NetworkProfile[]): SchedulingWork[] {
  const seen = new Map<string, { t: ScheduledTile; off: boolean }>()
  for (const p of profiles) {
    for (const t of p.booked) if (!seen.has(t.post_id)) seen.set(t.post_id, { t, off: false })
    for (const t of p.off) if (!seen.has(t.post_id)) seen.set(t.post_id, { t, off: true })
  }
  const works = new Map<string, SchedulingWork>()
  for (const { t, off } of seen.values()) {
    const w = works.get(t.work_id) ?? { id: t.work_id, title: t.work_title, booked: 0, waiting: 0, off: 0, next: null, next_when: null }
    if (off) w.off += 1
    else {
      w.booked += 1
      if (t.scheduled_for && (!w.next || String(t.scheduled_for) < String(w.next))) { w.next = t.scheduled_for; w.next_when = t.when ?? null }
    }
    if (t.answerable && (t.state === 'not_reviewed' || t.state === 'asked_again')) w.waiting += 1
    works.set(t.work_id, w)
  }
  return [...works.values()].sort((a, b) =>
    (a.id === 'other' ? 1 : 0) - (b.id === 'other' ? 1 : 0)
    // nothing booked goes after everything that is (said outright: a made-up "late" string sorted FIRST by locale)
    || (a.next ? 0 : 1) - (b.next ? 0 : 1)
    || (a.next && b.next ? (a.next < b.next ? -1 : a.next > b.next ? 1 : 0) : 0)
    || a.title.localeCompare(b.title))
}

/** A work's line under its name in the list: when it goes out, and how many. */
export function schedulingWorkLine(w: Pick<SchedulingWork, 'booked' | 'off' | 'next_when'>): string {
  const off = w.off ? `${w.off} off the schedule` : ''
  if (w.booked === 0) return off || 'Nothing booked'
  const when = w.next_when
    ? (w.booked === 1 ? `Posts ${w.next_when}` : `${w.booked} posts · next ${w.next_when}`)
    : `${w.booked} booked`
  return [when, off].filter(Boolean).join(' · ')
}

/**
 * One work's page: only ITS booked posts — drawn, like Your feed, in front of what is already posted (the owner,
 * 5 Oct 2026: by the work "the feed preview is not showing"). It used to drop the posted feed, so a work's post
 * stood alone and nobody could see how it would sit on the profile. Other works' booked posts stay off this page.
 */
export function profilesForWork(profiles: readonly NetworkProfile[], workId: string): NetworkProfile[] {
  return profiles
    .map(p => ({ ...p, booked: p.booked.filter(t => t.work_id === workId), off: p.off.filter(t => t.work_id === workId) }))
    .filter(p => p.booked.length + p.off.length > 0)
}

/** the one post these profiles hold between them, or null when there are none or several */
export function onlyPostOf(profiles: readonly NetworkProfile[]): string | null {
  const ids = new Set<string>()
  for (const p of profiles) for (const t of [...p.booked, ...p.off]) ids.add(t.post_id)
  return ids.size === 1 ? [...ids][0] : null
}

/** How many booked posts wait on the client's word — the tab's badge. */
export function schedulingWaiting(profiles: readonly NetworkProfile[]): number {
  const ids = new Set<string>()
  for (const p of profiles) for (const t of p.booked) if (t.answerable && (t.state === 'not_reviewed' || t.state === 'asked_again')) ids.add(t.post_id)
  for (const p of profiles) for (const t of p.off) if (t.answerable) ids.add(t.post_id)
  return ids.size
}
