import { childJobFor } from './publish-core'

/**
 * META COULD NOT READ THE FILE → SEND OUR COPY, ONCE (21 Dec 2026). Pure, no I/O — publish.ts retryWithSafeCopy acts.
 *
 * Alia's ProRes master (21 Dec) and LUXE_-_XMAS_GIFT_VOUCHERS.mov (14 Dec) came back from Instagram as
 * "Instagram couldn't process this post's media (Meta asked for a new upload). Nothing was sent to publish, so the
 * post is not live. Retry the post to upload it again." A plain retry re-sent the same file and failed the same way.
 * The probe (source-probe.ts) now stops most of those before they go; this is the net under it: when Instagram or
 * Facebook says it cannot read a VIDEO that went as the original, that one network is sent our encoder's H.264/AAC
 * copy instead — once, never a network that is already live, never for a copy that was itself refused.
 */

export const SAFE_COPY_PLATFORMS = ['instagram', 'facebook'] as const

/**
 * The provider's wording for "the platform could not read the media". Zernio's own sentence, Meta's underlying
 * ones (2207026 unsupported format, "media could not be processed", "upload new media"), and nothing broader:
 * a timeout, an HTTP 500, a token or a caption problem is not this.
 */
export const MEDIA_UNREADABLE = new RegExp([
  "couldn'?t process (this|the) post'?s media",
  'could not process (this|the) post\'?s media',
  'asked for (a )?new upload',
  '(media|video)( file)? (could not|couldn\'?t|cannot|can\'?t) be processed',
  'upload (a )?new media',
  'unsupported (video )?(format|codec)',
  '\\b2207026\\b',
].join('|'), 'i')

/** Error categories that are plainly something else, whatever the words say. */
const OTHER_CATEGORIES = /auth|token|permission|rate|quota|account|caption|duplicate/i

export function isMediaUnreadableError(
  platform: string | null | undefined,
  reason: string | null | undefined,
  errorCategory?: string | null,
): boolean {
  const p = String(platform ?? '').toLowerCase()
  if (!(SAFE_COPY_PLATFORMS as readonly string[]).includes(p)) return false
  if (errorCategory && OTHER_CATEGORIES.test(errorCategory)) return false
  return MEDIA_UNREADABLE.test(String(reason ?? ''))
}

/** A refused original is re-sent promptly or not at all: past this after its time, a person has dealt with it. */
export const SAFE_COPY_WINDOW_HOURS = 3

type JobLike = {
  status?: string | null
  media?: unknown
  source_media?: unknown
  targets?: unknown
  safe_copy_platforms?: unknown
  force_copy?: unknown
  scheduled_for?: string | null
  late_slot?: string | null
  created_at?: string | null
}

function list(v: unknown): string[] {
  return (Array.isArray(v) ? v : []).map(x => String(x).toLowerCase())
}

/** the one video the job was booked with, as it sits on our storage (before the relay) */
export function bookedVideoOf(job: JobLike): { url: string; type: 'video' } | null {
  const media = Array.isArray(job.source_media) && job.source_media.length ? job.source_media : job.media
  if (!Array.isArray(media) || media.length !== 1) return null
  const m = media[0] as { url?: unknown; type?: unknown }
  if (m?.type !== 'video' || typeof m.url !== 'string' || !m.url) return null
  return { url: m.url, type: 'video' }
}

/**
 * The networks to re-send with our copy: Instagram / Facebook, failed as "could not read the media", sent the
 * ORIGINAL (no file of their own on the target — a copy that was refused is not retried), not already re-sent
 * this way, and the job not itself such a re-send. Platforms already published are never in it.
 */
export function safeCopyRetryPlan(
  job: JobLike,
  outcomes: readonly { platform: string; status: string; reason?: string | null; errorCategory?: string | null }[],
  now: Date = new Date(),
): string[] {
  if (list(job.force_copy).length) return []
  if (!bookedVideoOf(job)) return []
  // only an original kept on our storage can be copied: one the relay already replaced and never recorded cannot
  if (!(Array.isArray(job.source_media) && job.source_media.length)) return []
  const slot = Date.parse(String(job.late_slot ?? job.scheduled_for ?? job.created_at ?? ''))
  if (!Number.isFinite(slot) || now.getTime() - slot > SAFE_COPY_WINDOW_HOURS * 3_600_000) return []
  const done = new Set(list(job.safe_copy_platforms))
  const targets = Array.isArray(job.targets) ? job.targets as { platform?: unknown; options?: { media?: unknown[] } }[] : []
  const out: string[] = []
  for (const o of outcomes) {
    const p = String(o.platform ?? '').toLowerCase()
    if (o.status !== 'failed' || !isMediaUnreadableError(p, o.reason, o.errorCategory)) continue
    if (done.has(p) || out.includes(p)) continue
    const target = targets.find(t => String(t?.platform ?? '').toLowerCase() === p)
    if (!target) continue
    if ((target.options?.media?.length ?? 0) > 0) continue
    out.push(p)
  }
  return out
}

/**
 * The re-send's row: one target, the ORIGINAL as booked (so the publish path makes this network's copy from it),
 * `force_copy` naming the network so the copy is made whatever the probe says, now, remembering the post's time.
 */
export function safeCopyChildJobFor(
  job: Parameters<typeof childJobFor>[0] & JobLike,
  platform: string,
  ids: { id: string; requestId: string },
  now: Date,
): Record<string, unknown> | null {
  const video = bookedVideoOf(job)
  if (!video) return null
  const row = childJobFor(job, platform, 0, ids, now)
  if (!row) return null
  const slot = job.late_slot ?? job.scheduled_for ?? now.toISOString()
  return {
    ...row,
    media: [video],
    source_media: [video],
    force_copy: [platform],
    scheduled_for: now.toISOString(),
    late_slot: slot,
  }
}

const LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook' }

/** the sentence on the parent once a network is re-sent with the copy */
export function safeCopyWords(platforms: readonly string[]): string {
  return platforms.map(p => ` ${LABEL[p] ?? p} couldn't read the original file — sending a converted copy instead.`).join('')
}

/** the sentence when the converted copy was refused too: no further tries */
export function safeCopyFailedWords(platform: string): string {
  return `${LABEL[platform] ?? platform} couldn't read the converted copy either — nothing more will be tried automatically. Re-export the video as an H.264 MP4 and post it again.`
}
