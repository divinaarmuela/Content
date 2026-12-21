/**
 * Which channels need a smaller copy of the shared video, and what that copy
 * will be.
 *
 * A 2 GB master is right for YouTube (256 GB), TikTok (4 GB), LinkedIn (5 GB)
 * and Facebook (4 GB) — it goes to those at full quality. Instagram takes
 * 300 MB, and the provider's promise to compress past that did not hold: a
 * 2 GB file was handed to Instagram raw, and Instagram gave up fetching it.
 *
 * So the copy is ours. Every uploaded video already goes through Cloudflare
 * Stream for the portal preview; Stream hands back a 1080p MP4 of the same
 * clip, and that becomes the channel's OWN file — the per-channel media
 * feature, filled in automatically. Pure: this decides; stream.ts fetches.
 */

import type { MediaItem, Platform, PostKind } from './publish-core'
import { encodeTargetFor, sizeLimitFor, type AssetProbe } from './media-fit-core'
import { needsSafeCopy, type ProbedFacts } from './source-safety-core'

const MB = 1024 * 1024

/**
 * The size past which the provider, in practice, does not deliver.
 *
 * LinkedIn says 5 GB, and that is true of the platform. It is not true of the
 * trip through the provider: every 2 GB master sent to LinkedIn today ended in
 * "Publishing timed out during platform API call". So LinkedIn gets the copy
 * past this ceiling, whatever its documented cap.
 *
 * TikTok is NOT on this list, and was for an hour, wrongly. Its 2 GB uploads
 * looked like failures — the provider reports them as `failed` with
 * "TikTok is still processing this upload… do not repost it" — but the
 * 3:26 pm master went live on TikTok 63 minutes after it was scheduled. Slow
 * is not broken, and sending TikTok a 0.85 Mbps copy to avoid a wait was
 * the wrong trade. TikTok and YouTube keep the full file.
 *
 * 350, not 500, since 30 Sep 2026. 350 MB is what our relay carries onto the
 * provider (`RELAY_MAX_MB`); past it the provider fetches the master off our
 * storage itself, a path LinkedIn had never been sent down. The biggest file
 * LinkedIn has ever taken through the provider is 365 MB (Jordan, 24 Sep);
 * Justin's 507 MB .mov booked for 1 Oct would have been the first, and it got
 * no copy because 507 000 000 bytes is under 500 × 1024 × 1024. LinkedIn
 * re-encodes everything it is given, so its copy costs nothing it would keep.
 */
export const PRACTICAL_RELAY_MB = 350

/** Channels that have taken a 2 GB master, end to end, today. */
const TAKES_THE_MASTER: readonly Platform[] = ['youtube', 'tiktok']

/**
 * Channels that get their own copy WHATEVER the master weighs.
 *
 * TikTok took the Event Spaces master on 9 Sep 2026 — a 213 MB .mov at
 * 15.7 Mbps — and what went live was blurred: TikTok re-encodes everything
 * it is given, and the further the file sits from its own spec (H.264,
 * ~12 Mbps, 1080 short side) the harder that pass is. Instagram's copy of
 * the same master, made by our encoder at Instagram's spec, was fine. So
 * TikTok is sent the copy made at its spec, the same as Instagram (the
 * owner, 9 Sep 2026: "give it the same way too"). The 2 GB "still
 * processing" lesson above still stands for YouTube.
 */
// LINKEDIN TOO (2 Oct 2026): Jordan Wilson's 3:30 pm post sent LinkedIn the 333 MB .mov master — just under the
// 350 MB relay line, so no copy was made — and Zernio's transfer to LinkedIn timed out twice, the retry with it
// (24 Sep 2026 it timed out on an 81 MB copy the same way). LinkedIn re-encodes everything anyway; it always gets
// its own small copy, and publishing waits for it (publish.ts awaitCleanCopies) rather than sending the master.
const ALWAYS_COPY: readonly Platform[] = ['tiktok', 'linkedin']

/** Channels the SHARED video is too big for — by the platform's rule or by
 *  what the provider can actually move — that have no file of their own yet.
 *  Only a lone video qualifies: a carousel's slides are not one file to shrink. */
export function channelsNeedingCopy(input: {
  /** the probe may carry what the file really is (codecs: source-probe.ts) — the safety rule reads it */
  probes: (AssetProbe & ProbedFacts)[]
  platforms: Platform[]
  kinds?: Partial<Record<Platform, PostKind>>
  own?: Partial<Record<Platform, MediaItem[]>>
  /** networks that refused the original as unreadable (safe-copy-retry-core): they get the copy, whatever it is */
  force?: readonly Platform[]
}): Platform[] {
  if (input.probes.length !== 1 || input.probes[0].type !== 'video') return []
  const video = input.probes[0]
  return input.platforms.filter(p => {
    if (input.own?.[p]?.length) return false
    if (input.force?.includes(p) && encodeTargetFor(p, input.kinds?.[p], video.seconds) !== null) return true
    // NOT AN H.264/AAC MP4 → OUR COPY, WHATEVER IT WEIGHS (21 Dec 2026, Alia: a 218 MB ProRes .mov went to
    // Instagram raw and was refused twice). Only where a copy can be made for the channel at all.
    if (needsSafeCopy(video, p) && encodeTargetFor(p, input.kinds?.[p], video.seconds) !== null) return true
    if (video.bytes === undefined) return false
    if (ALWAYS_COPY.includes(p)) return true
    const limit = sizeLimitFor(p, 'video', input.kinds?.[p])
    const platformMax = limit?.maxMB ?? Infinity
    const practicalMax = TAKES_THE_MASTER.includes(p) ? Infinity : PRACTICAL_RELAY_MB
    return video.bytes! > Math.min(platformMax, practicalMax) * MB
  })
}

/** What the 1080p copy measures, from the original's shape. "1080p" caps the
 *  SHORTER side: a 4K landscape master becomes 1920 x 1080, a 4K vertical one
 *  1080 x 1920, and a 1080 x 1920 Reel is left exactly as it is. */
export function copyDimensions(
  original: { width?: number; height?: number },
): { width?: number; height?: number } {
  const { width, height } = original
  if (!width || !height) return {}
  const cap = 1080
  const shortest = Math.min(width, height)
  if (shortest <= cap) return { width, height }
  const scale = cap / shortest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export type CopyState =
  | { status: 'encoding'; percent: number | null; note?: string }
  | { status: 'ready'; url: string; bytes: number | null; width?: number; height?: number; seconds?: number }
  | { status: 'failed'; reason: string }

/** The probe the check runs on, once the copy exists. */
export function probeForCopy(
  original: AssetProbe, copy: Extract<CopyState, { status: 'ready' }>,
): AssetProbe {
  const dims = copyDimensions({ width: copy.width ?? original.width, height: copy.height ?? original.height })
  return {
    url: copy.url,
    type: 'video',
    mime: 'video/mp4',
    ...(copy.bytes !== null ? { bytes: copy.bytes } : {}),
    ...dims,
    ...(copy.seconds ?? original.seconds ? { seconds: copy.seconds ?? original.seconds } : {}),
  }
}

/**
 * Of the channels waiting for a copy, the one with the least room.
 *
 * ONE copy is made and every waiting channel gets it, so it has to be made
 * for the tightest of them — a file that fits Instagram fits X, but not the
 * other way round. Taking the first of the list instead was taking whichever
 * channel happened to be ticked first, which is not a rule at all.
 *
 * Ties break on the list's own order, so the answer is stable.
 */
export function tightestChannel(
  platforms: Platform[], kinds?: Partial<Record<Platform, PostKind>>,
): Platform | null {
  let best: Platform | null = null
  let bestMB = Infinity
  for (const p of platforms) {
    const mb = sizeLimitFor(p, 'video', kinds?.[p])?.maxMB ?? Infinity
    if (mb < bestMB) { best = p; bestMB = mb }
  }
  return best ?? platforms[0] ?? null
}

/**
 * What a person is told while the encoder is working.
 *
 * Plain, and honest about the wait: a 2 GB master takes minutes, and "…"
 * with no number behind it reads as "stuck" to somebody who has been looking
 * at it for ninety seconds.
 */
export function cleanCopyWords(platformLabel: string): string {
  return `Making a clean copy for ${platformLabel} — usually a few minutes`
}

/**
 * What a person is told when the copy is asked for AS THEY ATTACH THE MEDIA.
 *
 * The same event, a different moment, and so a different promise. At publish
 * time somebody is waiting and the honest thing to say is how long it takes
 * (`cleanCopyWords`). In the composer nobody is waiting: the post is for next
 * Tuesday and the copy will have been sitting ready for days. Saying "usually
 * a few minutes" there reads as "your post is stuck", which is the opposite
 * of what has just happened.
 *
 * No number, because there is no number worth honouring: the wait that
 * matters to this person is zero.
 */
export function copyAheadWords(platformLabels: readonly string[]): string | null {
  if (platformLabels.length === 0) return null
  const names = platformLabels.length === 1
    ? platformLabels[0]
    : `${platformLabels.slice(0, -1).join(', ')} and ${platformLabels[platformLabels.length - 1]}`
  return `Preparing a copy for ${names} — this is ready long before your posting time`
}

/** The one line on the channel's row while this is happening. */
export function copyWords(platformLabel: string, state: CopyState | undefined): string {
  if (!state) return `Making a smaller copy for ${platformLabel}…`
  if (state.status === 'encoding') {
    // the encoder says how long it usually takes; Cloudflare says how far
    // through it is. Whichever we were given is what the row shows.
    if (state.note) return state.note
    return state.percent !== null
      ? `Making a smaller copy for ${platformLabel} — ${Math.round(state.percent)}%`
      : `Making a smaller copy for ${platformLabel}…`
  }
  if (state.status === 'failed') return `Could not make a smaller copy for ${platformLabel}: ${state.reason}`
  const size = state.bytes !== null ? `${Math.round(state.bytes / MB)} MB` : '1080p'
  return `${platformLabel} gets a smaller copy (${size}) — the full file goes to the rest`
}

/** The copy, measured: "1080 x 1920 · 14s · 11 MB". What answers "11 MB?". */
export function copyMeasureWords(probe: { width?: number; height?: number; seconds?: number; bytes?: number }): string {
  const parts: string[] = []
  if (probe.width && probe.height) parts.push(`${probe.width} x ${probe.height}`)
  if (probe.seconds !== undefined) parts.push(`${Math.round(probe.seconds)}s`)
  if (probe.bytes !== undefined) parts.push(`${Math.round(probe.bytes / MB)} MB`)
  return parts.join(' · ')
}

/** How long Cloudflare may still be measuring an upload before a copy stops waiting on it. */
export const MEASURING_WAIT_MS = 60 * 60 * 1000

/**
 * HOW LONG THE VIDEO RUNS, for budgeting its copy (19 Oct 2026, Anthony Chimirri's LinkedIn post).
 *
 * The length came only from Cloudflare's preview row. A video uploaded afresh and booked three minutes later
 * was still `processing` there, so the copy was budgeted for LinkedIn's whole thirty minutes, came in under the
 * encoder's floor, and the post failed in two seconds with "LinkedIn has no size limit a copy could be made to
 * fit" — for a 57-second clip whose length the post's own slide had held since the upload.
 *
 * So: Cloudflare's number, else the slide's (measured in the browser at upload), else — while Cloudflare is
 * still working on it, and not for ever — wait for it rather than budget blind.
 */
export function copyDuration(input: {
  preview: { duration_sec?: number | null; state?: string | null; created_at?: string | null } | null
  slideSeconds: number | null
  now: number
}): { seconds?: number; measuring: boolean } {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
  if (ok(input.preview?.duration_sec)) return { seconds: input.preview!.duration_sec!, measuring: false }
  if (ok(input.slideSeconds)) return { seconds: input.slideSeconds, measuring: false }
  const p = input.preview
  const started = p?.created_at ? Date.parse(p.created_at) : NaN
  const measuring = !!p && p.state !== 'ready' && p.state !== 'error'
    && Number.isFinite(started) && input.now - started < MEASURING_WAIT_MS
  return { measuring }
}
