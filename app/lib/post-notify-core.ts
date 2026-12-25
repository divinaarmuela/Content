/**
 * EVERY POSTING EMAIL — the pure half (the posting rebuild, 29 Sep 2026; SPEC
 * §2.6/§7 row P7; the owner's decisions 11, 14 and 15). No I/O: the server
 * half is app/lib/post-notify.ts.
 *
 * What the audit taught, and the rule each lesson became here:
 *
 *   - V14 "The booking email goes out before the booking exists": managers were
 *     told a post was booked when the provider had refused it. RULE: an email
 *     reports a FACT, and the fact is read off the post AFTER the write landed
 *     (`factProblem`). No fact, no email — "Booked in" needs a booking with a
 *     job, not a press of Book.
 *   - V12 "Saving a draft emails the managers that it is being published": a
 *     draft emailed "Publishing now". RULE: only a move the table plans a
 *     notification for (or a move that hands the post to a named person) sends
 *     anything. A save sends nothing.
 *   - B8/W5 "Waiting on you" that nobody was told about. RULE (decision 14):
 *     every stage change that leaves the post with a named person tells that
 *     person (`nextPersonId`), and "the schedulers" means the post's own
 *     scheduler first, then the client's default schedulers — never the whole
 *     team.
 *   - P9 "waiting on you before anyone emailed it", and the owner's rule "never
 *     send any email to the client" (13 Sep) with its one exception, a
 *     manager's deliberate press (28 Sep): nothing here ever emails a client on
 *     its own. A move whose plan says "tell the client" tells the client's
 *     account managers instead, in words that ask them to pass it on. The only
 *     client email is the batched round a person sends (`clientRoundEmail`).
 *   - Research S4 / decision 15: one email per client per round, not one per
 *     post, pointing at the one link that lists everything waiting on them.
 */

import {
  APPROVAL_REMINDERS_MS, ROW_OF, approvalReminderTimes, STAGE_LABEL, STAGE_PAGE, approvalLine, approveByOf, failedNetworks,
  isPostAction, liveNetworks, postedWords, readPostState, waitingOn,
  type NotifyTarget, type PostAction, type PostEffect, type PostStage, type PostState,
} from './post-stage-core'
import { networkName } from './publish-core'
import { CLIENT_ANSWER_ACTIONS, CLIENT_ANSWER_INBOX, inboxPerson } from './client-answer-inbox-core'
import { POST_APPROVAL_BOARD } from './overview-links-core'

/* ── people ─────────────────────────────────────────────────────────────── */

export type TeamPerson = {
  id: string
  email: string
  name: string
  role: string
  active_status: boolean
  quality_reviewer?: boolean | null
}

/** Everyone a posting email could go to, as the server loaded them for ONE post's client. */
export type Roster = {
  /** team_users (the server may pass them all; the rules pick) */
  people: readonly TeamPerson[]
  /** team_user_clients: who is on this client */
  clientTeamIds: readonly string[]
  /** clients.default_scheduler_ids */
  defaultSchedulerIds: readonly string[]
}

const reachable = (p: TeamPerson | undefined | null): p is TeamPerson =>
  !!p && p.active_status === true && p.role !== 'client' && typeof p.email === 'string' && p.email.includes('@')

const isReviewer = (p: TeamPerson) => p.role === 'quality_checker' || p.quality_reviewer === true
const isManager = (p: TeamPerson) => p.role === 'account_manager' || p.role === 'super_admin'
const isScheduler = (p: TeamPerson) => p.role === 'scheduler' || p.role === 'general'

/**
 * Who a notify target names on THIS post. The actor is never told about their
 * own press; a client, an inactive person and an address-less row never are.
 *
 *   quality_checkers  the quality checkers (the role or the flag); with nobody
 *                     flagged, the super admins — they are the reviewer then
 *   account_managers  the account managers and super admins on this client
 *   team              the same (the booked email: "IF SOMETHING IS SCHEDULED,
 *                     NOTIFY THE AM", the owner, 9 Sep 2026) — minus a quality
 *                     reviewer who neither made the post nor is assigned it
 *   schedulers        AUTO-ASSIGN (decision 14): the one person the post is
 *                     assigned to; else the client's default schedulers; else
 *                     the post's maker; else the schedulers on the client
 *   person            that one person
 *   client            never the client: its account managers (see the header)
 */
export function recipientsFor(
  target: NotifyTarget,
  post: Pick<PostState, 'assigned_to' | 'created_by'>,
  roster: Roster,
  actorId: string | null,
  personId?: string | null,
): TeamPerson[] {
  const byId = new Map(roster.people.map(p => [p.id, p]))
  const onClient = new Set(roster.clientTeamIds)
  const all = roster.people.filter(reachable)
  const pick = (people: readonly (TeamPerson | undefined)[]) => {
    const seen = new Set<string>()
    return people.filter(reachable).filter(p => p.id !== actorId && !seen.has(p.id) && (seen.add(p.id), true))
  }
  switch (target) {
    case 'quality_checkers': {
      const flagged = all.filter(isReviewer)
      return pick(flagged.length > 0 ? flagged : all.filter(p => p.role === 'super_admin'))
    }
    case 'team':
      // A QUALITY REVIEWER IS NOT THE ACCOUNT MANAGER (the owner, 7 Dec 2026): she checks every post, so "Booked in"
      // for all of them was a third of her notifications. She hears it only for a post assigned to her or one she made.
      return pick(all.filter(p => isManager(p) && onClient.has(p.id)
        && (p.quality_reviewer !== true || p.id === post.assigned_to || p.id === post.created_by)))
    case 'account_managers':
    case 'client':
      return pick(all.filter(p => isManager(p) && onClient.has(p.id)))
    case 'person':
      return pick([byId.get(String(personId ?? ''))])
    case 'schedulers': {
      const assigned = pick([byId.get(String(post.assigned_to ?? ''))])
      if (assigned.length > 0) return assigned
      const defaults = pick(roster.defaultSchedulerIds.map(id => byId.get(id)))
      if (defaults.length > 0) return defaults
      const maker = pick([byId.get(String(post.created_by ?? ''))])
      if (maker.length > 0) return maker
      return pick(all.filter(p => isScheduler(p) && onClient.has(p.id)))
    }
  }
}

/* ── the fact an email reports ──────────────────────────────────────────── */

/**
 * Is the fact this move's email reports TRUE of the post as it now stands?
 * Null when it is; else why not, and no email goes. `post` is the row read
 * AFTER the claim landed (never the one the page sent), and `version` the
 * version the move acted on, so an email about version 2 is never sent once
 * the post has moved on to version 3.
 */
export function factProblem(action: PostAction | string, post: PostState, version?: number | null): string | null {
  if (!isPostAction(action)) return 'Not a posting move'
  const at = (s: PostStage) => (post.stage === s ? null : `The post is in ${STAGE_LABEL[post.stage]}, not ${STAGE_LABEL[s]}`)
  const sameVersion = () =>
    version == null || post.sent_version === version ? null : `The post is on version ${post.sent_version ?? 'none'} now, not ${version}`
  switch (action) {
    case 'send_to_qc':
      return at('quality_check') ?? sameVersion()
    case 'pass':
      return at('ready') ?? sameVersion()
        ?? (post.qc_pass?.version === post.sent_version ? null : 'This version has no quality-check pass')
    case 'pass_send_client':
    case 'send_to_client':
    case 'resend_new_time':
    case 'remind_client':
      return at('with_client') ?? sameVersion()
        ?? (post.client_send && post.client_send.version === post.sent_version ? null : 'Nothing reached the client for this version')
    case 'ask_change':
      return at('draft') ?? (post.changes_asked?.who === 'team' ? null : 'No change is asked by the team')
    case 'client_ask_change':
      return at('draft') ?? (post.changes_asked?.who === 'client' ? null : 'No change is asked by the client')
    case 'client_approve':
      return at('ready') ?? (post.approval?.hat === 'client' && post.approval.version === post.sent_version ? null : 'The client has not approved this version')
    case 'approve_for_client':
      return at('ready') ?? (post.approval?.on_behalf_of_client === true && post.approval.version === post.sent_version ? null : 'Nobody approved this version for the client')
    case 'team_decides':
      return at('ready') ?? (post.approval != null && post.approval.hat !== 'client' && !post.approval.on_behalf_of_client && post.approval.version === post.sent_version ? null : 'The team did not decide this version')
    case 'book':
    case 'schedule_direct':
    case 'post_now':
      // the press is not the booking: "Booked in" waits for booking_done (audit V14)
      return 'Booking is under way — the booked email waits until the booking exists'
    case 'booking_done':
      return at('booked') ?? (post.booking && !post.booking.pending && post.booking.job_ids.length > 0 ? null : 'There is no finished booking with a job')
    case 'booking_failed':
      return at('ready') ?? (post.booking == null && post.problem ? null : 'The post does not say why the booking failed')
    case 'change_time':
      return post.stage === 'ready' || post.stage === 'booked' ? null : `The post is in ${STAGE_LABEL[post.stage]}`
    case 'record_posted':
      return at('posted') ?? (failedNetworks(post).length === 0 && liveNetworks(post).length > 0 ? null : 'Not every network went out')
    case 'record_partial':
      return at('posted') ?? (failedNetworks(post).length > 0 && liveNetworks(post).length > 0 ? null : 'It did not go out in part')
    case 'record_failed':
      return at('ready') ?? (post.problem ? null : 'The post does not say what did not go out')
    // ONE PORTAL (docs/ONE_PORTAL_SPEC.md): the client's word is on the post before anyone is told about it
    case 'client_ok':
    case 'client_ok_book':
      return at('booked') ?? (post.client_review?.verdict === 'approved' ? null : 'The client has not approved it')
    case 'client_not_approved':
      return at('draft') ?? (post.client_review?.verdict === 'not_approved' ? null : 'The client has not said no')
    case 'hold_for_client':
      return at('ready') ?? (post.booking == null ? null : 'It is still booked')
    default: {
      const to = ROW_OF[action].to
      if (to === 'deleted') return 'The post is gone'
      return to === 'same' || to === post.stage ? null : `The post is in ${STAGE_LABEL[post.stage]}, not ${STAGE_LABEL[to]}`
    }
  }
}

/**
 * Does this raw `social_posts` row prove a booking? Null when it does. A
 * rebuilt row (it has a `stage`) must be Booked in with a finished booking that
 * holds a job; an older row must carry a publish job id. No row, a pending
 * booking, a failed one: no booking, so no "Booked in" email (audit V14).
 */
export function bookedFactProblem(row: Record<string, unknown> | null | undefined): string | null {
  if (!row) return 'No post to check'
  const state = readPostState(row)
  if (state) return factProblem('booking_done', state)
  const jobs = row.publish_job_ids
  const ids = Array.isArray(jobs) ? jobs : jobs && typeof jobs === 'object' ? Object.values(jobs) : []
  return ids.some(x => typeof x === 'string' && x.length > 0) ? null : 'The post has no publish job yet'
}

/**
 * THE MAKER OF A POST A SUPER ADMIN SCHEDULED (Schedule it, 29 Sep 2026): told once the booking exists
 * (on `booking_done`, never at the press — audit V14). Null when the press was not Schedule it, or the
 * super admin made the post themselves.
 */
export function scheduledDirectMaker(
  pressed: { action?: string | null; actor_id?: string | null } | null,
  post: Pick<PostState, 'created_by'>,
): string | null {
  if (pressed?.action !== 'schedule_direct' || !post.created_by) return null
  return post.created_by === pressed.actor_id ? null : post.created_by
}

/* ── who hears about one move ───────────────────────────────────────────── */

/** The named person the post is with after a stage change, when that is somebody other than the actor (decision 14). */
export function nextPersonId(
  move: { from: PostStage; to: PostStage | 'deleted' },
  post: PostState,
  actorId: string | null,
  now: string | number | Date,
): string | null {
  if (move.to === 'deleted' || move.from === move.to) return null
  const id = waitingOn(post, now).person_id
  return id && id !== actorId ? id : null
}

export type MoveEmail = {
  person: TeamPerson
  /** which of the plan's targets named them (the first that did) */
  target: NotifyTarget | 'next_person'
}

export type MoveEmailPlan =
  | { ok: true; emails: MoveEmail[] }
  | { ok: false; reason: string }

/**
 * Everyone who hears about one landed move, once each. The plan's notify
 * effects decide the audiences (post-stage-core `planPostTransition`); a stage
 * change that leaves the post with a named person adds that person. The fact
 * is checked first: when it is not true of the landed post, nobody hears.
 */
/** THE ONLY POSTING MOVES THAT SEND AN EMAIL, to anyone, super admins included (10 Dec 2026): the client said no or
 *  asked for a change (their comment is in it), the team's own Ask for a change, and a post that did not go through. A client's comment on its own is
 *  emailed from the portal's own route, not from here. */
export const EMAILED_MOVES: ReadonlySet<string> = new Set([
  // a post waiting for its quality check: the checker has to know (the owner, 10 Dec 2026: "that one needs")
  'send_to_qc',
  'client_not_approved', 'client_ask_change', 'ask_change',
  'booking_failed', 'record_failed', 'record_partial',
])

/** The client's own answers, every one emailed to the same group. An approval only when it came with a comment. */
const CLIENT_NO = new Set(['client_not_approved', 'client_ask_change'])
const CLIENT_YES = new Set(['client_ok', 'client_ok_book', 'client_ok_some', 'client_approve'])
export function isClientWord(action: string, note: string | null, post: Pick<PostState, 'client_review'>): boolean {
  if (CLIENT_NO.has(action)) return true
  if (!CLIENT_YES.has(action)) return false
  const said = (note ?? '').trim() || (post.client_review?.verdict === 'approved' ? String(post.client_review?.note ?? '').trim() : '')
  return said.length > 0
}

export function planMoveEmails(input: {
  action: PostAction | string
  from: PostStage
  to: PostStage | 'deleted'
  version: number | null
  effects: readonly PostEffect[]
  post: PostState
  roster: Roster
  actorId: string | null
  now: string | number | Date
  /** the address that hears every client answer (client-answer-inbox-core); null adds nobody */
  inbox?: string | null
  /** the note that came with the move — an approval WITH a comment is emailed, a plain one is not */
  note?: string | null
}): MoveEmailPlan {
  // ONLY WHAT NEEDS SOMEBODY IS EMAILED (the owner, 10 Dec 2026, after Raven: "I get flooded with notifications about
  // all the contents I've scheduled … only on contents that didn't push through" — "no more notifications for everyone
  // for this, including super admin" — "only not approved and comments okay"). 587 "Booked in" emails went out in the
  // week before. Every other move is still on the post, its Log and the board; it is just not an email.
  const clientWord = isClientWord(String(input.action), input.note ?? null, input.post)
  if (!EMAILED_MOVES.has(String(input.action)) && !clientWord) return { ok: true, emails: [] }
  // ONE GROUP HEARS EVERY WORD FROM THE CLIENT (the owner, 25 Dec 2026: "make everything here consistent", "also add
  // the approved with a comment"): not approved, a change asked, approved with a comment — the client's account
  // managers, the post's creator, whoever holds it, and the client-answer inbox. Same people for each.
  if (clientWord) {
    const problem = factProblem(input.action, input.post, input.version)
    if (problem) return { ok: false, reason: problem }
    const out: MoveEmail[] = []
    const seen = new Set<string>()
    const add = (people: TeamPerson[], target: MoveEmail['target']) => {
      for (const p of people) if (!seen.has(p.id)) { seen.add(p.id); out.push({ person: p, target }) }
    }
    const holder = input.post.assigned_to ?? input.post.created_by
    if (holder) add(recipientsFor('person', input.post, input.roster, input.actorId, holder), 'person')
    if (input.post.created_by && input.post.created_by !== holder) add(recipientsFor('person', input.post, input.roster, input.actorId, input.post.created_by), 'person')
    add(recipientsFor('account_managers', input.post, input.roster, input.actorId), 'account_managers')
    const inbox = inboxPerson(input.roster.people, input.inbox === undefined ? CLIENT_ANSWER_INBOX : input.inbox)
    if (inbox && reachable(inbox) && inbox.id !== input.actorId) add([inbox], 'account_managers')
    return { ok: true, emails: out }
  }
  const targets = input.effects.filter((e): e is Extract<PostEffect, { kind: 'notify' }> => e.kind === 'notify')
  const next = nextPersonId({ from: input.from, to: input.to }, input.post, input.actorId, input.now)
  if (targets.length === 0 && !next) return { ok: true, emails: [] }
  const problem = factProblem(input.action, input.post, input.version)
  if (problem) return { ok: false, reason: problem }
  const out: MoveEmail[] = []
  const seen = new Set<string>()
  const add = (people: TeamPerson[], target: MoveEmail['target']) => {
    for (const p of people) if (!seen.has(p.id)) { seen.add(p.id); out.push({ person: p, target }) }
  }
  // a named person first, so their email is the one that says it is theirs
  for (const t of targets.filter(t => t.to === 'person')) add(recipientsFor('person', input.post, input.roster, input.actorId, t.person_id), 'person')
  for (const t of targets.filter(t => t.to !== 'person')) add(recipientsFor(t.to, input.post, input.roster, input.actorId, t.person_id), t.to)
  if (next) add(recipientsFor('person', input.post, input.roster, input.actorId, next), 'next_person')
  // THE CLIENT'S OWN WORD ALSO GOES TO THE ONE INBOX, whatever client it is (the owner, 27 Nov 2026: "contact needs
  // notification when approved comments etc … yes for every client") — the email the account managers get
  if (CLIENT_ANSWER_ACTIONS.includes(String(input.action)) && out.length > 0) {
    const inbox = inboxPerson(input.roster.people, input.inbox === undefined ? CLIENT_ANSWER_INBOX : input.inbox)
    if (inbox && reachable(inbox) && inbox.id !== input.actorId) add([inbox], 'account_managers')
  }
  return { ok: true, emails: out }
}

/* ── the words ──────────────────────────────────────────────────────────── */

export type Words = {
  subject: string
  /** plain sentences; the server escapes each and wraps it in <p> */
  lines: string[]
  cta: string
}

export type WordsInput = {
  title: string
  /** who pressed it — a name, or "MD Media" for the app */
  actor: string
  /** the posting time, already in the client's zone ("Tue 30 Sep, 6:00 pm AEST") */
  when: string | null
  post: PostState
  /** the note that came with the move */
  note?: string | null
  /** the time before a change_time */
  previousWhen?: string | null
  /** the networks it goes out on, by platform ('instagram', 'linkedin') */
  networks?: readonly string[]
  /** the clock, for the "with you" line */
  now?: string | number | Date
  nameOf?: (id: string | null | undefined) => string | null | undefined
}

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
const atWhen = (when: string | null) => (when ? ` for ${when}` : '')
const quoted = (s: string | null | undefined) => (s && s.trim() ? `“${s.trim()}”` : '')

/**
 * The email for one landed move, to one audience. Short sentences: what
 * happened, then what the reader does next. Null when this move sends nothing
 * to this audience.
 */
export function moveWords(action: PostAction | string, target: MoveEmail['target'], w: WordsInput): Words | null {
  const { title, actor, when, post } = w
  const note = quoted(w.note)
  const nameOf = w.nameOf ?? (() => null)
  const v = post.sent_version
  switch (action) {
    case 'send_to_qc':
      return {
        subject: `Quality check: ${title}`,
        lines: [
          `${actor} sent ${title} for the quality check${v != null ? ` (version ${v})` : ''}.`,
          // one of a card's posts: the files were approved on the edit — the check is the post itself (1 Oct 2026)
          ...(post.batch ? ['Check the caption, the channels and the time — the files were checked and approved on the edit.'] : []),
          'Open it, then press Passed, or Ask for a change.',
        ],
        cta: 'Check the post',
      }
    case 'pass':
      return {
        subject: when ? `Passed — booking it: ${title}` : `Ready to post: ${title}`,
        // a pass with a time books itself (the owner, 30 Sep 2026) — the email said "Book it in" for a post already
        // booking (2 Oct 2026, the one portal walk); if the booking cannot be made, the booking-failed email says so
        lines: [`${actor} passed the quality check on ${title}. It is approved.`,
          when ? `It books itself${atWhen(when)} — nothing to do. If it cannot be booked, you will be told.` : 'It has no time yet — pick one and book it in on the Schedule page.'],
        cta: when ? 'See it' : 'Book it in',
      }
    case 'ask_change':
    case 'client_ask_change': {
      const who = action === 'client_ask_change' ? 'The client' : actor
      return {
        subject: action === 'client_ask_change' ? `The client asked for a change: ${title}` : `Change asked: ${title}`,
        lines: [
          `${who} asked for a change to ${title}${note ? `: ${note}` : '.'}`,
          target === 'person' || target === 'next_person' ? 'It is back in Draft with you. Make the change, then send it for quality check again.' : 'It is back in Draft.',
        ],
        cta: 'Make the change',
      }
    }
    case 'client_approve':
      return {
        subject: note ? `The client approved, with a comment: ${title}` : `The client approved: ${title}`,
        lines: [note ? `The client approved ${title}, and left a comment: ${note}` : `The client approved ${title}.`, `Book it in${atWhen(when)}.`],
        cta: 'Book it in',
      }
    case 'team_decides':
      return {
        subject: `The team approved: ${title}`,
        lines: [`${actor} approved ${title} without waiting for the client${post.approval?.note ? `: ${post.approval.note}` : '.'}`, `Book it in${atWhen(when)}.`],
        cta: 'Book it in',
      }
    case 'approve_for_client':
      return {
        subject: `Approved for the client: ${title}`,
        lines: [`${approvalLine(post.approval, nameOf) ?? `Approved by ${actor} for the client`}.`, `Book it in${atWhen(when)}.`],
        cta: 'Book it in',
      }
    case 'booking_done': {
      const nets = (w.networks ?? []).map(networkName)
      return {
        subject: `Booked in: ${title}${when ? ` — ${when}` : ''}`,
        lines: [
          `${title} is booked in. It goes out ${when ?? 'at its time'}${nets.length ? ` on ${joinNames(nets)}` : ''}.`,
          // a super admin's Schedule it says so, never as a pass
          ...(post.approval?.skipped_check ? [`${approvalLine(post.approval, nameOf)}.`] : []),
          'Nothing is needed from you. This is so you know.',
        ],
        cta: 'See it',
      }
    }
    case 'booking_failed':
      return {
        subject: `Not booked: ${title}`,
        lines: [`${title} could not be booked in. ${post.problem ?? ''}`.trim(), 'It is back in Ready to post. Pick a time and book it again.'],
        cta: 'Book it again',
      }
    case 'record_partial':
      return {
        subject: `Posted in part: ${title}`,
        lines: [`${title}: ${postedWords(post)}.`, 'Use Post the missing networks to send the rest.'],
        cta: 'Post the rest',
      }
    case 'record_failed':
      return {
        subject: `Did not go out: ${title}`,
        lines: [`${title} did not go out. ${post.problem ?? ''}`.trim(), 'It is back in Ready to post. Pick a time and book it again.'],
        cta: 'Book it again',
      }
    // ── ONE PORTAL (docs/ONE_PORTAL_SPEC.md) ──
    case 'client_ok':
    case 'client_ok_book': {
      const who = post.client_review?.by && post.client_review.by !== 'the client' ? post.client_review.by : 'The client'
      const said = post.client_review?.verdict === 'approved' ? quoted(post.client_review?.note ?? null) : null
      return {
        subject: said ? `The client approved, with a comment: ${title}` : `The client approved: ${title}`,
        lines: [
          said ? `${who} approved ${title} on their portal, and left a comment: ${said}` : `${who} approved ${title} on their portal.`,
          ...(said ? ['It still goes out at its time — make the change before then if it needs one.'] : []),
          action === 'client_ok_book'
            ? `It was waiting for them, so it is now booked for the next free time: ${when ?? 'its new time'}.`
            : w.previousWhen ? `It was due in under 15 minutes, so it moved to ${when}.` : 'It stays booked. Nothing is needed from you.',
        ],
        cta: 'See the post',
      }
    }
    case 'client_ok_some': {
      // one answer per platform (1 Dec 2026): approved on some, the others still to answer
      const by = Object.values(post.client_review_by ?? {}).sort((a, b) => b.at.localeCompare(a.at))[0]
      const who = by?.by && by.by !== 'the client' ? by.by : 'The client'
      const done = Object.keys(post.client_review_by ?? {}).filter(id => post.channels.includes(id)).length
      const said = quoted(w.note ?? null)
      return {
        subject: `The client approved ${done} of ${post.channels.length} platforms: ${title}`,
        lines: [
          `${who} approved ${title} on ${done} of its ${post.channels.length} platforms on their portal${said ? `, and left a comment: ${said}` : '.'}`,
          'The other platforms are still waiting for their answer. Open the post to see which.',
        ],
        cta: 'See the post',
      }
    }
    case 'client_not_approved': {
      const who = post.client_review?.by && post.client_review.by !== 'the client' ? post.client_review.by : 'The client'
      const said = quoted(post.client_review?.note ?? null)
      return {
        subject: `Not approved by the client: ${title}`,
        lines: [
          `${who} did not approve ${title}${said ? `: ${said}` : '.'}`,
          'It has been taken off the schedule and is back in Draft. Change it, then send it for quality check again — Team only, or Share with client.',
        ],
        cta: 'Make the change',
      }
    }
    case 'hold_for_client':
      return {
        subject: `Waiting for the client: ${title}`,
        lines: [
          `The client has not approved ${title}, and it was set to wait for them, so it has been taken off the schedule.`,
          'When they approve on their portal it is booked for the next free 15-minute slot. Chase them, or switch it to "Post anyway".',
        ],
        cta: 'See the post',
      }
    case 'change_time':
      if (target !== 'client') return null
      return {
        subject: `New time for a post the client approved: ${title}`,
        lines: [
          `${actor} moved ${title} to ${when ?? 'a new time'}.`,
          `The client approved it${w.previousWhen ? ` for ${w.previousWhen}` : ''}. Please tell them the new time — the app never emails a client on its own.`,
        ],
        cta: 'See the post',
      }
    default:
      if (target !== 'next_person') return null
      return {
        subject: `${title} is with you`,
        lines: [`${actor} moved ${title} to ${STAGE_LABEL[post.stage]}.`, waitingOn(post, w.now ?? new Date(), nameOf).line.replace(/\.?$/, '.')],
        cta: 'Open the post',
      }
  }
}

/* ── links ──────────────────────────────────────────────────────────────── */

/**
 * Where a team email opens the post: the page its stage belongs to (the
 * owner's decision 1). `?post=` opens the post window there (P3/P4/P5 read it).
 */
export function teamPostPath(post: Pick<PostState, 'id' | 'client_id' | 'stage'>): string {
  const id = encodeURIComponent(post.id)
  return STAGE_PAGE[post.stage] === 'schedule'
    ? `/dashboard/social/schedule?client=${encodeURIComponent(post.client_id)}&post=${id}`
    : `${POST_APPROVAL_BOARD}?post=${id}`
}

/* ── approve-by reminders (decision 11) ─────────────────────────────────── */

export type ReminderKind = keyof typeof APPROVAL_REMINDERS_MS

const msOf = (t: string | number | Date | null | undefined) =>
  t == null ? NaN : t instanceof Date ? t.getTime() : typeof t === 'number' ? t : new Date(t).getTime()

/**
 * Which reminder is due for a post with the client, now: the latest of "24
 * hours before" and "1 hour before" the approve-by time that has come, as long
 * as the approve-by time has not passed yet. A reminder whose moment came
 * BEFORE the post was sent is never due — a post sent three hours before its
 * approve-by gets the 1-hour reminder only, not a "24 hours left" that is not
 * true. Null when nothing is due.
 */
export function dueApprovalReminder(
  post: Pick<PostState, 'stage' | 'client_send' | 'scheduled_for'>,
  now: string | number | Date,
): { kind: ReminderKind; approve_by: string; version: number } | null {
  if (post.stage !== 'with_client' || !post.client_send) return null
  const by = approveByOf(post)
  const byMs = msOf(by)
  const n = msOf(now)
  const sent = msOf(post.client_send.at)
  if (!by || !Number.isFinite(byMs) || !Number.isFinite(n) || n >= byMs) return null
  const due = approvalReminderTimes(by)
    .find(r => msOf(r.at) <= n && (!Number.isFinite(sent) || msOf(r.at) > sent))
  return due ? { kind: due.kind, approve_by: by, version: post.client_send.version } : null
}

/** The reminder to the client's account managers. The client is never reminded by the app (see the header). */
export function reminderWords(kind: ReminderKind, w: { title: string; sentOn: string | null; approveBy: string; to: readonly string[] }): Words {
  const who = w.to.length > 0 ? joinNames(w.to) : 'the client'
  const left = kind === '24h' ? 'in 24 hours' : 'in 1 hour'
  return {
    subject: `The client has not answered yet: ${w.title}`,
    lines: [
      `${w.title} was sent to ${who}${w.sentOn ? ` on ${w.sentOn}` : ''}. They have not answered.`,
      `Their approval closes ${left}, at ${w.approveBy}.`,
      kind === '1h'
        ? 'Nudge them now. If they said yes another way, press Approve for the client. If nobody answers, the post will need a new time.'
        : 'Nudge them. If they said yes another way, press Approve for the client.',
    ],
    cta: 'Open the post',
  }
}

/* ── the client's round: one email per person per send ─────────────────── */

/** A short, stable hash (FNV-1a, two seeds) so a round's key stays short in the outbox. */
function shortHash(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

/**
 * One round = these posts at these versions. The same round pressed twice (a
 * retried request, a double click) is the same key, so the outbox sends it
 * once. A new version (an edit, a new time) is a new round.
 */
export function clientRoundKey(posts: readonly { id: string; version: number }[]): string {
  const parts = [...posts].map(p => `${p.id}v${p.version}`).sort()
  return `${parts.length}p-${shortHash(parts.join(','))}`
}

export type RoundPost = {
  id: string
  title: string
  /** the frozen version's words — never the working copy (audit P2) */
  caption: string
  /** the networks posting words of their own instead of `caption` */
  own_words?: readonly string[]
  when: string | null
  networks: readonly string[]
  link: string
  approve_by: string | null
}

/**
 * THE CLIENT'S EMAIL: one per person per round, however many posts are in it
 * (decision 15). It lists each post with its time and networks, and opens on
 * the one link that lists everything waiting on them. It reads as coming from
 * the person the client knows (the owner, 28 Sep 2026: "it should be from
 * Divina").
 */
export function clientRoundEmail(w: {
  clientName: string
  hello: string
  senderName: string
  posts: readonly RoundPost[]
  note?: string | null
  test?: boolean
  /** Remind the client: the same post(s), still waiting on their answer */
  reminder?: boolean
}): { subject: string; heading: string; lines: string[]; items: { title: string; lines: string[]; link: string }[]; cta: string } {
  const n = w.posts.length
  const one = n === 1 ? w.posts[0] : null
  const subject = (w.test ? `[Test — what ${w.clientName} gets] ` : '')
    + (w.reminder ? 'Reminder: ' : '')
    + (one ? `Your post is ready to approve: ${one.title}` : `${n} posts are ready for you to approve`)
  const byTimes = w.posts.map(p => p.approve_by).filter((x): x is string => !!x)
  const lines = [
    ...(w.test ? [`A test copy for you — exactly what ${w.clientName} receives. Nothing on the posts changes.`] : []),
    `Hi ${w.hello},`,
    w.reminder
      ? `A reminder from ${w.senderName}: ${one ? one.title : `${n} posts`} ${one ? 'is' : 'are'} still waiting for your answer before ${one ? 'it goes' : 'they go'} out.`
      : `${w.senderName} has sent you ${one ? one.title : `${n} posts`} to look over before ${one ? 'it goes' : 'they go'} out.`,
    ...(w.note && w.note.trim() ? [w.note.trim()] : []),
    `Open ${one ? 'it' : 'each one'} to see the post, then press Approve — or Ask for a change and tell us what to change.`,
    ...(byTimes.length > 0 ? [`Please answer by ${byTimes[0]}${byTimes.length > 1 && new Set(byTimes).size > 1 ? ' for the first one' : ''}.`] : []),
  ]
  const items = w.posts.map(p => ({
    title: p.title,
    lines: [
      ...(p.when ? [`Goes out ${p.when}${p.networks.length ? ` on ${joinNames(p.networks.map(networkName))}` : ''}.`] : []),
      ...(p.caption.trim() ? [p.caption.trim().length > 400 ? `${p.caption.trim().slice(0, 397).trimEnd()}…` : p.caption.trim()] : []),
      ...(p.own_words?.length ? [`${joinNames(p.own_words.map(networkName))} ${p.own_words.length === 1 ? 'has' : 'have'} different words. Open the post to see them.`] : []),
    ],
    link: p.link,
  }))
  return { subject, heading: one ? `Ready for your approval: ${one.title}` : `${n} posts ready for your approval`, lines, items, cta: one ? 'View and approve' : 'See everything waiting on you' }
}

/** What the person who pressed Send is told, from what actually happened to each address. */
export function roundOutcomeWords(results: readonly { email: string; result: string }[]): string {
  const sent = results.filter(r => r.result === 'sent' || r.result === 'duplicate').map(r => r.email)
  const failed = results.filter(r => r.result !== 'sent' && r.result !== 'duplicate').map(r => r.email)
  if (sent.length === 0) return `Nothing was sent — ${joinNames(failed)} could not be emailed. Nothing has changed on the post. Try again, or copy the link and send it yourself.`
  return `Emailed ${joinNames(sent)}.` + (failed.length ? ` Could not email ${joinNames(failed)} — send them the link yourself.` : '')
}

/* ── a post that did not go out: ONE email, one hour after (the owner, 25 Dec 2026) ── */

/** The failure moves that are told an hour later, never at the moment they land. */
export const FAILURE_MOVES: ReadonlySet<string> = new Set(['record_failed', 'record_partial'])
/** Moves that start a fresh attempt: a failure after one of these is a new failure, told again. */
const ATTEMPT_MOVES: ReadonlySet<string> = new Set(['book', 'schedule_direct', 'post_now', 'change_time', 'booking_done', 'client_ok_book'])
export const FAILURE_EMAIL_DELAY_MS = 60 * 60_000
/** Past this the sweep has missed its moment: say nothing rather than email an old failure (the six of Dec 2026). */
export const FAILURE_EMAIL_WINDOW_MS = 3 * 60 * 60_000

type FailureEvent = { post_id: string; rev: number; action: string; at: string }

/**
 * "Make it one hour after the failure and that's it" (the owner, 25 Dec 2026, after six old failures were emailed
 * every weekday morning). Per post: the FIRST failure since its last attempt, once it is an hour old and under three
 * hours old — a later record_partial of the same attempt is the same failure, so it is never told twice. The outbox
 * key is that event's rev, so a re-run of the sweep sends nothing new. Whether the post is still failed an hour on is
 * the caller's check, on the live row.
 */
export function failuresToTell<E extends FailureEvent>(events: readonly E[], now: Date): E[] {
  const byPost = new Map<string, E[]>()
  for (const e of events) {
    const list = byPost.get(e.post_id) ?? []
    list.push(e)
    byPost.set(e.post_id, list)
  }
  const out: E[] = []
  const t = now.getTime()
  for (const list of byPost.values()) {
    list.sort((a, b) => a.rev - b.rev)
    let lastAttempt = -1
    for (const e of list) if (ATTEMPT_MOVES.has(e.action)) lastAttempt = e.rev
    const first = list.find(e => e.rev > lastAttempt && FAILURE_MOVES.has(e.action))
    if (!first) continue
    const age = t - Date.parse(first.at)
    if (age >= FAILURE_EMAIL_DELAY_MS && age < FAILURE_EMAIL_WINDOW_MS) out.push(first)
  }
  return out
}
