import { deliverOnlyFor } from './deliver-only'
import { pendingHandIn } from './drive-handin-core'
import { DELIVERED_ACTION, DELIVERED_LINE, stageWordFor } from './deliver-only-core'
import 'server-only'
import { isQualityReviewer } from './identity-core'
import { afterResponse } from './after-response'
import { DbError, table } from '@/lib/db'
import { attachOne } from '@/lib/db-join'
import type {
  Approval, AssetVersion, Batch, ContentItem as ContentItemRow, ScheduleEntry,
  TeamUser as TeamUserRow, TeamUserClient, WorkflowActivity,
} from '@/lib/db-types'
import { notify, renderEmail, escapeHtml } from './mailer'
import {
  transitionSubject, whatHappensNext, longDate, OPEN_ITEM_CTA,
} from './email-voice-core'
import { AuthzError, type TeamUser } from './authz'
import { announceBatchChange, announceItemChange } from './production-live'
import { shouldAutoWrap } from './shoot-lifecycle-core'
import {
  actingRoles,
  checkTransitionAs,
  schedulerIdsOf,
  clientArrivalLine,
  versionSatisfiesSubmission,
  TRANSITIONS,
  TRANSITION_NOTIFICATIONS,
  CLIENT_LABELS,
  STATUS_LABELS,
  type ItemStatus,
  type Audience,
  type Hat,
  itemPath,
} from './workflow-core'
import { editingPortalPath, portalHasWork } from './editing-portal-core'
import { finalFilesOf, hasFinishedWork, liveFilesAt } from './final-files-core'
import { clientFrozenFor } from './edit-freeze-core'
import { withClientRound } from './editing-portal-core'
import { handInRound, roundOf } from './edit-round-core'
import { gradeReadyProblem, needsColourGrade } from './colour-grade-core'
import type { Role } from './identity-core'
import { systemMayMove } from './posting-card-core'
import { BATCH_TRANSITION_NOTIFICATIONS } from './batch-brief-core'
import { formatWithZone, safeZone, zoneAbbrev, zoneLabel } from './timezone-core'
import {
  BRIEF_STATUS_TURN,
  briefSatisfiesSubmission, checkBriefTaskTransitionAs, itemStatusLabel, SHOOT_BRIEF_SLUG,
} from './brief-task-core'
import { checkTaskTransitionAs, isInternalKind, taskStatusLabel, type KindShape } from './task-kind-core'
import { needsNewVersion } from './claim-core'
import { handoverSubject, tidyNote } from './hand-over-core'
import { askedPatch, NOBODY_ASKED } from './asked-core'
import { mirrorLatestVersionSoon } from './gdrive-mirror'
import { STAND_IN_MARK } from './card-history-core'
import { type RawAsset as WorkFile, rawAssetKind } from './raw-assets-core'
import type { Slide } from './version-files-core'
import { DASHBOARD_URL } from './app-url'
import { autoHandoverTargets } from './post-batch-core'

export type ContentItem = {
  id: string
  client_id: string
  batch_id: string | null
  title: string
  content_type: string
  status: ItemStatus
  owner_id: string | null
  /** whoever raised the card — the `creator` notification audience */
  assigned_by?: string | null
  caption: string | null
  client_approval_required: boolean
  current_version_number: number
  due_date?: string | null
  updated_at?: string | null
  raw_assets_url?: string | null
  brief_url?: string | null
  brief?: string | null
  raw_assets?: { url: string; name: string }[] | null
  /** schedulers this item was explicitly handed to (handoff route) */
  scheduler_ids?: string[] | null
}


/**
 * The audit trail's one writer.
 *
 * WHILE SOMEBODY IS ACTING AS SOMEBODY ELSE, BOTH NAMES ARE KEPT. The actor
 * stays the person being acted as, because the move really did happen to
 * their card and their queue and every card, count and permission reads it
 * that way. `acting_by` carries the real person's name alongside it, and the
 * history line renders as "Renee Yap (Tech MD acting as them)" — an audit
 * trail that can hide who pressed the button is not an audit trail.
 *
 * It is a plain extra field on the row rather than a schema change: the
 * Realtime Database stores what it is given, `logActivity` is the only
 * writer, and the readers spread the row straight through. Nothing in the
 * pure `workflow-core` sees it at all.
 */
export async function logActivity(input: {
  actor: TeamUser | null
  clientId?: string | null
  entityType: string
  entityId: string
  action: string
  oldValue?: string
  newValue?: string
  detail?: string
}) {
  const actingBy = input.actor?.acting_for
  await table('workflow_activity').insert({
    actor_id: input.actor?.id ?? null,
    client_id: input.clientId ?? null,
    entity_type: input.entityType,
    entity_id: input.entityId,
    action: input.action,
    old_value: input.oldValue ?? null,
    new_value: input.newValue ?? null,
    detail: input.detail ?? null,
    ...(actingBy ? { acting_by: actingBy.name || actingBy.email } : {}),
  })
}

/** Resolve a notification audience to concrete active people for a client. */
async function resolveAudience(audience: Audience, item: ContentItem): Promise<{ id: string; email: string; name: string }[]> {
  switch (audience) {
    case 'owner_editor': {
      if (!item.owner_id) return []
      const owner = await table<TeamUserRow>('team_users').get(item.owner_id)
      return owner && owner.active_status ? [owner] : []
    }
    case 'account_managers': {
      const links = await table<TeamUserClient>('team_user_clients')
        .list({ by: { client_id: item.client_id } })
      const joined = await attachOne(links, 'team_user_id', 'team_users',
        ['id', 'email', 'name', 'role', 'active_status'])
      const ams = joined
        .map(r => r.team_users as unknown as { id: string; email: string; name: string; role: string; active_status: boolean } | null)
        // anyone ASSIGNED as this client's manager hears about it — a super
        // admin who manages a client is still its account manager
        .filter((u): u is { id: string; email: string; name: string; role: string; active_status: boolean } =>
          !!u && (u.role === 'account_manager' || u.role === 'super_admin') && u.active_status)
      if (ams.length > 0) return ams
      // fall back to super admins so nothing goes unnoticed on unassigned clients
      return table<TeamUserRow>('team_users')
        .list({ where: u => u.role === 'super_admin' && u.active_status })
    }
    case 'schedulers': {
      // A CARD OWNED BY A GENERAL USER IS THEIRS TO BOOK IN (the owner, 9 Sep
      // 2026: "if she does the task make sure it's her who gets the
      // notification when things move, and not a scheduler")
      const own = await generalOwnerOf(item)
      if (own) return [own]
      return table<TeamUserRow>('team_users')
        .list({ where: u => u.role === 'scheduler' && u.active_status })
    }
    case 'assigned_schedulers': {
      // the people this card was handed to — and, when nobody was, NOBODY
      // (the owner, 15 Sep 2026: "don't notify the schedulers — it's still
      // the editing part; it's the AM's or super admin's duty to hand it
      // over to a scheduler for posting"). An approved card that has not
      // been handed is not a scheduler's yet, so no scheduler hears of it;
      // the managers do, and the hand-over tells the one it goes to. The one
      // exception: a general user's own card, which they book in themselves.
      const ids = (Array.isArray(item.scheduler_ids) ? item.scheduler_ids : [])
        .filter((x): x is string => typeof x === 'string').slice(0, 20)
      if (ids.length === 0) {
        const own = await generalOwnerOf(item)
        return own ? [own] : []
      }
      return table<TeamUserRow>('team_users')
        .list({ where: u => ids.includes(u.id) && u.active_status })
    }
    case 'client_users':
      return table<TeamUserRow>('team_users').list({
        where: u => u.role === 'client' && u.client_id === item.client_id && u.active_status,
      })
    case 'quality_reviewers': {
      // everyone flagged as a quality reviewer (Joy); with nobody flagged the
      // super admins hear, because they stand in for her
      const flagged = await table<TeamUserRow>('team_users')
        .list({ where: u => isQualityReviewer(u as { role?: string; quality_reviewer?: boolean }) && u.active_status && u.role !== 'client' })
      if (flagged.length > 0) return flagged
      return table<TeamUserRow>('team_users')
        .list({ where: u => u.role === 'super_admin' && u.active_status })
    }
    case 'colourists': {
      // everyone ticked Colourist on the Team page (Martin, COLOUR_GRADE_SPLIT_SPEC C3); with nobody ticked the super
      // admins hear, the way they do for the quality check
      const flagged = await table<TeamUserRow>('team_users')
        .list({ where: u => (u as { colourist?: unknown }).colourist === true && u.active_status && u.role !== 'client' })
      if (flagged.length > 0) return flagged
      return table<TeamUserRow>('team_users')
        .list({ where: u => u.role === 'super_admin' && u.active_status })
    }
    case 'ops_contact': {
      // Abby ("cc me"): whoever wears the Ops contact flag on the Team page
      return table<TeamUserRow>('team_users')
        .list({ where: u => (u as { ops_contact?: unknown }).ops_contact === true && u.active_status && u.role !== 'client' })
    }
    case 'creator': {
      // whoever raised the card. They are the person the client's answer is
      // really for, and they are not always its owner or its manager.
      const id = typeof item.assigned_by === 'string' ? item.assigned_by : null
      if (!id) return []
      return table<TeamUserRow>('team_users')
        .list({ where: u => u.id === id && u.active_status && u.role !== 'client' })
    }
  }
}

/** The client's default schedulers (`clients.default_scheduler_ids`), active
 *  team members only — a stale id or a client account is dropped. */
export async function defaultSchedulersOf(clientId: string): Promise<string[]> {
  try {
    const client = await table<{ id: string; default_scheduler_ids?: unknown }>('clients').get(clientId)
    const ids = (Array.isArray(client?.default_scheduler_ids) ? client!.default_scheduler_ids : [])
      .map(x => String(x ?? '')).filter(Boolean).slice(0, 20)
    if (ids.length === 0) return []
    const rows = await table<TeamUserRow>('team_users').list({ where: u => ids.includes(u.id) })
    return rows.filter(u => u.active_status && u.role !== 'client').map(u => u.id)
  } catch (e) {
    console.error('default schedulers: could not read the client', e instanceof Error ? e.message : e)
    return []
  }
}

/** The ids given that are active team members (never a client account) — a stale pick is dropped. */
async function activeTeamIds(ids: readonly string[]): Promise<string[]> {
  const wanted = [...new Set(ids.filter(x => typeof x === 'string' && x))].slice(0, 20)
  if (wanted.length === 0) return []
  const rows = await table<TeamUserRow>('team_users').list({ where: u => wanted.includes(u.id) }).catch(() => [] as TeamUserRow[])
  return wanted.filter(id => rows.some(u => u.id === id && u.active_status && u.role !== 'client'))
}

/**
 * THE AUTOMATIC HAND-OVER (the owner, 1 Oct 2026) — a follow-on of the approve move, never a second
 * writer of it. The card's posts are made first (one draft per approved file, claimed per file, so a
 * retry makes nothing twice); then the card itself is CLAIMED from approved_for_scheduling into the
 * scheduler's Draft — the same place Hand to… puts it. A claim that finds the card already moved
 * (somebody handed it by hand a moment earlier) stands down and tells nobody: their notice stands.
 * Any failure leaves the card approved and the Hand to… button working; it never fails the approval.
 */
async function autoHandOver(actor: TeamUser, item: ContentItemRow, targets: string[]): Promise<{ posts: number } | null> {
  try {
    const { createBatchForCard } = await import('./post-batch')
    const batch = await createBatchForCard(item as never, { scheduler: targets[0] })
    if (!batch.ok) {
      console.warn('auto hand-over: no posts made', item.id, batch.reason)
      return null
    }
    const moved = await table<ContentItemRow>('content_items').claim(item.id, cur =>
      (cur && cur.status === 'approved_for_scheduling'
        ? { ...cur, status: 'draft_uploaded', scheduler_ids: targets, posting_to: null } as ContentItemRow
        : null))
    if (!moved.claimed) return null
    await logActivity({
      actor, clientId: item.client_id,
      entityType: 'content_item', entityId: item.id,
      action: 'schedule_handoff',
      detail: `handed automatically to ${item.posting_to ? 'the person posting the approved videos' : "the client's scheduler"} — ${batch.total} draft post${batch.total === 1 ? '' : 's'}`,
    })
    announceItemChange({ item_id: item.id, client_id: item.client_id, status: 'draft_uploaded', kind: 'updated' })
    const handedItem = { ...(item as unknown as ContentItem), status: 'draft_uploaded' as ItemStatus, scheduler_ids: targets }
    // every video had already gone to them one by one: nothing new to say
    const nothingNew = !!item.posting_to && batch.made === 0 && !batch.inFolders
    if (!nothingNew) afterResponse('auto hand-over notification', () =>
      notifyScheduleHandoff(actor, handedItem, targets, 'work', { posts: item.posting_to ? batch.made : batch.total, auto: true }))
    return { posts: batch.total }
  } catch (e) {
    console.error('auto hand-over failed — the card stays approved for Hand to…', item.id, e instanceof Error ? e.message : e)
    return null
  }
}

/** Directly-uploaded source files on a job: [{url, name}], server-validated. */
export function sanitiseRawAssets(raw: unknown): { url: string; name: string }[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((a): a is { url?: unknown; name?: unknown } => !!a && typeof a === 'object')
    .map(a => ({ url: String(a.url ?? '').slice(0, 2000), name: String(a.name ?? '').slice(0, 200) }))
    .filter(a => /^https:\/\//.test(a.url))
    // a sanity bound, not a quota: a shoot day can be hundreds of files
    .slice(0, 5000)
}

/**
 * The job handoff email: "you've been assigned this edit" with the brief,
 * the raw assets link, and the due date — everything an editor needs to
 * start. Fired when an item is created with an owner, or re-assigned.
 * Fire-and-forget like every notification; never blocks the write.
 */
/** Everyone flagged as a quality reviewer, active, on the team. */
async function flaggedReviewers(): Promise<{ id: string; email: string; name: string }[]> {
  const rows = await table<TeamUserRow>('team_users')
    .list({ where: u => isQualityReviewer(u as { role?: string; quality_reviewer?: boolean }) && u.active_status && u.role !== 'client' })
    .catch(() => [] as TeamUserRow[])
  return rows.map(u => ({ id: u.id, email: u.email, name: u.name || u.email }))
}

/** "Akmal passed 'Launch reel' in your place" — so the reviewer knows what
 *  went past her while she was away. */
async function notifyStandInPass(
  actor: TeamUser, item: ContentItem, reviewers: { id: string; email: string; name: string }[], to: ItemStatus,
) {
  const where = to === 'client_review' ? 'sent it to the client' : 'approved it'
  const subject = `${item.title} — passed in your place`
  await Promise.all(reviewers.filter(r => r.id !== actor.id).map(r => notify({
    actorName: actor.name, actorEmail: actor.email, actorClerkId: actor.clerk_user_id,
    eventType: 'quality_stand_in', entityType: 'content_item',
    entityId: `${item.id}#standin#${r.id}#${Date.now()}`,
    recipientId: r.id, recipientEmail: r.email,
    subject,
    bodyHtml: renderEmail(
      subject,
      `<p>${escapeHtml(actor.name || actor.email)} passed <strong>${escapeHtml(item.title)}</strong> through the quality check in your place and ${where}.</p>`
      + `<p>Nothing is needed from you — this is so you know what went past you.</p>`,
      OPEN_ITEM_CTA,
      `${DASHBOARD_URL}${itemPath(item)}`,
    ),
  })))
}

/**
 * "Files to work from" landed on the editor's card (the owner, 11 Sep 2026:
 * "she will show the files there"). The card's holder is told once per
 * batch of files; the manager who added them is not told about their own.
 */
export function notifyFilesToWorkFrom(actor: TeamUser, item: ContentItem, added: WorkFile[], folder: string | null) {
  if (!item.owner_id || item.owner_id === actor.id) return
  if (added.length === 0 && !folder) return
  afterResponse('files-to-work-from notification', async () => {
    const owner = await table<TeamUserRow>('team_users').get(item.owner_id!)
    if (!owner || !owner.active_status) return
    const what = added.length > 0
      ? `${added.length} ${added.length === 1 ? 'file' : 'files'}${folder ? ' and a folder link' : ''}`
      : 'a folder link'
    const subject = `${item.title}: ${what} to work from`
    await notify({
      actorName: actor.name, actorEmail: actor.email, actorClerkId: actor.clerk_user_id,
      eventType: 'files_to_work_from', entityType: 'content_item',
      entityId: `${item.id}#files#${Date.now()}`,
      recipientId: owner.id, recipientEmail: owner.email,
      subject,
      bodyHtml: renderEmail(
        subject,
        `<p>${escapeHtml(actor.name || actor.email)} added ${escapeHtml(what)} to <strong>${escapeHtml(item.title)}</strong> for you to work from.</p>`
        + (added.length > 0
          ? `<p>${added.slice(0, 20).map(a => `<a href="${escapeHtml(a.url)}">${escapeHtml(a.name || a.url)}</a> (${rawAssetKind(a)})`).join('<br>')}</p>`
          : '')
        + (folder ? `<p><strong>Folder:</strong> <a href="${escapeHtml(folder)}">${escapeHtml(folder)}</a></p>` : ''),
        OPEN_ITEM_CTA,
        `${DASHBOARD_URL}${itemPath(item, owner.role)}`,
      ),
    })
  })
}

export function notifyJobAssigned(actor: TeamUser, item: ContentItem) {
  if (!item.owner_id || item.owner_id === actor.id) return
  afterResponse('job-assigned notification', async () => {
    const owner = await table<TeamUserRow>('team_users').get(item.owner_id!)
    const editor = owner && owner.active_status ? owner : null
    if (!editor) return
    await notify({
      actorName: actor.name,
      actorEmail: actor.email,
      actorClerkId: actor.clerk_user_id,
      eventType: 'job_assigned',
      entityType: 'content_item',
      // re-assignment to the same person after someone else held it should
      // notify again — key on the owner, not just the item
      // updated_at is part of the key so re-assigning an item back to a
      // previous owner notifies again — the id#owner pair alone never did
      entityId: `${item.id}#${item.owner_id}#${item.updated_at ?? ''}`,
      recipientId: editor.id,
      recipientEmail: editor.email,
      subject: `${item.title} is yours to make`,
      bodyHtml: renderEmail(
        `${item.title} is yours to make`,
        `<p><strong>${escapeHtml(item.title)}</strong> (${escapeHtml(item.content_type)}) has been assigned to you by ${escapeHtml(actor.name || actor.email)}.</p>` +
        (item.brief ? `<p><strong>Notes:</strong><br>${String(item.brief).slice(0, 2000).replace(/\n/g, '<br>')}</p>` : '') +
        (item.raw_assets_url ? `<p><strong>Raw assets folder:</strong> <a href="${escapeHtml(item.raw_assets_url)}">${escapeHtml(item.raw_assets_url)}</a></p>` : '') +
        ((item.raw_assets?.length ?? 0) > 0
          ? `<p><strong>Files:</strong><br>${item.raw_assets!.slice(0, 20).map(a => `<a href="${escapeHtml(a.url)}">${escapeHtml(a.name || a.url)}</a>`).join('<br>')}</p>`
          : '') +
        (longDate(item.due_date) ? `<p><strong>Due:</strong> ${escapeHtml(longDate(item.due_date)!)}</p>` : ''),
        OPEN_ITEM_CTA,
        `${DASHBOARD_URL}${itemPath(item, owner?.role)}`
      ),
    })
  })
}

/**
 * "Divina handed you 'Hero reel' — cut a 30s version for Reels."
 *
 * A HANDOVER, not a reassignment. Changing the Who dropdown says only that a
 * card moved; handing it over carries the words that came with it, so the
 * bell and the email say in one sentence who wants what. Team-facing, so
 * `PAUSE_CLIENT_NOTIFICATIONS` never holds it back (`toClient` is not set) —
 * that switch is for the client's side of the wall.
 *
 * Exactly one person hears: the person it was handed TO. Handing a card to
 * yourself tells nobody. The route calls this INSTEAD of
 * `notifyJobAssigned`, never as well, so a handover is one message.
 */
/** "Post from this folder: <link>" — the Drive or Dropbox folder a card
 *  carries, for the person handed it (the owner, 11 Sep 2026: "we might
 *  assign the scheduler by giving them the drive link"). */
function folderLine(item: { link_url?: string | null; link_kind?: string | null }): string {
  const url = String(item.link_url ?? '').trim()
  if (!url || !(item.link_kind === 'drive' || item.link_kind === 'dropbox')) return ''
  const word = item.link_kind === 'drive' ? 'Google Drive' : 'Dropbox'
  return `<p><strong>Post from this folder:</strong> <a href="${escapeHtml(url)}">${escapeHtml(word)} folder</a></p>`
}

export function notifyHandedOver(actor: TeamUser, item: ContentItem, note?: string | null) {
  if (!item.owner_id || item.owner_id === actor.id) return
  afterResponse('handed-over notification', async () => {
    const row = await table<TeamUserRow>('team_users').get(item.owner_id!)
    if (!row || !row.active_status || row.role === 'client') return
    const by = actor.name || actor.email
    const words = tidyNote(note)
    const subject = handoverSubject(by, item.title, words)
    await notify({
      actorName: actor.name,
      actorEmail: actor.email,
      actorClerkId: actor.clerk_user_id,
      eventType: 'handed_over',
      entityType: 'content_item',
      // keyed on this handover: the same card handed to the same person
      // again — a second round, new words — is a second message
      entityId: `${item.id}#handed#${item.owner_id}#${item.updated_at ?? new Date().toISOString()}`,
      recipientId: row.id,
      recipientEmail: row.email,
      subject,
      bodyHtml: renderEmail(
        subject,
        `<p><strong>${escapeHtml(item.title)}</strong> is now yours. ${escapeHtml(by)} handed it to you.</p>`
        + (words
          ? `<p><strong>What they want you to do:</strong></p>`
            + `<blockquote style="margin:12px 0;padding:8px 14px;border-left:3px solid #e4e4e7;color:#3f3f46;">${escapeHtml(words)}</blockquote>`
          : '')
        + folderLine(item as { link_url?: string | null; link_kind?: string | null })
        + (longDate(item.due_date) ? `<p><strong>Due:</strong> ${escapeHtml(longDate(item.due_date)!)}</p>` : '')
        + `<p>It is on your board now — open it to see everything on the card.</p>`,
        OPEN_ITEM_CTA,
        `${DASHBOARD_URL}${itemPath(item, row.role)}`,
      ),
    })
  })
}

/**
 * THE EDITING LEFT YOU (the owner, 21 Sep 2026: "make sure they are
 * notified"). notifyHandedOver tells the person who now has the card; the
 * person it was taken from heard nothing and kept working on it. One plain
 * message, never to the person who moved it themselves.
 */
export function notifyEditingMovedAway(actor: TeamUser, item: ContentItem, previousOwnerId: string | null | undefined, toName: string, note?: string | null) {
  if (!previousOwnerId || previousOwnerId === actor.id || previousOwnerId === item.owner_id) return
  afterResponse('editing-moved-away notification', async () => {
    const row = await table<TeamUserRow>('team_users').get(previousOwnerId)
    if (!row || !row.active_status || row.role === 'client') return
    const by = actor.name || actor.email
    const words = tidyNote(note)
    const subject = `${item.title} is no longer yours — ${by} moved the editing to ${toName}`
    await notify({
      actorName: actor.name,
      actorEmail: actor.email,
      actorClerkId: actor.clerk_user_id,
      eventType: 'editing_moved_away',
      entityType: 'content_item',
      entityId: `${item.id}#moved_away#${previousOwnerId}#${item.updated_at ?? new Date().toISOString()}`,
      recipientId: row.id,
      recipientEmail: row.email,
      subject,
      bodyHtml: renderEmail(
        subject,
        `<p>${escapeHtml(by)} moved the editing of <strong>${escapeHtml(item.title)}</strong> to ${escapeHtml(toName)}. It is off your board; nothing on the card was lost.</p>`
        + (words ? `<p><strong>What they said:</strong></p><blockquote style="margin:12px 0;padding:8px 14px;border-left:3px solid #e4e4e7;color:#3f3f46;">${escapeHtml(words)}</blockquote>` : '')
        + `<p>There is nothing for you to do.</p>`,
        OPEN_ITEM_CTA,
        `${DASHBOARD_URL}${itemPath(item, row.role)}`,
      ),
    })
  })
}

/**
 * A shoot brief's lifecycle moments, told to the people they commit:
 * locking a date informs the brief's owner and the client's managers;
 * "shot" tells the managers footage exists and production can start.
 */
export function notifyBatchTransition(
  actor: TeamUser,
  batch: { id: string; client_id: string; title: string; owner_id?: string | null; shoot_date?: string | null },
  from: string,
  to: string,
) {
  const audiences = BATCH_TRANSITION_NOTIFICATIONS[`${from}>${to}`] ?? []
  if (audiences.length === 0) return
  afterResponse('batch transition notification', async () => {
    const stub: ContentItem = {
      id: batch.id, client_id: batch.client_id, batch_id: batch.id,
      title: batch.title, content_type: 'other', status: 'draft_uploaded',
      owner_id: batch.owner_id ?? null, caption: null,
      client_approval_required: false, current_version_number: 0,
    }
    const label = to === 'locked' ? 'Shoot booked' : to === 'shot' ? 'Shoot marked as shot' : `Shoot ${to}`
    const when = batch.shoot_date
      ? new Date(batch.shoot_date).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long' })
      : null
    // ONE EMAIL PER PERSON: the shoot's owner is usually also one of the
    // client's managers, and the two audiences each named them — the live
    // walk of 12 Sep 2026 saw "Shoot booked" land twice in the same inbox.
    const people = new Map<string, { id: string; email: string }>()
    for (const audience of audiences) {
      for (const person of await resolveAudience(audience, stub)) {
        if (person.id !== actor.id && !people.has(person.id)) people.set(person.id, person)
      }
    }
    {
      for (const person of people.values()) {
        await notify({
          actorName: actor.name,
          actorEmail: actor.email,
          actorClerkId: actor.clerk_user_id,
          eventType: `batch_${from}_${to}`,
          entityType: 'batch',
          entityId: `${batch.id}#${from}>${to}#${Date.now()}`,
          recipientId: person.id,
          recipientEmail: person.email,
          subject: `${label}: ${batch.title}`,
          bodyHtml: renderEmail(
            `${label}: ${batch.title}`,
            `<p><strong>${escapeHtml(batch.title)}</strong> — ${label.toLowerCase()} by ${escapeHtml(actor.name || actor.email)}.</p>` +
            (when && to === 'locked' ? `<p><strong>Shoot date:</strong> ${when}</p>` : ''),
            'Open the shoot plan',
            `${DASHBOARD_URL}/dashboard/production/shoots/${batch.id}`
          ),
        })
      }
    }
  })
}

/**
 * "Please schedule this" — the manager hands an approved item to specific
 * schedulers. Used after a CLIENT approves (the client cannot pick, so the
 * approval fans out to everyone; this narrows it to the right person).
 */
export async function notifyScheduleHandoff(
  actor: TeamUser,
  item: ContentItem,
  schedulerIds: string[],
  // 'work' — the manager handed a For Handoff card so the scheduler works
  // from the files and sends the post for the quality check (14 Sep 2026);
  // 'schedule' — a signed-off card that only needs a posting date
  mode: 'work' | 'schedule' = 'schedule',
  /** THE CARD'S BATCH (1 Oct 2026): how many draft posts the hand-over made, said in the one notice —
   *  never one notice per post; `auto` when nobody pressed Hand to… (the client approved, and the
   *  client has a scheduler set) */
  batch?: { posts: number; auto?: boolean },
): Promise<number> {
  const ids = schedulerIds.filter(x => typeof x === 'string').slice(0, 20)
  if (ids.length === 0) return 0
  const rows = await table<TeamUserRow>('team_users').list({ where: u => ids.includes(u.id) })
  // anyone on the team can be handed scheduling now — the hat follows the
  // assignment, not the job title. Only clients (and the actor) are excluded.
  const people = rows.filter(u =>
    u.active_status && u.role !== 'client' && u.id !== actor.id)
  await Promise.all(people.map(p => notify({
    actorName: actor.name,
    actorEmail: actor.email,
    actorClerkId: actor.clerk_user_id,
    eventType: 'schedule_handoff',
    entityType: 'content_item',
    // per-person per-version: handing the next revision to the same person
    // notifies again; a retried click cannot double-send
    entityId: `${item.id}#handoff#${p.id}#v${item.current_version_number}`,
    recipientId: p.id,
    recipientEmail: p.email,
    // the batch says what is waiting and where (1 Oct 2026, the walk: "is yours to work on" over 3 drafts)
    subject: mode === 'work' && batch && batch.posts > 0
      ? `${item.title} — ${batch.posts === 1 ? 'a draft post' : `${batch.posts} draft posts`} on Post approval`
      : mode === 'work' ? `${item.title} is yours to work on` : `${item.title} needs a posting date`,
    bodyHtml: renderEmail(
      mode === 'work' ? `${item.title} is yours to work on` : `${item.title} needs a posting date`,
      (mode === 'work' && batch && batch.posts > 0
        ? `<p>${batch.auto
          ? `<strong>${escapeHtml(item.title)}</strong> was approved, and it is handed to you as this client\u2019s scheduler.`
          : `${escapeHtml(actor.name || actor.email)} handed you <strong>${escapeHtml(item.title)}</strong>.`} ${batch.posts === 1 ? 'A draft post is' : `${batch.posts} draft posts are`} waiting for you on Post approval, with the approved files already on ${batch.posts === 1 ? 'it' : 'them'}. Set the channels, the times and the captions, then send ${batch.posts === 1 ? 'it' : 'them'} for the quality check.</p>`
        : mode === 'work'
        ? `<p>${escapeHtml(actor.name || actor.email)} handed you <strong>${escapeHtml(item.title)}</strong> to work on. The folder below is what you work from — make the post, then send it for the quality check.</p>`
        : `<p><strong>${escapeHtml(item.title)}</strong> is signed off, and ${escapeHtml(actor.name || actor.email)} picked you to schedule it.</p>`) +
      folderLine(item as { link_url?: string | null; link_kind?: string | null }) +
      `<p><strong>What happens next:</strong> ${escapeHtml(whatHappensNext(mode === 'work' ? 'draft_uploaded' : 'approved_for_scheduling'))}</p>` +
      (longDate(item.due_date) ? `<p><strong>Due:</strong> ${escapeHtml(longDate(item.due_date)!)}</p>` : ''),
      'Open the item',
      `${DASHBOARD_URL}${itemPath({ ...item, status: mode === 'work' ? 'draft_uploaded' : item.status }, p.role)}`
    ),
  })))
  return people.length
}

/**
 * "This went out" — tell the people who answer to the client. The scheduler
 * picks who hears; unpicked, it goes to the client's assigned managers.
 */
export function notifyPublishQueued(
  actor: TeamUser,
  item: ContentItem,
  opts: {
    jobId: string; publishNow: boolean; recipientIds?: string[]
    /** when it goes out, and the CLIENT's zone to say it in. An email is read
     *  in a different country from the one that sent it more often than any
     *  other surface here, and "queued for its scheduled time" told a manager
     *  nothing they could act on. */
    scheduledFor?: string | null
    timezone?: string | null
  },
) {
  afterResponse('publish notification', async () => {
    let recipients: { id: string; email: string; name: string }[]
    if (opts.recipientIds && opts.recipientIds.length > 0) {
      const wanted = opts.recipientIds.slice(0, 20)
      recipients = await table<TeamUserRow>('team_users').list({
        where: u => wanted.includes(u.id) && u.active_status && u.role !== 'client',
      })
    } else {
      recipients = await resolveAudience('account_managers', item)
    }
    const tz = safeZone(opts.timezone)
    const at = opts.publishNow ? null : formatWithZone(opts.scheduledFor, tz)
    const when = opts.publishNow
      ? 'is being published now'
      : at ? `is scheduled for ${at}` : 'is queued for its scheduled time'
    const heading = opts.publishNow
      ? `Publishing: ${item.title}`
      : at ? `Scheduled for ${at}: ${item.title}` : `Scheduled: ${item.title}`
    await Promise.all(recipients.filter(r => r.id !== actor.id).map(r => notify({
      actorName: actor.name,
      actorEmail: actor.email,
      actorClerkId: actor.clerk_user_id,
      eventType: 'publish_queued',
      entityType: 'content_item',
      entityId: `${item.id}#${opts.jobId}`,
      recipientId: r.id,
      recipientEmail: r.email,
      subject: heading,
      bodyHtml: renderEmail(
        heading,
        `<p><strong>${escapeHtml(item.title)}</strong> ${when} on the client's connected accounts, sent by ${escapeHtml(actor.name || actor.email)}.</p>`
        // the zone is the client's, and the email says so outright — the
        // reader may well be in another one
        + (at ? `<p>Times are ${zoneLabel(tz)} time (${zoneAbbrev(tz, opts.scheduledFor)}), where the audience is.</p>` : ''),
        'Open the item',
        `${DASHBOARD_URL}${itemPath(item)}`
      ),
    })))
  })
}

/**
 * A move nobody pressed a button for.
 *
 * Instagram publishing a post at its scheduled time is a real event with a
 * real consequence for the board, and it has no actor — inventing one (the
 * scheduler who queued it three days ago) would put a person's name on
 * something they did not do. So the system moves it, wearing a label that says
 * where the news came from: "Posted by Instagram".
 *
 * A system actor wears no hat and is bound by `SYSTEM_EDGES` instead — it can
 * only ever record what the provider already did.
 */
export type SystemActor = { system: true; label: string }
export function systemActor(label: string): SystemActor {
  return { system: true, label }
}
function isSystemActor(a: TeamUser | SystemActor): a is SystemActor {
  return (a as SystemActor).system === true
}

/**
 * Execute a status transition with the full guarantee set:
 *  - legality + role permission from the pure state machine
 *  - requirement evidence (reviewable asset / schedule entry / live url)
 *  - optimistic concurrency: UPDATE ... WHERE status = expected. If another
 *    request moved the item first, zero rows update and we return 409 —
 *    no double transitions, ever.
 *  - audit log + exactly-once notifications (dedupe key includes the
 *    from>to edge and version, so a retried request can't double-send).
 */
/**
 * Wrap a shoot whose every produced piece is published — the derivation
 * shoot-lifecycle-core states, applied. The status is re-checked immediately
 * before the write, so a shoot someone reopened stays reopened; wrapping is
 * idempotent, so the worst a lost race can do is write 'wrapped' twice.
 */
async function autoWrapBatch(batchId: string, byWord: string): Promise<void> {
  try {
    const [batch, siblings] = await Promise.all([
      table<Batch>('batches').get(batchId),
      table<ContentItemRow>('content_items')
        .list({ by: { batch_id: batchId }, limit: 200 })
        .then(rows => attachOne(rows, 'work_kind_id', 'work_kinds', ['slug'])),
    ])
    if (!batch) return
    if (!shouldAutoWrap(batch.status as 'brief' | 'locked' | 'shot' | 'wrapped',
      siblings as unknown as { status: string; work_kinds?: { slug?: string } | null }[])) return
    // the status filter is the optimistic-concurrency guard: a shoot someone
    // reopened, or one another publish already wrapped, is left alone
    if (!['locked', 'shot'].includes(batch.status ?? '')) return
    const wrapped = await table<Batch>('batches').update(batchId, { status: 'wrapped' })
    if (!wrapped) return
    await logActivity({
      actor: null, clientId: batch.client_id,
      entityType: 'batch', entityId: batchId,
      action: 'status_change', oldValue: batch.status ?? undefined, newValue: 'wrapped',
      detail: `closed itself — every piece is published (last one by ${byWord})`,
    })
    announceBatchChange({ batch_id: batchId, client_id: batch.client_id, status: 'wrapped', kind: 'transition' })
  } catch (e) {
    console.error('autoWrapBatch: could not close the shoot', e instanceof Error ? e.message : e)
  }
}

/** THE CLIENT SAID YES (the owner, 15 Sep 2026: "go to handover, mentioning
 *  client approved"): what the history and the managers' email say when the
 *  client approves in their portal — the card is still the editing side's
 *  until a manager hands it to a scheduler */
export const CLIENT_APPROVED_LINE = 'Client approved — to be handed to a scheduler'
export const CLIENT_APPROVED_HANDED = 'The client approved it and the scheduler has the draft posts on Post approval. Nothing for you to do.'
export const CLIENT_APPROVED_NEXT = 'The client approved it. It stays on the editing side until the account manager or a super admin presses Hand to… on the card — it then lands in that scheduler’s Draft. No scheduler has been told.'

export async function performTransition(
  actor: TeamUser | SystemActor,
  item: ContentItem,
  to: ItemStatus,
  opts?: {
    /** Hats the CALLER has already established by another route, merged into
     *  the ones the item grants. The publish endpoint is the only user: it is
     *  role-gated to schedulers, so anyone who got far enough to hand a post
     *  to a client's live account holds the scheduling for it by definition —
     *  refusing them the status change afterwards is the app disagreeing with
     *  itself. */
    grantedHats?: Role[]
    /** Chosen reviewers: when the actor picked who should hear about this,
     *  the manager audience becomes exactly those people (validated to be
     *  active managing roles) instead of everyone assigned. */
    reviewerIds?: string[]
    schedulerIds?: string[]
    /** A note travelling with the transition (e.g. what to revise) — shown
     *  in the team's notification emails, never the client's. */
    note?: string
    /** Audiences another notification in the same request already reached.
     *  Queueing a post emails the people the scheduler picked, saying exactly
     *  "this is scheduled"; the transition it performs would then say the same
     *  thing again, to the same inboxes, in different words. */
    skipAudiences?: Audience[]
    /** this transition is the APP's own move, not a person pressing a button
     *  — the only way past an `auto` edge. Two callers: the versions route,
     *  and the schedule composer's new-media path. */
    auto?: boolean
    /** THE PERSON'S OWN POST, CLEARED BY THEMSELVES (the owner, 15 Sep 2026:
     *  "I'm a super admin and an AM — when I upload content to post directly
     *  on the Schedule page, it triggers 'now ready for quality check', which
     *  is wrong"): the history records the move, nobody is emailed — not the
     *  reviewers, not the schedulers, and no "passed in your place". */
    quiet?: boolean
    /** THE CALLER HANDS THE CARD OVER ITSELF (the Hand to… popup's "approve and hand", 1 Oct 2026): the
     *  automatic hand-over to the client's scheduler stands down, so the card goes to the person picked */
    callerHandsOver?: boolean
  },
): Promise<ContentItem> {
  const from = item.status
  const system = isSystemActor(actor)
  const actorId = system ? null : actor.id
  const actorName = system ? actor.label : actor.name
  const actorEmail = system ? null : actor.email
  /** how the emails name whoever did this — a person, or the channel itself */
  const actorWord = actorName || actorEmail || 'MD Media'

  // a shoot-BRIEF task rides the same machine wearing its own words and
  // evidence: the "asset" under review is the brief itself, and "scheduled"
  // means the shoot is booked — which requires its date to be locked
  const itemRow = item.id ? await table<ContentItemRow>('content_items').get(item.id) : null
  const kindRow = itemRow
    ? (await attachOne(
        await attachOne([itemRow], 'work_kind_id', 'work_kinds', ['slug', 'uses_media']),
        'batch_id', 'batches', ['status', 'concept', 'shot_list'],
      ))[0]
    : null
  const kindSlug = (kindRow?.work_kinds as { slug?: string } | null)?.slug ?? null
  const briefBatch = (kindRow?.batches as { status?: string; concept?: string | null; shot_list?: unknown[] } | null) ?? null
  const isBriefTask = kindSlug === SHOOT_BRIEF_SLUG
  const isInternal = isInternalKind(kindRow?.work_kinds as KindShape)
  /** what a stage is CALLED, in this item's own vocabulary */
  const stageLabel = (s: ItemStatus) => isInternal
    ? taskStatusLabel(kindRow?.work_kinds as KindShape, s, STATUS_LABELS[s])
    : itemStatusLabel(kindSlug, s, STATUS_LABELS[s])

  // rights follow ASSIGNMENT, not job title: the hats this actor wears on
  // THIS item decide the move, so an editor handed a scheduling job can
  // schedule it and an editor who holds nothing here can move nothing
  const hats: Hat[] = system
    ? []
    : [...new Set<Hat>([
      ...actingRoles({ id: actor.id, role: actor.role, colourist: (actor as { colourist?: unknown }).colourist === true, quality_reviewer: actor.quality_reviewer === true }, item),
      ...(opts?.grantedHats ?? []),
    ])]

  // the system is not a role and cannot be given one — it may only record the
  // two edges the provider itself decides, and nothing else, ever
  const check = system
    ? (() => {
      if (!systemMayMove(from, to)) {
        throw new AuthzError(`Nothing may move ${from} → ${to} automatically`, 403)
      }
      const rule = TRANSITIONS[from]?.[to]
      if (!rule) throw new AuthzError(`No transition from ${from} to ${to}`, 400)
      return { ok: true as const, rule }
    })()
    // `auto` goes to ALL THREE forms, not just the asset one. A shoot brief
    // and an internal task ride the same machine and reach the same `auto`
    // edges; forwarding it to only one of them is how the new-version
    // pull-back silently stopped working for two of the three item kinds.
    : isBriefTask
      ? checkBriefTaskTransitionAs(hats, from, to, { auto: opts?.auto })
      : isInternal ? checkTaskTransitionAs(hats, from, to, { auto: opts?.auto })
      : checkTransitionAs(hats, from, to, { auto: opts?.auto })
  if (!check.ok) throw new AuthzError(check.reason, 403)

  // The client's "signs off every post" switch used to be enforced here — a
  // read of the client row, failing closed, refusing the approve edge to
  // anyone but the client. Every hat that can take this edge is a manager's
  // (workflow-core: account_manager or super_admin), and the owner ruled on
  // 9 Sep 2026 that the switch does not bind a manager. A gate nobody can
  // reach is not a gate; the switch is the words on the client's page and
  // the line under the Schedule button.

  if (!system && isBriefTask && 'requires' in check && check.requires === 'batch_locked') {
    if (!briefBatch || !['locked', 'shot'].includes(briefBatch.status ?? '')) {
      // "the brief page" is this page; the date lives on the SHOOT page
      throw new AuthzError('Book the shoot on its page first — the date is set there', 400)
    }
  }

  // Requirement evidence — for people. The system's evidence is the post
  // itself: the provider has already published it, and refusing to record that
  // because a schedule row is missing would leave the board claiming a live
  // post is still waiting.
  const linked = item as { link_url?: string | null; raw_assets_url?: string | null; adhoc_post?: unknown; link_final?: boolean | null }
  const hasLink = typeof linked.link_url === 'string' && linked.link_url.trim() !== ''
  // …or files uploaded onto the card for this round (the Designer page, 17 Sep 2026)
  // …the card as it stands at this round: carried-forward clips count, dropped ones do not (22 Sep 2026)
  const hasFiles = liveFilesAt(item as never, handInRound(item as never)).length > 0
  // A POSTING JOB'S FOLDER IS NOT THE PIECE (the owner, 13 Sep 2026: an AM
  // makes the card with a Drive folder for the scheduler, who "uploads the
  // files and chooses which one to schedule"). Such a card (`adhoc_post`,
  // the manager's New post on Post approval) whose only link is that folder
  // has nothing for the quality checker yet.
  // …and the same is true of an edit (16 Sep 2026: "why is it showing Send
  // to quality check when he hasn't uploaded the edited one?"): a link that
  // is only the folder to work from is not a finished edit
  const folderOnly = hasLink && linked.link_final !== true
    && linked.link_url === (linked.raw_assets_url ?? null)
  // NOT PASSED UNSEEN (1 Oct 2026, the editor walk): the editor may submit while a Drive hand-in copies, but the
  // quality check cannot pass what has not landed — it went to the client with no files, and the copy, finishing
  // later, was refused at the client's stage. The reviewer waits for the files, then passes.
  if (!system && String(item.status) === 'quality_check' && (to === 'client_review' || to === 'approved_for_scheduling')
    && !hasFiles && pendingHandIn(item as never)) {
    throw new AuthzError('The finished files are still copying in from Google Drive — pass it once they have landed', 400)
  }
  // COLOUR GRADE (docs/COLOUR_GRADE_SPLIT_SPEC.md C1, C5): a video edit's quality check passes to the colourist, never
  // straight to the client; nothing else goes to colour grade; and the graded cut goes on only once it has landed
  // …a super admin may take it straight to the client (the owner, 2 Oct 2026: "they have an option … go with client"),
  // and so may the quality checker, on purpose — "Passed — skip colour grade" (the owner, 20 Oct 2026: "sometime in
  // quality check we don't want to pass to colour grade instead move it straight to the with client"). Approving
  // without the client still goes through colour grade.
  if (!system && actor.role !== 'super_admin' && String(item.status) === 'quality_check' && needsColourGrade(kindSlug) && to === 'approved_for_scheduling') {
    throw new AuthzError('A video edit goes to colour grade first — press "Passed — to colour grade"', 400)
  }
  if (to === 'colour_grade' && !needsColourGrade(kindSlug)) {
    throw new AuthzError('Only video edits go to colour grade', 400)
  }
  if (!system && String(item.status) === 'colour_grade' && (to === 'client_review' || to === 'approved_for_scheduling')) {
    const copying = !!pendingHandIn(item as never)
    // colour grade is retired (24 Dec 2026): a manager may move a job left in it on, graded or not — never mid-copy
    const manager = actor.role === 'super_admin' || actor.role === 'account_manager'
    const problem = manager && !copying ? null : gradeReadyProblem(item as never, roundOf(item as never), copying)
    if (problem) throw new AuthzError(problem, 400)
  }
  if (!system && check.rule.requires === 'reviewable_asset') {
    if (isBriefTask) {
      const ok = briefSatisfiesSubmission(item as { brief_url?: string | null }, briefBatch)
      if (!ok.ok) throw new AuthzError(ok.missing, 400)
    // A DRIVE HAND-IN STILL COPYING IS WORK HANDED IN (the owner, 30 Sep 2026: "we have a system where we can submit
    // while it's uploading") — the folder link always could; the reviewer sees the files as they land
    } else if (hasFiles || !!pendingHandIn(item as never) || (hasLink && !folderOnly)) {
      // A CARD WITH A LINK IS EVIDENCE ENOUGH — the link is the work.
      //
      // Since the board reset a card is one deliverable with one pasted link —
      // Google Drive or Dropbox — instead of nested versions carrying slides.
      // The old check only ever looked at `asset_versions`, so a link-only card
      // was refused at "Submit for review" with a message telling the person to
      // add the link they had already added.
      //
      // THE EDITOR'S LINK IS THE PIECE (the owner, 14 Sep 2026: "editors
      // don't need to upload files — it's the link only"). Their finished
      // edit is the Drive or Dropbox link pasted on the card, and the quality
      // checker opens it. Only a posting job is different (`folderOnly`
      // above): it falls through to the version check below.
      //
      // (14 Sep 2026: the link route had begun copying every pasted folder
      // link into `raw_assets_url` too, so an editor's pasted edit equalled
      // the "folder" and every submit was refused with "Upload the finished
      // files first". The folder rule now reads the posting-job flag, not a
      // coincidence of two fields.)
    } else {
      const latest = (await table<AssetVersion>('asset_versions')
        .list({ by: { item_id: item.id }, orderBy: [['version_number', 'desc']], limit: 1 }))[0] ?? null
      if (isInternal) {
        // a task's evidence is the work itself: a file or a link. No master
        // file — there is no footage to archive
        if (!latest || (!latest.file_url && !latest.drive_url)) {
          throw new AuthzError('Attach the work first — upload a file or add a link, then submit', 400)
        }
      } else {
        if (!latest) {
          throw new AuthzError(
            folderOnly || linked.raw_assets_url
              ? 'Upload the finished files first — the folder is what you work from, not the piece to check'
              : 'Paste the link to the finished edit before submitting',
            400,
          )
        }
        const valid = versionSatisfiesSubmission(latest)
        if (!valid.ok) throw new AuthzError(`Missing: ${valid.missing.join(' and ')}`, 400)
      }
    }
  }

  // "Revisions done" has to mean a revision HAPPENED. Re-submitting the same
  // cut the manager just rejected sends it round the loop unchanged; the
  // audit trail already knows when changes were asked for, so compare against
  // it. An item with no such record predates the trail — let it through.
  // …unless the work is a LINK (the owner, 14 Sep 2026: "submitting the same
  // drive link is fine — currently if I submit the same one after revision it
  // doesn't allow me"): the editor fixes the files behind the same Drive or
  // Dropbox link, so there is no new version to ask for
  // …and a FILES card whose revisions are on it (a clip replaced in its slot, a clip dropped, a new file — final-files-core
  // hasFinishedWork) has its new version already; asset_versions is the posting pipeline's table and a files card
  // never writes it (the E2E walk of 22 Sep 2026: "Add a new version with the revisions first" on a card with b2.png on it)
  // …and a Drive hand-in still copying is that new version on its way (30 Sep 2026, the walk: a card the client sent
  // back, handed in from Drive again, was refused here while it copied — the first gate above already let it through)
  const filesRevised = (finalFilesOf(item as never).length > 0 && hasFinishedWork(item as never)) || !!pendingHandIn(item as never)
  if (!system && !isBriefTask && !hasLink && !filesRevised && from === 'revision_required' && (to === 'revision_complete' || to === 'quality_check')) {
    // fetched here rather than borrowed from the requirement branch above: if
    // this edge ever stops requiring a reviewable asset, a borrowed null would
    // block the move forever with a message about a version nobody asked for
    const latestVersion = (await table<AssetVersion>('asset_versions')
      .list({ by: { item_id: item.id }, orderBy: [['version_number', 'desc']], limit: 1 }))[0] ?? null
    const lastRequest = (await table<WorkflowActivity>('workflow_activity').list({
      where: r => r.entity_type === 'content_item' && r.entity_id === item.id
        && r.action === 'status_change' && r.new_value === 'revision_required',
      orderBy: [['created_at', 'desc']],
      limit: 1,
    }))[0] ?? null
    if (needsNewVersion(latestVersion?.created_at ?? null, lastRequest?.created_at ?? null)) {
      throw new AuthzError('Add a new version with the revisions first.', 400)
    }
  }
  // A LINK CARD MOVES ON THE SCHEDULER'S WORD.
  //
  // Since the board reset a card is one deliverable with one pasted link and
  // what needs doing. The scheduler takes the link, posts it where they post
  // (the Schedule page, or the platform itself), and moves the card — Ready
  // to post → Posted. The card never asks for a channel, a time or a live
  // link, so the two evidence checks below apply only to the older media
  // cards, whose posting is recorded in `schedule_entries`.
  const linkCard = typeof (item as { link_url?: string | null }).link_url === 'string'
    && !!(item as { link_url?: string | null }).link_url
  if (!system && !linkCard && check.rule.requires === 'schedule_entry' && !isBriefTask) {
    const count = await table<ScheduleEntry>('schedule_entries')
      .count({ by: { item_id: item.id }, where: r => r.scheduled_at != null })
    if (!count) throw new AuthzError('Add at least one platform with a date/time before marking scheduled', 400)
  }
  if (!system && !linkCard && check.rule.requires === 'live_url') {
    // a platform is "published" once it has a live link OR was marked posted
    // in-app (publish_status flips to 'published' either way) — Stories have
    // no link, so requiring a URL would strand them
    const count = await table<ScheduleEntry>('schedule_entries')
      .count({ by: { item_id: item.id }, where: r => r.publish_status === 'published' })
    if (!count) throw new AuthzError('Add a live link, or mark a platform posted in-app, before publishing', 400)
  }

  // the race-condition guard: the row's CURRENT status is re-read immediately
  // before the write, so a request working from a stale snapshot — the two
  // Approve clicks that arrive together — is refused rather than replaying a
  // transition somebody already made
  const before = await table<ContentItemRow>('content_items').get(item.id, { fresh: true })
  if (!before || before.status !== from) {
    throw new AuthzError('This item was just updated by someone else — refresh and try again', 409)
  }
  // WHO IS BEING ASKED, recorded in the same write as the move.
  //
  // Picking reviewers used to narrow the email and nothing else, so the card
  // still read "your turn" to every manager on the client. The ids go on the
  // card, and a move with nobody picked CLEARS them — which is the whole
  // point: whoever acts, acts for everybody who was asked, and the card
  // leaves all of their Overviews at once. One write, so it can never be
  // left half-done.
  const asked = askedPatch(opts?.reviewerIds ?? null)
  // DELIVERED (the Team's Playbook): the moment the final is sent to the
  // client is the delivery date — "that's the moment our obligation is
  // met". Stamped once, the first time, and never moved: a piece that goes
  // back and forth was still delivered the first time it went. A client who
  // does not approve their own posts is delivered to at the approval instead.
  const deliveredNow = !isBriefTask && !isInternal
    && !(before as { delivered_at?: unknown }).delivered_at
    && (to === 'client_review' || (to === 'approved_for_scheduling' && from !== 'client_review' && item.client_approval_required === false))
  // WHO SCHEDULES IT (Abby, 11 Sep 2026: "Joy will assign to either Cath &
  // Raven for scheduling"): a card leaving the quality check with nobody
  // named is handed to the client's default schedulers, in the same write.
  // DELIVER ONLY (the playbook's clients who post their own, 11 Sep 2026):
  // the card ends at the client's approval — no scheduler is handed it and
  // nobody is told to book it
  const selfPosts = !isBriefTask && !isInternal && await deliverOnlyFor(item)
  // …only once it is SIGNED OFF (25 Sep 2026): a card going to the client is not handed to anyone yet — Jordan
  // Wilson's First Shoot sat "Handed to Cath" while the client had not answered
  // …and never when the caller hands it to someone itself (1 Oct 2026: "approve and hand" to Kim also
  // put Cath on the card and emailed her "needs a posting date")
  const defaults =(to === 'approved_for_scheduling' && schedulerIdsOf(item).length === 0 && !isBriefTask && !isInternal && !selfPosts && !opts?.callerHandsOver)
    ? await defaultSchedulersOf(item.client_id)
    : []
  // THE CARD GOES TO THE POSTING SIDE BY ITSELF (the owner, 1 Oct 2026): approved, and the client has
  // somebody under "Who schedules for this client" — the card's posts are made and handed to them
  // straight after this move (autoHandOver below), so nobody has to press Hand to…. Worked out before
  // the claim; done only by the request whose claim lands, and claimed again on its own, so it cannot fire twice.
  // …OR HANDED OVER IN PART (31 Dec 2026): Hand to… named who posts it while some videos were waiting, so the rest
  // of the card goes to that same person when it is approved
  const postingTo = (before as { posting_to?: string | null }).posting_to
  const partTargets = to === 'approved_for_scheduling' && postingTo ? await activeTeamIds([postingTo]) : []
  const autoTargets = (to === 'approved_for_scheduling' && !system && !isBriefTask && !isInternal && !selfPosts && !opts?.callerHandsOver)
    ? autoHandoverTargets({
      to,
      workCard: true,
      selfPosts,
      adhoc: (before as { adhoc_post?: unknown }).adhoc_post === true,
      callerHandsOver: opts?.callerHandsOver === true,
      clientSchedulers: partTargets.length > 0 ? partTargets : defaults.length > 0 ? defaults : await defaultSchedulersOf(item.client_id),
      picked: opts?.schedulerIds?.length ? await activeTeamIds(opts.schedulerIds) : partTargets,
      onCard: schedulerIdsOf(item),
    })
    : []
  let updated: ContentItemRow | null
  const movePatch = {
      status: to,
      ...asked,
      ...(deliveredNow ? { delivered_at: new Date().toISOString() } : {}),
      // the version the client is being given now — the newest their link will ever show (editing-portal-core.ts)
      ...(to === 'client_review' ? { client_round: roundOf(item as never), client_rounds: withClientRound((item as { client_rounds?: unknown }).client_rounds, roundOf(item as never)) } : {}),
      ...(defaults.length > 0 ? { scheduler_ids: defaults } : {}),
      // ACCEPTED: the round that went through, stamped here because the
      // hand-over to a scheduler moves the status back to Draft for the
      // posting job (share-link-core, 17 Sep 2026)
      ...(to === 'approved_for_scheduling' ? { accepted_at: new Date().toISOString(), accepted_round: roundOf(item as never) } : {}),
      // PINNED AT APPROVAL: the client's "posts their own content" setting
      // is read once, here, and written onto the card — so flipping the
      // setting later never moves a card that was already approved between
      // Ready to post and Delivered (the live walk of 11 Sep 2026)
      ...(to === 'approved_for_scheduling' && !isBriefTask && !isInternal
        && (before as { deliver_only?: unknown }).deliver_only == null
        ? { deliver_only: selfPosts } : {}),
  }
  try {
    // ONE WINNER (trap 11, the audit of 25 Sep 2026): the move lands only on a row still at `from`. The re-read above
    // is a courtesy; this is the guarantee — two presses at once (a pass and a send-back), one of them is refused.
    // WHAT THE CLIENT IS GIVEN IS FROZEN IN THIS SAME WRITE (the posting rebuild, 29 Sep 2026; SPEC §2.6, audit P1):
    // built from the row the claim read (movePatch touches no file or round field), so the files frozen are the
    // files the move saw. The portal's edit page reads these and never the live final_files, so a file added after
    // the send cannot reach the client. Only the move to With client writes it, and only for a piece of work.
    const frozenAt = new Date().toISOString()
    const freezing = to === 'client_review' && !isBriefTask && !isInternal
    const withFreeze = (row: ContentItemRow): ContentItemRow =>
      (freezing ? { ...row, client_frozen: clientFrozenFor(row as never, frozenAt) } as ContentItemRow : row)
    const taken = await table<ContentItemRow>('content_items').claim(item.id, cur =>
      (cur && cur.status === from ? withFreeze({ ...cur, ...movePatch } as ContentItemRow) : null))
    updated = taken.claimed ? taken.row : null
  } catch (e) {
    throw new AuthzError(e instanceof Error ? e.message : 'Could not update the item', 500)
  }
  if (!updated) {
    throw new AuthzError('This item was just updated by someone else — refresh and try again', 409)
  }

  // A SUPER ADMIN PASSING THE QUALITY CHECK IN THE REVIEWER'S PLACE (the
  // owner, 11 Sep 2026: "yes super admin can pass quality check"). Allowed,
  // no reason asked — but written into the history as a stand-in and told
  // to every flagged reviewer, so Joy knows what went past her. With nobody
  // flagged the super admin IS the reviewer, and nothing is marked.
  const standIns = !system
    && actor.role === 'super_admin' && actor.quality_reviewer !== true
    && from === 'quality_check' && (to === 'client_review' || to === 'approved_for_scheduling')
    && !isBriefTask && !isInternal
    ? await flaggedReviewers()
    : []
  const clientApproved = !system && actor.role === 'client' && from === 'client_review' && to === 'approved_for_scheduling'
  await logActivity({
    // no actor_id for the system, and the label carries who told us instead —
    // "Posted by Instagram" reads correctly in a trail of human names
    actor: system ? null : actor,
    clientId: item.client_id,
    entityType: 'content_item',
    entityId: item.id,
    action: 'status_change',
    oldValue: from,
    newValue: to,
    detail: system ? actor.label : standIns.length > 0 ? `${check.rule.label} · ${STAND_IN_MARK}` : clientApproved ? CLIENT_APPROVED_LINE : check.rule.label,
  })
  if (!system && standIns.length > 0 && !opts?.quiet) {
    afterResponse('stand-in pass notification', () => notifyStandInPass(actor, { ...item, status: to }, standIns, to))
  }
  if (selfPosts && to === 'approved_for_scheduling') {
    // the card's history says where it ended: delivered, the client's to post
    await logActivity({
      actor: system ? null : actor, clientId: item.client_id,
      entityType: 'content_item', entityId: item.id,
      action: DELIVERED_ACTION, detail: DELIVERED_LINE,
    })
  }
  // the card's batch, handed over — null when it was not (no scheduler set, or it could not be made:
  // the card then waits for Hand to…, exactly as before)
  const handed = !system && autoTargets.length > 0 ? await autoHandOver(actor as TeamUser, updated, autoTargets) : null
  if (defaults.length > 0) {
    await logActivity({
      actor: system ? null : actor, clientId: item.client_id,
      entityType: 'content_item', entityId: item.id,
      action: 'schedule_handoff', detail: `default schedulers: ${defaults.join(', ')}`,
    })
    // the same "please schedule this" the Hand to… dialog sends — but only
    // once there is something to book: a card passed to the CLIENT is one
    // the scheduler cannot open yet, and "needs a posting date" before the
    // client's yes was the wrong email at the wrong time (the live role-play
    // of 11 Sep 2026). They hold the card now and are told at the approval
    // (the `assigned_schedulers` audience on client_review → approved).
    // …unless the batch was handed to them just now: that hand-over sent the one notice
    if (!system && to === 'approved_for_scheduling' && !handed) {
      afterResponse('default scheduler handoff notification', () => notifyScheduleHandoff(actor, { ...item, scheduler_ids: defaults, status: to }, defaults))
    }
  }

  // approvals history for the decisions that matter
  if (!system && (to === 'approved_for_scheduling' || to === 'client_changes_requested')) {
    /**
     * WHO ACTUALLY GAVE THIS APPROVAL.
     *
     * The actor, and nothing else. This line used to read
     * `from === 'client_review' ? 'client' : 'internal'` as well, which was a
     * fair inference for as long as only a client could cause that move — and
     * became a lie the day an account manager could make it too. It filed the
     * manager's own decision in the `approvals` table under the client's name,
     * so a client asking "who approved this?" was answered with themselves.
     *
     * An approval record is a record of a person. Infer nothing.
     */
    await table('approvals').insert({
      item_id: item.id,
      approval_type: actor.role === 'client' ? 'client' : 'internal',
      decided_by: actor.id,
      decision: to === 'approved_for_scheduling' ? 'approved' : 'changes_requested',
    })
  }

  // Sharing a plan with the client IS showing it to them. The shoot's own
  // portal switch used to stay off after this move, so the brief read
  // "Plan with client" while the client could see nothing — two switches
  // for one intention. Turn it on here; an AM can still hide it again.
  if (isBriefTask && to === 'client_review' && item.batch_id) {
    try {
      await table<Batch>('batches').update(item.batch_id, { shared_with_client: true })
    } catch (e) {
      console.error('share plan with client: could not flag the shoot', e instanceof Error ? e.message : e)
    }
  }

  // ── the shoot closes itself ──
  // The last piece going live is the moment a shoot is finished; nobody
  // should have to remember a "Wrapped" button the day after. Best-effort and
  // fire-and-forget: a shoot that cannot wrap right now wraps on the next
  // publish, and a failure here never touches the publish itself.
  if (to === 'published' && item.batch_id) {
    void autoWrapBatch(item.batch_id, actorName || 'the app')
  }

  // ── the archive follows the decision ──
  // Approving a cut is what makes it THE cut, so that is the moment a copy
  // belongs in the shoot's finals; giving it a date is what commits it to a
  // month, so that is the moment a copy belongs under that month. Assets
  // only: a brief has no footage and an internal task has nothing to post.
  if (!isBriefTask && !isInternal) {
    if (to === 'approved_for_scheduling') mirrorLatestVersionSoon(item.id, 'final')
    if (to === 'scheduled') mirrorLatestVersionSoon(item.id, 'scheduled')
  }

  // notifications — after the response, kept alive by the platform (see
  // after-response.ts); the outbox dedupe makes retries safe
  const skip = new Set(opts?.skipAudiences ?? [])
  if (selfPosts) { skip.add('assigned_schedulers'); skip.add('schedulers') }
  // the scheduler handed the batch was told once, by the hand-over — not again by the move
  if (handed) { skip.add('assigned_schedulers'); skip.add('schedulers') }
  const audiences = opts?.quiet ? [] : (TRANSITION_NOTIFICATIONS[`${from}>${to}`] ?? []).filter(a => !skip.has(a))
  const isClientFacing = to === 'client_review'
  const reviewerIds = (opts?.reviewerIds ?? []).filter(x => typeof x === 'string').slice(0, 20)
  const schedulerIds = [...(opts?.schedulerIds ?? []).filter(x => typeof x === 'string'), ...defaults].slice(0, 20)
  afterResponse('notification fan-out', async () => {
    // who this move reached, written onto the card when the fan-out is done
    const told: string[] = []
    // one email per person per move, whichever audiences name them (the
    // reviewer who is also the client's manager, the Ops contact who is a
    // super admin)
    const toldAlready = new Set<string>()
    for (const audience of audiences) {
      let people = await resolveAudience(audience, item)
      if (audience === 'account_managers' && reviewerIds.length > 0) {
        // the actor picked their reviewers — honour the choice, but only
        // among active managing roles (a picked editor or a stale id is
        // silently dropped, never trusted)
        const picked = await table<TeamUserRow>('team_users')
          .list({ where: u => reviewerIds.includes(u.id) })
        const chosen = picked.filter(u =>
          u.active_status && (u.role === 'account_manager' || u.role === 'super_admin'))
        if (chosen.length > 0) people = chosen
      }
      // A CLIENT'S OWN DECISION ON A CARD also goes to the one inbox that hears every client answer
      // (client-answer-inbox-core, 27 Nov 2026) — with the account managers, as the same email
      if (audience === 'account_managers' && !system && actor.role === 'client') {
        const { withClientAnswerInbox } = await import('./client-answer-inbox')
        people = await withClientAnswerInbox(people)
      }
      if (audience === 'assigned_schedulers') {
        if (schedulerIds.length > 0) {
          // the approver picked who schedules this — same trust rule as
          // reviewers, but the pool is the whole team: scheduling is an
          // assignment, so a stale id or a client account is all that is
          // dropped. The item's own scheduler_ids are written AFTER this runs,
          // so the pre-transition snapshot resolveAudience saw is empty and
          // the pick is the only thing that knows who was chosen.
          const picked = await table<TeamUserRow>('team_users')
            .list({ where: u => schedulerIds.includes(u.id) })
          // the actor is NOT filtered out here: an approver who picks only
          // themselves would leave chosen empty and fall back to the default
          // broadcast — the whole team emailed. The loop below skips them.
          const chosen = picked.filter(u =>
            u.active_status && u.role !== 'client')
          if (chosen.length > 0) people = chosen
        }
        // approved and handed to nobody: nobody with the scheduler hat hears
        // (15 Sep 2026) — the card waits on the editing side for the manager's
        // hand-over, and that is what tells the scheduler it goes to
      }
      // A client has no login, so their email has to carry THEIR link — the
      // share token, read once for the whole loop rather than per recipient.
      let clientShareToken: string | null = null
      if (audience === 'client_users' && item.client_id) {
        try {
          const row = await table<{ id: string; share_token?: string | null }>('clients')
            .get(String(item.client_id))
          const token = typeof row?.share_token === 'string' ? row.share_token.trim() : ''
          clientShareToken = token || null
        } catch { /* no token found — the fallback link still works for a login */ }
      }
      for (const person of people) {
        if (actorId && person.id === actorId) continue // don't notify yourself
        if (toldAlready.has(person.id)) continue
        toldAlready.add(person.id)
        const label = audience === 'client_users' ? CLIENT_LABELS[to] : check.rule.label
        // The subject used to be the BUTTON THE SENDER PRESSED: "Ask for
        // changes: Winter Reel 3" lands in the editor's inbox reading as an
        // instruction to them, when it means the opposite. It now says what
        // the RECIPIENT has to do, or plainly reports the new stage when the
        // move is not theirs.
        const subject = audience === 'client_users'
          ? `${item.title} — ${label}`
          // already with the person who posts it (handed just above): the managers are told so, not asked to do it
          : clientApproved && handed ? `Client approved: ${item.title} — it is with the scheduler`
          : clientApproved ? `Client approved: ${item.title} — hand it to a scheduler`
          : transitionSubject({
              title: item.title,
              to,
              // a delivered card is never "now Ready to post" to anyone
              stageLabel: stageWordFor(to, selfPosts, stageLabel(to)),
              recipientRole: (person as { role?: Role }).role ?? null,
              turns: isBriefTask ? BRIEF_STATUS_TURN : undefined,
            })
        const dueWords = longDate(item.due_date)
        const outcome = await notify({
          actorName,
          actorEmail,
          actorClerkId: system ? null : actor.clerk_user_id,
          eventType: `transition_${from}_${to}`,
          entityType: 'content_item',
          // keyed on THIS successful write (updated_at bumps on every update):
          // a repeated edge — even at the same version — notifies again, while
          // a retried request cannot double-send because the optimistic guard
          // 409s before a second write ever happens
          entityId: `${item.id}#${updated.updated_at ?? `v${item.current_version_number}`}`,
          recipientId: person.id,
          recipientEmail: person.email,
          // so PAUSE_CLIENT_NOTIFICATIONS can hold the client's side back
          // during a rebuild while the team keeps hearing everything
          toClient: audience === 'client_users',
          subject,
          bodyHtml: renderEmail(
            subject,
            isClientFacing && audience === 'client_users'
              ? isBriefTask
                // the plan and the piece are different things to a client, and
                // the portal shows each in its own place
                ? `<p>Your shoot plan for <strong>${escapeHtml(item.title)}</strong> is ready for you to look over.</p>` +
                  `<p>Open your portal to approve it or tell us what to change — it&rsquo;s under Shoot plans.</p>`
                // a piece coming BACK from approved carries a different
                // sentence: they already said yes to the old version once
                : `<p><strong>${escapeHtml(item.title)}</strong> — ${clientArrivalLine(from)}</p>`
              // the raw status is a database value, not a sentence — every
              // human-facing surface says the same plain words, and a shoot
              // brief says them its own way ("Shoot booked", not "Published")
              : `<p><strong>${escapeHtml(item.title)}</strong> moved from “${escapeHtml(stageLabel(from))}” to “${escapeHtml(stageLabel(to))}” by ${escapeHtml(actorWord)}.</p>` +
                // it never said what the reader had to do, or by when,
                // with the due date sitting right there in scope
                `<p><strong>What happens next:</strong> ${escapeHtml(clientApproved && handed ? CLIENT_APPROVED_HANDED : clientApproved ? CLIENT_APPROVED_NEXT : whatHappensNext(to))}</p>` +
                (dueWords ? `<p><strong>Due:</strong> ${escapeHtml(dueWords)}</p>` : '') +
                (opts?.note?.trim() && audience !== 'client_users'
                  ? `<p><strong>Note:</strong><br>${escapeHtml(opts.note.trim()).replace(/\n/g, '<br>')}</p>`
                  : ''),
            // a client account cannot open the team dashboard — send them to
            // their portal; the team gets the item itself
            audience === 'client_users' ? 'Open your portal' : OPEN_ITEM_CTA,
            // A CLIENT HAS NO LOGIN. /client is Clerk-gated, so the one email
            // that says "your work is ready" used to land a restaurant owner
            // on a sign-in screen and stop. Their share link is the portal
            // they actually have; /client stays as the fallback for a client
            // account that does have a login.
            audience === 'client_users'
              ? (clientShareToken
                  // an edit sent to the client opens on its clips and comments —
                  // the editing portal (16 Sep 2026); everything else, their board
                  ? `${DASHBOARD_URL}${to === 'client_review' && portalHasWork({ ...item, status: to } as never) ? editingPortalPath(clientShareToken, item.id) : `/portal/${clientShareToken}`}`
                  : `${DASHBOARD_URL}/client`)
              : `${DASHBOARD_URL}${itemPath({ ...item, status: to }, (person as { role?: string | null }).role)}`
          ),
        })
        told.push(`${person.name || person.email} (${outcome})`)
      }
    }
    // WHO WAS TOLD, ON THE CARD (the owner, 14 Sep 2026: "quality check did
    // not notify — can you check what happened?"): the answer is a line in
    // the card's history — each person reached and what the mailer said
    // (sent, muted by their own setting, failed, duplicate), or why nobody was
    try {
      await logActivity({
        actor: null, clientId: item.client_id,
        entityType: 'content_item', entityId: item.id,
        action: 'notified', newValue: to,
        detail: told.length > 0
          ? `Told: ${told.join(', ')}`
          : opts?.quiet
            ? 'Told nobody — their own post, cleared by themselves'
          : audiences.length === 0
            ? 'Told nobody — this move tells no one'
            : 'Told nobody — no active person matched (no quality checker, manager or holder on this card)',
      })
    } catch (e) {
      console.error('notified line:', e)
    }
  })

  // live hint for every open board/queue/calendar/item page
  announceItemChange({ item_id: item.id, client_id: item.client_id, status: to, kind: 'transition' })

  return updated as ContentItem
}

/**
 * Append a new asset version with race-safe numbering: compute next number,
 * insert; on unique-constraint collision (concurrent upload won the number),
 * retry with the next. Bounded retries — no infinite loops.
 */
export async function addVersion(
  actor: TeamUser,
  itemId: string,
  links: {
    file_url?: string; dropbox_url?: string; drive_url?: string; notes?: string
    /** the ordered slides of a carousel — already normalised by the caller */
    files?: Slide[]
  },
) {
  // `file_url` is slide one, always. Every reader written before carousels
  // existed — the portal preview, the mirror, the publish planner — points at
  // that column, so a multi-slide version still shows and still publishes
  // something real to anything that has not been taught about `files` yet.
  const slides = links.files ?? []
  const firstUrl = links.file_url ?? slides[0]?.url ?? ''
  /**
   * WHERE THE FILES CAME FROM, recorded on the version itself.
   *
   * Read off the slides rather than passed in, so there is one answer and no
   * caller can disagree with the files it just handed over. `'drive'` the
   * moment ANY slide was picked out of the agency's Drive: the point of the
   * column is "this version contains files that are already in Drive", and
   * one of them is enough to make copying the set back wrong. The Drive file
   * id is the first picked slide's — the rest travel on `files`, one per
   * slide.
   */
  const picked = slides.filter(s => s.source === 'drive')
  const source = picked.length > 0 ? 'drive' : null
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await table<AssetVersion>('asset_versions')
      .list({ by: { item_id: itemId }, orderBy: [['version_number', 'desc']] })
    const nextNumber = (existing[0]?.version_number ?? 0) + 1

    // (item_id, version_number) was unique in Postgres, and it still is: a
    // version row's id IS `<item_id>__<version_number>`, so the insert of a
    // number a concurrent upload already took is refused rather than
    // overwriting it — which is what sends us round the loop below.
    let data: AssetVersion
    try {
      data = await table('asset_versions').insert({
        item_id: itemId,
        version_number: nextNumber,
        file_url: firstUrl,
        files: slides,
        dropbox_url: links.dropbox_url ?? '',
        drive_url: links.drive_url ?? '',
        notes: links.notes ?? null,
        uploaded_by: actor.id,
        source,
        source_drive_file_id: picked[0]?.drive_file_id ?? null,
      }) as unknown as AssetVersion
    } catch (e) {
      if (e instanceof DbError && e.code === 'unique') continue
      throw new AuthzError(e instanceof Error ? e.message : 'Could not add the version', 500)
    }

    const item = await table<ContentItemRow>('content_items').get(itemId)
    // never move backwards
    if (item && item.current_version_number < nextNumber) {
      await table<ContentItemRow>('content_items')
        .update(itemId, { current_version_number: nextNumber })
    }
    await logActivity({
      actor,
      entityType: 'content_item',
      entityId: itemId,
      action: 'version_added',
      newValue: `v${nextNumber}`,
    })
    return data
  }
  throw new AuthzError('Could not allocate a version number — please retry', 409)
}

/** the card's owner, when they are a general user — the person who makes AND
 *  books their own work, so the scheduler pool is not told about it */
async function generalOwnerOf(item: { owner_id?: string | null }): Promise<TeamUserRow | null> {
  if (!item.owner_id) return null
  const owner = await table<TeamUserRow>('team_users').get(item.owner_id).catch(() => null)
  return owner && owner.role === 'general' && owner.active_status ? owner : null
}

/**
 * A CARD MADE BY THE PERSON DOING THE WORK (the owner, 14 Sep 2026: "when an
 * editor creates their own task, does it notify the AM? They should"). The
 * client's account managers hear — or the super admins, when the client has
 * none — with the card open on their own board. The client's OWN managers
 * making a card tell nobody: it is their client. Anyone else — an editor, a
 * general user, a super admin who does not manage this client (the owner,
 * 15 Sep 2026: "a super admin created a card in Editor and assigned it to
 * themselves, but the AM was not notified") — tells the managers. After the
 * response, like every other email here.
 */
export function notifyCardMade(actor: TeamUser, item: ContentItem) {
  afterResponse('card-made notification', async () => {
    const managers = await resolveAudience('account_managers', item)
    // the maker manages this client: nobody to tell
    if (managers.some(m => m.id === actor.id)) return
    const client = item.client_id
      ? await table<{ id: string; name?: string | null }>('clients').get(item.client_id).catch(() => null)
      : null
    const who = actor.name || actor.email
    const clientName = client?.name ? String(client.name) : null
    const subject = `${who} made a card${clientName ? ` for ${clientName}` : ''}: ${item.title}`
    const brief = String((item as { brief?: string | null }).brief ?? '').trim()
    await Promise.all(managers.filter(m => m.id !== actor.id).map(m => notify({
      actorName: actor.name,
      actorEmail: actor.email,
      actorClerkId: actor.clerk_user_id,
      eventType: 'card_made',
      entityType: 'content_item',
      entityId: `${item.id}#made#${m.id}`,
      recipientId: m.id,
      recipientEmail: m.email,
      subject,
      bodyHtml: renderEmail(
        subject,
        `<p><strong>${escapeHtml(who)}</strong> made a card on ${escapeHtml(clientName ?? 'a client')}${item.batch_id ? ' from a shoot' : ''}: <strong>${escapeHtml(item.title)}</strong>.</p>` +
        (brief ? `<p><strong>What needs doing:</strong> ${escapeHtml(brief.slice(0, 500))}</p>` : '') +
        '<p>Nothing is needed from you yet — this is so you know it exists and can see it on your board.</p>',
        OPEN_ITEM_CTA,
        `${DASHBOARD_URL}${itemPath(item, (m as { role?: string | null }).role)}`,
      ),
    })))
  })
}
