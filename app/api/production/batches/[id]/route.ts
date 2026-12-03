import { sanitiseScripts } from '../../../../lib/script-core'
import { NextResponse } from 'next/server'
import { isQualityReviewer } from '../../../../lib/identity-core'
import { SHOOT_BRIEF_SLUG } from '../../../../lib/brief-task-core'
import { table, withRequestCache } from '@/lib/db'
import { attachOne } from '@/lib/db-join'
import type { Batch, Client, ContentItem, ShootProposal, TeamUser } from '@/lib/db-types'
import { requireRole, authzErrorResponse } from '../../../../lib/authz'
import { autoShareIfReady } from '../../../../lib/shoot-auto-share'
import { canOpenBatch, shootManager } from '../../../../lib/production-access'
import { logActivity } from '../../../../lib/workflow'
import { announceBatchChange, announceItemChange } from '../../../../lib/production-live'
import { onShootDateChanged } from '../../../../lib/gdrive-hooks'
import { ensureShootCard } from '../../../../lib/plan-cards'
import { fillFootageFolder, handOverAtGo, handOverFootageNow, melbourneToday, replaceFootageFolder } from '../../../../lib/shoot-handover'
import { linkKindOf } from '../../../../lib/card-link-core'
import {
  applyCanvasOp, sanitiseCanvasCards, sanitisePlannedDeliverables, sanitiseReferenceMedia, sanitiseShotList,
  shootDeletion,
} from '../../../../lib/batch-brief-core'
import { NOT_YOUR_PAGE, SKIP_REVIEW_REFUSED, acksOf, canManageShoot, footageReadyToHand, maySkipPlanReview, peopleOnShoot, planReviewRequired, sanitiseBriefSkipped } from '../../../../lib/shoot-sop-core'
import { portalToggles } from '../../../../lib/portal-owner-core'
import { binAfter, cardsToRestore } from '../../../../lib/canvas-bin-core'
import { cancelReplacedPullSoon, startPullSoon } from '../../../../lib/drive-pull'

/**
 * Load a shoot the caller may WORK — the shoot page and every button on it
 * are the manager's (the AM on the client, the shoot's creator, a super
 * admin, a general user). Anyone else, including the editor and the crew,
 * is refused with where to go instead (the owner, 12 Sep 2026: "editors
 * shouldn't be seeing that page on the dashboard").
 */
async function loadBatch(user: Awaited<ReturnType<typeof requireRole>>, id: string, mode: 'work' | 'read' = 'work') {
  const found = await table<Batch>('batches').get(id)
  if (!found) return { response: NextResponse.json({ error: 'Shoot not found' }, { status: 404 }) }
  const batch = (await attachOne([found], 'client_id', 'clients', ['name']))[0]
  const me = await shootManager(user)
  // THE QUALITY CHECKER READS THE PLAN HERE (the owner, 13 Sep 2026: "this
  // person is the quality checker and he couldn't go to review the shoot
  // page"): the review buttons live on this page, so a reviewer opens it —
  // to read, and to pass or send back; every other button is still refused
  // EDITORS AND SCHEDULERS EDIT EVERY SHOOT PAGE (the owner, 5 Nov 2026: "view everything, edit etc", every client).
  // Only the page's contents: moving a shoot between stages, signing it off and sharing it stay with its managers
  // (the stage, decide, review and share routes keep canManageShoot)
  const manages = canManageShoot(me, batch) || user.role === 'editor' || user.role === 'scheduler'
  // …and so does EVERYONE ON THE SHOOT (13 Sep 2026: "whoever receives the
  // brief has a dedicated page to see the plan"): the crew and the editor
  // read the plan here, on a page that writes nothing
  const onIt = !manages && ((await canOpenBatch(user, batch)) || peopleOnShoot(batch).includes(user.id))
  const reader = mode === 'read' && (isQualityReviewer(user) || onIt)
  if (!manages && !reader) {
    return { response: NextResponse.json(onIt ? NOT_YOUR_PAGE : { error: 'You are not on this client or this shoot' }, { status: 403 }) }
  }
  return { batch, readOnly: !manages }
}

/** One shoot, with its cards and its people — the shoot page's data. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    const user = await requireRole('scheduler')
    const { id } = await params
    const loaded = await loadBatch(user, id, 'read')
    if ('response' in loaded) return loaded.response
    const b = loaded.batch

    // ONE read of the people table serves every name below; the other reads
    // are of different tables, so the whole page costs five.
    const [itemRows, people, proposal, clientRow] = await Promise.all([
      table<ContentItem>('content_items').list({
        by: { batch_id: id }, orderBy: [['created_at', 'asc']], limit: 100,
      }),
      table<TeamUser>('team_users').list(),
      b.proposal_id ? table<ShootProposal>('shoot_proposals').get(b.proposal_id) : Promise.resolve(null),
      table<Client>('clients').get(b.client_id),
    ])
    const items = await attachOne(itemRows, 'work_kind_id', 'work_kinds', ['slug'])
    const personById = new Map(people.map(u => [u.id, u]))
    const nameOf = (uid: string | null | undefined) => {
      const p = uid ? personById.get(uid) : null
      return p ? (p.name || p.email) : null
    }
    // THE PEOPLE ON THE SHOOT: the crew and the editor, each with whether
    // and when they read the plan
    const acked = new Map(acksOf(b).map(a => [a.user_id, a.at]))
    const crew = peopleOnShoot(b).map(uid => ({
      id: uid, name: nameOf(uid) ?? 'Someone', role: personById.get(uid)?.role ?? null,
      acknowledged_at: acked.get(uid) ?? null,
    }))
    const team = people.filter(p => p.active_status === true && p.role !== 'client')
      .map(p => ({ id: p.id, name: p.name || p.email, role: p.role }))
    // every stamp's person, by name — "by the team" where the row predates
    // the column (the page reads the null)
    const names: Record<string, string | null> = {}
    for (const col of ['created_by', 'owner_id', 'brief_shared_by', 'aligned_by', 'client_confirmed_by', 'client_shared_by', 'go_by', 'reminder_sent_by', 'footage_handed_by', 'editor_id', 'last_edited_by', 'go_override_by'] as const) {
      names[col] = nameOf(b[col])
      // …and by their id, which is how the page looks a stamp's person up —
      // keyed by column alone, every stamp read "by the team" (13 Sep 2026)
      if (b[col]) names[String(b[col])] = nameOf(b[col])
    }
    for (const uid of peopleOnShoot(b)) names[uid] = nameOf(uid)

    return NextResponse.json({
      batch: b,
      // the page draws the plan read-only for somebody who may not work it
      read_only: loaded.readOnly === true,
      portal_token: clientRow?.share_token ?? null,
      client_email: clientRow?.email ?? null,
      items,
      last_edited_by_name: names.last_edited_by,
      last_edited_at: b.last_edited_at ?? null,
      proposal: proposal ?? null,
      viewer_role: user.role,
      viewer_id: user.id,
      // the quality review gate on THIS plan, and whether the viewer answers it
      plan_review_required: planReviewRequired(b, { createdByRole: personById.get(b.created_by ?? '')?.role ?? null, ownerRole: personById.get(b.owner_id ?? '')?.role ?? null }),
      viewer_is_reviewer: isQualityReviewer(user) || user.role === 'super_admin',
      crew,
      team,
      names,
      editor_name: names.editor_id,
      go_by_name: names.go_by,
      brief_shared_by_name: names.brief_shared_by,
      footage_handed_by_name: names.footage_handed_by,
    })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}

/** Field-level edits — the browser sends ONLY the field that changed, so two
 *  people editing different parts of a plan cannot clobber each other's
 *  jsonb wholesale. Stages never move here; that is the stage route. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    const user = await requireRole('scheduler')
    const { id } = await params
    const loaded = await loadBatch(user, id)
    if ('response' in loaded) return loaded.response
    const batch = loaded.batch
    const body = await req.json()
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })

    // a manager changing a BOOKED date is its own audited act, with a reason
    if (body.action === 'change_date') {
      const reason = String(body.reason ?? '').trim()
      const newDate = String(body.shoot_date ?? '').trim()
      if (!reason) return NextResponse.json({ error: 'Say why the date is moving — the team sees this' }, { status: 422 })
      if (!newDate || Number.isNaN(new Date(newDate).getTime())) {
        return NextResponse.json({ error: 'Pick a valid date' }, { status: 422 })
      }
      const d = new Date(newDate)
      const data = await table('batches')
        .update(id, { shoot_date: newDate, month: d.getUTCMonth() + 1, year: d.getUTCFullYear() }) as unknown as Batch | null
      if (!data) return NextResponse.json({ error: 'Shoot not found' }, { status: 404 })
      await logActivity({
        actor: user, clientId: batch.client_id,
        entityType: 'batch', entityId: id, action: 'date_changed',
        oldValue: batch.shoot_date ?? '', newValue: newDate, detail: reason,
      })
      announceBatchChange({ batch_id: id, client_id: batch.client_id, status: data.status ?? 'brief', kind: 'updated' })
      // the folder leads with the month; the month just changed
      onShootDateChanged(data)
      return NextResponse.json(data)
    }

    const now = new Date().toISOString()
    const patch: Record<string, unknown> = {}
    // canvas edits arrive as per-card ops and merge server-side, so two people
    // moving different cards both win. Per-card last-write-wins; the small
    // read-modify-write window is accepted for v1.
    if (body.canvas_op && typeof body.canvas_op === 'object') {
      // REMOVED CARDS ARE KEPT 30 DAYS (canvas-bin-core, 3 Dec 2026): whatever leaves the board in this change is
      // kept beside it; `restore` puts kept cards back
      const op = body.canvas_op as { upsert?: unknown; remove?: unknown; restore?: unknown }
      const before = sanitiseCanvasCards(batch.canvas_cards)
      const kept = (batch as { canvas_removed?: unknown }).canvas_removed
      const back = Array.isArray(op.restore) ? cardsToRestore(kept, op.restore.slice(0, 200).map(x => String(x ?? '')), before) : null
      const after = applyCanvasOp(batch.canvas_cards, back ? { upsert: back } : { upsert: op.upsert, remove: op.remove })
      patch.canvas_cards = after
      patch.canvas_removed = binAfter(kept, before, after, { id: user.id, name: user.name ?? null }, now)
    }
    if ('title' in body) {
      const t = String(body.title ?? '').trim().slice(0, 120)
      if (!t) return NextResponse.json({ error: 'A shoot needs a title' }, { status: 422 })
      patch.title = t
    }
    if ('description' in body) patch.description = String(body.description ?? '').slice(0, 2000) || null
    if ('concept' in body) patch.concept = String(body.concept ?? '').slice(0, 8000) || null
    if ('location' in body) patch.location = String(body.location ?? '').slice(0, 300) || null
    if ('shot_list' in body) patch.shot_list = sanitiseShotList(body.shot_list)
    if ('scripts' in body) patch.scripts = sanitiseScripts(body.scripts)
    if ('planned_deliverables' in body) patch.planned_deliverables = sanitisePlannedDeliverables(body.planned_deliverables)
    if ('reference_media' in body) patch.reference_media = sanitiseReferenceMedia(body.reference_media)
    // the same rule as on create: an active team member, never a client (21 Sep 2026 — the shoot page can now change it)
    if ('owner_id' in body) {
      const named = body.owner_id ? await table<{ id: string; active_status?: boolean; role?: string }>('team_users').get(String(body.owner_id)).catch(() => null) : null
      if (body.owner_id && (!named || named.active_status !== true || named.role === 'client')) {
        return NextResponse.json({ error: 'The account manager has to be an active team member' }, { status: 400 })
      }
      patch.owner_id = named?.id ?? null
    }
    // WHO THE SHOOT IS FOR, and what its plan is called on a person's portal (15 Sep 2026)
    if ('for_contact_id' in body) {
      const who = typeof body.for_contact_id === 'string' && body.for_contact_id.trim() ? body.for_contact_id.trim() : null
      if (who) {
        const person = await table<{ id: string; client_id: string }>('client_contacts').get(who).catch(() => null)
        if (!person || person.client_id !== batch.client_id) {
          return NextResponse.json({ error: 'That person is not on this client' }, { status: 400 })
        }
      }
      patch.for_contact_id = who
    }
    if ('portal_show_business' in body || 'portal_show_person' in body) {
      const cur = batch as { portal_show_business?: boolean | null; portal_show_person?: boolean | null }
      Object.assign(patch, portalToggles(
        'portal_show_business' in body ? body.portal_show_business !== false : cur.portal_show_business !== false,
        'portal_show_person' in body ? body.portal_show_person !== false : cur.portal_show_person !== false,
      ))
    }
    // the parts this shoot does not need — known keys only, never the date and place (21 Sep 2026)
    if ('brief_skipped' in body) patch.brief_skipped = sanitiseBriefSkipped(body.brief_skipped)
    // ── the Shoot Brief SOP's nine parts ──
    for (const [field, max] of [
      ['objective', 2000], ['script', 8000], ['call_time', 60], ['talent', 1000],
      ['props_wardrobe', 2000], ['client_availability', 1000], ['editor_priorities', 2000],
    ] as const) {
      if (field in body) patch[field] = String(body[field] ?? '').trim().slice(0, max) || null
    }
    if ('footage_url' in body) {
      const raw = String(body.footage_url ?? '').trim()
      if (raw) {
        const check = linkKindOf(raw)
        if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 422 })
        patch.footage_url = check.url
      } else {
        patch.footage_url = null
      }
    }
    // DELIVERY ONLY, SAID ON THE SHOOT (the owner, 14 Sep 2026): the word goes
    // on the shoot here, and onto every card on it once the write is in
    if ('deliver_only' in body) patch.deliver_only = body.deliver_only === true ? true : body.deliver_only === false ? false : null
    // NO QUALITY CHECK NEEDED (29 Oct 2026): a manager's word, with who and when kept
    if ('plan_review_skipped' in body) {
      if (!maySkipPlanReview(user.role)) return NextResponse.json({ error: SKIP_REVIEW_REFUSED }, { status: 403 })
      const on = body.plan_review_skipped === true
      patch.plan_review_skipped = on
      patch.plan_review_skipped_by = on ? user.id : null
      patch.plan_review_skipped_at = on ? new Date().toISOString() : null
    }
    // THE CLIENT APPROVES IT FIRST (2 Nov 2026): holds the plan's automatic share until the client approves
    if ('client_approval_needed' in body) patch.client_approval_needed = body.client_approval_needed === true
    if ('edit_deadline' in body) {
      const d = body.edit_deadline ? String(body.edit_deadline).slice(0, 10) : ''
      if (d && Number.isNaN(new Date(`${d}T00:00:00`).getTime())) {
        return NextResponse.json({ error: 'Enter a valid editor deadline' }, { status: 422 })
      }
      patch.edit_deadline = d || null
    }
    // ── the people on the shoot ──
    if ('editor_id' in body || 'crew_ids' in body) {
      const team = await table<TeamUser>('team_users').list({ where: u => u.active_status === true && u.role !== 'client' })
      const byId = new Map(team.map(u => [u.id, u]))
      if ('editor_id' in body) {
        const eid = body.editor_id ? String(body.editor_id) : ''
        // the same people the shoot page's picker offers: editors first, then
        // the managers who also cut (the owner, 13 Sep 2026: "can an account
        // manager / super admin get the editing feature?" — yes). The route
        // only knew the first group, so picking a manager was refused with
        // "has to be one of the editors" (the MD Media shoot, 15 Sep 2026).
        if (eid && !['editor', 'account_manager', 'super_admin'].includes(byId.get(eid)?.role ?? '')) {
          return NextResponse.json({ error: 'The editor on a shoot has to be one of the editors, or a manager who also cuts' }, { status: 422 })
        }
        patch.editor_id = eid || null
      }
      if ('crew_ids' in body) {
        const raw: string[] = Array.isArray(body.crew_ids) ? body.crew_ids.map(String) : []
        patch.crew_ids = [...new Set(raw.filter(uid => byId.has(uid)))]
      }
    }
    // ── the two ticks on the way to "go" — with who ticked them ──
    for (const [flag, col, who] of [['aligned', 'aligned_at', 'aligned_by'], ['client_confirmed', 'client_confirmed_at', 'client_confirmed_by']] as const) {
      if (flag in body) {
        const on = body[flag] === true
        patch[col] = on ? now : null
        patch[who] = on ? user.id : null
      }
    }
    if ('shared_with_client' in body) {
      // the switch only shows or hides the shoot on the portal. It never
      // stamps "shared with the client": that is the share-client route,
      // which emails them. The owner, 13 Sep 2026: "i accidentally toggled
      // and updated the status with the client since" — a stamp nobody
      // sent, on a real client's shoot.
      patch.shared_with_client = body.shared_with_client === true
    }
    if ('share_board' in body) patch.share_board = body.share_board === true
    if ('board_name' in body) patch.board_name = String(body.board_name ?? '').trim().slice(0, 80) || null
    if ('shoot_date' in body) {
      // freely editable while still a plan; once booked, the date is a
      // commitment and moves only through change_date above
      if (batch.status !== 'brief') {
        return NextResponse.json({ error: 'The shoot is booked — use “Change date”' }, { status: 409 })
      }
      const d = body.shoot_date ? String(body.shoot_date) : ''
      if (d) {
        const t = new Date(`${d}T00:00:00`)
        const yr = t.getUTCFullYear()
        if (Number.isNaN(t.getTime()) || yr < 2024 || yr > 2100) {
          return NextResponse.json({ error: 'Enter a valid shoot date' }, { status: 422 })
        }
      }
      patch.shoot_date = d || null
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })
    }

    const data = await table('batches').update(id, patch) as unknown as Batch | null
    if (!data) return NextResponse.json({ error: 'Shoot not found' }, { status: 404 })
    // stamp who last edited — best-effort, so a failure here never loses the
    // edit the user just made
    try {
      await table('batches').update(id, { last_edited_by: user.id, last_edited_at: now })
    } catch { /* the edit itself already landed */ }
    if ('plan_review_skipped' in patch) {
      await logActivity({
        actor: user, clientId: batch.client_id, entityType: 'batch', entityId: id,
        action: patch.plan_review_skipped ? 'plan_review_skipped' : 'plan_review_skip_undone',
      })
    }
    for (const [flag, col] of [['aligned', 'aligned_at'], ['client_confirmed', 'client_confirmed_at']] as const) {
      if (flag in body) {
        await logActivity({
          actor: user, clientId: batch.client_id, entityType: 'batch', entityId: id,
          action: patch[col] ? `sop_${flag}` : `sop_${flag}_undone`,
        })
      }
    }
    // the shoot's word on delivery reaches every card on it (a card's own
    // word can still be changed afterwards); the plan's new cards are born
    // with it (plan-cards.ts)
    if ('deliver_only' in patch) {
      const onShoot = await table<ContentItem>('content_items').list({ by: { batch_id: id }, limit: 500 })
      await Promise.all(onShoot.map(i => table('content_items').update(i.id, { deliver_only: patch.deliver_only })))
      for (const i of onShoot) announceItemChange({ item_id: i.id, client_id: i.client_id, status: i.status, kind: 'updated' })
    }
    announceBatchChange({ batch_id: id, client_id: batch.client_id, status: data.status ?? 'brief', kind: 'updated' })
    // the plan of a shoot that is already booked is work now: a shoot with
    // no card yet gets its one card straight away
    if ('planned_deliverables' in patch && data.status !== 'brief') {
      try {
        await ensureShootCard(user, data)
      } catch (e) {
        console.error('plan cards after edit:', e)
      }
    }
    // a shoot folder is named by its MONTH, and a plan with no date yet was
    // filed under the month it was raised in — put it right the moment the
    // date exists
    // THE FOOTAGE FOLDER IS PULLED INTO OUR STORAGE the moment it is pasted
    // (the owner, 16 Sep 2026: "a proper loading feature for the shoot brief
    // footage when added, so we know how long it would take")
    // A DIFFERENT LINK (the owner, 16 Sep 2026: "I submitted the wrong footage
    // — let me submit again; when in the process I change the link, it
    // cancels"): the old link's pull is called off first, then the new one
    // starts, and the cards that carried the old link get the new one below
    const oldFootage = String(loaded.batch.footage_url ?? '').trim()
    const footageReplaced = 'footage_url' in patch && String(patch.footage_url ?? '') !== oldFootage && !!oldFootage
    if (footageReplaced) cancelReplacedPullSoon({ kind: 'batch', scopeId: data.id, oldUrl: oldFootage, newUrl: patch.footage_url ? String(patch.footage_url) : null })
    if ('footage_url' in patch && patch.footage_url) startPullSoon({ kind: 'batch', scopeId: data.id, folderUrl: String(patch.footage_url), by: user.id, purpose: 'folder' })
    if ('shoot_date' in patch) onShootDateChanged(data)
    // THE EDITOR NAMED AFTER SHARING OR GO gets the card the moment they are
    // named — the same handover go does, so nothing waits for a press
    if ('editor_id' in patch && patch.editor_id && (data.go_at || data.brief_shared_at || data.status !== 'brief')) {
      try { await handOverAtGo(user, data) } catch (e) { console.error('handover after naming the editor:', e) }
    }
    // …and a footage folder REPLACED after the handover is swapped on the cards
    // that carried the old one (16 Sep 2026)
    if (footageReplaced && data.footage_handed_at) {
      try { await replaceFootageFolder(user as never, data, oldFootage) } catch (e) { console.error('footage folder replaced after handover:', e) }
    }
    // a footage folder pasted AFTER the handover reaches the cards now
    if ('footage_url' in patch && patch.footage_url && data.footage_handed_at) {
      try { await fillFootageFolder(data) } catch (e) { console.error('footage folder after handover:', e) }
    }
    // …and one pasted once the shoot has happened IS the handover (13 Sep
    // 2026): the editor is told, nobody has to press anything
    if ('footage_url' in patch && patch.footage_url && footageReadyToHand(data, melbourneToday())) {
      try { await handOverFootageNow(user, data) } catch (e) { console.error('handover on footage link:', e) }
    }
    // the save that finishes the plan shares it with the team (the owner, 2 Nov 2026) — shoot-auto-share.ts
    if (!data.brief_shared_at && await autoShareIfReady(user, id)) {
      return NextResponse.json((await table<Batch>('batches').get(id, { fresh: true })) ?? data)
    }
    return NextResponse.json(data)
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}

/**
 * Delete a shoot, keeping whatever was made under it: the pieces are
 * detached first (they become plain cards), then the shoot goes.
 * `shootDeletion` holds the rule and the sentence, so the dialog warns with
 * the words the server enforces.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    const user = await requireRole('account_manager')
    const { id } = await params
    const loaded = await loadBatch(user, id)
    if ('response' in loaded) return loaded.response

    // Read the whole list, not a count: a failed read must NOT be treated as
    // "no items" and silently orphan every one of them to batch_id = null.
    const items = await attachOne(
      await table<ContentItem>('content_items').list({ by: { batch_id: id } }),
      'work_kind_id', 'work_kinds', ['slug'],
    )
    const withKind = items.map(i => ({ ...i, kind: (i.work_kinds as { slug?: string } | null)?.slug ?? null }))

    const verdict = shootDeletion(withKind)
    if (!verdict.allowed) {
      return NextResponse.json({ error: verdict.reason }, { status: 409 })
    }

    // the plan's own card goes with the shoot; the deliverable cards are
    // detached BEFORE deleting the parent and become plain cards
    await Promise.all(withKind.map(i => i.kind === SHOOT_BRIEF_SLUG
      ? table<ContentItem>('content_items').remove(i.id)
      : table<ContentItem>('content_items').update(i.id, { batch_id: null })))

    await table('batches').remove(id)
    await logActivity({
      actor: user, clientId: loaded.batch.client_id,
      entityType: 'batch', entityId: id, action: 'deleted',
      oldValue: loaded.batch.title,
      ...(verdict.detaching > 0 ? { detail: `${verdict.detaching} piece(s) kept` } : {}),
    })
    announceBatchChange({ batch_id: id, client_id: loaded.batch.client_id, status: 'brief', kind: 'deleted' })
    return NextResponse.json({ ok: true, detached: verdict.detaching })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}
