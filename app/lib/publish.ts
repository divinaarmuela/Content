import 'server-only'
import { readbackCandidates } from './zernio-readback-core'
import { randomUUID } from 'node:crypto'
import { table } from '@/lib/db'
import type {
  ContentAsset, PublishJob as PublishJobRow, SocialAccount, SocialAccountsRetired, SocialPost,
} from '@/lib/db-types'
import { retiredMatch } from './retired-accounts-core'
import { readPostState } from './post-stage-core'
import { getPublisher } from './publisher'
import { takeClaimLock, releaseClaimLock } from './claim-lock'
import { encoderConfigured } from './encoder'
import { durationForCopy, smallerCopyOf } from './stream'
import { headStoredObject, publicBase } from './storage'
import { channelsNeedingCopy, cleanCopyWords } from './shrink-core'
import { movieSecondsOf, sourceFactsOf } from './source-probe'
import type { ProbedFacts } from './source-safety-core'
import { isMediaUnreadableError, safeCopyChildJobFor, safeCopyFailedWords, safeCopyRetryPlan, safeCopyWords } from './safe-copy-retry-core'
import { PLATFORM_MEDIA, copyTooBigReason, type AssetProbe } from './media-fit-core'
import { giveUpPublishing, keepLive, mayTryAgainLater, providerTiming, readPlatformResults, resultsForAll, resultsFromRemote, type OutcomeJob } from './post-outcome-core'
import {
  validatePost, isPlatform, describeRemoteOutcome, isStillProcessing, LIVE_JOB_STATUSES,
  resendPlanFor, childJobFor, resendWords, publishDoorRefusal, lateSplitPlan, lateChildJobFor, lateSplitWords,
  type MediaItem, type PostKind, type Platform, type PostOptions, type Target,
  type RemotePlatformRow,
} from './publish-core'
import type { PlatformOutcome } from './post-outcome-core'
import { META_PROVIDER, dueForDispatch, metaHold, type MetaJobState } from './meta-route-core'
import { META_FB_PROVIDER, type MetaFbJobState } from './meta-fb-core'
import { CHAIN_WAITING, storyAccount, storyPredecessor, waitsFor, type ChainJob } from './story-chain-core'
import { ACCOUNT_WAITING, accountHold, skipWaitingJob } from './approval-only-core'

/**
 * Publishing a client's post is the least reversible thing this system does —
 * you cannot un-post to someone's real Instagram. So duplication is designed
 * out at three independent layers:
 *
 *   1. Our claim.       queued → publishing via a conditional UPDATE. Zero rows
 *                       updated means another worker already owns this job.
 *   2. x-request-id.    Stored on the row before the first attempt and reused,
 *                       so a retry inside the provider's window replays.
 *   3. Content hash.    The provider's own 24h duplicate check, surfaced as a
 *                       409 which we record as success, never as a failure.
 *
 * Only layer 1 is ours, and it is the one that must never be skipped.
 */

export type PublishJob = {
  id: string
  client_id: string | null
  caption: string
  media: MediaItem[]
  targets: Target[]
  scheduled_for: string | null
  timezone: string
  request_id: string
  attempts: number
  /** the media as booked, on our storage — kept before the relay replaces it (safe-copy-retry-core) */
  source_media?: MediaItem[] | null
  /** networks that refused the original as unreadable: this job sends them our copy, whatever the probe says */
  force_copy?: string[] | null
}

/**
 * The lock a job takes while it is live: ONE PER ITEM PER SET OF FILES.
 *
 * It was one per item, which made "book two of the five today and the other
 * three tomorrow" impossible: the second post was refused with "This content
 * item is already queued to publish" while the first was still booked (the
 * audit of 9 Sep 2026). Two posts of the SAME file are still one winner —
 * the key carries the files.
 */
export const publishLockKey = (contentItemId: string, mediaKey = '') =>
  mediaKey ? `publish__${contentItemId}__${mediaKey}` : `publish__${contentItemId}`

/** every file a job carries — shared media and each channel's own */
export function jobMediaUrls(job: { media?: unknown; targets?: unknown }): string[] {
  const urls = new Set<string>()
  for (const m of Array.isArray(job.media) ? job.media as { url?: unknown }[] : []) if (typeof m?.url === 'string') urls.add(m.url)
  for (const t of Array.isArray(job.targets) ? job.targets as { options?: { media?: { url?: unknown }[] } }[] : []) {
    for (const m of t?.options?.media ?? []) if (typeof m?.url === 'string') urls.add(m.url)
  }
  return [...urls].sort()
}

/** a short stable key for a set of files (RTDB keys take no `. # $ [ ] /`) */
export function mediaKeyOf(urls: readonly string[]): string {
  if (urls.length === 0) return 'text'
  let h = 0
  for (const u of urls) for (let i = 0; i < u.length; i++) h = (h * 31 + u.charCodeAt(i)) >>> 0
  return `${urls.length}x${h.toString(36)}`
}

/** A Meta job (Instagram through our own Meta app) holds its own lane's lock: the booking's Zernio job for
 *  the SAME files on the OTHER networks is not a second post of it (meta-route-core.ts). */
export const laneSuffix = (provider: unknown) => provider === META_PROVIDER || provider === META_FB_PROVIDER ? `__${provider}` : ''

/**
 * …AND ONE PER POST (Renee, 25 Nov 2026: duplicated stories "don't go through or show on the scheduled section"; the
 * owner: "make sure duplicates and schedules"). Duplicate makes one post for each day picked — the same card, the
 * same file — and the lock above saw every copy after the first as the first going out again: of four copies of a
 * Basfoods story, one was booked. A job that names its post holds the lock for THAT post, so another post of the
 * same file books in beside it, and the same post still cannot be queued twice. A job with no post on it (queued
 * before this, or from a road with no post) keeps the key it always had.
 */
export const postSuffix = (postId: unknown) =>
  typeof postId === 'string' && postId ? `__p_${postId.replace(/[.#$[\]/]/g, '_')}` : ''

export const jobLockKey = (job: { content_item_id?: unknown; media?: unknown; targets?: unknown; provider?: unknown; post_id?: unknown }) =>
  publishLockKey(String(job.content_item_id), mediaKeyOf(jobMediaUrls(job)) + laneSuffix(job.provider) + postSuffix(job.post_id))

/** The platform names off a job's stored targets, however loosely typed. */
function platformsOf(targets: unknown): string[] {
  if (!Array.isArray(targets)) return []
  return targets
    .map(t => String((t as { platform?: unknown })?.platform ?? ''))
    .filter(Boolean)
}

export async function queuePublishJob(input: {
  clientId?: string | null
  contentItemId?: string | null
  /** THE POST this job books (`social_posts.id`). Required for a card's files:
   *  the door asks the post, not the card (publish-core.publishDoorRefusal). */
  postId?: string | null
  scheduleEntryId?: string | null
  caption: string
  media: MediaItem[]
  targets: Target[]
  scheduledFor?: string | null
  timezone?: string
  createdBy?: string
  /** Instagram through the agency's own Meta app: the job is in the 'meta_ig' lane and remembers which
   *  account (meta-route-core.ts). Absent = Zernio, as every job always was. */
  lane?: { provider: typeof META_PROVIDER; state: MetaJobState } | { provider: typeof META_FB_PROVIDER; state: MetaFbJobState } | null
}): Promise<{ id: string } | { error: string; issues?: string[]; blocked?: boolean }> {
  const provider = input.lane?.provider ?? null
  const platforms = input.targets.map(t => t.platform).filter(isPlatform)
  // carry each target's intent into validation, so a Reel with a still image
  // or a Story with a carousel is refused here rather than by the platform
  const kinds: Partial<Record<Platform, PostKind>> = {}
  const mediaByPlatform: Partial<Record<Platform, MediaItem[]>> = {}
  const captionByPlatform: Partial<Record<Platform, string>> = {}
  /**
   * EVERY path is judged on its per-network options, this one included.
   *
   * This function is the one door onto a client's real account, and TikTok's
   * two consent flags are attached to every TikTok target by `buildPostBody`.
   * Leaving the options out of validation here meant the app told TikTok that
   * a human had confirmed the preview and agreed to its terms on a path where
   * no human was ever shown the sentence. That is a legal assertion, not a
   * default, so the tick is required wherever a post is queued.
   */
  const optionsByPlatform: Partial<Record<Platform, PostOptions>> = {}
  for (const t of input.targets) {
    if (t.options?.kind) kinds[t.platform] = t.options.kind
    // a channel with its own media or words is judged on THOSE
    if (t.options?.media?.length) mediaByPlatform[t.platform] = t.options.media
    if (t.options?.caption?.trim()) captionByPlatform[t.platform] = t.options.caption
    optionsByPlatform[t.platform] = t.options ?? {}
  }

  const issues = validatePost({
    caption: input.caption, media: input.media, platforms, kinds, mediaByPlatform,
    captionByPlatform, optionsByPlatform,
  })
  if (issues.length > 0) {
    return {
      error: 'This post is not valid for every selected platform',
      issues: issues.map(i => `${i.platform}: ${i.problem}`),
    }
  }

  // ── the approval gate ────────────────────────────────────────────────
  // Nothing reaches a client's real account without sign-off, on EVERY path
  // — this one included. The gate asks the POST (the posting rebuild, 29 Sep
  // 2026): Booked in, holding an approval of the version it is sending. A
  // card's files with no post behind them are refused — the item page and
  // the old composer cannot walk round the post's own approval. Read fresh:
  // a guard must see the network, not the request cache (CLAUDE.md trap 11).
  {
    const row = input.postId
      ? await table<SocialPost>('social_posts').get(input.postId, { fresh: true }).catch(() => null)
      : null
    const blocked = publishDoorRefusal(input, readPostState(row as never))
    if (blocked) return { error: blocked, blocked: true }
  }

  // only one LIVE job per content item, ever — the rule the partial unique
  // index enforced in Postgres. Queueing the same item twice is the one
  // mistake that double-posts to a client's real account.
  // 'scheduled' counts as live: the provider is HOLDING that post until its
  // time, so the item is still spoken for — queueing a second job would put
  // the same post out twice.
  //
  // "Is there a live job?" spans rows, so it cannot be a compare-and-set on
  // one of them; it is a lock row per content item instead, taken atomically
  // (see app/lib/claim-lock.ts). The lock names the job that holds it, and
  // is handed on the moment that job stops being live — so a settled or
  // deleted job can never leave an item unqueueable.
  const jobId = randomUUID()
  if (input.contentItemId) {
    // the read first, because it is the only thing that knows about jobs
    // queued before this lock existed — but it is not the guarantee
    // a live job of this item that carries ANY of the same files is the
    // same post going twice; one carrying other files is a part-booking
    const mine = new Set(jobMediaUrls({ media: input.media, targets: input.targets }))
    const myPlatforms = new Set(platformsOf(input.targets))
    const live = await table<PublishJobRow>('publish_jobs').list({
      where: j => j.content_item_id === input.contentItemId
        && LIVE_JOB_STATUSES.includes(j.status)
        // the other lane's job of the same booking (Meta's Instagram beside Zernio's other networks) is not
        // the same post going twice — unless they share a network
        && ((j.provider ?? null) === provider || platformsOf(j.targets).some(p => myPlatforms.has(p)))
        // a job with no files on record (text, or from before files were
        // recorded) still holds the whole card
        && (mine.size === 0 || jobMediaUrls(j).length === 0 || jobMediaUrls(j).some(u => mine.has(u))),
      // FRESH, NOT THE REQUEST CACHE (live test, 29 Sep 2026; CLAUDE.md trap 11): moving a booked post pulls its
      // old job and books the new one in ONE request, and the cached read still saw the pulled job as live —
      // "This content item is already queued to publish", and the moved post fell back to Ready unbooked
      fresh: true,
    })
    // ANOTHER POST'S JOB IS NOT THIS POST GOING TWICE (25 Nov 2026, see postSuffix): a duplicate is a post of its
    // own. A live job counts against this booking when it is this post's, or when nobody can say whose it is. A job
    // queued before jobs named their post is asked of the posts: the one whose booking lists it owns it.
    let rivals = live as (PublishJobRow & { post_id?: string | null })[]
    if (input.postId && rivals.length > 0) {
      const unnamed = rivals.filter(j => !j.post_id).map(j => j.id)
      const owners = new Map<string, string>()
      if (unnamed.length > 0) {
        const holders = await table<SocialPost>('social_posts').list({
          where: p => unnamed.some(id => ((p as unknown as { booking?: { job_ids?: unknown } }).booking?.job_ids as unknown[] | undefined)?.includes?.(id)),
          fresh: true,
        }).catch(() => [])
        for (const p of holders) {
          for (const id of ((p as unknown as { booking?: { job_ids?: string[] } }).booking?.job_ids ?? [])) owners.set(id, p.id)
        }
      }
      rivals = rivals.filter(j => {
        const owner = j.post_id || owners.get(j.id) || null
        return owner === null || owner === input.postId
      })
    }
    if (rivals.length > 0) return { error: 'These files are already queued to publish on this card' }

    const gate = await takeClaimLock(
      publishLockKey(input.contentItemId, mediaKeyOf([...mine]) + laneSuffix(provider) + postSuffix(input.postId)), jobId,
      async holder => {
        const held = await table<PublishJobRow>('publish_jobs').get(holder, { fresh: true })
        // A HOLDER THAT IS READ AND FINISHED FREES THE LOCK AT ANY AGE (live test, 29 Sep 2026): Change time on a
        // booked post pulls its job and books again seconds later, and a young lock would not believe a plain
        // `false` — "already queued to publish", the moved post left unbooked. Only a holder not written yet
        // (no row) keeps the young lock's benefit of the doubt.
        if (!held) return false
        return LIVE_JOB_STATUSES.includes(held.status) ? true : 'free'
      },
    )
    if (!gate.ok) return { error: 'This content item is already queued to publish' }
  }

  try {
    const now = new Date().toISOString()
    const row = await table('publish_jobs').insert({
      id: jobId,
      client_id: input.clientId ?? null,
      content_item_id: input.contentItemId ?? null,
      // which post this job books — what lets a duplicate of it book in beside it (postSuffix)
      post_id: input.postId ?? null,
      schedule_entry_id: input.scheduleEntryId ?? null,
      caption: input.caption,
      media: input.media,
      targets: input.targets,
      scheduled_for: input.scheduledFor ?? null,
      timezone: input.timezone ?? 'Australia/Melbourne',
      created_by: input.createdBy ?? null,
      status: 'queued',
      // stable across every retry of this job — layer 2 of the duplicate
      // defence, and no column default mints it any more
      request_id: randomUUID(),
      attempts: 0,
      updated_at: now,
      ...(provider === META_FB_PROVIDER ? { provider, meta_fb: input.lane!.state } : provider ? { provider, meta_ig: input.lane!.state } : {}),
    })
    return { id: row.id }
  } catch (e) {
    // the lock is only worth holding while there is a job behind it
    if (input.contentItemId) await releaseClaimLock(publishLockKey(input.contentItemId, mediaKeyOf(jobMediaUrls({ media: input.media, targets: input.targets })) + laneSuffix(provider) + postSuffix(input.postId)), jobId).catch(() => {})
    return { error: e instanceof Error ? e.message : 'Could not queue this post' }
  }
}

/**
 * RE-SEND THE NETWORKS THAT TIMED OUT (24 Sep 2026, see resendPlanFor). Called wherever a partial lands — the
 * ten-minute sweep and the provider's webhook — and safe to be called from both: the parent row is claimed on
 * `resent_platforms`, so one caller wins and the other finds nothing left to do. Each network becomes its own
 * queued job, a few minutes apart, and the dispatcher's next pass sends it the ordinary way; the first is woken
 * now so the wait is minutes, not the sweep's ten. Best effort: a re-send that cannot be queued leaves the
 * failure exactly as recorded.
 */
export async function resendTimedOut(job: PublishJobRow, outcomes: readonly PlatformOutcome[]): Promise<string[]> {
  const plan = resendPlanFor(job as never, outcomes)
  if (plan.length === 0) return []
  const jobs = table<PublishJobRow>('publish_jobs')
  const taken = await jobs.claim(job.id, cur => {
    if (!cur) return null
    const have = (Array.isArray((cur as { resent_platforms?: unknown }).resent_platforms) ? (cur as { resent_platforms: unknown[] }).resent_platforms : []).map(String)
    if (plan.some(p => have.includes(p))) return null
    return { ...cur, resent_platforms: [...have, ...plan], error: `${cur.error ?? ''}${resendWords(plan)}`.trim(), updated_at: new Date().toISOString() } as PublishJobRow
  })
  if (!taken.claimed) return []
  const now = new Date()
  const made: string[] = []
  for (const [i, platform] of plan.entries()) {
    const row = childJobFor(job as never, platform, i, { id: randomUUID(), requestId: randomUUID() }, now)
    if (!row) continue
    try {
      await jobs.insert(row as never)
      made.push(String(row.id))
    } catch (e) {
      console.error('[publish] could not queue the re-send of', platform, 'for job', job.id, e instanceof Error ? e.message : e)
    }
  }
  if (made.length) {
    try {
      const { inngest } = await import('../inngest/client')
      await inngest.send({ name: 'app/post.publish.requested', data: { jobId: made[0] } })
    } catch (e) {
      console.error('[publish] re-send queued but not woken (the dispatcher will):', e instanceof Error ? e.message : e)
    }
  }
  return made
}

/**
 * INSTAGRAM / FACEBOOK COULD NOT READ THE ORIGINAL → OUR COPY, ONCE (21 Dec 2026, safe-copy-retry-core).
 *
 * Called wherever a failure lands (the sweep, the provider's webhook), safe from both: the parent row is CLAIMED on
 * `safe_copy_platforms`, so one caller wins, and a network is re-sent this way at most once, ever. The re-send is
 * its own job for that one network, carrying the original as booked and `force_copy`, so the ordinary publish path
 * makes (or waits for) the encoder's copy under the existing ladder and sends that. Networks already live are never
 * in it. A re-send that is itself refused is left failed, with words saying so — no loop.
 */
export async function retryWithSafeCopy(job: PublishJobRow, outcomes: readonly PlatformOutcome[]): Promise<string[]> {
  const jobs = table<PublishJobRow>('publish_jobs')
  const forced = (Array.isArray((job as { force_copy?: unknown }).force_copy) ? (job as { force_copy: unknown[] }).force_copy : []).map(String)
  if (forced.length) {
    // the converted copy was refused too: say so plainly, once
    const refused = outcomes.filter(o => o.status === 'failed' && forced.includes(o.platform) && isMediaUnreadableError(o.platform, o.reason))
    if (refused.length) {
      const words = safeCopyFailedWords(refused[0].platform)
      await jobs.claim(job.id, cur => (cur && cur.error !== words ? { ...cur, error: words, updated_at: new Date().toISOString() } as PublishJobRow : null)).catch(() => null)
    }
    return []
  }
  const plan = safeCopyRetryPlan(job as never, outcomes)
  if (plan.length === 0) return []
  let fresh: string[] = []
  const taken = await jobs.claim(job.id, cur => {
    if (!cur) return null
    const have = (Array.isArray((cur as { safe_copy_platforms?: unknown }).safe_copy_platforms) ? (cur as { safe_copy_platforms: unknown[] }).safe_copy_platforms : []).map(String)
    fresh = plan.filter(p => !have.includes(p))
    if (fresh.length === 0) return null
    return { ...cur, safe_copy_platforms: [...have, ...fresh], error: `${cur.error ?? ''}${safeCopyWords(fresh)}`.trim(), updated_at: new Date().toISOString() } as PublishJobRow
  })
  if (!taken.claimed) return []
  const now = new Date()
  const made: string[] = []
  for (const platform of fresh) {
    const row = safeCopyChildJobFor(taken.row as never, platform, { id: randomUUID(), requestId: randomUUID() }, now)
    if (!row) continue
    try {
      await jobs.insert(row as never)
      made.push(String(row.id))
    } catch (e) {
      console.error('[publish] could not queue the safe-copy re-send of', platform, 'for job', job.id, e instanceof Error ? e.message : e)
    }
  }
  if (made.length) {
    try {
      const { inngest } = await import('../inngest/client')
      for (const id of made) await inngest.send({ name: 'app/post.publish.requested', data: { jobId: id } })
    } catch (e) {
      console.error('[publish] safe-copy re-send queued but not woken (the dispatcher will):', e instanceof Error ? e.message : e)
    }
  }
  return made
}

/**
 * After a post fails: ask the provider whether the client's accounts still
 * hold a live token, write the verdict, and tell the team about any that
 * have just died. Best effort — a health read that fails must not turn a
 * recorded failure into an unrecorded one.
 */
async function healthAfterFailure(clientId: string | null | undefined): Promise<void> {
  if (!clientId) return
  try {
    const { refreshClientAccountsHealth } = await import('./account-health')
    await refreshClientAccountsHealth(clientId, { tell: true })
  } catch (e) {
    console.error('[publish] health after failure', clientId, e instanceof Error ? e.message : e)
  }
}

/**
 * How many times a job is tried before it is written down as not posted. It
 * used to stop being dispatched at this count and stay 'queued' for ever —
 * a post that looked booked and never went, with nobody told (the silent
 * failure CLAUDE.md trap 5b describes, by another road).
 */
export const MAX_PUBLISH_ATTEMPTS = 5

/**
 * Tell the post what its job came to — the publish recorder
 * (production-publish.recordPostOutcome), called after every settle. Lazily
 * imported so this module does not load the workflow machine; best effort,
 * because a bookkeeping failure must never make a publish look failed.
 */
export async function tellThePost(jobId: string, opts: { lost?: boolean } = {}): Promise<void> {
  try {
    const { recordPostOutcome } = await import('./production-publish')
    await recordPostOutcome(jobId, opts)
  } catch (e) {
    console.error('[publish] could not record the outcome on its post', jobId, e instanceof Error ? e.message : e)
  }
  // …and the post's comment-to-DM automation, set up while scheduling, is made (or switched back on)
  // now that Zernio holds the booking and its post id is known (comment-automation.armPostAutomations —
  // idempotent, best-effort, never throws)
  try {
    const { armPostAutomations } = await import('./comment-automation')
    await armPostAutomations(jobId)
  } catch (e) {
    console.error('[publish] could not arm the post automation', jobId, e instanceof Error ? e.message : e)
  }
  // the next story in its sequence goes now, not at the dispatcher's next sweep (story-chain-core)
  await wakeChained(jobId).catch(e => console.error('[publish] could not wake the next story after', jobId, e instanceof Error ? e.message : e))
}

/* ── STORIES IN ORDER (story-chain-core; the owner, 5 Nov 2026) ─────────── */

/** the live and published story jobs on one account, for finding the one before */
async function storyJobsOn(account: string): Promise<ChainJob[]> {
  const rows = await table<PublishJobRow>('publish_jobs').list({
    where: j => ['queued', 'publishing', 'scheduled', 'published'].includes(String(j.status)) && storyAccount(j as ChainJob) === account,
  })
  return rows as unknown as ChainJob[]
}

/**
 * Should this queued story wait for the one before it? Marks it `chained_after` that one (so its time is not refused
 * if the wait runs past it, and so the one before can wake it) and says why on the job. Best effort: a read that
 * fails never holds a post.
 */
/**
 * DOES THIS JOB WAIT FOR ITS ACCOUNT TO BE CONNECTED AGAIN? (approval-only-core.accountHold — the owner, 8 Dec 2026.)
 * Asked before the claim, like the Story chain: a waiting job stays 'queued', is not an attempt, and carries the reason
 * on its row. The mark `waiting_on_account` keeps the dispatcher off it until its time is near or the account is back
 * (syncSocialAccounts clears it). Any error reading the accounts lets the job go on as it always did.
 */
async function accountHeld(jobId: string): Promise<boolean> {
  try {
    const job = await table<PublishJobRow>('publish_jobs').get(jobId, { fresh: true })
    if (!job || job.status !== 'queued') return false
    const row = job as PublishJobRow & { waiting_on_account?: boolean | null; provider?: string | null; error?: string | null }
    const clientId = String(job.client_id ?? '')
    const accounts = clientId ? await table<SocialAccount>('social_accounts').list({ by: { client_id: clientId }, fresh: true }) : []
    const wait = accountHold({
      provider: row.provider ?? null, scheduledFor: job.scheduled_for ?? null,
      platforms: platformsOf(job.targets), accounts, nowMs: Date.now(),
    })
    if (wait) {
      if (row.waiting_on_account !== true || row.error !== ACCOUNT_WAITING) {
        await table<PublishJobRow>('publish_jobs').claim(jobId, cur =>
          (cur && cur.status === 'queued' ? { ...cur, waiting_on_account: true, error: ACCOUNT_WAITING, updated_at: new Date().toISOString() } as PublishJobRow : null))
      }
      return true
    }
    if (row.waiting_on_account === true || row.error === ACCOUNT_WAITING) {
      await table<PublishJobRow>('publish_jobs').claim(jobId, cur =>
        (cur && cur.status === 'queued' ? { ...cur, waiting_on_account: false, error: (cur as { error?: string | null }).error === ACCOUNT_WAITING ? null : (cur as { error?: string | null }).error ?? null, updated_at: new Date().toISOString() } as PublishJobRow : null))
    }
    return false
  } catch (e) {
    console.error('[approval only] could not read the accounts for a job — it goes on as usual', jobId, e instanceof Error ? e.message : e)
    return false
  }
}

async function chainHeld(jobId: string): Promise<boolean> {
  try {
    const job = await table<PublishJobRow>('publish_jobs').get(jobId, { fresh: true })
    if (!job || job.status !== 'queued') return false
    const account = storyAccount(job as ChainJob)
    if (!account) return false
    const pred = storyPredecessor(job as ChainJob, await storyJobsOn(account))
    const cur = (job as { chained_after?: string | null }).chained_after ?? null
    if (pred && cur !== pred.id) await table('publish_jobs').update(jobId, { chained_after: pred.id } as never)
    if (!waitsFor(pred)) {
      if ((job as { error?: string | null }).error === CHAIN_WAITING) await table('publish_jobs').update(jobId, { error: null } as never)
      return false
    }
    if ((job as { error?: string | null }).error !== CHAIN_WAITING) await table('publish_jobs').update(jobId, { error: CHAIN_WAITING } as never)
    console.log(`[publish ${jobId}] story waits for ${pred!.id} (${pred!.status}) to go live first`)
    return true
  } catch (e) {
    console.error('[publish] could not check the story order for', jobId, e instanceof Error ? e.message : e)
    return false
  }
}

/** a story just went live, or did not go out: the one waiting on it is asked to go now */
async function wakeChained(jobId: string): Promise<void> {
  const job = await table<PublishJobRow>('publish_jobs').get(jobId, { fresh: true })
  if (!job || !['published', 'failed'].includes(String(job.status))) return
  const next = await table<PublishJobRow>('publish_jobs').list({ where: j => j.status === 'queued' && (j as { chained_after?: string | null }).chained_after === jobId })
  if (!next.length) return
  const { inngest } = await import('../inngest/client')
  await inngest.send(next.map(n => ({ name: 'app/post.publish.requested', data: { jobId: n.id } })))
  console.log(`[publish ${jobId}] ${job.status}: woke the next story`, next.map(n => n.id).join(', '))
}

/**
 * Attempt one job. Safe to call concurrently and safe to retry.
 * Returns the terminal status, or null if another worker held the claim.
 *
 * Whatever it settles to — posted, held by the provider, not posted — the
 * post hears it at once (T16–T18), not at the next sweep. A job going back
 * on the queue tells nobody: nothing has happened yet.
 */
export async function runPublishJob(jobId: string): Promise<string | null> {
  const status = await attemptPublishJob(jobId)
  // 'held': a Meta job before its time — nothing has happened yet, like 'queued'
  if (status !== null && status !== 'queued' && status !== 'held') await tellThePost(jobId)
  return status
}

/** When a held Meta job is due, or null if the job is not held (meta-route-core.metaHold). */
export async function heldUntilOf(jobId: string): Promise<string | null> {
  const job = await table<PublishJobRow>('publish_jobs').get(jobId, { fresh: true }).catch(() => null)
  if (!job || job.status !== 'queued') return null
  const h = metaHold(job, Date.now())
  return h.held ? h.until : null
}

async function attemptPublishJob(jobId: string): Promise<string | null> {
  // ── layer 1: claim it ────────────────────────────────────────────────
  // queued → publishing as ONE conditional write. Reading the status and
  // then writing it is two, and two workers can both pass the read — which
  // on this path means the same post going out twice.
  //
  // `publish_jobs` is not an updated_at trigger table, so the stamp is
  // explicit — and it is not decoration: reclaimStalePublishing re-queues
  // anything that has sat in 'publishing' for 15 minutes by that column. A
  // claim that left it at the job's queue time would look abandoned the
  // moment it was taken, and the same post would be dispatched twice.
  // A META JOB IS NOT TAKEN BEFORE ITS TIME: Instagram's API has no scheduling, so the job waits in
  // 'queued' and is published at its time (meta-route-core.metaHold). Asked inside the claim, so the
  // answer and the write are one.
  // STORIES IN ORDER (story-chain-core): one with an earlier story on the same account still to go out waits for it
  if (await chainHeld(jobId)) return 'held'
  // APPROVAL ONLY (approval-only-core): a job for an account that is not connected waits for it instead of being refused
  if (await accountHeld(jobId)) return 'held'

  let held = false
  const taken = await table<PublishJobRow>('publish_jobs').claim(jobId, cur => {
    held = false
    if (!cur || cur.status !== 'queued') return null
    if (metaHold(cur, Date.now()).held) { held = true; return null }
    return { ...cur, status: 'publishing', updated_at: new Date().toISOString() }
  })
  if (!taken.claimed) return held ? 'held' : null            // ← the gate; not queued means we lost
  const claimed = taken.row

  const job = claimed as unknown as PublishJob & { attempts: number }
  const publisher = getPublisher()

  /** the per-channel record for this settle — what each channel is doing
   *  now, written with every status change (post-outcome-core) */
  const perChannel = (
    status: 'queued' | 'scheduled' | 'published' | 'failed',
    detail: { reason?: string | null; at?: string | null; url?: string | null } = {},
  ) => resultsForAll(job as unknown as OutcomeJob, status, { at: new Date().toISOString(), ...detail })

  const settle = async (fields: Record<string, unknown>) => {
    await table('publish_jobs')
      .update(jobId, { ...fields, updated_at: new Date().toISOString() })
    // a job that has stopped being live stops owning its content item
    const status = fields.status
    if (typeof status === 'string' && !LIVE_JOB_STATUSES.includes(status) && claimed.content_item_id) {
      await releaseClaimLock(jobLockKey(claimed), jobId).catch(() => {})
    }
  }

  /** Back on the queue for another go — or, on the last try, written down as
   *  not posted, so the post comes back to Ready to post with the reason
   *  instead of sitting booked for a job nobody will send. */
  const tryAgain = async (message: string) => {
    // a job whose time is still far off keeps trying (giveUpPublishing) — a bad hour at the provider never
    // throws away a booking that is weeks away (Justin's 14 and 17 Nov posts, 28 Oct 2026)
    if (giveUpPublishing(job.attempts + 1, MAX_PUBLISH_ATTEMPTS, (claimed as { scheduled_for?: string | null }).scheduled_for, Date.now())) {
      const reason = `Could not reach the publishing service after ${job.attempts + 1} tries (${message}). Check the network before booking it again.`
      await settle({ status: 'failed', attempts: job.attempts + 1, error: reason, platform_results: perChannel('failed', { reason }) })
      return 'failed'
    }
    await settle({ status: 'queued', attempts: job.attempts + 1, error: message, platform_results: perChannel('queued', { reason: message }) })
    return 'queued'
  }

  /** The late networks, each queued as its own job; answers the networks that were. */
  const splitLate = async (plan: string[]): Promise<string[]> => {
    const jobs = table<PublishJobRow>('publish_jobs')
    const taken = await jobs.claim(jobId, cur => {
      if (!cur) return null
      const have = (Array.isArray((cur as { resent_platforms?: unknown }).resent_platforms) ? (cur as { resent_platforms: unknown[] }).resent_platforms : []).map(String)
      if (plan.some(p => have.includes(p))) return null
      return { ...cur, resent_platforms: [...have, ...plan], updated_at: new Date().toISOString() } as PublishJobRow
    })
    if (!taken.claimed) return []
    const now = new Date()
    const made: string[] = []
    const ids: string[] = []
    for (const platform of plan) {
      // the post's own targets and master file: the child makes (or waits for) its copy like any job
      const row = lateChildJobFor({ ...(claimed as never as Parameters<typeof lateChildJobFor>[0]), media: job.media ?? [] }, platform, { id: randomUUID(), requestId: randomUUID() }, now)
      if (!row) continue
      try {
        await jobs.insert(row as never)
        made.push(platform)
        ids.push(String(row.id))
      } catch (e) {
        console.error('[publish] could not split off', platform, 'from job', jobId, e instanceof Error ? e.message : e)
      }
    }
    if (made.length) {
      await table('publish_jobs').update(jobId, { error: lateSplitWords(made).trim() }).catch(() => {})
      console.log(`[publish ${jobId}] ${made.join(', ')} split off to wait for its copy:`, ids.join(', '))
    }
    return made
  }

  /** NEVER A TIME THAT HAS PASSED (the owner's decision 11): the provider posts
   *  a past time at once, so a booking whose time is long gone is not sent at
   *  all — the post comes back to Ready to post to be given a new time. */
  const timeRefused = async (): Promise<string | null> => {
    const timing = providerTiming(claimed as { scheduled_for?: string | null; resend_of?: string | null })
    if (timing.send !== 'refuse') return null
    await settle({ status: 'failed', attempts: job.attempts + 1, error: timing.reason, platform_results: perChannel('failed', { reason: timing.reason }) })
    return 'failed'
  }

  try {
    const late = await timeRefused()
    if (late) return late

    /**
     * Wait, if a channel is still having its clean copy made.
     *
     * The alternative — sending the master anyway — is the bug this whole
     * encoder exists to fix: Instagram takes a 2 GB file, silently
     * re-compresses it, and the client sees the loss on their own footage.
     * A post that goes out four minutes late is better than a post that goes
     * out looking wrong.
     *
     * The job goes back to 'queued' with the reason on the row and is woken
     * by `media/encode.finished` the moment the copy lands — no polling loop,
     * and the ten-minute dispatcher is the backstop if that event is missed.
     * `attempts` is deliberately NOT incremented: waiting is not a failed try.
     */
    const waited = await awaitCleanCopies(job)
    if (waited.wait) {
      /**
       * SEND WHAT IS READY ON TIME (the owner, 20 Oct 2026). Near its time, the networks still waiting for their
       * copy are split off as their own jobs (publish-core.lateSplitPlan) and this job goes on with the rest, so
       * one slow copy no longer holds every network past its time. The split is claimed on `resent_platforms`,
       * so two workers cannot both make the same network's job.
       */
      const plan = waited.waiting ? lateSplitPlan(claimed as never, waited.waiting) : []
      const made = plan.length ? await splitLate(plan) : []
      const rest = ((waited.targets ?? job.targets ?? []) as Target[]).filter(t => !made.includes(String(t.platform).toLowerCase()))
      if (made.length === 0 || made.length < plan.length) {
        // the whole job waits — with 3 hours past its time, not 15 minutes (post-outcome-core.providerTiming)
        if (made.length) job.targets = rest
        await settle({
          status: 'queued', waiting_on_copy: true, error: waited.reason,
          ...(made.length ? { targets: rest } : {}),
          platform_results: perChannel('queued', { reason: waited.reason }),
        })
        return 'queued'
      }
      waited.targets = rest
      waited.clearMedia = rest.length > 0 && rest.every(t => (t.options?.media?.length ?? 0) > 0) ? true : undefined
      waited.wait = undefined
    }
    if (waited.failed) {
      await settle({ status: 'failed', attempts: job.attempts + 1, error: waited.reason, platform_results: perChannel('failed', { reason: waited.reason }) })
      return 'failed'
    }
    if (waited.targets) {
      job.targets = waited.targets
      await settle({ targets: waited.targets })
    }

    /**
     * When every channel is holding its own file, the master stops travelling.
     *
     * It was relayed regardless: a 900 MB master pushed to the provider and
     * attached to the post as shared media that no channel was ever going to
     * use — the whole cost of the transfer, and the storage at the other end,
     * for nothing. Each channel's own copy is on its own target and is
     * relayed below.
     */
    if (waited.clearMedia && (job.media?.length ?? 0) > 0) {
      job.media = []
      await settle({ media: [] })
    }

    /**
     * INSTAGRAM THROUGH OUR OWN META APP (1 Oct 2026, branch meta-publish). A job booked into the Meta
     * lane goes to Instagram's own API here, at its time — no relay (Instagram fetches our public
     * storage URLs itself), no Zernio. Recorded like any outcome, so the post, the Schedule and the
     * posted pages read it unchanged. If the switch was turned off (or the connection lost) since it
     * was booked, it carries on below and goes through Zernio after all.
     */
    /** FACEBOOK PAGE THROUGH OUR OWN META APP (6 Nov 2026): the same, for a job in the 'meta_fb' lane. */
    if (claimed.provider === META_FB_PROVIDER) {
      const { metaFbStillRouted, publishJobToFacebook } = await import('./meta-fb-publish')
      const still = await metaFbStillRouted(claimed)
      if (still.ok) {
        const out = await publishJobToFacebook({
          id: jobId, caption: job.caption, media: job.media ?? [], targets: (job.targets ?? []) as Target[], meta_fb: claimed.meta_fb,
        })
        const at = new Date().toISOString()
        switch (out.kind) {
          case 'published':
            await settle({
              status: 'published', published_at: at, attempts: job.attempts + 1, error: out.note,
              ...(out.permalink ? { permalink: out.permalink } : {}),
              platform_results: perChannel('published', { at, url: out.permalink }),
            })
            return 'published'
          case 'retryable':
            return tryAgain(out.message)
          case 'permanent':
            await settle({ status: 'failed', attempts: job.attempts + 1, error: out.message, platform_results: perChannel('failed', { reason: out.message }) })
            return 'failed'
        }
      }
      console.warn(`[publish ${jobId}] booked for Facebook via Meta, sent through Zernio instead: ${still.reason}`)
    }

    if (claimed.provider === META_PROVIDER) {
      const { metaStillRouted, publishJobToInstagram } = await import('./meta-ig-publish')
      const still = await metaStillRouted(claimed)
      if (still.ok) {
        const out = await publishJobToInstagram({
          id: jobId, caption: job.caption, media: job.media ?? [], targets: (job.targets ?? []) as Target[], meta_ig: claimed.meta_ig,
        })
        const at = new Date().toISOString()
        switch (out.kind) {
          case 'published':
            await settle({
              status: 'published', published_at: at, attempts: job.attempts + 1,
              // the first comment is a courtesy: its failure is said, and the post is still out
              error: out.note,
              ...(out.permalink ? { permalink: out.permalink } : {}),
              platform_results: perChannel('published', { at, url: out.permalink }),
            })
            return 'published'
          case 'retryable':
            return tryAgain(out.message)
          case 'permanent':
            await settle({ status: 'failed', attempts: job.attempts + 1, error: out.message, platform_results: perChannel('failed', { reason: out.message }) })
            return 'failed'
        }
      }
      console.warn(`[publish ${jobId}] booked for Instagram via Meta, sent through Zernio instead: ${still.reason}`)
    }

    // the media as booked, kept once before the relay replaces it: if Instagram or Facebook cannot read the
    // original, the safety net (retryWithSafeCopy) makes our copy FROM it (21 Dec 2026)
    if (!(Array.isArray(job.source_media) && job.source_media.length) && (job.media?.length ?? 0) > 0) {
      job.source_media = job.media
      await settle({ source_media: job.media })
    }

    // relay first, and persist the provider URLs so a retry does not re-upload
    const media = await relayMedia(job.media ?? [], waited.targets
      ? 'This file is too big to send as it is — a copy is being made'
      : 'This file is too big to send as it is — post a smaller export')
    if (media !== job.media) await settle({ media })

    // a channel's own media has to make the same trip — it is the same kind
    // of URL the provider cannot fetch — and is persisted for the same reason
    const targets: Target[] = []
    let targetsChanged = false
    for (const t of (job.targets ?? []) as Target[]) {
      if (t.options?.media?.length) {
        const own = await relayMedia(
          t.options.media,
          'This copy is still too big to send — post a shorter or smaller export',
        )
        if (own !== t.options.media) targetsChanged = true
        targets.push({ ...t, options: { ...t.options, media: own } })
      } else {
        targets.push(t)
      }
    }
    if (targetsChanged) await settle({ targets })

    // asked again at the last moment: the copy and the relay above can take
    // minutes, and a time that passed meanwhile must not reach the provider
    const lateNow = await timeRefused()
    if (lateNow) return lateNow
    const timing = providerTiming(claimed as { scheduled_for?: string | null; resend_of?: string | null })

    const outcome = await publisher.createPost({
      caption: job.caption,
      media,
      targets,
      // a time still ahead, or none at all (= post now) — never one gone by
      scheduledFor: timing.send === 'at' ? timing.at : null,
      timezone: job.timezone,
      requestId: job.request_id,   // ← layer 2, stable across retries
    })

    switch (outcome.kind) {
      case 'published': {
        // A future-dated post is accepted by the provider and held by their
        // scheduler — it is handed over, not live yet. Saying "published"
        // would be a lie the operator acts on.
        const isFuture = timing.send === 'at'
        // a 207 "partial": some channels live, some refused, in this very
        // body — say which, the way the reconcile does, rather than "posted"
        const rows = outcome.platforms ?? []
        const refused = !isFuture && rows.some(r => String(r.status ?? '').toLowerCase() === 'failed' && !isStillProcessing(r))
        // THE SAME RULE THE RECONCILER AND THE WEBHOOK KEEP: posted means
        // every channel is live. An immediate publish answered "Instagram
        // live, TikTok processing" is booked, not posted (review, 10 Sep 2026)
        const wanted = platformsOf(job.targets).map(p => p.toLowerCase())
        const liveNow = new Set(rows
          .filter(r => ['published', 'posted', 'success'].includes(String(r.status ?? '').toLowerCase()))
          .map(r => String(r.platform ?? r.name ?? '').toLowerCase()))
        const someStillGoing = !isFuture && !refused && rows.length > 0 && wanted.length > 0 && !wanted.every(p => liveNow.has(p))
        if (someStillGoing) {
          const now = new Date().toISOString()
          await settle({
            status: 'scheduled',
            provider_post_id: outcome.postId,
            attempts: job.attempts + 1,
            error: null,
            platform_results: resultsFromRemote(job as unknown as OutcomeJob, rows, 'published', now),
          })
          return 'scheduled'
        }

        if (refused) {
          const told = describeRemoteOutcome('partial', rows)
          await settle({
            status: 'failed',
            provider_post_id: outcome.postId,
            attempts: job.attempts + 1,
            error: told.error,
            ...(told.permalink ? { permalink: told.permalink } : {}),
            platform_results: resultsFromRemote(job as unknown as OutcomeJob, rows, 'failed', new Date().toISOString()),
          })
          await healthAfterFailure(job.client_id)
          return 'failed'
        }
        await settle({
          status: isFuture ? 'scheduled' : 'published',
          provider_post_id: outcome.postId,
          published_at: isFuture ? null : new Date().toISOString(),
          attempts: job.attempts + 1,
          error: null,
          // every channel booked, or every channel out — the provider's
          // per-channel verdict replaces this on the next reconcile
          platform_results: isFuture
            ? perChannel('scheduled', { at: job.scheduled_for })
            : rows.length
              ? resultsFromRemote(job as unknown as OutcomeJob, rows, 'published', new Date().toISOString())
              : perChannel('published'),
        })
        // the post, its schedule rows and the edit card hear it from
        // runPublishJob (tellThePost), per network
        return isFuture ? 'scheduled' : 'published'
      }

      case 'duplicate':
        // layer 3 — the post is already live. Recording this as failure would
        // invite a retry that could double-post once the window expires.
        await settle({
          status: 'duplicate',
          provider_post_id: outcome.postId,
          published_at: new Date().toISOString(),
          attempts: job.attempts + 1,
          error: 'Provider reported an identical post already exists',
          platform_results: perChannel('published'),
        })
        // …and it closes the loop exactly as 'published' does: the post is
        // LIVE, and the recorder counts a duplicate as gone out (audit S5).
        // It is told by runPublishJob, like every other settle.
        return 'duplicate'

      case 'retryable':
        // back to queued so the scheduler picks it up again — until the last try
        return tryAgain(outcome.message)

      case 'permanent':
        await settle({
          status: 'failed', attempts: job.attempts + 1, error: outcome.message,
          // a 207 that failed still created the post at the provider; keep
          // its id so the record can be looked at, and its per-channel rows
          ...(outcome.postId ? { provider_post_id: outcome.postId } : {}),
          platform_results: outcome.platforms?.length
            ? resultsFromRemote(job as unknown as OutcomeJob, outcome.platforms, 'failed', new Date().toISOString())
            : perChannel('failed', { reason: outcome.message }),
        })
        // a post that failed on a dead token must turn the account's icon
        // red NOW and tell the team — not at tomorrow's 7 am check. The
        // provider is asked for its verdict rather than the error string
        // parsed; a failure for any other reason changes nothing.
        await healthAfterFailure(job.client_id)
        return 'failed'
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    // A file too big to carry is not a bad five minutes: the next attempt
    // would push exactly the same bytes at exactly the same ceiling. It fails,
    // with the sentence a person can act on, rather than going round for ever.
    if (e instanceof MediaTooBigToSend) {
      await settle({ status: 'failed', attempts: job.attempts + 1, error: message, platform_results: perChannel('failed', { reason: message }) })
      return 'failed'
    }
    // never leave a job stuck in 'publishing' — that would be invisible forever
    return tryAgain(message)
  }
}

/**
 * Is every channel that needs a clean copy holding one yet?
 *
 * Only ever relevant to a job whose media is ONE video: a carousel's slides
 * are not one file to shrink, and a channel that already has its own file
 * (the composer usually fills it in before the job is queued) is left alone.
 *
 * Answers one of three things, and never throws — a job must not be lost
 * because a HEAD request had a bad afternoon:
 *   { wait }              a copy is being made; try again when it lands
 *   { failed }            no copy can be made, and the master must not be sent
 *   { targets } or {}     go ahead, with the copies filled in
 *
 * With no encoder configured this does nothing at all, and the job behaves
 * exactly as it did before the encoder existed.
 */
async function awaitCleanCopies(job: PublishJob): Promise<{
  wait?: true; failed?: true; reason?: string; targets?: Target[]; clearMedia?: true
  /** the networks whose copy is still being made (with `wait`); the others' copies are in `targets` */
  waiting?: Platform[]
}> {
  if (!encoderConfigured()) return {}
  const media = job.media ?? []
  if (media.length !== 1 || media[0]?.type !== 'video') return {}
  const url = media[0].url
  const targets = (job.targets ?? []) as Target[]
  const platforms = targets.map(t => t.platform).filter(isPlatform)
  if (platforms.length === 0) return {}

  // the size is the whole question, and only the storage host knows it
  const head = await headStoredObject(url).catch(() => null)
  if (head?.bytes == null) return {}

  /**
   * How long the clip runs, if anything knows.
   *
   * It matters more than it looks. The bitrate a copy is made at is derived
   * from the channel's size limit spread over the length being budgeted for,
   * and with no length we have to budget for the channel's whole ceiling:
   * Instagram's 300 MB over fifteen minutes is about 2 Mbps, against the
   * 10 Mbps a twenty-second reel can afford. Because the copy is claimed on
   * `source + channel`, whoever asks first fixes that for good — so an
   * unmeasured automated post would quietly give back most of what this
   * service was built to gain.
   *
   * `MediaItem` carries no duration, but the `video_previews` row for the same
   * file usually does — every upload goes through it for the portal player.
   * That row is OURS: `measuredDurationOf` reads it directly rather than
   * through the Stream accessor, so the number keeps working on the day this
   * workspace drops Cloudflare, which is the point of the encoder. When even
   * that is missing the fallback still applies, and the job row records
   * `target_source: 'fallback'` so the gap is findable.
   */
  const measured = await durationForCopy(url)
  const measuring = measured.measuring
  // no number from Cloudflare or the slide (a replaced video): read it off the file's own header
  const seconds = measured.seconds ?? await movieSecondsOf(url).catch(() => undefined)
  if (seconds === undefined && measuring) {
    // a fresh upload Cloudflare is still measuring: budgeting it for the channel's whole length ceiling
    // refused a 57-second LinkedIn video outright (19 Oct 2026) — wait for the number instead
    return { wait: true, reason: 'Measuring the video before its copy is made' }
  }
  if (seconds === undefined) {
    console.warn(`[publish ${job.id}] no measured duration for ${url}; the copy will be budgeted for the channel's whole length ceiling`)
  }

  /**
   * WHAT THE FILE REALLY IS (21 Dec 2026). Usually read at booking (encode-ahead) and kept; when it was not, read
   * now — the movie header only, bounded at a minute. No answer → the rule falls back to name, type and size.
   */
  const facts = await sourceFactsOf(url, { timeoutMs: 60_000 }).catch(() => ({}))
  const probe: AssetProbe & ProbedFacts = {
    url, type: 'video', bytes: head.bytes,
    // the stored type too: a .mov saved under another name is still not an MP4 (source-safety-core)
    ...(head.contentType ? { mime: head.contentType } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
    ...facts,
  }
  const kinds: Partial<Record<Platform, PostKind>> = {}
  const own: Partial<Record<Platform, MediaItem[]>> = {}
  for (const t of targets) {
    if (t.options?.kind) kinds[t.platform] = t.options.kind
    if (t.options?.media?.length) own[t.platform] = t.options.media
  }

  /** Is every channel holding a file of its own, so the master need not go? */
  const allCovered = (list: Target[]) =>
    list.length > 0 && list.every(t => (t.options?.media?.length ?? 0) > 0)

  const force = (Array.isArray(job.force_copy) ? job.force_copy : []).filter(isPlatform)
  const needing = channelsNeedingCopy({ probes: [probe], platforms, kinds, own, force })
  if (needing.length === 0) return allCovered(targets) ? { clearMedia: true } : {}

  const copies = new Map<Platform, { url: string }>()
  const waiting: Platform[] = []
  for (const platform of needing) {
    const state = await smallerCopyOf(url, platform, kinds[platform], seconds)
    if (state.status === 'encoding') {
      // every network is asked, so the ones that are ready can go on time without the slow one (lateSplitPlan)
      waiting.push(platform)
      continue
    }
    if (state.status === 'failed') {
      return {
        failed: true,
        reason: `Could not prepare a copy for ${PLATFORM_MEDIA[platform]?.label ?? platform} — try a smaller export (${state.reason})`,
      }
    }
    /**
     * The copy is weighed against the channel it was made for.
     *
     * `ready` used to be enough. But a copy is only ever as good as the
     * arithmetic that sized it, and this is the last place before a client's
     * account where a copy that came out three times the channel's limit can
     * still be stopped — a Story trimmed to 60 seconds is a promise made by
     * the encoder, not something we had ever checked.
     */
    const tooBig = copyTooBigReason(platform, kinds[platform], state.bytes)
    if (tooBig) return { failed: true, reason: tooBig }
    copies.set(platform, { url: state.url })
  }

  // the copy becomes that channel's OWN file, so everything downstream —
  // the relay, the payload, the provider — treats it like one added by hand
  const next = targets.map(t => {
    const copy = copies.get(t.platform)
    if (!copy || t.options?.media?.length) return t
    return { ...t, options: { ...(t.options ?? {}), media: [{ url: copy.url, type: 'video' as const }] } }
  })
  if (waiting.length) return { wait: true, reason: cleanCopyWords(PLATFORM_MEDIA[waiting[0]]?.label ?? waiting[0]), waiting, targets: next }
  return allCovered(next) ? { targets: next, clearMedia: true } : { targets: next }
}

/**
 * Hand back to the dispatcher every job that was waiting on this file.
 *
 * The wake-up, not a poll: `media/encode.finished` calls this and the jobs it
 * names are dispatched again at once. A job that is not queued is not
 * waiting, and the claim in `runPublishJob` means dispatching one twice is
 * harmless.
 */
export async function jobsWaitingOnCopy(sourceUrl: string): Promise<string[]> {
  if (!sourceUrl) return []
  const rows = await table<PublishJobRow>('publish_jobs').list({
    by: { status: 'queued' },
    where: j => Array.isArray(j.media)
      && (j.media as MediaItem[]).some(m => m?.url === sourceUrl),
    limit: 50,
  })
  return rows.map(r => r.id)
}

/**
 * A file this function cannot carry, said once so the caller can fail the job
 * rather than hand it back to the queue.
 *
 * The generic catch in `runPublishJob` re-queues, which is right for a bad
 * five minutes and exactly wrong for this: a 900 MB master does not get
 * smaller on the next attempt, and the reclaim sweep would push it through
 * the provider again every fifteen minutes for ever.
 */
export class MediaTooBigToSend extends Error {}

/** Is this address on our own storage's public host — a URL the provider
 *  can fetch for itself, with no relay in the way? */
function isOurPublicUrl(url: string): boolean {
  const base = publicBase()
  if (!base) return false
  try { return new URL(url).host === new URL(base).host } catch { return false }
}

/**
 * The most this function will push through itself, in MB.
 *
 * The relay is one serial R2 → this function → provider transfer inside an
 * Inngest run capped at 300 seconds (`app/api/inngest/route.ts`). A 900 MB
 * master does not finish: the run is killed with no error, the job never
 * settles, and `reclaimStalePublishing` starts the identical transfer again a
 * quarter of an hour later — provider storage, egress and function time,
 * unbounded, for a file that is never going to arrive.
 *
 * Comfortably above the biggest copy any channel takes (Instagram's 300 MB),
 * so a clean copy always travels; a master this size is refused in words.
 */
export const RELAY_MAX_MB = 350

/**
 * Move a job's media onto the provider.
 *
 * The provider will not fetch arbitrary URLs, so assets living in our own
 * storage (Cloudflare R2) have to be relayed: download the bytes, presign, PUT, and swap in
 * the returned URL. Already-relayed items are left alone, which makes this
 * safe to run again after a retry.
 *
 * `tooBigMessage` is what a person is told if one of these files is beyond
 * what this function can carry — the caller knows whether a copy is on its
 * way, and we do not.
 */
async function relayMedia(media: MediaItem[], tooBigMessage: string): Promise<MediaItem[]> {
  if (media.length === 0) return media
  const publisher = getPublisher()
  const providerHost = new URL(process.env.ZERNIO_API_URL ?? 'https://zernio.com/api/v1').host

  const out: MediaItem[] = []
  for (const item of media) {
    let host = ''
    try { host = new URL(item.url).host } catch { throw new Error(`Media URL is not valid: ${item.url}`) }
    if (host === providerHost || host.endsWith('.zernio.com')) { out.push(item); continue }

    const res = await fetch(item.url)
    if (!res.ok) throw new Error(`Could not read media (${res.status}): ${item.url}`)
    if (!res.body) throw new Error(`Media had no body: ${item.url}`)

    const contentType = res.headers.get('content-type') ?? 'application/octet-stream'
    const filename = decodeURIComponent(new URL(item.url).pathname.split('/').pop() || 'asset')
    const length = Number(res.headers.get('content-length'))

    // weighed BEFORE a byte is read: past this size the transfer does not
    // finish inside the function's 300 seconds, and an unfinished transfer is
    // a job that never settles and is started again for ever
    if (Number.isFinite(length) && length > RELAY_MAX_MB * 1024 * 1024) {
      await res.body.cancel().catch(() => {})
      /* TOO BIG TO CARRY IS NOT TOO BIG TO SEND. The relay was written when
       * media lived in Supabase Storage, on the belief that "the provider will
       * not fetch arbitrary URLs". Its docs say the opposite: a media URL has
       * to be public, return the bytes with the right Content-Type, not
       * redirect, and sit on a fast host — and our storage's public host is
       * all four. So a master past the relay's ceiling is handed over by its
       * own address and fetched by the provider, which has no 300-second
       * clock. Without this, the 8 Sep ceiling made every video over 350 MB
       * bound for TikTok or YouTube fail — "YouTube and TikTok take the
       * master" was true in shrink-core and false here (the owner, 9 Sep
       * 2026: "what happened to the 3:45 post"). */
      if (isOurPublicUrl(item.url)) { out.push(item); continue }
      throw new MediaTooBigToSend(tooBigMessage)
    }

    // The stream, NOT the bytes. `await res.arrayBuffer()` here read the whole
    // file into memory first, so a 2 GB master allocated 2 GB inside a
    // serverless function and the process was killed for it — no throw, no
    // catch, no error on the job, and the row left in `publishing` for the
    // reclaim to hand back to a retry that did exactly the same thing.
    out.push(await publisher.uploadMedia({
      body: res.body,
      filename,
      contentType,
      contentLength: Number.isFinite(length) && length > 0 ? length : null,
    }))
  }
  return out
}

/**
 * Return abandoned claims to the queue.
 *
 * A worker that dies between claiming a job and settling it — a crashed
 * process, a killed dev server, a serverless timeout — leaves the row in
 * 'publishing' where nothing will ever look at it again. Without this, such a
 * job is silently lost: no post, no error, no retry.
 *
 * The window must exceed the longest plausible publish (media relay included),
 * or a slow job would be re-queued while still running. The stored
 * x-request-id means even that case replays rather than double-posts.
 */
export async function reclaimStalePublishing(olderThanMinutes = 15): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString()
  const stale = await table<PublishJobRow>('publish_jobs')
    .list({ by: { status: 'publishing' }, where: j => j.updated_at < cutoff })
  await Promise.all(stale.map(j => table('publish_jobs').update(j.id, {
    status: 'queued',
    error: 'Publishing was interrupted; the job was returned to the queue',
    updated_at: new Date().toISOString(),
  })))
  return stale.length
}

/**
 * Reconcile jobs we believe published against what the provider says.
 *
 * Creating a post can succeed while publishing to the platform fails minutes
 * later — the provider's post then reads 'failed' or 'partial' while our row
 * still says 'published'. Trusting only the create response would report
 * success for posts that never appeared.
 */
export async function reconcilePublishedJobs(): Promise<number> {
  // THE WINDOW FOLLOWS THE POSTING TIME (zernio-readback-core, 16 Oct 2026): it used to be 14 days from when the job
  // was MADE, capped at 50 — Jordan "3", booked 30 Sep for 12 Oct and posted by Zernio while the dispatcher could not
  // reach the app (6–15 Oct), left that window before it could be read back, and was never marked posted.
  // 'scheduled' jobs are included: the provider posts them at their time and nothing else ever flips our row.
  const jobs = readbackCandidates(
    await table<PublishJobRow>('publish_jobs').list({ where: j => ['published', 'scheduled'].includes(j.status) && j.provider_post_id != null }),
    Date.now(),
  )

  if (!jobs.length) return 0

  const publisher = getPublisher()
  type Remote = { status?: string; platforms?: RemotePlatformRow[] }
  const all = await publisher.postAnalytics().catch(() => null) as {
    posts?: ({ _id?: string } & Remote)[]
  } | null
  const byId = new Map((all?.posts ?? []).map(p => [p._id, p as Remote]))
  let changed = 0

  // The list endpoint is a cached sync that can lag the platform by an hour or
  // more — a post that went live at 1:30 was still missing from it at 1:45
  // while asking for THAT post answered "published" at once. So a job we still
  // think is scheduled is always asked about by id; the list is only a
  // shortcut for jobs already known to be published.
  const lookup = async (job: { status: string; provider_post_id: unknown; targets?: unknown }): Promise<Remote | null> => {
    const id = String(job.provider_post_id)
    if (job.status !== 'scheduled' && byId.has(id)) return byId.get(id) ?? null
    const one = await publisher.postAnalytics(id).catch(() => null) as
      | (Remote & {
        publishedAt?: string | null
        platformAnalytics?: { platformPostUrl?: string | null; status?: string }[]
      })
      | null
    if (!one?.status) return byId.get(id) ?? null
    const platforms = one.platforms ?? one.platformAnalytics ?? []
    // The per-post endpoint says `status: "published"` the moment the provider
    // ACCEPTS a future-dated post — with `publishedAt: null` and no platform
    // reporting anything. Read literally, a 3:00 pm post was "live" at 2:40.
    // Live means the provider has a publish time, or a platform says so.
    const LIVE = ['published', 'posted', 'success']
    // One channel live and three refused is NOT "published". A four-channel
    // post with YouTube up and Instagram, LinkedIn and TikTok failed read as
    // Live on our side because one platform said so — the person watching saw
    // a green tick over a post that missed three quarters of its audience.
    // Any failed channel makes it partial, and partial is described per
    // channel further down.
    // …but a TikTok "failed — still processing, do not repost" is a wait, not
    // a failure: the 3:26 pm master went live on TikTok 63 minutes later
    if (platforms.some(p => String(p.status ?? '').toLowerCase() === 'failed' && !isStillProcessing(p))) {
      return { status: 'partial', platforms }
    }
    const platformLive = platforms.some(p => LIVE.includes(String(p.status ?? '').toLowerCase()))
    const live = LIVE.includes(String(one.status).toLowerCase()) && (Boolean(one.publishedAt) || platformLive)
    // EVERY channel the job was sent to has to be live, not just one. The
    // provider's post reads "published" with a publishedAt the moment its
    // FIRST channel is up, and its analytics list carries only the channels
    // that are live — so the 1:15 am post of 10 Sep 2026 was marked posted
    // on TikTok, and the team emailed, while TikTok was still processing.
    // Some channel not yet reported live is a wait, described per channel.
    const wanted = platformsOf(job.targets).map(p => p.toLowerCase())
    const reported = new Set((platforms as RemotePlatformRow[])
      .filter(p => LIVE.includes(String(p.status ?? '').toLowerCase()))
      .map(p => String(p.platform ?? p.name ?? '').toLowerCase()))
    const everyChannelLive = wanted.length === 0 || wanted.every(p => reported.has(p))
    if (live && !everyChannelLive) return { status: 'waiting', platforms }
    return { status: live ? 'published' : (LIVE.includes(one.status) ? 'scheduled' : one.status), platforms }
  }

  for (const job of jobs) {
    const remote = await lookup(job)
    if (!remote?.status) continue

    if (remote.status === 'waiting') {
      // some channels are up, the rest are still with the platform: say so
      // per channel, keep the job booked, tell nobody it is posted yet
      const now = new Date().toISOString()
      const url = remote.platforms?.find(p => p.platformPostUrl)?.platformPostUrl ?? null
      await table('publish_jobs').update(job.id, {
        ...(url ? { permalink: url } : {}),
        platform_results: resultsFromRemote(job as unknown as OutcomeJob, remote.platforms,
          job.status === 'scheduled' ? 'scheduled' : 'published', now),
        updated_at: now,
      })
      // the networks already up get their own links on their own rows; the
      // post stays booked until the rest answer
      await tellThePost(job.id)
      continue
    }

    if (job.status === 'scheduled' && ['published', 'posted', 'success'].includes(remote.status)) {
      const url = remote.platforms?.find(p => p.platformPostUrl)?.platformPostUrl ?? null
      // still 'scheduled' at the moment of writing, or somebody else moved it
      const live = await table<PublishJobRow>('publish_jobs').get(job.id)
      if (live?.status === 'scheduled') {
        const now = new Date().toISOString()
        await table('publish_jobs').update(job.id, {
          status: 'published',
          published_at: now,
          ...(url ? { permalink: url } : {}),
          platform_results: resultsFromRemote(job as unknown as OutcomeJob, remote.platforms, 'published', now),
          updated_at: now,
        })
      }
      // the post, each network's row with its own link, and the edit card (T16)
      await tellThePost(job.id)
      changed++
      continue
    }

    if (remote.status === 'failed' || remote.status === 'partial') {
      // keep the per-platform reasons: a post live on YouTube and refused by
      // TikTok is not "failed", it is "went out on youtube; tiktok: <why>"
      const outcome = describeRemoteOutcome(remote.status, remote.platforms as RemotePlatformRow[])
      // nothing has actually failed yet — a channel is still processing. Say
      // so on the row without marking it failed, and without offering a retry
      // that would post the same video twice.
      const now = new Date().toISOString()
      if (outcome.failedPlatforms.length === 0 && outcome.pendingPlatforms.length > 0) {
        await table('publish_jobs').update(job.id, {
          error: outcome.error,
          ...(outcome.permalink ? { permalink: outcome.permalink } : {}),
          platform_results: resultsFromRemote(job as unknown as OutcomeJob, remote.platforms,
            job.status === 'scheduled' ? 'scheduled' : 'published', now),
          updated_at: now,
        })
        continue
      }
      // the one `status` word says failed; the record says WHICH channel went
      // out and which did not — "went out on instagram; tiktok: too big"
      // a network our own record already shows as live stays live: the provider's verdict on the ORIGINAL
      // post never learns about a re-send, so it would re-fail LinkedIn every ten minutes forever (24 Sep 2026)
      const recorded = keepLive(readPlatformResults(job.platform_results), resultsFromRemote(job as unknown as OutcomeJob, remote.platforms, 'failed', now))
      if (!recorded.some(o => o.status === 'failed')) {
        await table('publish_jobs').update(job.id, { platform_results: recorded, updated_at: now })
        await tellThePost(job.id)
        continue
      }
      await table('publish_jobs').update(job.id, {
        status: 'failed',
        error: outcome.error,
        ...(outcome.permalink ? { permalink: outcome.permalink } : {}),
        platform_results: recorded,
        updated_at: now,
      })
      changed++
      // a timeout is re-sent by the app, one network at a time (24 Sep 2026)
      await resendTimedOut(job, recorded).catch(e => console.error('[publish] re-send failed to queue:', e instanceof Error ? e.message : e))
      // a network that could not READ the original gets our converted copy, once (21 Dec 2026)
      await retryWithSafeCopy(job, recorded).catch(e => console.error('[publish] safe-copy re-send failed to queue:', e instanceof Error ? e.message : e))
      // AFTER the re-sends are queued: a network being re-sent is still going
      // out, so the post stays booked for it instead of coming back as failed
      await tellThePost(job.id)
      await healthAfterFailure((job as { client_id?: string | null }).client_id ?? null)
    } else {
      // capture the permalink once the platform assigns one
      const url = remote.platforms?.find(p => p.platformPostUrl)?.platformPostUrl
      if (url) {
        // dated by when it went out, not by this sweep: every pass was
        // re-stamping "Posted on Instagram · 5:40 pm" with its own clock
        // (10 Sep 2026)
        const wentOut = (job as { published_at?: string | null }).published_at ?? new Date().toISOString()
        await table('publish_jobs').update(job.id, {
          permalink: url,
          platform_results: resultsFromRemote(job as unknown as OutcomeJob, remote.platforms,
            job.status === 'scheduled' ? 'scheduled' : 'published', wentOut),
        })
        // mirror it onto the registered asset so evidence links to the live post
        const assets = await table<ContentAsset>('content_assets').list({
          where: a => a.provider_post_id === job.provider_post_id && a.post_url == null,
        })
        await Promise.all(assets.map(a =>
          table<ContentAsset>('content_assets').update(a.id, { post_url: url })))
        // the platform assigns the permalink after the fact; the recorder puts
        // each network's link on that network's row and on the post — a
        // booked job is not posted because one channel has a link
        await tellThePost(job.id)
      }
    }
  }
  return changed
}

/**
 * Jobs to hand to the provider now.
 *
 * Scheduled posts are dispatched IMMEDIATELY rather than held until their
 * time: the provider accepts `scheduledFor` and runs its own scheduler, which
 * is infrastructure that exists and stays awake. Holding them here would make
 * a client's post depend on our cron running at the right minute — and if that
 * cron is not wired up, the post never goes out and nothing says so.
 *
 * The job row still tracks the post, so it can be cancelled or edited, and the
 * claim still guarantees it is handed over exactly once.
 */
export async function dueJobIds(): Promise<string[]> {
  const rows = await table<PublishJobRow>('publish_jobs').list({
    by: { status: 'queued' },
    // stop hammering a job that keeps failing (the last try settles it as not posted) — but one whose time is
    // still far off is tried again every quarter hour until it goes or its time comes close (mayTryAgainLater)
    where: j => (j.attempts < MAX_PUBLISH_ATTEMPTS || mayTryAgainLater(j as never, MAX_PUBLISH_ATTEMPTS, Date.now()))
      // a Meta job far from its time is not handed over yet: nothing could take it (meta-route-core)
      && dueForDispatch(j, Date.now())
      // a job waiting for its account to be connected again is left alone until its time is near (approval-only-core)
      && !skipWaitingJob(j as never, Date.now()),
    orderBy: [['created_at', 'asc']],
    limit: 50,
  })
  return rows.map(r => r.id)
}

/** Refresh the cached account list for a client from the provider. */
export async function syncSocialAccounts(
  clientId: string, profileId: string,
  /** WHOSE ACCOUNTS ARE THESE (15 Sep 2026): a link made "for" one of the
   *  client's people tags every account NEW in this sync as theirs. An
   *  account already on the row keeps whatever it had — the upsert merges. */
  opts: { tagNewWith?: string | null } = {},
): Promise<number> {
  const accounts = await getPublisher().listAccounts(profileId)
  if (accounts.length === 0) return 0
  const before = new Set((await table<SocialAccount>('social_accounts').list({ by: { client_id: clientId } })).map(r => r.provider_account_id))

  const current = new Set(accounts.map(a => a.providerAccountId))
  // TAKEN OFF THIS CLIENT ON THE DASHBOARD (5 Nov 2026): never put back by a sync
  const detached = new Set((await table<SocialAccount>('social_accounts').list({ where: r => r.detached_from === clientId })).map(r => String(r.provider_account_id)))
  for (const a of accounts) {
    if (detached.has(String(a.providerAccountId))) continue
    const isNew = !before.has(a.providerAccountId)
    // A RECONNECT KEEPS ITS ROW (the owner, 26 Sep 2026: "make sure it doesn't override data we have — like the
    // followers data"). The provider may give a reconnected account a new id; matched by that id alone, Jordan
    // Wilson's Instagram would have become a second row, its followers history left on the old one and the old one
    // still "needs reconnecting". The same handle on the same network for this client, whose old id the provider
    // no longer lists, IS that account: its row takes the new id, so everything keyed to it stays.
    // …and a channel somebody DISCONNECTED comes back as the row it was, under its old id (30 Sep 2026)
    if (isNew) {
      const retired = await table<SocialAccountsRetired>('social_accounts_retired').list({ where: r => r.client_id === clientId })
      const back = retiredMatch(retired, { clientId, platform: a.platform, providerAccountId: a.providerAccountId, username: a.username ?? null })
      if (back && !(await table<SocialAccount>('social_accounts').get(back.id))) {
        await table<SocialAccount>('social_accounts').insert({
          ...(back.row as unknown as SocialAccount), id: back.id, provider_account_id: a.providerAccountId,
        })
        await table<SocialAccountsRetired>('social_accounts_retired').remove(back.id)
        before.add(a.providerAccountId)
      }
    }
    if (isNew && a.username) {
      const handle = String(a.username).toLowerCase()
      const old = (await table<SocialAccount>('social_accounts').list({ by: { client_id: clientId } }))
        .find(r => r.platform === a.platform && String(r.username ?? '').toLowerCase() === handle && !current.has(String(r.provider_account_id)))
      if (old) await table<SocialAccount>('social_accounts').update(old.id, { provider_account_id: a.providerAccountId } as Partial<SocialAccount>)
    }
    await table<SocialAccount>('social_accounts').upsert({
      client_id: clientId,
      platform: a.platform,
      provider_account_id: a.providerAccountId,
      ...(isNew && opts.tagNewWith ? { contact_id: opts.tagNewWith } : {}),
      name: a.name,
      username: a.username,
      avatar_url: a.avatarUrl,
      // The provider is the source of truth: if it reports the account as
      // connected, it is live again. Without this, an account that was once
      // unlinked stays invisible forever after being reconnected.
      active: true,
      last_synced_at: new Date().toISOString(),
    }, { onConflict: 'provider_account_id' })
  }
  // CONNECTED AGAIN: this client's jobs that were waiting for an account are let go, so the next dispatcher run hands
  // them over for their time (approval-only-core). Best effort — the 30-minute rule lets them go anyway.
  try {
    const waiting = await table<PublishJobRow>('publish_jobs').list({
      by: { status: 'queued' }, where: j => j.client_id === clientId && (j as { waiting_on_account?: unknown }).waiting_on_account === true,
    })
    for (const j of waiting) {
      await table<PublishJobRow>('publish_jobs').claim(j.id, cur =>
        (cur && cur.status === 'queued' ? { ...cur, waiting_on_account: false, updated_at: new Date().toISOString() } as PublishJobRow : null))
    }
  } catch (e) { console.error('[approval only] could not let the waiting jobs go', clientId, e instanceof Error ? e.message : e) }
  // read the accounts' health again straight away: a reconnected account stops saying "needs reconnecting" on the
  // Overview now, not at tomorrow morning's check (26 Sep 2026). Best effort; nobody is emailed from here.
  try {
    const { refreshClientAccountsHealth } = await import('./account-health')
    await refreshClientAccountsHealth(clientId, { tell: false })
  } catch { /* the morning check will catch up */ }
  return accounts.length
}
