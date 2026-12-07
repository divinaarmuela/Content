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

export const PORTAL_NO_LOGIN = 'The link has no login, so anyone holding it can answer.'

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
  const typed = nameTyped(event.at, post)
  return `From the client’s portal link. ${typed ? `Name typed: ${typed}. ` : ''}${PORTAL_NO_LOGIN}`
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
