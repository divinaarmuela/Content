import { STATUS_LABELS, type ItemStatus, ITEM_STATUSES } from './workflow-core'

/**
 * What a notification row SAYS, and where it GOES.
 *
 * The Notifications page printed the raw database event name under every
 * subject, in mono, uppercase: `job assigned`, `transition internal review`,
 * `batch wrapped`, `prospect auto ingested`. The last one is not English. And
 * only `content_item` rows were clickable, so every shoot, intake and lead
 * notification was a dead row — distinguishable only by a near-invisible
 * chevron.
 *
 * Both problems are data problems, so both are solved here, in a pure module
 * the page renders and the tests can sweep.
 */

const isStatus = (s: string): s is ItemStatus =>
  (ITEM_STATUSES as readonly string[]).includes(s)

/**
 * Split `transition_internal_review_approved_for_scheduling` into its two
 * statuses. The event name concatenates them with an underscore and both
 * halves contain underscores, so it can only be read by trying every status
 * as a prefix — which is exactly what the list is for.
 */
export function splitTransition(rest: string): { from: ItemStatus; to: ItemStatus } | null {
  for (const from of ITEM_STATUSES) {
    if (!rest.startsWith(`${from}_`)) continue
    const to = rest.slice(from.length + 1)
    if (isStatus(to)) return { from, to }
  }
  return null
}

/** Fixed events, in the recipient's words rather than the system's. */
const PLAIN: Record<string, string> = {
  job_assigned: 'Assigned to you',
  acknowledged: 'They have seen it and are on it',
  deadline_risk: 'A deadline is at risk',
  handed_over: 'Handed to you — with what they want done',
  schedule_handoff: 'Ready for you to schedule',
  publish_queued: 'Queued to go out',
  client_comment: 'The client left a comment',
  comment_assigned: 'Someone tagged you — waiting on you',
  approval_note: 'A note came with the approval',
  due_reminder: 'Due soon',
  prospect_auto_ingested: 'A new enquiry became a client',
  intake_submitted: 'A client filled in their intake form',
  shoot_proposed: 'A shoot date was proposed',
  shoot_confirmed_client: 'A shoot date was confirmed',
  shoot_cancelled_client: 'A shoot was cancelled',
  social_connect_invite: 'Asked to connect a social account',
  booking_new_team: 'Someone booked a session',
  booking_confirmed: 'A booking was confirmed',
  booking_paid_no_slot: 'A booking was paid but has no slot',
}

/**
 * One line of English for any event name. Unknown events fall back to the
 * subject line the email used, never to the raw enum: a word nobody wrote for
 * a person to read should not reach one.
 */
export function eventWords(eventType: string): string | null {
  if (PLAIN[eventType]) return PLAIN[eventType]

  if (eventType.startsWith('transition_')) {
    const pair = splitTransition(eventType.slice('transition_'.length))
    return pair ? `Moved to ${STATUS_LABELS[pair.to]}` : 'Moved to the next stage'
  }
  // shoots kept the database's old name for themselves ("batch")
  if (eventType.startsWith('batch_') || eventType.startsWith('shoot_')) {
    return 'A shoot moved on'
  }
  return null
}

/**
 * Where a row points. Every entity type gets a destination — a notification
 * you cannot open is a notification that wasted your attention.
 */
export function notificationHref(entityType: string, entityId: string, role?: string | null): string | null {
  // entity ids carry suffixes like "#v2" / "#<owner>" for dedupe
  const id = (entityId ?? '').split('#')[0]
  const isUuid = /^[0-9a-f-]{36}$/i.test(id)

  switch (entityType) {
    // the reader's own board with the card open (workflow-core.itemPath):
    // the bell knows no status, so everyone but a scheduler lands on the
    // Editor page, where the sheet opens any card by id
    case 'content_item': {
      if (!isUuid) return null
      // a note on a clip opens the clip page — the clip left, the comments right (18 Sep 2026)
      const clip = (entityId ?? '').split('#').find(p => p.startsWith('clip:'))?.slice(5) ?? ''
      if (clip && /^[A-Za-z0-9_-]{10,}$/.test(clip) && role !== 'scheduler') return `/dashboard/editor/${id}/video/${encodeURIComponent(clip)}`
      return `${role === 'scheduler' ? '/dashboard/scheduler' : '/dashboard/editor'}?card=${id}`
    }
    // a calendar note: the id is "<client id>#<note id>", the bell opens that
    // client's week (9 Sep 2026)
    case 'schedule_note': return isUuid ? `/dashboard/social/schedule?client=${id}` : null
    // an acquisition prompt opens the prospect it is about (21 Sep 2026)
    case 'prospect': return isUuid ? `/dashboard/leads/acquisition?prospect=${id}` : '/dashboard/leads/acquisition'
    case 'batch':
    case 'shoot': return isUuid ? `/dashboard/production/shoots/${id}` : null
    case 'shoot_proposal': return '/dashboard/production/proposals'
    case 'client': return isUuid ? `/dashboard/clients/${id}` : '/dashboard/clients'
    case 'intake': return isUuid ? `/dashboard/clients/${id}/intake` : '/dashboard/clients'
    case 'lead': return '/dashboard/leads'
    // a to-do opens on the To-dos page with its panel open (18 Oct 2026)
    case 'todo': return id ? `/dashboard/todos?task=${encodeURIComponent(id)}` : '/dashboard/todos'
    // a new form answer opens that form's Answers (22 Dec 2026)
    case 'form': return id ? `/dashboard/forms/${encodeURIComponent(id)}?tab=answers` : '/dashboard/forms'
    case 'booking': return '/dashboard/bookings'
    // a "reconnect" note opens the Schedule page, where the icon is (9 Sep 2026)
    case 'social_account': return String(entityId ?? '').includes('#health') ? '/dashboard/social/schedule' : (isUuid ? `/dashboard/social/${id}` : '/dashboard/social')
    default: return null
  }
}

/**
 * The failed-email badge used to read "email failed" with no explanation and
 * no retry, so the reader could not tell whether the client had been told.
 */
export const EMAIL_FAILED_WORDS = 'Email didn’t send — they haven’t been told'
