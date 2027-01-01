import 'server-only'
import { table } from '@/lib/db'
import { announceAfter } from '@/lib/live'
import type { AssetVersion, Client } from '@/lib/db-types'
import { deliverOnlyFor } from './deliver-only'
import { DELIVER_ONLY_REASON } from './deliver-only-core'
import { approvedFilesVersion, eligibility } from './social-schedule-core'
import { slidesOf } from './version-files-core'
import { finalFilesOf } from './final-files-core'
import { safeZone } from './timezone-core'
import { claimDraftPost } from './post-stage'
import { alreadyInPost, batchApprovalSteps, planBatch, waitsInFolders } from './post-batch-core'

/**
 * A CARD BECOMES ITS POSTS — the server half of app/lib/post-batch-core.ts (the owner, 1 Oct 2026).
 *
 * Called by the hand-over (the Hand to… popup's route, and the automatic hand-over when a client with a
 * scheduler set approves) while the card is still approved, because the files are read off the client's
 * sign-off: the approved version's files, every one. Each draft is CLAIMED under an id made of the card,
 * the version and the file, so this may run any number of times and the posts exist once.
 *
 * Nobody is emailed from here (a draft tells nobody, audit V12); the hand-over sends its one notice.
 */

export type CardForBatch = {
  id: string
  client_id: string
  title: string
  status: string
  content_type?: string | null
  final_files?: unknown
  edit_round?: unknown
  deliver_only?: boolean | null
}

export type BatchResult =
  /** `madeIds`: the drafts this call made; a file already on another post is in neither list */
  | { ok: true; postIds: string[]; made: number; total: number; madeIds?: string[]; inFolders?: boolean }
  | { ok: false; reason: string }

export async function createBatchForCard(item: CardForBatch, opts: {
  scheduler: string
  /** ONLY THESE FILES (31 Dec 2026): the ones the client ticked while the rest wait. The tick is the approval, so
   *  the card itself need not be approved, and they are drafted even when the files sit in folders */
  only?: readonly string[]
}): Promise<BatchResult> {
  // DELIVER ONLY: the client posts it themselves — never a post here
  if (await deliverOnlyFor(item as never)) return { ok: false, reason: DELIVER_ONLY_REASON }
  const versions = await table<AssetVersion>('asset_versions').list({ where: v => v.item_id === item.id })
  // the CLIENT's sign-off (approved_for_scheduling / scheduled): the files of the version they approved
  const picked = opts.only ? approvedFilesVersion(item as never) : null
  const elig = opts.only
    ? (picked ? { ok: true as const, version: picked } : { ok: false as const, reason: 'No media yet' })
    : eligibility(item as never, versions as never)
  if (!elig.ok) return { ok: false, reason: elig.reason }
  const client = await table<Client>('clients').get(item.client_id).catch(() => null)
  // handed in as folders: the files wait in the Schedule rail, by folder — no drafts (waitsInFolders)
  if (!opts.only && finalFilesOf(item as never).length > 0 && waitsInFolders(slidesOf(elig.version))) {
    return { ok: true, postIds: [], made: 0, total: 0, inFolders: true }
  }
  const whole = planBatch({
    itemId: item.id,
    title: item.title,
    round: Number(elig.version.version_number ?? 1),
    contentType: item.content_type ?? null,
    slides: slidesOf(elig.version),
    filesCard: finalFilesOf(item as never).length > 0,
  })
  if (whole.length === 0) return { ok: false, reason: 'No media yet' }
  // planned over the whole card, then narrowed: "3 of 8" stays 3 of 8 whenever it is approved
  const wanted = opts.only ? new Set(opts.only) : null
  const asked = wanted ? whole.filter(d => d.slides.every(s => wanted.has(s.url))) : whole
  // A FILE ALREADY ON A POST IS NOT DRAFTED AGAIN (31 Dec 2026): sent ahead with "Post the approved ones", or
  // handed over at an earlier version. The drafts this card makes itself are left to their claim below.
  const others = await table<{ id: string; client_id: string; stage?: string | null; slides?: unknown }>('social_posts')
    .list({ by: { client_id: item.client_id }, fresh: true })
  const own = new Set(whole.map(d => d.id))
  const planned = asked.filter(d => !alreadyInPost(d.slides, others, own))
  const zone = safeZone((client as { timezone?: string | null } | null)?.timezone ?? null)
  const steps = batchApprovalSteps(client as never)
  const ids: string[] = []
  const madeIds: string[] = []
  for (const d of planned) {
    const res = await claimDraftPost({
      id: d.id,
      client_id: item.client_id,
      item_id: item.id,
      // the scheduler makes these posts: theirs to send, and theirs to change when the check asks
      created_by: opts.scheduler,
      assigned_to: opts.scheduler,
      version_id: (elig.version as { id?: string }).id ?? null,
      version_number: Number(elig.version.version_number ?? 1),
      slides: d.slides,
      caption: '',
      channels: [],
      per_channel: {},
      scheduled_for: null,
      timezone: zone,
      approval_steps: steps,
      batch: d.batch as unknown as Record<string, unknown>,
    })
    ids.push(d.id)
    if (res.created) {
      madeIds.push(d.id)
      announceAfter('schedule', { client_id: item.client_id, post_id: d.id, kind: 'created' })
    }
  }
  return { ok: true, postIds: ids, made: madeIds.length, madeIds, total: planned.length }
}
