import { describe, expect, it } from 'vitest'
import { factsFromProbe, parseMoov } from '@/app/lib/mp4-probe-core'
import { needsSafeCopy } from '@/app/lib/source-safety-core'
import { channelsNeedingCopy } from '@/app/lib/shrink-core'
import {
  isMediaUnreadableError, safeCopyChildJobFor, safeCopyRetryPlan, safeCopyWords,
} from '@/app/lib/safe-copy-retry-core'

/* ── a tiny ISO-BMFF writer, enough to build the movie headers we have met ── */
function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(8 + body)
  new DataView(out.buffer).setUint32(0, 8 + body)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  let o = 8
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const bytes = (...n: number[]) => new Uint8Array(n)
const zeros = (n: number) => new Uint8Array(n)
const ascii = (s: string) => new Uint8Array([...s].map(c => c.charCodeAt(0)))

function hdlr(handler: string) { return box('hdlr', zeros(8), ascii(handler), zeros(12)) }
function stsd(entry: Uint8Array) { return box('stsd', zeros(4), bytes(0, 0, 0, 1), entry) }
function track(handler: string, entry: Uint8Array | null) {
  const stbl = entry ? box('stbl', stsd(entry)) : box('stbl')
  return box('trak', box('mdia', hdlr(handler), box('minf', stbl)))
}
const visual = (type: string, ...kids: Uint8Array[]) => box(type, zeros(78), ...kids)
const audio = (type: string) => box(type, zeros(28))
/** avcC: High (100) with the chroma / bit-depth extension */
const avcC = (profile: number, chroma: number, depth: number) =>
  box('avcC', bytes(1, profile, 0, 40, 0xff, 0xe0, 0x00, chroma & 3, (depth - 8) & 7, 0))
/** hvcC: 23 bytes; profile in byte 1, chroma in 16, bit depth in 17 */
const hvcC = (profile: number, chroma: number, depth: number) => {
  const b = zeros(23); b[0] = 1; b[1] = profile; b[16] = 0xfc | chroma; b[17] = 0xf8 | (depth - 8); return box('hvcC', b)
}
const moov = (...traks: Uint8Array[]) => box('moov', box('mvhd', zeros(100)), ...traks)

const MOV = 'https://media.mdmmarketing.com.au/x/Anthony_end_2026.mov'
const MB = 1024 * 1024

describe('the probe reads what the file really is (21 Dec 2026)', () => {
  it("Anthony's HEVC Main10 .mov → copy for Instagram and Facebook; TikTok's rule is unchanged", () => {
    const p = parseMoov(moov(track('vide', visual('hvc1', hvcC(2, 1, 10))), track('soun', audio('mp4a'))), 'qt  ')!
    expect(p).toMatchObject({ container: 'mov', videoCodec: 'hevc', videoProfile: 'Main 10', pixFmt: 'yuv420p10le', bitDepth: 10, audioCodec: 'aac', extraStreams: 0 })
    // 235 MB over 81.7 s ≈ 23 Mbps: under the 40 Mbps "master" line, so without the probe it went raw
    const probe = { url: MOV, type: 'video' as const, bytes: 235 * MB, seconds: 81.7, ...factsFromProbe(p) }
    expect(needsSafeCopy(probe, 'instagram')).toBe(true)
    expect(needsSafeCopy(probe, 'facebook')).toBe(true)
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook', 'youtube'] }).sort()).toEqual(['facebook', 'instagram'])
    // the codec is judged for Meta's networks only: YouTube keeps the master exactly as before the probe
    expect(needsSafeCopy(probe, 'youtube')).toBe(false)
    // TikTok is copied as always (ALWAYS_COPY), not because of the probe
    const unprobed = { url: MOV, type: 'video' as const, bytes: 235 * MB, seconds: 81.7 }
    expect(channelsNeedingCopy({ probes: [unprobed], platforms: ['tiktok'] })).toEqual(['tiktok'])
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['tiktok'] })).toEqual(['tiktok'])
  })

  it('an H.264 .mov with PCM sound → a copy for Instagram/Facebook', () => {
    const p = parseMoov(moov(track('vide', visual('avc1', avcC(100, 1, 8))), track('soun', audio('lpcm'))), 'qt  ')!
    expect(p).toMatchObject({ videoCodec: 'h264', videoProfile: 'High', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'pcm_s16le' })
    const probe = { url: MOV, type: 'video' as const, bytes: 60 * MB, seconds: 30, ...factsFromProbe(p) }
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook'] }).sort()).toEqual(['facebook', 'instagram'])
    for (const t of ['sowt', 'twos', 'in24']) {
      expect(parseMoov(moov(track('vide', visual('avc1', avcC(100, 1, 8))), track('soun', audio(t))))!.audioCodec).toMatch(/^pcm_/)
    }
  })

  it("an ordinary iPhone H.264/AAC .mov (with Apple's camera-metadata track) → no copy", () => {
    const p = parseMoov(moov(
      track('vide', visual('avc1', avcC(100, 1, 8))), track('soun', audio('mp4a')), track('meta', box('mebx', zeros(8))),
    ), 'qt  ')!
    expect(p).toMatchObject({ videoCodec: 'h264', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'aac', extraStreams: 0 })
    const probe = { url: MOV, type: 'video' as const, mime: 'video/quicktime', bytes: 45 * MB, seconds: 30, ...factsFromProbe(p) }
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook'] })).toEqual([])
  })

  it('a ProRes master with PCM and a timecode track → copy', () => {
    const p = parseMoov(moov(track('vide', visual('apcn')), track('soun', audio('twos')), track('tmcd', box('tmcd', zeros(20)))), 'qt  ')!
    expect(p).toMatchObject({ videoCodec: 'prores', pixFmt: 'yuv422p10le', bitDepth: 10, extraStreams: 1 })
    const probe = { url: MOV, type: 'video' as const, bytes: 60 * MB, seconds: 30, ...factsFromProbe(p) }
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook', 'threads'] }).sort()).toEqual(['facebook', 'instagram', 'threads'])
  })

  it('bytes that are not a movie header give no answer (the old rule then applies)', () => {
    expect(parseMoov(box('free', zeros(10)))).toBeNull()
    expect(factsFromProbe(null)).toEqual({})
  })
})

const ALIA = "Instagram couldn't process this post's media (Meta asked for a new upload). Nothing was sent to publish, so the post is not live. Retry the post to upload it again."

describe('the safety net: Meta could not read the file → our copy, once', () => {
  it('matches both observed messages, and not unrelated errors', () => {
    expect(isMediaUnreadableError('instagram', ALIA, 'platform_error')).toBe(true)
    expect(isMediaUnreadableError('instagram', ALIA)).toBe(true) // 14 Dec LUXE: the same words
    expect(isMediaUnreadableError('facebook', "Facebook couldn't process this post's media (Meta asked for a new upload).")).toBe(true)
    expect(isMediaUnreadableError('instagram', 'HTTP 500 server error')).toBe(false)
    expect(isMediaUnreadableError('instagram', 'Publishing timed out during platform API call')).toBe(false)
    expect(isMediaUnreadableError('instagram', 'Instagram is still processing the media. Please retry in a moment.')).toBe(false)
    expect(isMediaUnreadableError('instagram', 'Cannot process video from this URL')).toBe(false)
    expect(isMediaUnreadableError('instagram', 'Access token has expired')).toBe(false)
    expect(isMediaUnreadableError('instagram', ALIA, 'auth_error')).toBe(false)
    // only Instagram and Facebook
    expect(isMediaUnreadableError('tiktok', ALIA)).toBe(false)
  })

  const now = new Date('2026-12-21T09:05:00Z')
  const SRC = { url: 'https://media.mdmmarketing.com.au/alia/master.mov', type: 'video' }
  const job = {
    id: 'job-1', caption: 'hi', client_id: 'c1', status: 'failed',
    media: [{ url: 'https://zernio.com/m/abc.mov', type: 'video' }],
    source_media: [SRC],
    targets: [{ platform: 'instagram', accountId: 'a' }, { platform: 'facebook', accountId: 'b' }, { platform: 'tiktok', accountId: 'c', options: { media: [{ url: 'https://zernio.com/m/tt.mp4', type: 'video' }] } }],
    scheduled_for: '2026-12-21T09:00:00Z', created_at: '2026-12-20T00:00:00Z',
  }

  it('retries ONLY the refusing network; a network already published is untouched', () => {
    const outcomes = [
      { platform: 'instagram', status: 'failed', reason: ALIA },
      { platform: 'facebook', status: 'published', reason: null },
      { platform: 'tiktok', status: 'published', reason: null },
    ]
    expect(safeCopyRetryPlan(job, outcomes, now)).toEqual(['instagram'])
    const child = safeCopyChildJobFor(job, 'instagram', { id: 'k', requestId: 'r' }, now)!
    expect(child.targets).toEqual([{ platform: 'instagram', accountId: 'a' }])
    expect(child.media).toEqual([SRC]) // the ORIGINAL, so our copy is made from it
    expect(child.force_copy).toEqual(['instagram'])
    expect(child.resend_of).toBe('job-1')
    expect(safeCopyWords(['instagram'])).toMatch(/Instagram couldn't read the original file — sending a converted copy instead/)
  })

  it('at most once: a network already re-sent this way, or a re-send itself, is never planned again', () => {
    const outcomes = [{ platform: 'instagram', status: 'failed', reason: ALIA }]
    expect(safeCopyRetryPlan({ ...job, safe_copy_platforms: ['instagram'] }, outcomes, now)).toEqual([])
    expect(safeCopyRetryPlan({ ...job, force_copy: ['instagram'] }, outcomes, now)).toEqual([])
  })

  it('a network that was sent its own file (a copy) and refused it is not retried; nor other errors; nor stale ones', () => {
    const withCopy = { ...job, targets: [{ platform: 'instagram', options: { media: [{ url: 'https://zernio.com/m/copy.mp4', type: 'video' }] } }] }
    expect(safeCopyRetryPlan(withCopy, [{ platform: 'instagram', status: 'failed', reason: ALIA }], now)).toEqual([])
    expect(safeCopyRetryPlan(job, [{ platform: 'instagram', status: 'failed', reason: 'HTTP 500 server error' }], now)).toEqual([])
    expect(safeCopyRetryPlan(job, [{ platform: 'instagram', status: 'failed', reason: ALIA }], new Date('2026-12-21T13:00:00Z'))).toEqual([])
    // no original kept (an old job relayed before source_media existed): nothing to copy from
    expect(safeCopyRetryPlan({ ...job, source_media: null }, [{ platform: 'instagram', status: 'failed', reason: ALIA }], now)).toEqual([])
    // a picture post is never this
    expect(safeCopyRetryPlan({ ...job, source_media: [{ url: 'x.jpg', type: 'image' }] }, [{ platform: 'instagram', status: 'failed', reason: ALIA }], now)).toEqual([])
  })

  it('the forced network gets a copy even when the probe says the file is fine', () => {
    const fine = { url: 'https://media.mdmmarketing.com.au/a.mp4', type: 'video' as const, bytes: 20 * MB, seconds: 30, videoCodec: 'h264', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'aac', extraStreams: 0 }
    expect(channelsNeedingCopy({ probes: [fine], platforms: ['instagram', 'facebook'] })).toEqual([])
    expect(channelsNeedingCopy({ probes: [fine], platforms: ['instagram', 'facebook'], force: ['instagram'] })).toEqual(['instagram'])
  })
})
