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
}

/** Networks a video is posted to as a file — every one of them gets the same safe shape. */
export const VIDEO_PLATFORMS: readonly Platform[] = [
  'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'twitter', 'threads', 'pinterest', 'bluesky',
] as Platform[]

const MB = 1024 * 1024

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
  const ext = extensionOf(src.url)
  const mime = String(src.mime ?? '').toLowerCase()
  const container = String(src.container ?? '').toLowerCase()

  if (mime && mime.startsWith('video/') && mime !== 'video/mp4') return `the file is ${mime}, not an MP4`
  if (container) {
    // ffprobe names mp4 and mov the same family ('mov,mp4,m4a,…'); only trust it when the name is plainly mp4
    if (container.includes('quicktime') || container === 'mov') return 'the file is a QuickTime .mov, not an MP4'
  }
  if (ext && ext !== 'mp4' && ext !== 'm4v') return `the file is a .${ext}, not an .mp4`
  if (!ext && !mime && !container) return 'the file type is unknown'

  const vc = String(src.videoCodec ?? '').toLowerCase()
  if (vc && vc !== 'h264') return `the video is ${vc}, not H.264`
  const pf = String(src.pixFmt ?? '').toLowerCase()
  if (pf && pf !== 'yuv420p' && pf !== 'yuvj420p') return `the picture format is ${pf}, not yuv420p`
  if (src.bitDepth != null && src.bitDepth > 8) return `the video is ${src.bitDepth}-bit, not 8-bit`
  const ac = String(src.audioCodec ?? '').toLowerCase()
  if (ac && ac !== 'aac') return `the sound is ${ac}, not AAC`
  if (src.extraStreams != null && src.extraStreams > 0) return 'the file carries extra tracks (timecode or data)'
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
  return unsafeSourceReason(src, limits) !== null
}
