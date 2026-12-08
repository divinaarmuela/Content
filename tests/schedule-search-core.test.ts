import { describe, expect, it } from 'vitest'
import { captionSnippet, longEnough, mergeHits, searchOurPosts, searchOutside } from '../app/lib/schedule-search-core'

/** THE SCHEDULE'S CAPTION SEARCH (the owner, 8 Dec 2026): any caption, no filters, and whose post it is. */
const ctx = {
  clientName: (id: string) => ({ c1: 'MGMT', c2: 'Alia Fragrance' }[id] ?? null),
  titleOf: (id: string) => ({ i1: '358', i2: 'Script 3' }[id] ?? null),
  platformOf: (id: string) => ({ a1: 'instagram', a2: 'facebook' }[id] ?? null),
}
const post = (over: Record<string, unknown>) => ({
  id: 'p1', client_id: 'c1', item_id: 'i1', stage: 'posted', caption: 'ATO calls can be scary.\n\nFalling behind on tax can happen to any business.',
  per_channel: {}, scheduled_for: '2026-10-31T03:30:00Z', channels: ['a1', 'a2'], slides: [{ type: 'image', url: 'https://x/1.png' }], ...over,
})

describe('finding a post by its caption', () => {
  it('needs two letters, and every typed word must be there', () => {
    expect(longEnough(' a ')).toBe(false)
    expect(longEnough('ta')).toBe(true)
    expect(searchOurPosts([post({})], 'f', ctx)).toEqual([])
    expect(searchOurPosts([post({})], 'falling behind tax', ctx)).toHaveLength(1)
    expect(searchOurPosts([post({})], 'falling behind payroll', ctx)).toEqual([])
  })
  it('a post of ours that went out says Posted by MD Media; one still on its way says its stage', () => {
    const [out] = searchOurPosts([post({})], 'tax', ctx)
    expect(out).toMatchObject({ kind: 'ours', client: 'MGMT', title: '358', tag: 'Posted by MD Media', by: 'md', platforms: ['instagram', 'facebook'], thumb: 'https://x/1.png', external: false })
    expect(out.href).toBe('/dashboard/social/schedule?client=c1&post=p1')
    const [booked] = searchOurPosts([post({ stage: 'booked' })], 'tax', ctx)
    expect(booked).toMatchObject({ tag: 'Booked in', by: null })
    const [gone] = searchOurPosts([post({ stage: 'cancelled' })], 'tax', ctx)
    expect(gone.tag).toBe('Cancelled')
  })
  it('looks through a caption written for one channel, the title and the client name, whatever the stage or date', () => {
    const rows = [
      post({ id: 'a', caption: 'Hello', per_channel: { a2: { caption: 'Only on Facebook: a gift guide' } } }),
      post({ id: 'b', client_id: 'c2', item_id: null, caption: 'Maison d’alia, for the quiet ones', stage: 'draft', scheduled_for: null }),
    ]
    expect(searchOurPosts(rows, 'gift guide', ctx).map(h => h.id)).toEqual(['a'])
    expect(searchOurPosts(rows, 'alia', ctx).map(h => h.id)).toEqual(['b'])
    expect(searchOurPosts(rows, 'mgmt', ctx).map(h => h.id)).toEqual(['a'])
  })
  it('newest first by the time it goes out', () => {
    const rows = [post({ id: 'old', scheduled_for: '2026-09-01T00:00:00Z' }), post({ id: 'new', scheduled_for: '2026-12-01T00:00:00Z' })]
    expect(searchOurPosts(rows, 'tax', ctx).map(h => h.id)).toEqual(['new', 'old'])
  })
})

describe('the posts that did not go out from here', () => {
  const outside = [
    { id: 'ig:1', account_id: 'ig', platform: 'instagram', at: '2026-12-07T14:00:03Z', permalink: 'https://www.instagram.com/p/A/', thumbnail: 't.jpg', caption: 'Falling behind on your BAS? Here is what to do.' },
    { id: 'ig:2', account_id: 'ig', platform: 'instagram', at: '2026-12-07T14:01:00Z', permalink: null, thumbnail: null, caption: 'You do not need to do this alone.' },
  ]
  it('are found by caption, tagged Not posted by MD Media, and open on the platform', () => {
    const hits = searchOutside(outside, 'falling behind', { id: 'c1', name: 'MGMT' })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ kind: 'outside', tag: 'Not posted by MD Media', by: 'other', client: 'MGMT', href: 'https://www.instagram.com/p/A/', external: true, platforms: ['instagram'] })
  })
  it('sit in one list with ours, newest first, and the list has a ceiling', () => {
    const ours = searchOurPosts([post({})], 'falling behind', ctx)
    const both = mergeHits(ours, searchOutside(outside, 'falling behind', null))
    expect(both.hits.map(h => h.kind)).toEqual(['outside', 'ours'])
    expect(mergeHits(ours, [], 0)).toEqual({ hits: [], more: 1 })
  })
})

describe('the snippet', () => {
  it('is the caption around the word that was found, on one line', () => {
    const long = `${'Intro words here. '.repeat(20)}Falling behind on tax can happen to any business. ${'More words after. '.repeat(20)}`
    const s = captionSnippet([long], 'falling behind', 80)
    expect(s).toContain('Falling behind on tax')
    expect(s.startsWith('…')).toBe(true)
    expect(s.endsWith('…')).toBe(true)
    expect(captionSnippet(['Short\ncaption'], 'short')).toBe('Short caption')
    expect(captionSnippet([], 'x')).toBe('')
  })
})
