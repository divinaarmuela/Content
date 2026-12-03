import { describe, expect, it } from 'vitest'
import { buildPostBody, firstOnlyNote, mediaPosted, validatePost, type MediaItem } from '../app/lib/publish-core'
import { buildPostPreview } from '../app/lib/post-preview-core'
import { mediaForTarget } from '../app/lib/meta-route-core'
import { fbMediaProblem } from '../app/lib/meta-fb-core'

/**
 * FACEBOOK GETS THE FIRST TEN (the owner, 3 Dec 2026: "still allow them but the first 10 will be posted").
 * A carousel of more than ten pictures is no longer refused because Facebook is on the post.
 */
const pics = (n: number): MediaItem[] => Array.from({ length: n }, (_, i) => ({ url: `https://x.test/${i + 1}.jpg`, type: 'image' as const }))
const video: MediaItem = { url: 'https://x.test/v.mp4', type: 'video' }

describe('what Facebook is sent', () => {
  it('the first ten of a longer set of pictures, in order', () => {
    const out = mediaPosted('facebook', pics(14))
    expect(out).toHaveLength(10)
    expect(out.map(m => m.url)).toEqual(pics(10).map(m => m.url))
  })
  it('ten or fewer are left alone, and so is every other network', () => {
    expect(mediaPosted('facebook', pics(10))).toHaveLength(10)
    expect(mediaPosted('instagram', pics(14))).toHaveLength(14)
    expect(mediaPosted('linkedin', pics(14))).toHaveLength(14)
    expect(mediaPosted('threads', pics(14))).toHaveLength(14)
  })
  it('a set with a video in it is not cut — that is a different refusal and still says so', () => {
    const mixed = [...pics(11), video]
    expect(mediaPosted('facebook', mixed)).toHaveLength(12)
    expect(validatePost({ caption: 'c', media: mixed, platforms: ['facebook'] }).map(i => i.problem).join(' ')).toMatch(/cannot mix photos and video/)
  })
  it('says so in one sentence, and says nothing when nothing is left out', () => {
    expect(firstOnlyNote('facebook', pics(14))).toBe('Facebook takes 10 pictures in one post, so it gets the first 10 of these 14. The other channels get all 14.')
    expect(firstOnlyNote('facebook', pics(10))).toBeNull()
    expect(firstOnlyNote('instagram', pics(14))).toBeNull()
  })
})

describe('the check no longer refuses it', () => {
  it('14 pictures to Instagram, LinkedIn and Facebook pass', () => {
    expect(validatePost({ caption: 'c', media: pics(14), platforms: ['instagram', 'linkedin', 'facebook'] })).toEqual([])
  })
  it('the other networks keep their own limits — 21 is still too many for Instagram', () => {
    const problems = validatePost({ caption: 'c', media: pics(21), platforms: ['instagram', 'facebook'] })
    expect(problems.some(i => i.platform === 'instagram')).toBe(true)
    expect(problems.some(i => i.platform === 'facebook')).toBe(false)
  })
  it('Facebook’s own longer set is cut the same way', () => {
    expect(validatePost({ caption: 'c', media: pics(3), platforms: ['facebook'], mediaByPlatform: { facebook: pics(12) } })).toEqual([])
  })
})

describe('what is sent', () => {
  it('Facebook gets its own ten; the post carries all of them for everyone else', () => {
    const body = buildPostBody({ caption: 'c', media: pics(14), targets: [{ platform: 'instagram', accountId: 'ig' }, { platform: 'facebook', accountId: 'fb' }] })
    expect(body.mediaItems).toHaveLength(14)
    const fb = body.platforms.find(p => p.platform === 'facebook')!
    expect(fb.customMedia?.map(m => m.url)).toEqual(pics(10).map(m => m.url))
    expect(body.platforms.find(p => p.platform === 'instagram')!.customMedia).toBeUndefined()
  })
  it('ten or fewer: Facebook is sent nothing of its own, as before', () => {
    const body = buildPostBody({ caption: 'c', media: pics(10), targets: [{ platform: 'facebook', accountId: 'fb' }] })
    expect(body.platforms[0].customMedia).toBeUndefined()
  })
  it('the direct (Meta) road sends the same ten, and so takes the post', () => {
    const sent = mediaForTarget(pics(14), { platform: 'facebook' })
    expect(sent).toHaveLength(10)
    expect(fbMediaProblem(sent)).toBeNull()
    expect(mediaForTarget(pics(14), { platform: 'instagram' })).toHaveLength(14)
  })
})

describe('the preview shows what goes', () => {
  it('Facebook’s frame has ten and a note; Instagram’s has all fourteen and none', () => {
    const preview = buildPostPreview({
      caption: 'c', media: pics(14),
      channels: [{ id: 'ig', platform: 'instagram', handle: 'a' }, { id: 'fb', platform: 'facebook', name: 'A' }],
    } as never)
    const fb = preview.networks.find(n => n.platform === 'facebook')!
    const ig = preview.networks.find(n => n.platform === 'instagram')!
    expect(fb.slides).toBe(10)
    expect(fb.notes.join(' ')).toMatch(/first 10 of these 14/)
    expect(fb.problems).toEqual([])
    expect(ig.slides).toBe(14)
    expect(ig.notes.join(' ')).not.toMatch(/first 10/)
  })
})
