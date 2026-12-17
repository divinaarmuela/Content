import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { FRAME_WAIT_MS, frameSources } from '../app/lib/cover-frames-core'
import { sameOriginVideoUrl } from '../app/lib/same-origin-media-core'

describe('the cover picker reads a video straight from storage first (Karly, 17 Dec 2026)', () => {
  it('tries the file itself, then the same file through our server', () => {
    const file = 'https://pub-x.r2.dev/a-copy-instagram.mp4'
    expect(frameSources(file, sameOriginVideoUrl(file))).toEqual([file, '/api/assets/stream?url=' + encodeURIComponent(file)])
  })
  it('has one address for a file that is not in our bucket', () => {
    const other = 'https://example.com/a.mp4'
    expect(frameSources(other, sameOriginVideoUrl(other))).toEqual([other])
  })
  it('lets go of a read that stalls', () => {
    expect(FRAME_WAIT_MS).toBeGreaterThan(0)
    const src = readFileSync('app/dashboard/social/schedule/CoverPicker.tsx', 'utf8')
    expect(src).toContain('FRAME_WAIT_MS')
    // the strip does not start again when the encode table changes: the effect no longer hangs off `playable`
    expect(src).toContain('}, [mode, videoUrl])')
    expect(src).not.toContain('}, [mode, videoUrl, playable])')
  })
})
