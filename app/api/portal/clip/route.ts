import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { ContentItem } from '@/lib/db-types'
import { logActivity } from '../../../lib/workflow'
import { finalFilesOf } from '../../../lib/final-files-core'
import { draftApprovedSoFar } from '../../../lib/post-late'
import { announceItemChange } from '../../../lib/production-live'
import { portalActor, notifyManagersOfComment } from '../../../lib/portal-actor'
import { editingPortalItem } from '../../../lib/editing-portal'
import { isDriveId } from '../../../lib/files-core'
import { clipApprovalsOf, requestOrigin, withClipApproved, withClipUnapproved } from '../../../lib/clip-approvals-core'
import { reviewPath } from '../../../lib/video-review-core'

/**
 * THE CLIENT APPROVES ONE CLIP (the owner, 16 Sep 2026: "each video for the
 * client portal gets a nice Approved button, so the team sees which files
 * in Drive to work from"). A tick on the card, and the client's managers
 * told — never a move: the card stays where it is until the account
 * manager or a super admin logs the approval or sends it back for changes
 * ("even though the client approves all items it does not send back to
 * draft"). `undo` takes the tick back.
 */
export async function POST(req: Request) {
  return withRequestCache(async () => {
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    const token = String(body.token ?? '')
    const itemId = String(body.item ?? '')
    const fileId = String(body.file_id ?? '')
    const name = String(body.name ?? '').trim().slice(0, 200)
    const decision = body.decision === 'undo' ? 'undo' : 'approve'
    // ONE EMAIL FOR "APPROVE VERSION" (1 Oct 2026, the walk: one press sent the manager 7): the page ticks each clip
    // quietly and asks for one summary on the last — or none, when approving the piece sends its own
    const quiet = body.quiet === true
    const summaryOf = typeof body.summary_of === 'number' && body.summary_of > 1 ? Math.min(200, Math.floor(body.summary_of)) : null
    const authorName = String(body.author_name ?? '').replace(/["<>\r\n]/g, '').trim().slice(0, 60)
    if (!isDriveId(fileId)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    // A TICK IS SIGNED (the owner, 16 Sep 2026: "who clicked approve?" — an
    // unsigned press said only the client's name): the person's name is
    // required to approve, and the address and device are kept with it
    if (decision === 'approve' && !authorName) return NextResponse.json({ error: 'Add your name first, so the team knows who approved it' }, { status: 400 })
    const found = await editingPortalItem(token, itemId)
    if (!found) return NextResponse.json({ error: 'Invalid link' }, { status: 401 })
    const { owner, item } = found
    // THE CLIENT MAY CHANGE THEIR MIND AT ANY TIME (the owner, 22 Sep 2026): a tick, or taking one back, is a
    // note on the card and never a move, so it is taken whenever the link is open — with them or back with the
    // team. The team's card shows the ticks live.
    const client = owner.client
    const by = authorName || client.name
    const at = new Date().toISOString()
    const from = requestOrigin(req.headers)

    const current = clipApprovalsOf(item)
    const next = decision === 'approve'
      ? withClipApproved(current, { file_id: fileId, name, at, by, ip: from.ip, device: from.device })
      : withClipUnapproved(current, fileId)
    await table<ContentItem>('content_items').update(item.id, { clip_approvals: next, updated_at: at })

    const actor = await portalActor(client.id, client.name)
    // the row names the file and its version, so "What happened" can say which cut and link to it (22 Sep 2026)
    const version = finalFilesOf(item as never).find(f => f.id === fileId)?.version ?? null
    await logActivity({
      actor, clientId: client.id,
      entityType: 'content_item', entityId: item.id,
      action: decision === 'approve' ? 'clip_approved' : 'clip_unapproved',
      newValue: fileId,
      detail: decision === 'approve'
        ? `${name || fileId} approved by ${by} (${client.name})${version ? ` · Version ${version}` : ''} from ${from.ip ?? 'an unknown address'}`
        : `${name || fileId} — approval taken back by ${by} from ${from.ip ?? 'an unknown address'}`,
    })
    announceItemChange({ item_id: item.id, client_id: client.id, status: item.status, kind: 'updated' })
    if (decision === 'approve' && !quiet) {
      await notifyManagersOfComment({
        clientId: client.id,
        speaker: authorName ? `${authorName} · ${client.name}` : client.name,
        subjectTitle: summaryOf ? `${item.title} — all ${summaryOf} approved` : `${item.title} — a clip approved`,
        body: summaryOf
          ? `Approved all ${summaryOf} in this version. The card stays where it is until you log the approval or send it back.`
          : `Approved: ${name || 'a clip'} (${next.length} of the clips so far). The card stays where it is until you log the approval or send it back.`,
        dashboardPath: reviewPath(item.id, fileId, name || undefined),
        // …and whoever holds the card and whoever assigned it (the owner, 3 Oct 2026: "MD Media created the card too —
        // shouldn't she be notified as well?"): the account managers alone missed the person who made the card
        alsoUserIds: [(item as { owner_id?: string | null }).owner_id, (item as { assigned_by?: string | null }).assigned_by],
      }).catch(e => console.error('clip approval notify error:', e))
    }
    // handed over in part: this video goes to the same person (a quiet tick waits for the last one, or for the
    // piece's own approval, so they hear once)
    if (decision === 'approve' && !quiet) {
      await draftApprovedSoFar(actor as never, item.id).catch(e => console.error('late approval drafts failed:', e))
    }
    return NextResponse.json({ ok: true, approvals: next })
  } catch (e) {
    console.error('portal clip error:', e)
    return NextResponse.json({ error: 'Something went wrong — try again' }, { status: 500 })
  }
  })
}
