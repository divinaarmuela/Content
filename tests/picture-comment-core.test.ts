import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { commentTarget, pictureLabel, pictureWord } from '../app/lib/picture-comment-core'

/**
 * A COMMENT ON ONE PICTURE OF A CAROUSEL, from the portal's Scheduling tab (the owner, 30 Nov 2026: "client can
 * leave comments on each carousel … like each card … and reflect in post approval").
 */
const files = [{ url: 'a.png', type: 'image' }, { url: 'b.mp4', type: 'video' }, { url: 'c.png', type: 'image' }]

describe('what a comment is about', () => {
  it('a picture of this post: its address and its place in the post', () => {
    expect(commentTarget('c.png', files)).toEqual({ ok: true, file_url: 'c.png', slide_index: 2 })
  })
  it('nothing named: the whole post', () => {
    expect(commentTarget(null, files)).toEqual({ ok: true, file_url: null, slide_index: null })
    expect(commentTarget('', files)).toEqual({ ok: true, file_url: null, slide_index: null })
    expect(commentTarget(undefined, [])).toEqual({ ok: true, file_url: null, slide_index: null })
  })
  it('a picture that is not on this post is refused — never filed under a made-up address', () => {
    expect(commentTarget('https://evil.example/x.png', files)).toEqual({ ok: false })
    expect(commentTarget('a.png', [])).toEqual({ ok: false })
    expect(commentTarget(42, files)).toEqual({ ok: false })
  })
})

describe('how a comment says what it is about', () => {
  it('"Picture 3", or "Video 2" for a clip', () => {
    expect(pictureLabel('c.png', files)).toBe('Picture 3')
    expect(pictureLabel('b.mp4', files)).toBe('Video 2')
    expect(pictureWord(files[1])).toBe('video')
  })
  it('nothing for the whole post; and a picture since replaced says so', () => {
    expect(pictureLabel(null, files)).toBeNull()
    expect(pictureLabel('gone.png', files)).toBe('A picture since replaced')
  })
})

describe('wired in', () => {
  const route = readFileSync('app/api/portal/act/route.ts', 'utf8')
  const ui = readFileSync('app/components/portal/OnePortalScheduling.tsx', 'utf8')
  it('the route files the comment under the picture, only when the post has it', () => {
    expect(route).toMatch(/const target = commentTarget\(body\.file_url, files\)/)
    expect(route).toContain('file_url: target.file_url, slide_index: target.slide_index, visibility: \'client\',')
  })
  it('the sheet knows which picture is showing and sends it with the comment', () => {
    expect(ui).toContain('onSlide={setSlide}')
    expect(ui).toContain('file_url: onPicture && picture ? picture.url : null')
  })
})
