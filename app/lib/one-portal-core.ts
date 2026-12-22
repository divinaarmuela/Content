/**
 * ONE PORTAL, ONE LINK — the pure rules (docs/ONE_PORTAL_SPEC.md, the owner, 2 Oct 2026: "we don't wanna keep
 * sending them different links"). No I/O, no `server-only`: the page, the engine, the routes and the sweep all ask
 * these, so a screen and the server can never disagree.
 *
 *   - The switch: `clients.portal_one`. Off = today's portal and posting order, untouched.
 *   - The posting order with it on: Draft → quality check → BOOKED → the client answers on the Scheduling tab.
 *   - Not approved takes the post off; "Wait for the client" posts come off 15 minutes before an unanswered time;
 *     any answer inside the last 15 minutes moves the post to the next free 15-minute slot first (R8).
 */

import { MIN_LEAD_MS } from './social-schedule-core'
import type { PortalScope } from './portal-owner-core'

/* ── the switch ─────────────────────────────────────────────────────────── */

/** Is this client on the one portal (and the booked-first posting order)? Only an explicit true counts. */
export function onePortal(client: { portal_one?: unknown } | null | undefined): boolean {
  return client?.portal_one === true
}

/**
 * MD MEDIA'S OWN POSTS ARE NOT WAITING ON A CLIENT (the owner, 22 Oct 2026: "for posts that are md media there is no
 * such thing as wait for client or post anyway", "by default it should be scheduled"). The agency is its own client
 * here, so a booked MD Media post simply goes at its time — never taken off for want of an approval, and the card
 * draws no "If the client hasn't approved" choice.
 */
export const AGENCY_CLIENT_ID = '4801dfab-1843-4e78-9638-3284c37a2418'
export function isAgencyClient(clientId: unknown): boolean {
  return clientId === AGENCY_CLIENT_ID
}

/* ── the client's word on a booked post ─────────────────────────────────── */

/**
 * …AND A THIRD: NO APPROVAL NEEDED (the owner, 25 Nov 2026: "sometimes we don't want it to have client approval …
 * goes straight into their feed, booked, but not in the to-look-at row on their portal"; "50 need post anyway, which
 * is on their portal, 25 need wait for client and the other 254 no approval needed, which doesn't show in their
 * portal but only the feed"). Set on the post, not on the client. Such a post is booked and goes at its time; the
 * client sees it in their feed as scheduled and is never asked about it — no place in what waits on them, no
 * Approve or Not approved, no preview email naming it, no reminder, and it is never taken off for want of an answer.
 */
export type IfNoAnswer = 'post' | 'wait' | 'none'
export const IF_NO_ANSWER_CHOICES: readonly IfNoAnswer[] = ['post', 'wait', 'none']
export const IF_NO_ANSWER_WORDS: Record<IfNoAnswer, string> = {
  post: 'Post anyway',
  wait: 'Wait for the client',
  none: 'No approval needed',
}
/** what the team is told when they pick one */
export const IF_NO_ANSWER_SAID: Record<IfNoAnswer, string> = {
  post: 'It goes out at its time, approved or not',
  wait: 'It waits for the client — it comes off 15 minutes before its time unless they approve',
  none: 'No approval needed — the client sees it in their feed as scheduled, and is not asked about it',
}
export const IF_NO_ANSWER_REFUSAL = 'Choose "Post anyway", "Wait for the client" or "No approval needed".'
export function isIfNoAnswer(v: unknown): v is IfNoAnswer {
  return v === 'post' || v === 'wait' || v === 'none'
}
/** The team's choice for a post the client has not approved; unset is "post anyway" (the owner's default). */
export function ifNoAnswerOf(row: { if_no_answer?: unknown } | null | undefined): IfNoAnswer {
  return row?.if_no_answer === 'wait' ? 'wait' : row?.if_no_answer === 'none' ? 'none' : 'post'
}
/** Is the client asked about this post at all? Not when it needs no approval. */
export function clientIsAsked(row: { if_no_answer?: unknown } | null | undefined): boolean {
  return ifNoAnswerOf(row) !== 'none'
}

export type ClientVerdict = 'approved' | 'not_approved'
export type ClientReview = { version: number; verdict: ClientVerdict; note: string | null; by: string; at: string }
export type ReviewAsked = { version: number; at: string; by: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function readClientReview(v: unknown): ClientReview | null {
  if (!isObj(v)) return null
  const version = Number(v.version)
  const verdict = v.verdict === 'approved' || v.verdict === 'not_approved' ? v.verdict : null
  if (!Number.isInteger(version) || version < 1 || !verdict || typeof v.at !== 'string') return null
  return { version, verdict, note: typeof v.note === 'string' && v.note.trim() ? v.note : null, by: String(v.by ?? ''), at: v.at }
}

export function readReviewAsked(v: unknown): ReviewAsked | null {
  if (!isObj(v)) return null
  const version = Number(v.version)
  if (!Number.isInteger(version) || version < 1 || typeof v.at !== 'string') return null
  return { version, at: v.at, by: typeof v.by === 'string' ? v.by : null }
}

/**
 * Where the client's word stands on a post, as the tile and the team's chip say it:
 *   approved       — they approved (any version: a change after approval KEEPS it, R9)…
 *   asked_again    — …unless the team sent it to them again after that, for a newer version
 *   not_approved   — they said no (the post is off the schedule)
 *   not_reviewed   — booked, no word yet
 */
export type ReviewState = 'approved' | 'asked_again' | 'not_approved' | 'not_reviewed'
export function reviewState(post: { client_review?: unknown; review_asked?: unknown; sent_version?: unknown }): ReviewState {
  const r = readClientReview(post.client_review)
  const asked = readReviewAsked(post.review_asked)
  if (!r) return 'not_reviewed'
  // a no is about the version it was given on: once the team re-books a NEWER version, that one is unanswered
  // (2 Oct 2026, the walk: a fixed, re-booked post still read "Not approved — off the schedule")
  const sent = Number(post.sent_version)
  if (r.verdict === 'not_approved') return Number.isInteger(sent) && sent > r.version ? 'not_reviewed' : 'not_approved'
  if (asked && asked.version > r.version && asked.at > r.at) return 'asked_again'
  return 'approved'
}

/**
 * THE VERSION THE CLIENT SAID NO TO, ONCE A NEWER ONE HAS BEEN SENT — else null (the owner, 30 Nov 2026: a client had
 * not approved version 1, the team booked version 2, and the post window said "Not reviewed yet" in one place and
 * "Client: not approved" in another: "make sure it says client didnt approve version 1 as soon as we waiting for
 * approval … otherwise its confusing"). The no is history by then, and history is still worth saying.
 */
export function earlierNo(post: { client_review?: unknown; sent_version?: unknown }): number | null {
  const r = readClientReview(post.client_review)
  const sent = Number(post.sent_version)
  return r && r.verdict === 'not_approved' && Number.isInteger(sent) && sent > r.version ? r.version : null
}

/**
 * WHERE THE CLIENT STANDS, IN THE TEAM'S WORDS — one sentence for every place that says it, so two places on one
 * screen cannot disagree. A no names its version; a newer version sent after a no says what is waited for AND what
 * they said no to.
 */
export function clientStandingWords(post: { client_review?: unknown; review_asked?: unknown; sent_version?: unknown; if_no_answer?: unknown; channels?: readonly string[]; client_review_by?: unknown }): string {
  const r = readClientReview(post.client_review)
  const state = reviewState(post)
  if (state === 'not_approved' && r) return `Client didn’t approve version ${r.version}`
  if (state !== 'not_reviewed') return REVIEW_WORDS[state]
  // one answer per platform (1 Dec 2026): approved on some, the others still to answer
  if (Array.isArray(post.channels)) {
    const ok = approvedChannels({ channels: post.channels, client_review: post.client_review, client_review_by: post.client_review_by }).length
    if (ok > 0 && ok < post.channels.length) return `Client approved ${ok} of ${post.channels.length} platforms`
  }
  const choice = ifNoAnswerOf(post)
  const before = earlierNo(post)
  if (before == null) return choice === 'wait' ? 'Waiting for client' : choice === 'none' ? 'Client not asked' : REVIEW_WORDS.not_reviewed
  const sent = Number(post.sent_version)
  const now = choice === 'wait' ? `Waiting for client on version ${sent}` : choice === 'none' ? `Client not asked on version ${sent}` : `Version ${sent} not reviewed yet`
  return `${now} — they didn’t approve version ${before}`
}

export const REVIEW_WORDS: Record<ReviewState, string> = {
  approved: 'Approved',
  asked_again: 'Updated — have another look',
  not_approved: 'Not approved — off the schedule',
  not_reviewed: 'Not reviewed yet',
}
/** The same words on the client's portal — where a post that needs no approval is simply "Scheduled", never a
 *  thing they have not got round to. A yes they gave before it was switched is kept, and still shown. */
export function portalStateWords(tile: { state: ReviewState; no_approval?: boolean }): string {
  return tile.no_approval && (tile.state === 'not_reviewed' || tile.state === 'asked_again') ? 'Scheduled' : REVIEW_WORDS[tile.state]
}

/** The team side: was the post changed after the client approved it? (R9: the approval stands, the team is shown.) */
export function changedSinceApproval(post: { client_review?: unknown; sent_version?: unknown }): boolean {
  const r = readClientReview(post.client_review)
  const sent = Number(post.sent_version)
  return !!r && r.verdict === 'approved' && Number.isInteger(sent) && sent > r.version
}

/* ── the 15-minute slot (R8) ────────────────────────────────────────────── */

export const SLOT_MS = 15 * 60 * 1000

/** Inside the last 15 minutes before its time (or past it)? Then an answer moves it first. */
export function insideLastSlot(scheduledFor: string | null | undefined, nowMs: number): boolean {
  const t = Date.parse(String(scheduledFor ?? ''))
  return Number.isFinite(t) && t - nowMs < MIN_LEAD_MS
}

/**
 * THE NEXT FREE 15-MINUTE SLOT: the first quarter hour at least MIN_LEAD_MS from now that no other post on the
 * same channels already holds. `taken` are the other posts' times (ms) on any of this post's channels.
 */
export function nextFreeSlot(nowMs: number, taken: readonly number[] = []): number {
  const busy = new Set(taken.map(t => Math.floor(t / SLOT_MS)))
  let slot = Math.ceil((nowMs + MIN_LEAD_MS) / SLOT_MS)
  for (let i = 0; i < 96 && busy.has(slot); i++) slot += 1
  return slot * SLOT_MS
}

/* ── the client's answer: may it be given? ──────────────────────────────── */

export const ANSWER_STALE = 'This post was just updated — have a look again.'
export const ANSWER_LIVE = 'This has already been posted — your account manager has been told.'
export const ANSWER_NOTE_NEEDED = 'Say what should change, so the team can fix it.'
export const ANSWER_NOT_OPEN = 'This post is not waiting on you.'

/**
 * May the client give this answer now? null = yes. A booked post is answerable; so is a "wait" post that came off
 * unanswered (ready, its client_review empty) — approving it books the next slot. `version` is the frozen
 * version the client looked at.
 */
export function clientAnswerProblem(
  post: { stage: string; sent_version: number | null; if_no_answer?: unknown; client_review?: unknown },
  input: { version: number; verdict: ClientVerdict; note?: string | null },
  liveOn: readonly string[],
): string | null {
  // unanswered FOR THIS VERSION: an old no on an earlier version does not close it (2 Oct 2026, the live hold test)
  const state = reviewState(post)
  const heldWaiting = post.stage === 'ready' && ifNoAnswerOf(post) === 'wait' && (state === 'not_reviewed' || state === 'asked_again')
  if (post.stage === 'posted' || liveOn.length > 0) return ANSWER_LIVE
  // a post that needs no approval is not waiting on them (25 Nov 2026)
  if (!clientIsAsked(post)) return ANSWER_NOT_OPEN
  if (post.stage !== 'booked' && !heldWaiting) return ANSWER_NOT_OPEN
  if (post.sent_version == null || input.version !== post.sent_version) return ANSWER_STALE
  if (input.verdict === 'not_approved' && !String(input.note ?? '').trim()) return ANSWER_NOTE_NEEDED
  return null
}

/* ── one answer per platform ────────────────────────────────────────────── */

/**
 * ONE ANSWER PER PLATFORM (the owner, 1 Dec 2026: "a card will contain multiple social platforms … currently it
 * approves all three when we click approve, now we have to make sure they approve per platform … approve 2 and not
 * approve 1"). A post going to Instagram, Facebook and LinkedIn is still ONE post and one booking, so:
 *
 *   - an APPROVAL of some platforms is kept on the post, by channel (`client_review_by`). Once every platform is
 *     approved the post is approved as a whole (`client_review`), exactly as one press of Approve does today.
 *   - a NO on some platforms takes only those off: they become a post of their own, in Draft, with the client's
 *     note. The rest stay booked. A no is therefore never kept by channel — it is always the whole of some post.
 *   - a "Wait for the client" post with some platforms approved and some unanswered stays one card until 30 minutes
 *     before its time (`partialHoldDue`): the approved platforms go out, the unanswered ones come off as a post of
 *     their own that keeps waiting.
 */
export type ChannelReviews = Record<string, ClientReview>

export function readChannelReviews(v: unknown): ChannelReviews {
  const out: ChannelReviews = {}
  if (!isObj(v)) return out
  for (const [id, raw] of Object.entries(v)) {
    const r = readClientReview(raw)
    if (r && r.verdict === 'approved') out[id] = r
  }
  return out
}

type PlatformPost = { channels: readonly string[]; client_review?: unknown; client_review_by?: unknown }

/** The channels of this post the client has approved: all of them once the post is approved as a whole; otherwise
 *  the ones approved by name — unless the client has since said no to the whole post (a later no ends them). */
export function approvedChannels(post: PlatformPost): string[] {
  const whole = readClientReview(post.client_review)
  if (whole?.verdict === 'approved') return [...post.channels]
  const by = readChannelReviews(post.client_review_by)
  return post.channels.filter(id => !!by[id] && !(whole?.verdict === 'not_approved' && whole.at >= by[id].at))
}

/** The channels still without the client's yes. */
export function unapprovedChannels(post: PlatformPost): string[] {
  const ok = new Set(approvedChannels(post))
  return post.channels.filter(id => !ok.has(id))
}

/** Approved on some platforms and not (yet) on others. */
export function partlyApproved(post: PlatformPost): boolean {
  const ok = approvedChannels(post).length
  return ok > 0 && ok < post.channels.length
}

export const ANSWER_PLATFORMS = 'Choose which platforms your answer is for.'
export const ANSWER_ALL_PLATFORMS = 'That is every platform of this post — use the answer for the whole post.'

/** The channels an answer names, cleaned: only this post's, each once. */
export function answerChannels(post: { channels: readonly string[] }, channels: readonly string[] | null | undefined): string[] {
  const mine = new Set(post.channels)
  return [...new Set((channels ?? []).filter(id => typeof id === 'string' && mine.has(id)))]
}

/**
 * May the client answer for SOME of this post's platforms now? null = yes. The same door as an answer for the
 * whole post (`clientAnswerProblem`), plus: the platforms are this post's, and they are not all of them — an
 * answer for every platform is the whole post's answer, which has its own move.
 */
export function channelAnswerProblem(
  post: { stage: string; sent_version: number | null; channels: readonly string[]; if_no_answer?: unknown; client_review?: unknown },
  input: { version: number; verdict: ClientVerdict; note?: string | null; channels: readonly string[] | null | undefined },
  liveOn: readonly string[],
): string | null {
  const base = clientAnswerProblem(post, input, liveOn)
  if (base) return base
  const named = answerChannels(post, input.channels)
  if (named.length === 0) return ANSWER_PLATFORMS
  if (named.length >= post.channels.length) return ANSWER_ALL_PLATFORMS
  return null
}

/** How long before its time a partly approved "wait" post is settled: long enough to book the approved platforms
 *  again at the SAME time (the sweep runs every 10 minutes; a booking needs 15 minutes' notice). */
export const PARTIAL_HOLD_LEAD_MS = 30 * 60 * 1000

/** A "wait" post approved on some platforms only, 30 minutes from its time: the approved ones go, the rest come off. */
export function partialHoldDue(
  post: { stage: string; scheduled_for: string | null; channels: readonly string[]; if_no_answer?: unknown; client_review?: unknown; client_review_by?: unknown; client_id?: unknown },
  nowMs: number,
): boolean {
  if (post.stage !== 'booked' || ifNoAnswerOf(post) !== 'wait') return false
  if (isAgencyClient(post.client_id)) return false
  if (!partlyApproved(post)) return false
  const t = Date.parse(String(post.scheduled_for ?? ''))
  // …and still far enough out to book again: inside the last 15 minutes the ordinary hold takes the whole post off
  return Number.isFinite(t) && t - nowMs <= PARTIAL_HOLD_LEAD_MS && t - nowMs > MIN_LEAD_MS
}

/* ── the sweep: reminders and holds ─────────────────────────────────────── */

export const REMINDER_LEAD_MS = 24 * 60 * 60 * 1000

/**
 * The client reminder (R6, decided 2 Oct 2026): 24 h before the time, or at once when the post was asked later
 * than that. Only for a booked post the client was asked about and has not answered for that version; once per
 * version (the caller dedupes on `<post>#v<version>`).
 */
export function reminderDue(
  post: { stage: string; scheduled_for: string | null; client_review?: unknown; review_asked?: unknown; if_no_answer?: unknown },
  nowMs: number,
): boolean {
  if (post.stage !== 'booked' || !clientIsAsked(post)) return false
  const asked = readReviewAsked(post.review_asked)
  if (!asked) return false
  const r = readClientReview(post.client_review)
  if (r && r.version >= asked.version) return false
  const t = Date.parse(String(post.scheduled_for ?? ''))
  if (!Number.isFinite(t) || t <= nowMs) return false
  return nowMs >= t - REMINDER_LEAD_MS
}

/** A "wait" post with no approval, 15 minutes from its time: it comes off the schedule (R7). */
export function holdDue(
  post: { stage: string; scheduled_for: string | null; if_no_answer?: unknown; client_review?: unknown; client_id?: unknown },
  nowMs: number,
): boolean {
  if (post.stage !== 'booked' || ifNoAnswerOf(post) !== 'wait') return false
  if (isAgencyClient(post.client_id)) return false
  const r = readClientReview(post.client_review)
  if (r?.verdict === 'approved') return false
  const t = Date.parse(String(post.scheduled_for ?? ''))
  return Number.isFinite(t) && t - nowMs <= MIN_LEAD_MS
}

/* ── who sees what ──────────────────────────────────────────────────────── */

/**
 * A post on this portal: the business link sees every post not made from a person's piece; a person's link sees
 * only the posts made from their own pieces (decided 2 Oct 2026). `itemContact` is the source card's
 * for_contact_id (undefined when the post has no card).
 */
export function postOnPortal(itemContact: string | null | undefined, scope: PortalScope): boolean {
  const who = itemContact ?? null
  return scope.kind === 'business' ? who === null : who === scope.contactId
}

export type PortalTab = 'shoot' | 'editing' | 'designing' | 'scheduling' | 'boards' | 'forms' | 'reports' | 'brand' | 'documents'
export const PORTAL_TABS: readonly { key: PortalTab; label: string }[] = [
  { key: 'shoot', label: 'Shoot brief' },
  { key: 'editing', label: 'Editing' },
  { key: 'designing', label: 'Designing' },
  { key: 'scheduling', label: 'Scheduling' },
  // the boards the team shares with the client — their own tab (the owner, 2 Oct 2026: "yes 5th tab")
  { key: 'boards', label: 'Boards' },
  // intake forms and monthly updates (the owner, 2 Oct 2026: "usually we would have multiple intake forms" — their own tab)
  { key: 'forms', label: 'Forms' },
  // the monthly report, once the team shares it (Manal, via the owner, 5 Nov 2026)
  { key: 'reports', label: 'Reports' },
  // the client's brand guidelines, logos and brand files, and where they add more (the owner, 13 Nov 2026)
  { key: 'brand', label: 'Brand assets' },
  // Docs pages the team shared (22 Dec 2026: a tab like the others, not a separate page) — shown when there are any
  { key: 'documents', label: 'Documents' },
]
export function readTab(v: unknown): PortalTab {
  return PORTAL_TABS.some(t => t.key === v) ? (v as PortalTab) : 'scheduling'
}

/** Which tab a piece of work belongs in: graphics are Designing, every other edit is Editing. */
export function workTab(workKindSlug: string | null | undefined): 'editing' | 'designing' {
  return workKindSlug === 'graphics' ? 'designing' : 'editing'
}

/** The one link, opening a tab (and one thing in it). Every email after launch is built here. */
export function onePortalPath(token: string, tab?: PortalTab, id?: string | null): string {
  const q = new URLSearchParams()
  if (tab) q.set('tab', tab)
  if (id) q.set('id', id)
  const qs = q.toString()
  return `/portal/${encodeURIComponent(token)}/home${qs ? `?${qs}` : ''}`
}

/**
 * THE OLD LINKS (launch, docs/ONE_PORTAL_SPEC.md): every address a client of the one portal was ever sent — the
 * old portal, a shoot, its board, a team board, an edit, a piece, an approval, a post, the posts list — opens the
 * same thing inside the one link. A piece's tab comes from its work kind (graphics → Designing).
 */
export type OldPortalLink =
  | { kind: 'root' | 'posts' }
  | { kind: 'shoot' | 'board' | 'team-board' | 'post' | 'item' | 'edit' | 'approve'; id: string }

/** The portal address for a post: its own page on the Scheduling tab when the client is asked about it; the
 *  Scheduling tab itself when it needs no approval — there is nothing of that post's to open and answer. */
export function postPortalPath(token: string, post: { id: string; if_no_answer?: unknown }): string {
  return oldLinkTarget(token, clientIsAsked(post) ? { kind: 'post', id: post.id } : { kind: 'posts' })
}

export function oldLinkTarget(token: string, link: OldPortalLink, workKindSlug?: string | null): string {
  switch (link.kind) {
    case 'root': return onePortalPath(token)
    case 'posts': return onePortalPath(token, 'scheduling')
    case 'shoot':
    case 'board': return onePortalPath(token, 'shoot', link.id)
    case 'team-board': return onePortalPath(token, 'boards', link.id)
    case 'post': return `${onePortalPath(token, 'scheduling')}&post=${encodeURIComponent(link.id)}`
    case 'item':
    case 'edit':
    case 'approve': return onePortalPath(token, workTab(workKindSlug), link.id)
  }
}
