import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PostPreviewFrame } from '../app/components/social/PostPreview'

/**
 * A CAROUSEL IN THE PREVIEW FRAME CAN BE MOVED (Paula, a client, 30 Nov 2026, on a seven-picture post: "I cannot
 * see the next images, hold this post"). The frame only moved by 6px dots: no arrows, no swipe. This is the frame
 * the client answers on, in the portal Scheduling tab.
 */
const pic = (n: number) => ({ url: `https://pub-x.r2.dev/${n}.png`, type: 'image' as const })
const frame = (count: number, dots: boolean) => renderToStaticMarkup(
  <PostPreviewFrame preview={{
    platform: 'instagram', network: 'Instagram', handle: '@x', name: 'A post', kind: 'carousel', kindWord: 'Carousel',
    aspect: '4 / 5', media: Array.from({ length: count }, (_, i) => pic(i + 1)), dots, captionAbove: false, caption: null,
  } as never} />,
)

describe('a carousel in the preview frame', () => {
  it('has arrows to the next and the last picture, and says which one is showing', () => {
    const html = frame(7, true)
    expect(html).toContain('aria-label="Next slide"')
    expect(html).toContain('aria-label="Previous slide"')
    expect(html).toContain('1 / 7')
  })
  it('on a network that draws no dots, the other pictures can still be reached', () => {
    expect(frame(3, false)).toContain('aria-label="Next slide"')
  })
  it('a single picture grows no arrows and no count', () => {
    const html = frame(1, false)
    expect(html).not.toContain('Next slide')
    expect(html).not.toContain('1 / 1')
  })
})
