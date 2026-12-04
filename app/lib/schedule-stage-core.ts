/**
 * WHAT THE SCHEDULE PAGE SHOWS — pure, no I/O, no `server-only`.
 *
 * The posting rebuild, package P4 (29 Sep 2026). Read
 * docs/posting-rebuild/OWNER_DECISIONS.md decision 1 first: Schedule gets
 * APPROVED posts out. It shows Ready to post, Booked in, Posted, and the times
 * that were missed. It never approves anything and never shows a post that is
 * still being approved — that is the Post approval page's job.
 *
 * Every word and every colour here comes from the one list in
 * `post-stage-core` (STAGE_WORDS, MISSED_LABEL, postedWords, waitingOn). This
 * file only decides which of those words a tile wears, and it reads nothing
 * but the post's own `stage` and records. It never reads the edit card, the
 * publish job or the old `status` column — that mix-up is what drew a draft as
 * "Approved" (audit S2) and a live post as not posted (audit S5).
 *
 * Why its own file and not `social-schedule-core`: `post-stage-core` imports
 * the composition rule from `social-schedule-core`, so putting this there
 * would make the two import each other.
 */

import {
  MISSED_LABEL, MISSED_TONE, STAGE_LABEL, STAGE_TONE, SCHEDULE_LANES, WAITING_FOR_CLIENT, waitingForClient, waitingForClientWords, HELD_FOR_CLIENT, heldForClient,
  failedNetworks, liveNetworks, lostChannels, postActions, postedWords, slotMissed, waitingOn,
  type AccountRef, type NowLike, type OfferedAction, type PostHat, type PostStage, type PostState, type StageTone,
} from './post-stage-core'
import { networkName } from './publish-core'

/* ── which posts this page shows ────────────────────────────────────────── */

/** The stages the calendar draws: Ready to post, Booked in, Posted (decision 1). */
export const SCHEDULE_STAGES: readonly PostStage[] = SCHEDULE_LANES.flatMap(l => l.stages)

/** Is this a stage the week, the month, the preview and the stories draw? */
export function showsOnSchedule(stage: PostStage): boolean {
  return SCHEDULE_STAGES.includes(stage)
}

/** Still on the approval road — shown on Post approval, only counted here. */
export const BEING_APPROVED: readonly PostStage[] = ['draft', 'quality_check', 'with_client']

/* ── what one tile says ─────────────────────────────────────────────────── */

export type NetworkLine = {
  platform: string
  /** "Instagram" */
  network: string
  /** "Went out", "Did not go out", "Booked in", "No answer yet" */
  label: string
  tone: 'done' | 'trouble' | 'waiting'
  /** the live link on that network, when it gave one */
  url: string | null
  /** why it did not go out, in the network's words */
  error: string | null
}

export type ScheduleFacts = {
  stage: PostStage
  /** the chip: "Ready to post", "Missed — needs a new time", "Posted on 1 of 2 — …" */
  label: string
  /** the colour the tile and the chip wear */
  tone: StageTone
  /** the posting time has gone while the post waited (decision 11) */
  missed: boolean
  /** the one line under the title: who it waits on, or what happened */
  line: string
  /**
   * Something that stops it going out, said out loud: a channel that is not
   * connected, or why it came back from the schedule. Drawn as a red "!" on
   * the tile and as text in the List — never only in a hover title (audit S13).
   */
  alert: string | null
  /** what each network did, once it was booked (audit S15) */
  networks: NetworkLine[]
  /** went out on some networks and not on others (audit S7) */
  partial: boolean
  /** any network posts it as a story (audit S3) */
  story: boolean
}

/** The networks a post goes to, in its channel order, each once — plus any that answered (the card's `cardNetworks` does not). */
function outcomeNetworks(post: Pick<PostState, 'channels' | 'outcomes'>, accounts: readonly AccountRef[]): string[] {
  const byId = new Map(accounts.map(a => [a.id, a.platform]))
  const out: string[] = []
  for (const id of post.channels) {
    const p = byId.get(id)
    if (p && !out.includes(p)) out.push(p)
  }
  // a network that answered but whose account has since gone still gets its line
  for (const p of Object.keys(post.outcomes)) if (!out.includes(p)) out.push(p)
  return out
}

/**
 * WHAT EACH NETWORK DID, from the post's own `outcomes` — the one record the
 * publish recorder writes. 'duplicate' means the network says it is already
 * live, so it went out (audit S5). Before a post is booked there is nothing to
 * say per network, so the list is empty.
 */
export function networkLines(post: Pick<PostState, 'stage' | 'channels' | 'outcomes'>, accounts: readonly AccountRef[]): NetworkLine[] {
  if (post.stage !== 'booked' && post.stage !== 'posted') return []
  return outcomeNetworks(post, accounts).map(platform => {
    const o = post.outcomes[platform]
    const base = { platform, network: networkName(platform), url: o?.url ?? null, error: null as string | null }
    if (o?.status === 'published') return { ...base, label: 'Went out', tone: 'done' as const }
    if (o?.status === 'duplicate') return { ...base, label: 'Went out — it was already live', tone: 'done' as const }
    if (o?.status === 'failed') return { ...base, label: 'Did not go out', tone: 'trouble' as const, error: o.error }
    // no answer yet: booked means it is waiting its turn; posted means the
    // network never said — never "scheduled" beside "Posted" (audit S15)
    return { ...base, url: null, label: post.stage === 'booked' ? 'Booked in' : 'No answer yet', tone: 'waiting' as const }
  })
}

/** Does any network post this as a story? Read per network, not off the edit card (audit S3). */
export function isStory(post: Pick<PostState, 'per_channel' | 'channels'>): boolean {
  // only the channels the post still goes to: settings left behind by a
  // channel that was taken off do not make it a story
  return post.channels.some(id => post.per_channel[id]?.kind === 'story')
}

const joinNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * One tile's facts, now. The clock is passed in, so a page that ticks every
 * minute redraws a time that has just been missed (audit S12).
 */
export function scheduleFacts(post: PostState, accounts: readonly AccountRef[], now: NowLike): ScheduleFacts {
  const missed = slotMissed(post, now)
  const live = liveNetworks(post)
  const failed = failedNetworks(post)
  const partial = post.stage === 'posted' && live.length > 0 && failed.length > 0
  const going = post.stage === 'ready' || post.stage === 'booked'
  const lost = going ? lostChannels(post, accounts) : []

  const alerts: string[] = []
  if (lost.length > 0) {
    alerts.push(`${joinNames(lost)} ${lost.length === 1 ? 'is' : 'are'} not connected — this will not go out until ${lost.length === 1 ? 'it is' : 'they are'} reconnected.`)
  }
  // why it came back from the schedule (a failed booking, or nothing went out)
  if (post.stage === 'ready' && post.problem) alerts.push(post.problem)

  const holding = waitingForClient(post)
  const label = missed ? MISSED_LABEL
    : post.stage === 'posted' ? postedWords(post)
      : holding ? waitingForClientWords(post).label
        : heldForClient(post) ? HELD_FOR_CLIENT.label
        : STAGE_LABEL[post.stage]

  const tone: StageTone = missed || alerts.length > 0 ? MISSED_TONE
    // live somewhere is good news with a gap in it — amber, never red (audit S7)
    : partial ? 'amber'
      : holding ? WAITING_FOR_CLIENT.tone
        : STAGE_TONE[post.stage]

  return {
    stage: post.stage,
    label,
    tone,
    missed,
    line: holding && !missed ? waitingForClientWords(post).meaning : waitingOn(post, now).line,
    alert: alerts.length > 0 ? alerts.join(' ') : null,
    networks: networkLines(post, accounts),
    partial,
    story: isStory(post),
  }
}

/* ── what a person may do to it from here ───────────────────────────────── */

const MOVE_REFUSAL: Partial<Record<PostStage, string>> = {
  posted: 'This post has already gone out, so it cannot be moved',
  cancelled: 'This post was cancelled — Re-book it to give it a new time',
  draft: 'This post is still being approved — its time is set on Post approval',
  quality_check: 'This post is still being approved — its time is set on Post approval',
  with_client: 'This post is still being approved — its time is set on Post approval',
}

/**
 * MAY THIS TILE BE DRAGGED TO A NEW TIME? A drag is the "Change time" move
 * (T13/T15) and nothing else, so the answer is `postActions`' own: the same
 * list that draws the window's buttons. Null when it may; else the sentence.
 */
export function moveBlockReason(post: PostState, hats: readonly PostHat[], now: NowLike): string | null {
  const stop = MOVE_REFUSAL[post.stage]
  if (stop) return stop
  const acts = postActions(post, hats, now)
  const change = [acts.primary, ...acts.secondary].find(a => a?.action === 'change_time')
  if (!change) return 'Only a scheduler, an account manager or a super admin can move a post'
  return change.blocked
}

/**
 * THE BIN. `postActions`' danger action and nothing else: "Delete draft" on a
 * draft that was never sent — the row goes (T23) — and "Cancel post" anywhere
 * else (T20). A bin that says Delete and then cancels is audit S1.
 */
export function binAction(post: PostState, hats: readonly PostHat[], now: NowLike): OfferedAction | null {
  return postActions(post, hats, now).danger
}

/* ── the counts, the lists and the feed ─────────────────────────────────── */

type Counted = { stage: PostStage; facts: Pick<ScheduleFacts, 'missed'> }

export type ScheduleCounts = { ready: number; booked: number; posted: number; missed: number; beingApproved: number; drafts: number; cancelled: number }

/** The numbers above the calendar — every one counted off the stage (audit B12). */
export function scheduleCounts(rows: readonly Counted[]): ScheduleCounts {
  const out: ScheduleCounts = { ready: 0, booked: 0, posted: 0, missed: 0, beingApproved: 0, drafts: 0, cancelled: 0 }
  for (const r of rows) {
    if (r.stage === 'ready') out.ready++
    if (r.stage === 'booked') out.booked++
    if (r.stage === 'posted') out.posted++
    if (r.facts.missed && showsOnSchedule(r.stage)) out.missed++
    // a draft has its own line ("Drafts") and has not gone to anyone yet — counting it here too made one draft read
    // "Being approved · 1" with nothing out for approval (Justin's Schedule, 30 Sep 2026)
    if (BEING_APPROVED.includes(r.stage) && r.stage !== 'draft') out.beingApproved++
    if (r.stage === 'draft') out.drafts++
    if (r.stage === 'cancelled') out.cancelled++
  }
  return out
}

/* ── posts and stories, counted apart ───────────────────────────────────── */

/**
 * STORIES ARE NOT A DELIVERABLE (the team, via the owner, 25 Nov 2026: "to make sure we count deliverables can we
 * not include stories as posted … have 2 tabs, filter out stories … Another tab for posts, then in there total of
 * how many graphics vs reels posted"). The Schedule has two tabs. A post is on Stories when any network posts it as
 * a Story (`isStory`, already on every tile's facts); everything else is on Posts. The calendar, the list and every
 * number above them are the open tab's own, so "Posted" on Posts is what counts towards the month.
 */
export const KIND_TABS = ['posts', 'stories'] as const
export type KindTab = (typeof KIND_TABS)[number]
export const KIND_TAB_LABEL: Record<KindTab, string> = { posts: 'Posts', stories: 'Stories' }

type Kinded = { facts: Pick<ScheduleFacts, 'story'> }

export function kindTabOf(row: Kinded): KindTab {
  return row.facts.story ? 'stories' : 'posts'
}
export function onKindTab(row: Kinded, tab: KindTab): boolean {
  return kindTabOf(row) === tab
}

export type KindTabCounts = Record<KindTab, { onSchedule: number; missed: number }>

/** What each tab holds on the schedule, and how many of those missed their time — a missed Story must not hide
 *  behind the Posts tab. */
export function kindTabCounts(rows: readonly (Kinded & Counted)[]): KindTabCounts {
  const out: KindTabCounts = { posts: { onSchedule: 0, missed: 0 }, stories: { onSchedule: 0, missed: 0 } }
  for (const r of rows) {
    if (!showsOnSchedule(r.stage)) continue
    const t = out[kindTabOf(r)]
    t.onSchedule++
    if (r.facts.missed) t.missed++
  }
  return out
}

/** How a post counts towards the month: a video in it makes it a Reel; pictures only — one or a carousel — a graphic. */
export function deliverableKind(slides: readonly { type?: string | null }[]): 'reel' | 'graphic' {
  return slides.some(sl => sl.type === 'video') ? 'reel' : 'graphic'
}

export type PostedMix = { reels: number; graphics: number }

/** Reels and graphics that WENT OUT among these rows. Never a Story. The page hands in the month on screen. */
export function postedMix(rows: readonly (Kinded & { stage: PostStage; slides: readonly { type?: string | null }[] })[]): PostedMix {
  const out: PostedMix = { reels: 0, graphics: 0 }
  for (const r of rows) {
    if (r.stage !== 'posted' || r.facts.story) continue
    if (deliverableKind(r.slides) === 'reel') out.reels++
    else out.graphics++
  }
  return out
}

export function postedMixWords(mix: PostedMix, month: string): string {
  if (mix.reels + mix.graphics === 0) return `Nothing posted in ${month} yet`
  return `Posted in ${month}: ${mix.reels} ${mix.reels === 1 ? 'Reel' : 'Reels'} · ${mix.graphics} ${mix.graphics === 1 ? 'graphic' : 'graphics'}`
}

/** The List's filters. The first four are the calendar; the last two are lists no grid draws. */
export const LIST_FILTERS = ['all', 'ready', 'booked', 'posted', 'missed', 'drafts', 'cancelled'] as const
export type ListFilter = (typeof LIST_FILTERS)[number]

export const LIST_FILTER_LABEL: Record<ListFilter, string> = {
  all: 'Everything on the schedule',
  ready: STAGE_LABEL.ready,
  booked: STAGE_LABEL.booked,
  posted: STAGE_LABEL.posted,
  missed: 'Missed',
  drafts: 'Drafts',
  cancelled: STAGE_LABEL.cancelled,
}

/** What the List shows under each filter. `all` is the calendar's posts only. */
export function matchesListFilter(row: Counted, filter: ListFilter): boolean {
  switch (filter) {
    case 'all': return showsOnSchedule(row.stage)
    case 'missed': return row.facts.missed && showsOnSchedule(row.stage)
    case 'drafts': return row.stage === 'draft'
    default: return row.stage === filter
  }
}

type PreviewRow = { stage: PostStage; channels: readonly string[]; scheduled_for?: string | null; per_channel?: unknown }

/**
 * THE FEED AS IT WILL LOOK: Instagram only, and only what is going out —
 * Ready to post and Booked in (audit S8). What already went out is drawn once,
 * from the account's own feed; only when that feed could not be read are the
 * posted ones drawn from here instead, so they are never shown twice.
 */
export function previewPosts<T extends PreviewRow>(rows: readonly T[], instagramIds: ReadonlySet<string>, feedShown: boolean): T[] {
  // A STORY TAKES NO PLACE IN THE FEED (the owner, 4 Dec 2026: "why does it include stories?" … "same with this page"):
  // a post that goes to the shown account as a story is left out; it is on the Stories list instead.
  return rows.filter(r =>
    r.channels.some(id => instagramIds.has(id) && (r.per_channel as Record<string, { kind?: string | null } | undefined> | null | undefined)?.[id]?.kind !== 'story')
    && (r.stage === 'ready' || r.stage === 'booked' || (r.stage === 'posted' && !feedShown)))
}

/* ── the media rail: what a piece's POSTS say about it ─────────────────── */

export const RAIL_ALREADY_POSTED = 'Already posted'
export const RAIL_BEING_APPROVED = 'Being approved'

export type RailStanding = {
  /** the words on the rail's card, from the posts' stages */
  label: string
  /** nothing left to post: the rail's "Approved, not yet posted" view leaves it out */
  used: boolean
}

/**
 * WHERE A PIECE STANDS, READ FROM ITS POSTS' STAGES (the owner's live test, 29 Sep 2026: "zz test 1"
 * had just POSTED and still sat under "Approved, not yet posted" as "Still being made" — the rail read
 * the edit card's old `content_items.status`, which a piece uploaded straight onto Schedule never
 * leaves, instead of the post).
 *
 * Null when the piece has no post that counts (none, or only cancelled ones): then the edit card's
 * own funnel is the truth, and the caller keeps it. Otherwise, over the posts that count:
 *   - any still in Draft, Quality check or With client → "Being approved";
 *   - else any Ready to post / Booked in → that stage's own words (approved, not yet out);
 *   - else every one has gone out → "Already posted", and the piece is used.
 */
export function railStanding(posts: readonly Pick<PostState, 'stage'>[]): RailStanding | null {
  const live = posts.filter(p => p.stage !== 'cancelled')
  if (live.length === 0) return null
  if (live.some(p => BEING_APPROVED.includes(p.stage))) return { label: RAIL_BEING_APPROVED, used: false }
  if (live.some(p => p.stage === 'ready')) return { label: STAGE_LABEL.ready, used: false }
  if (live.some(p => p.stage === 'booked')) return { label: STAGE_LABEL.booked, used: false }
  return { label: RAIL_ALREADY_POSTED, used: true }
}
