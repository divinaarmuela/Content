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

describe('a video tile is a picture, or a player only once it is on screen (Karly, 17 Dec 2026)', () => {
  const tiles = readFileSync('app/dashboard/social/schedule/tiles.tsx', 'utf8')
  it('shows the encoder’s poster when there is one, with no player', () => {
    expect(tiles).toContain('const still = noPoster === slide.url ? null : poster(slide.url)')
    expect(tiles).toContain('data-thumb-poster')
  })
  it('opens the file only for a tile that has been seen', () => {
    expect(tiles).toContain('new IntersectionObserver(')
    expect(tiles).toContain('{!still && seen && broken !== slide.url && (')
  })
})

describe('the file check measures a file with no size on any post, not only a draft (Alia, 17 Dec 2026)', () => {
  const win = readFileSync('app/dashboard/social/schedule/PostWindow.tsx', 'utf8')
  it('measures for the check whatever the stage, and writes the size only on a draft', () => {
    expect(win).toContain('const todo = shown.slides.filter(sl => !isMeasured(sl) && !sizes[sl.url])')
    expect(win).toContain("if (editable) dispatch({ type: 'measured'")
    expect(win).toContain('}), [shown.slides, sizes])')
  })
})
