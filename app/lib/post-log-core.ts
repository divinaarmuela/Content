/**
 * THE POST'S LOG, THE PARTS THAT ARE DECIDED WITHOUT A DATABASE (the owner, 7 Dec 2026: "in the log mention where it
 * was approved from … and the log should say if it waits for client, posts anyway or no approval needed, and who
 * created the card").
 *
 * Why: Justin's "96" was refused on his portal, made again the next day, and approved ten minutes after it was booked.
 * The Log said "Approve — by The client" and nothing else, so nobody could tell whether that answer came through the
 * client's portal link or was recorded by somebody on the team, or what name had been typed with it. The portal link
 * has no login: the Log cannot say WHO pressed, and it says so, but it can say where the answer came from and the
 * name that came with it.
 */

import { mediaChangeLine, type MediaChangeRow } from './post-media-change-core'
import { IF_NO_ANSWER_WORDS, ifNoAnswerOf } from './one-portal-core'

/** every move that is the client's word on a post — given on their portal, or recorded for them by the team */
const CLIENT_ANSWERS: readonly string[] = [
  'client_ok', 'client_not_approved', 'client_ok_book', 'client_ok_some', 'client_no_some',
  'client_approve', 'client_ask_change', 'approve_for_client',
]

type NameOf = (id: string | null | undefined) => string | null | undefined
type Review = { at?: unknown; by?: unknown }

const list = (v: unknown): Review[] =>
  (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v as Record<string, unknown>) : [])
    .filter((x): x is Review => !!x && typeof x === 'object')

/** the name typed with the answer given at this moment, read off the post's own record of it */
function nameTyped(at: string | null | undefined, post: { client_reviews?: unknown; client_review?: unknown; client_review_by?: unknown }): string | null {
  if (!at) return null
  const all = [...list(post.client_reviews), ...list(post.client_review ? [post.client_review] : []), ...list(post.client_review_by)]
  const by = all.find(r => r.at === at)?.by
  const name = typeof by === 'string' ? by.trim() : ''
  // "the client" is what the engine writes when no name came with the answer: not a name
  return name && name !== 'the client' ? name : null
}

/**
 * SHORT, AND STILL TRUE (15 Dec 2026, of "From the client’s portal link. Name typed: Anthony. The link has no login,
 * so anyone holding it can answer.": "why can't it just say Anthony approved from the portal"). The name now stands
 * where "The client" stood, and the line under it says only where it was answered — the team already knows the portal has no login
 * (the same day: "why no login mentioned for what they already know").
 */
export const PORTAL_NAMED = 'On the client portal.'
export const PORTAL_UNNAMED = 'On the client portal. No name was typed.'

/** who the Log names for a move: a typed name reads "Anthony (the client)"; null when this is not a portal answer with a name */
export function clientAnswerBy(
  event: { action?: string | null; actor_id?: string | null; at?: string | null },
  post: { client_reviews?: unknown; client_review?: unknown; client_review_by?: unknown },
): string | null {
  if (event.actor_id || !CLIENT_ANSWERS.includes(String(event.action ?? ''))) return null
  const typed = nameTyped(event.at, post)
  return typed ? `${typed} (the client)` : null
}

/**
 * WHERE A CLIENT ANSWER CAME FROM, in one line under the move — or null for a move that is not a client answer.
 * An answer with no team member behind it came through the client's portal link; one a team member made in MD App
 * is named as theirs and never passed off as the client's own.
 */
export function answerWhere(
  event: { action?: string | null; actor_id?: string | null; hat?: string | null; at?: string | null },
  post: { client_reviews?: unknown; client_review?: unknown; client_review_by?: unknown },
  nameOf: NameOf,
): string | null {
  if (!CLIENT_ANSWERS.includes(String(event.action ?? ''))) return null
  if (event.actor_id) {
    return `Recorded in MD App by ${nameOf(event.actor_id) || 'someone on the team'}, for the client. Not from the client’s portal.`
  }
  return nameTyped(event.at, post) ? PORTAL_NAMED : PORTAL_UNNAMED
}

/**
 * THE TOP OF THE LOG: who made the post and when, and what happens if the client has not approved — in the same
 * words the post window's own choice uses. The setting is null for a client who is not asked at all (not on the one
 * portal, or MD Media posting for itself).
 */
export function logSummary(
  row: { created_by?: unknown; created_at?: unknown; if_no_answer?: unknown },
  opts: { nameOf: NameOf; asksClient: boolean },
): { made_by: string | null; made_at: string | null; if_no_answer: string | null } {
  const maker = typeof row.created_by === 'string' ? row.created_by : null
  return {
    made_by: (maker ? opts.nameOf(maker) : null) || null,
    made_at: typeof row.created_at === 'string' && row.created_at ? row.created_at : null,
    if_no_answer: opts.asksClient ? IF_NO_ANSWER_WORDS[ifNoAnswerOf(row)] : null,
  }
}

/**
 * THE MEDIA CHANGES, AS LOG ROWS (21 Dec 2026): who (the team member's name, "The app" for an automatic one), when,
 * and the words — oldest first by time, then by the move they rode on.
 */
export function mediaLogRows(
  rows: readonly MediaChangeRow[], nameOf: (id: string | null | undefined) => string | null,
): { rev: number; at: string; head: string; what: string; by: string; line: string }[] {
  return [...rows]
    .sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.rev - b.rev)
    .map(r => {
      const by = r.actor_id ? nameOf(r.actor_id) ?? 'Someone on the team' : 'The app'
      return { rev: r.rev, at: r.at, head: r.head, what: r.what, by, line: mediaChangeLine(r.head, by, r.what) }
    })
}
