import 'server-only'
import { table } from '@/lib/db'
import type { ContentItem, ItemComment } from '@/lib/db-types'
import type { TeamUser } from './authz'
import { NOBODY_ASKED } from './asked-core'
import { filesAskedAbout } from './job-list-core'
import { logActivity, performTransition, type ContentItem as WorkflowItem } from './workflow'

/**
 * THE CLIENT ASKED FOR A CHANGE, SO THE EDITOR HAS IT (the owner, 24 Dec 2026: "make sure editors can also see client
 * comments", and the approved rebuild: a client's change goes straight to the editor, with the account manager told too).
 * It used to stop at "Client wants changes" until an account manager passed it on by hand. Called after the client's
 * own move has landed; it makes the next one, the same edge the manager's button makes, with the client's words on the
 * job and the files they wrote about named as the ones to replace. The move's own notice tells the editor.
 *
 * Returns whether the editor has it. A job nobody edits, or a move that does not go through, stays where it was, with
 * the account manager, as before: the client's answer is never lost or refused because of this step.
 */
export async function passToEditor(actor: TeamUser, item: ContentItem, words: string): Promise<boolean> {
  if (!item.owner_id || item.status !== 'client_changes_requested' || item.adhoc_post === true) return false
  const now = new Date().toISOString()
  try {
    const said = await table<ItemComment>('item_comments')
      .list({ by: { item_id: item.id } as never, where: r => r.visibility === 'client' }).catch(() => [] as ItemComment[])
    const named = filesAskedAbout(item as never, said)
    await performTransition(actor, item as unknown as WorkflowItem, 'revision_required', { grantedHats: ['account_manager'], note: words })
    await table<ContentItem>('content_items').update(item.id, {
      change_note: words, change_note_by: actor.id, change_note_at: now, change_assets: named, ...NOBODY_ASKED,
    } as never)
    await logActivity({
      actor, clientId: item.client_id, entityType: 'content_item', entityId: item.id,
      action: 'sent_back', detail: words.slice(0, 500),
    })
    return true
  } catch (e) {
    console.error('client change: could not pass it to the editor', e instanceof Error ? e.message : e)
    return false
  }
}
