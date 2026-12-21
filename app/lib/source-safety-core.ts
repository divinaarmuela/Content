import type { Platform } from './publish-core'

/**
 * IS THIS VIDEO SAFE TO HAND A PLATFORM AS IT IS? (21 Dec 2026)
 *
 * Alia Fragrance's 21 Dec reel: the master was a 218 MB ProRes 422 10-bit .mov with PCM sound and a timecode
 * track. It was under every size line, so `channelsNeedingCopy` (which only weighed bytes) made a copy for
 * TikTok (always copied) and sent Instagram and Facebook the master. Instagram refused it twice ("Meta asked
 * for a new upload"). The same clip as H.264 High / yuv420p / AAC in an .mp4 (about 12 MB) posted fine.
 *
 * So the rule: a network only ever gets an H.264 + AAC .mp4. Anything else — or anything we could not tell —
 * gets OUR encoder's copy (which is always exactly that: services/encoder/src/ladder.ts). Pure, no I/O.
 *
 * Every field is optional: the browser and the publish path only know the file's name, type and size. What
 * IS known is judged; a .mov / quicktime container alone is enough to need a copy.
 */
export type SourceFacts = {
  url: string
  mime?: string | null
  /** e.g. 'mp4', 'mov,mp4,m4a,3gp,3g2,mj2' (ffprobe format_name), 'quicktime' */
  container?: string | null
  /** ffprobe codec_name: 'h264', 'prores', 'hevc', 'dnxhd' … */
  videoCodec?: string | null
  /** ffprobe pix_fmt: 'yuv420p', 'yuv422p10le' … */
  pixFmt?: string | null
  bitDepth?: number | null
  /** ffprobe codec_name of the sound: 'aac', 'pcm_s16le' … */
  audioCodec?: string | null
  /** streams that are neither the one video nor the one audio track (timecode / data tracks) */
  extraStreams?: number | null
  bytes?: number | null
  videoKbps?: number | null
  /** duration — with bytes gives the bitrate when no probe ran */
  seconds?: number | null
}

/** What a probe of the file itself adds (mp4-probe-core / source-probe). */
export type ProbedFacts = Partial<Pick<SourceFacts, 'container' | 'videoCodec' | 'pixFmt' | 'bitDepth' | 'audioCodec' | 'extraStreams'>>

/** Networks a video is posted to as a file — every one of them gets the same safe shape. */
export const VIDEO_PLATFORMS: readonly Platform[] = [
  'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'twitter', 'threads', 'pinterest', 'bluesky',
] as Platform[]

const MB = 1024 * 1024

/**
 * A .mov above this overall bitrate is treated as a master (ProRes / DNx) when its codec is unknown.
 * ProRes 422 at 1080p is always well above it (Alia's 21 Dec master: ~88 Mbps); ordinary iPhone / export
 * H.264 .movs run ~8–25 Mbps, so they go out as before.
 */
export const MASTER_MOV_KBPS = 40_000

function extensionOf(url: string): string {
  try {
    const path = new URL(url).pathname
    const dot = path.lastIndexOf('.')
    return dot >= 0 ? decodeURIComponent(path.slice(dot + 1)).toLowerCase() : ''
  } catch {
    const clean = url.split(/[?#]/)[0]
    const dot = clean.lastIndexOf('.')
    return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : ''
  }
}

/**
 * Why this source must not go to `platform` as it is — or null when it may.
 *
 * `limits` is the platform's own size / bitrate ceiling, when the caller has one.
 */
export function unsafeSourceReason(
  src: SourceFacts,
  limits: { maxMB?: number | null; maxKbps?: number | null } = {},
): string | null {
  // REFINED 21 Dec 2026 (owner): a .mov is NOT unsafe by itself — Instagram published 84 of our 306 .mov jobs
  // fine (ordinary H.264 iPhone/export files). Only the real masters fail, so judge the codec when we know it.
  // ONLY PRORES-TYPE MASTERS (owner, 21 Dec 2026: "only prores then"). Our own history: HEVC (Basfoods, 8 posts),
  // HEVC 10-bit 4:2:0 (Anthony_end_2026, posted 17 Dec) and PCM sound (Luxe, ~17 posts) all published to Instagram
  // fine; the one real "couldn't process the media" failure was a ProRes 422 master (Alia, 21 Dec). So: ProRes / DNx
  // editing codecs, or a 4:2:2 / 4:4:4 picture (what those masters carry), get a copy. Everything else goes as is.
  const vc = String(src.videoCodec ?? '').toLowerCase()
  if (vc && /^(prores|dnxhd|dnxhr|dnxuhd)/.test(vc)) return `the video is ${vc} (an editing master), not a delivery codec`
  const pf = String(src.pixFmt ?? '').toLowerCase()
  if (pf && /(422|444)/.test(pf)) return `the picture is ${pf} (an editing master's 4:2:2/4:4:4), not 4:2:0`
  // Extra (timecode/data) tracks alone are NOT a reason (21 Dec 2026, owner: keep normal files as they are) — ordinary
  // H.264/AAC .movs with a timecode track have published to Instagram fine; the failures were ProRes/HEVC/PCM.

  // Codec unknown (old upload, probe not run): only a .mov whose bitrate says "master" gets a copy.
  if (!vc) {
    const ext = extensionOf(src.url)
    const mime = String(src.mime ?? '').toLowerCase()
    const container = String(src.container ?? '').toLowerCase()
    const isMov = ext === 'mov' || mime === 'video/quicktime' || container.includes('quicktime') || container === 'mov'
    const kbps = src.videoKbps ?? (src.bytes != null && src.seconds ? (src.bytes * 8) / 1000 / src.seconds : null)
    if (isMov && kbps != null && kbps > MASTER_MOV_KBPS) return `the .mov runs at ${Math.round(kbps / 1000)} Mbps — a master file (ProRes-like), not a phone/export video`
  }
  if (limits.maxMB && src.bytes != null && src.bytes > limits.maxMB * MB) return `the file is over ${limits.maxMB} MB`
  if (limits.maxKbps && src.videoKbps != null && src.videoKbps > limits.maxKbps) return `the bitrate is over ${limits.maxKbps} kbps`
  return null
}

/** Does `platform` need our encoder's copy of this source? Only video networks are ever asked. */
export function needsSafeCopy(
  src: SourceFacts,
  platform: Platform,
  limits: { maxMB?: number | null; maxKbps?: number | null } = {},
): boolean {
  if (!VIDEO_PLATFORMS.includes(platform)) return false
  return unsafeSourceReason(factsJudgedFor(src, platform), limits) !== null
}

/**
 * The networks the CODEC is judged for (21 Dec 2026). Meta's three are the ones that refused a readable-by-anyone-
 * else file ("Meta asked for a new upload": Alia's ProRes, LUXE's .mov) — so for them a probed HEVC, 10-bit, PCM
 * or timecode-carrying source always gets our copy. Every other network keeps exactly the rule it had before the
 * probe existed: TikTok and LinkedIn are always copied anyway (shrink-core ALWAYS_COPY), and YouTube takes an HEVC
 * 4K master better than it takes our 1080p copy of it.
 */
export const CODEC_STRICT_PLATFORMS: readonly Platform[] = ['instagram', 'facebook', 'threads'] as Platform[]

/** What `platform` is judged on: everything for Meta's networks; the file's name, type and size for the rest. */
export function factsJudgedFor(src: SourceFacts, platform: Platform): SourceFacts {
  if (CODEC_STRICT_PLATFORMS.includes(platform)) return src
  const { videoCodec: _v, pixFmt: _p, bitDepth: _b, audioCodec: _a, extraStreams: _e, ...rest } = src
  void _v; void _p; void _b; void _a; void _e
  return rest
}
