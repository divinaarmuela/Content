import 'server-only'
import { table } from '@/lib/db'
import type { ContentItem, TeamUser as TeamUserRow } from '@/lib/db-types'
import type { TeamUser } from './authz'
import { createBatchForCard } from './post-batch'
import { tickedFiles } from './post-batch-core'
import { logActivity } from './workflow'
import { notify, renderEmail, escapeHtml } from './mailer'
import { DASHBOARD_URL } from './app-url'

/**
 * SOME VIDEOS NOW, THE REST AS THEY ARE APPROVED (31 Dec 2026: "how about when a couple videos get approved and some
 * later but they already did Hand to").
 *
 * Hand to… on a part-approved card names who posts it (`content_items.posting_to`) and drafts the approved videos for
 * them. The card stays with the client. Every later tick calls this again: whatever is approved and not on a post yet
 * is drafted for the same person, who is told once. Each draft is claimed under its card, version and file, so
 * running it twice makes nothing twice.
 */
export async function draftApprovedSoFar(
  actor: TeamUser, itemId: string, opts: { note?: string } = {},
): Promise<{ made: number; problem: string | null }> {
  // read fresh: the tick that called this has just been written
  const item = await table<ContentItem>('content_items').get(itemId, { fresh: true })
  if (!item?.posting_to) return { made: 0, problem: null }
  const person = await table<TeamUserRow>('team_users').get(item.posting_to)
  if (!person || !person.active_status || person.role === 'client') return { made: 0, problem: 'The person posting this is no longer on the team' }
  const approved = tickedFiles(item)
  if (approved.approved.length === 0) return { made: 0, problem: null }
  const batch = await createBatchForCard(item as never, { scheduler: person.id, only: approved.approved.map(f => f.url) })
  if (!batch.ok) return { made: 0, problem: batch.reason }
  const ids = batch.madeIds ?? []
  if (ids.length === 0) return { made: 0, problem: null }
  const n = ids.length
  const drafts = `${n} draft post${n === 1 ? '' : 's'}`
  await logActivity({
    actor, clientId: item.client_id, entityType: 'content_item', entityId: item.id, action: 'posts_made',
    detail: `${n} approved ${n === 1 ? 'video' : 'videos'} sent to Post approval for ${person.name || person.email}${approved.waiting.length ? ` — ${approved.waiting.length} still waiting on the client` : ''}`,
  }).catch(() => undefined)
  if (person.id !== actor.id && person.email) {
    const note = opts.note?.trim()
    await notify({
      actorName: actor.name ?? null, actorEmail: actor.email ?? null,
      eventType: 'posts_handed', entityType: 'content_item', entityId: `${item.id}#posts#${ids.join(',').slice(-200)}`,
      recipientId: person.id, recipientEmail: person.email, clientId: item.client_id,
      subject: `${item.title} — ${drafts} on Post approval`,
      bodyHtml: renderEmail('Posts to make',
        `<p>The client approved ${n === 1 ? 'a video' : `${n} videos`} from <strong>${escapeHtml(item.title)}</strong>. ${drafts} ${n === 1 ? 'is' : 'are'} waiting for you on Post approval — add the caption, channels and time.</p>`
        + (approved.waiting.length ? `<p>${approved.waiting.length} more ${approved.waiting.length === 1 ? 'is' : 'are'} still waiting on the client. They come to you when they are approved.</p>` : '')
        + (note ? `<p><strong>What to do:</strong> ${escapeHtml(note)}</p>` : ''),
        'Open Post approval', `${DASHBOARD_URL}/dashboard/scheduler/board`),
    }).catch(e => console.error('[post-late] telling the person failed:', e instanceof Error ? e.message : e))
  }
  return { made: n, problem: null }
}
