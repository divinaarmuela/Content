import { describe, expect, it } from 'vitest'
import { assessAssets } from '../app/lib/media-fit-core'

describe('Alia’s carousel of 16 Dec 2026, once its files are measured', () => {
  it('says the tall middle picture will not fill Instagram’s frame', () => {
    const found = assessAssets({
      platforms: ['instagram'],
      probes: [
        { url: 'a.mp4', type: 'video', bytes: 28_821_000, width: 2160, height: 3068, seconds: 10 },
        { url: 'b.png', type: 'image', bytes: 7_769_000, width: 2416, height: 3428 },
        { url: 'c.png', type: 'image', bytes: 2_285_000, width: 1080, height: 1350 },
      ],
    })
    const middle = found.filter(f => f.asset === 2 && f.platform === 'instagram')
    expect(middle.length).toBeGreaterThan(0)
    expect(found.some(f => f.asset === 3 && /first/i.test(f.headline))).toBe(true)
  })
})
