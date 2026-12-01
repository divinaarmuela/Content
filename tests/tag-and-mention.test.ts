import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  asLinkedInMentionUrl, buildPostBody, cleanLinkedInMentions, cleanPageIds, toPlatformData, withLinkedInMentions,
  type Target,
} from '../app/lib/publish-core'
import { moreOptionsFor, readChannelExtras } from '../app/lib/schedule-compose-core'

/**
 * TAGGING, PER NETWORK (the owner, 1 Dec 2026: "add this … currently we can only tag one but should be able to tag
 * more"). Three things: the tag box takes more than one name; a Facebook Reel can invite other Pages; LinkedIn can
 * mention a person or a company.
 */

const video = [{ url: 'https://media.invalid/a.mp4', type: 'video' as const }]

describe('a Facebook Reel invites other Pages', () => {
  it('Page ID numbers only, no repeats, ten at most', () => {
    expect(cleanPageIds(['123456789012345', ' 123456789012345 ', 'Acme Signs', '99'])).toEqual(['123456789012345'])
    expect(cleanPageIds(Array.from({ length: 14 }, (_, i) => `1000000000${10 + i}`))).toHaveLength(10)
    expect(cleanPageIds(null)).toEqual([])
  })

  it('travels as `collaborators` on a Facebook Reel — and nowhere else', () => {
    const o = { kind: 'reel' as const, fbCollaborators: ['123456789012345', 'not-an-id'] }
    expect(toPlatformData(o, 'facebook', video)?.collaborators).toEqual(['123456789012345'])
    // a feed video has no collaborators, and Instagram's field of the same name takes usernames, not these
    expect(toPlatformData({ ...o, kind: 'feed' }, 'facebook', video)?.collaborators).toBeUndefined()
    expect(toPlatformData(o, 'instagram', video)?.collaborators).toBeUndefined()
    expect(toPlatformData(o, 'linkedin', video)?.collaborators).toBeUndefined()
    // …and Instagram's usernames never reach Facebook
    expect(toPlatformData({ kind: 'reel', collaborators: ['acme'] }, 'facebook', video)?.collaborators).toBeUndefined()
  })

  it('the row shows on a Facebook Reel only', () => {
    const keys = (kind: 'reel' | 'feed', platform: string) => moreOptionsFor([platform], kind, 'video').map(o => o.key)
    expect(keys('reel', 'facebook')).toContain('fbCollaborators')
    expect(keys('feed', 'facebook')).not.toContain('fbCollaborators')
    expect(keys('reel', 'instagram')).not.toContain('fbCollaborators')
  })
})

describe('LinkedIn mentions a person or a company', () => {
  it('only a profile or company link is a mention, in one spelling', () => {
    expect(asLinkedInMentionUrl('linkedin.com/company/acme/')).toBe('https://www.linkedin.com/company/acme')
    expect(asLinkedInMentionUrl('https://au.linkedin.com/in/jane-doe?trk=abc')).toBe('https://www.linkedin.com/in/jane-doe')
    expect(asLinkedInMentionUrl('@[https://www.linkedin.com/in/jane-doe]')).toBe('https://www.linkedin.com/in/jane-doe')
    // a name, a post link and another site are not: Zernio refuses the whole post for a mention it cannot find
    expect(asLinkedInMentionUrl('Jane Doe')).toBeNull()
    expect(asLinkedInMentionUrl('https://www.linkedin.com/posts/someone_a-post-id')).toBeNull()
    expect(asLinkedInMentionUrl('https://example.invalid/in/jane')).toBeNull()
    expect(cleanLinkedInMentions(['linkedin.com/in/jane', 'https://www.linkedin.com/in/jane/', 'nope'])).toEqual(['https://www.linkedin.com/in/jane'])
  })

  it('they go on the END of LinkedIn’s caption, as the markup Zernio resolves', () => {
    expect(withLinkedInMentions('Great night.\n', ['linkedin.com/company/acme', 'linkedin.com/in/jane']))
      .toBe('Great night.\n\n@[https://www.linkedin.com/company/acme] @[https://www.linkedin.com/in/jane]')
    expect(withLinkedInMentions('', ['linkedin.com/company/acme'])).toBe('@[https://www.linkedin.com/company/acme]')
    expect(withLinkedInMentions('Unchanged', [])).toBe('Unchanged')
    expect(withLinkedInMentions('Unchanged', ['Jane Doe'])).toBe('Unchanged')
  })

  it('the markup reaches LinkedIn ONLY — never the shared caption, never another network', () => {
    const targets: Target[] = [
      { platform: 'instagram', accountId: 'ig', options: { liMentions: ['linkedin.com/company/acme'] } },
      { platform: 'linkedin', accountId: 'li', options: { liMentions: ['linkedin.com/company/acme'] } },
    ]
    const body = buildPostBody({ caption: 'Everyone gets this', media: video, targets, scheduledFor: null })
    expect(body.content).toBe('Everyone gets this')
    const [ig, li] = body.platforms
    expect(ig.customContent).toBeUndefined()
    expect(li.customContent).toBe('Everyone gets this\n\n@[https://www.linkedin.com/company/acme]')
    expect(JSON.stringify(ig)).not.toContain('linkedin.com')
    // nothing called liMentions is sent as a field: Zernio would not know it
    expect(JSON.stringify(body)).not.toContain('liMentions')
  })

  it('LinkedIn’s OWN caption keeps its words and gets the mentions after them', () => {
    const body = buildPostBody({
      caption: 'Everyone gets this', media: video, scheduledFor: null,
      targets: [{ platform: 'linkedin', accountId: 'li', options: { caption: 'Only LinkedIn reads this', liMentions: ['linkedin.com/in/jane'] } }],
    })
    expect(body.platforms[0].customContent).toBe('Only LinkedIn reads this\n\n@[https://www.linkedin.com/in/jane]')
  })

  it('what is stored is only what will be sent', () => {
    const read = readChannelExtras({ liMentions: ['linkedin.com/in/jane', 'Jane'], fbCollaborators: ['123456789012345', 'Acme'] })
    expect(read.liMentions).toEqual(['https://www.linkedin.com/in/jane'])
    expect(read.fbCollaborators).toEqual(['123456789012345'])
  })

  it('the row shows on LinkedIn', () => {
    expect(moreOptionsFor(['linkedin'], 'feed', 'video').map(o => o.key)).toContain('liMentions')
    expect(moreOptionsFor(['instagram'], 'reel', 'video').map(o => o.key)).not.toContain('liMentions')
  })
})

describe('the tag box takes more than one name', () => {
  const src = readFileSync('app/dashboard/social/schedule/PostOptionRows.tsx', 'utf8')
  it('the box holds only the name being typed — a finished name becomes a chip and the box empties', () => {
    // it used to show the whole list back in the box, so the second name was typed onto the end of the first
    expect(src).not.toContain("const shown = raw ?? value.join(', ')")
    expect(src).toContain("const [raw, setRaw] = useState('')")
    expect(src).toContain('value={raw}')
  })
  it('twenty people on Instagram, ten Pages on a Facebook Reel, ten LinkedIn mentions', () => {
    expect(src).toContain("option.control === 'people' ? 20")
    expect(src).toContain("option.field === 'fbCollaborators' ? FB_COLLABORATORS_MAX")
    expect(src).toContain("option.field === 'liMentions' ? LI_MENTIONS_MAX")
  })
})
