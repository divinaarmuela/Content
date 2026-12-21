import { describe, expect, it } from 'vitest'
import { needsSafeCopy, unsafeSourceReason } from '@/app/lib/source-safety-core'
import { channelsNeedingCopy } from '@/app/lib/shrink-core'
import { copiesToPrepare } from '@/app/lib/encode-ahead-core'
import { repeatCaptionWarning } from '@/app/lib/caption-repeat-core'
import { pullList } from '@/app/lib/post-stage'

const MOV = 'https://media.mdmmarketing.com.au/alia/Elissa_Ritual_AltM1.mov'
const MP4 = 'https://media.mdmmarketing.com.au/alia/clip.mp4'
const MB = 1024 * 1024

describe('every platform gets a platform-safe MP4 (Alia, 21 Dec 2026)', () => {
  it('the ProRes 422 10-bit .mov with PCM and a timecode track is unsafe on every count', () => {
    const prores = { url: MOV, mime: 'video/quicktime', videoCodec: 'prores', pixFmt: 'yuv422p10le', bitDepth: 10, audioCodec: 'pcm_s16le', extraStreams: 1, bytes: 218 * MB }
    expect(unsafeSourceReason(prores)).toMatch(/prores/)
    // the codec is judged for Meta's networks (CODEC_STRICT_PLATFORMS); TikTok is copied anyway (ALWAYS_COPY)
    for (const p of ['instagram', 'facebook', 'threads'] as const) expect(needsSafeCopy(prores, p)).toBe(true)
    // each fact alone is enough, even on an .mp4
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'prores' })).toMatch(/prores/)
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'hevc', pixFmt: 'yuv420p10le', bitDepth: 10 })).toBeNull() // HEVC 10-bit 4:2:0 posts fine (Anthony, 17 Dec)
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'dnxhd' })).toMatch(/dnxhd/)
    expect(unsafeSourceReason({ url: MP4, pixFmt: 'yuv422p10le' })).toMatch(/yuv422p10le/)
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'h264', bitDepth: 10, pixFmt: 'yuv420p10le' })).toBeNull()
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'h264', audioCodec: 'pcm_s16le' })).toBeNull() // PCM sound posts fine (Luxe)
    expect(unsafeSourceReason({ url: MP4, videoCodec: 'h264', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'aac', extraStreams: 1 })).toBeNull() // timecode track alone is fine (owner, 21 Dec)
    expect(unsafeSourceReason({ url: MP4, bytes: 400 * MB }, { maxMB: 300 })).toMatch(/300 MB/)
    expect(unsafeSourceReason({ url: MP4, videoKbps: 50_000 }, { maxKbps: 25_000 })).toMatch(/bitrate/)
  })

  it('a clean H.264/AAC mp4 is left alone', () => {
    expect(unsafeSourceReason({ url: MP4, mime: 'video/mp4', videoCodec: 'h264', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'aac', extraStreams: 0, bytes: 12 * MB })).toBeNull()
  })

  it('the 218 MB .mov now gets a copy for Instagram and Facebook, not only TikTok', () => {
    const probe = { url: MOV, type: 'video' as const, bytes: 218 * MB, seconds: 30 }
    const needing = channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook', 'tiktok'] })
    expect(needing.sort()).toEqual(['facebook', 'instagram', 'tiktok'])
    expect(copiesToPrepare({ probes: [probe], platforms: ['instagram', 'facebook', 'tiktok'] }).map(c => c.platform).sort())
      .toEqual(['facebook', 'instagram', 'tiktok'])
  })

  it('a small mp4 still goes as it is to Instagram and Facebook', () => {
    const probe = { url: MP4, type: 'video' as const, bytes: 40 * MB, seconds: 30 }
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram', 'facebook'] })).toEqual([])
  })

  it('an ordinary iPhone H.264 .mov goes as before (no copy for IG/FB)', () => {
    const iphone = { url: MOV, mime: 'video/quicktime', videoCodec: 'h264', pixFmt: 'yuv420p', bitDepth: 8, audioCodec: 'aac', extraStreams: 0, bytes: 45 * MB, seconds: 30 }
    expect(needsSafeCopy(iphone, 'instagram')).toBe(false)
    expect(channelsNeedingCopy({ probes: [{ ...iphone, type: 'video' as const }], platforms: ['instagram', 'facebook'] })).toEqual([])
  })

  it('unknown codec: an 88 Mbps .mov is a master and gets a copy; a 12 Mbps .mov does not', () => {
    const master = { url: MOV, type: 'video' as const, bytes: 330 * MB, seconds: 30 } // ~92 Mbps
    expect(channelsNeedingCopy({ probes: [master], platforms: ['instagram', 'facebook'] }).sort()).toEqual(['facebook', 'instagram'])
    const phone = { url: MOV, type: 'video' as const, bytes: 45 * MB, seconds: 30 } // ~12.6 Mbps
    expect(channelsNeedingCopy({ probes: [phone], platforms: ['instagram', 'facebook'] })).toEqual([])
  })

  it('a channel with its own file is not asked for a copy', () => {
    const probe = { url: MOV, type: 'video' as const, bytes: 218 * MB, seconds: 30 }
    expect(channelsNeedingCopy({ probes: [probe], platforms: ['instagram'], own: { instagram: [{ url: MP4, type: 'video' }] } })).toEqual([])
  })
})

describe('a take-off pulls every waiting job of the post', () => {
  it('unions the booking with the post\'s own live jobs, once each', () => {
    expect(pullList(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(pullList([], ['c'])).toEqual(['c'])
  })
})

describe('same caption on the same network within a day: a warning', () => {
  const now = new Date('2026-12-21T10:00:00Z')
  const base = { caption: 'Elissa ritual', platforms: ['instagram'], postId: 'p2', clientId: 'alia', at: '2026-12-21T11:00:00Z', now }
  it('warns when it already went out today', () => {
    const w = repeatCaptionWarning({ ...base, jobs: [{ id: 'j1', post_id: 'p1', client_id: 'alia', status: 'published', caption: 'Elissa  ritual ', targets: [{ platform: 'instagram' }], published_at: '2026-12-21T05:00:00Z' }] })
    expect(w).toBe('This caption already went out on Instagram today at 4:00pm — check this isn\'t a double post.')
  })
  it('says nothing for another network, another client, the same post, a cancelled job or a week ago', () => {
    const j = { id: 'j1', post_id: 'p1', client_id: 'alia', status: 'published', caption: 'Elissa ritual', targets: [{ platform: 'instagram' }], published_at: '2026-12-21T05:00:00Z' }
    expect(repeatCaptionWarning({ ...base, jobs: [{ ...j, targets: [{ platform: 'tiktok' }] }] })).toBeNull()
    expect(repeatCaptionWarning({ ...base, jobs: [{ ...j, client_id: 'other' }] })).toBeNull()
    expect(repeatCaptionWarning({ ...base, jobs: [{ ...j, post_id: 'p2' }] })).toBeNull()
    expect(repeatCaptionWarning({ ...base, jobs: [{ ...j, status: 'cancelled' }] })).toBeNull()
    expect(repeatCaptionWarning({ ...base, jobs: [{ ...j, published_at: '2026-12-14T05:00:00Z' }] })).toBeNull()
  })
})
