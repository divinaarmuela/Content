import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { clientStandingWords, earlierNo } from '../app/lib/one-portal-core'
import { feedClientMark, networkFeedPreview } from '../app/lib/portal-core'
import { clientWordLabel } from '../app/lib/schedule-client-word-core'

/**
 * WHERE THE CLIENT STANDS, SAID THE SAME WAY EVERYWHERE (the owner, 30 Nov 2026, on a Senorita post: the client had
 * not approved version 1, the team fixed it and booked version 2 — the window's chip said "Not reviewed yet" and its
 * own feed tile said "Client: not approved". "make sure it says client didnt approve version 1 as soon as we waiting
 * for approval and if send back etc otherwise its confusing").
 */
const no = (version: number) => ({ version, verdict: 'not_approved', note: 'cannot see the images', by: 'Paula', at: '2026-11-30T00:00:00Z' })
const yes = (version: number) => ({ version, verdict: 'approved', note: null, by: 'Paula', at: '2026-11-30T00:00:00Z' })

describe('the version the client said no to, once a newer one has been sent', () => {
  it('is that version; null while the no is still about what they last saw, or when they never said no', () => {
    expect(earlierNo({ client_review: no(1), sent_version: 2 })).toBe(1)
    expect(earlierNo({ client_review: no(1), sent_version: 1 })).toBeNull()
    expect(earlierNo({ client_review: yes(1), sent_version: 2 })).toBeNull()
    expect(earlierNo({ client_review: null, sent_version: 2 })).toBeNull()
  })
})

describe('the words for where the client stands', () => {
  it('a no says which version it was about', () => {
    expect(clientStandingWords({ client_review: no(1), sent_version: 1 })).toBe('Client didn’t approve version 1')
  })
  it('a newer version sent after a no says both: what is waited for, and what they said no to', () => {
    expect(clientStandingWords({ client_review: no(1), sent_version: 2, if_no_answer: 'wait' }))
      .toBe('Waiting for client on version 2 — they didn’t approve version 1')
    expect(clientStandingWords({ client_review: no(1), sent_version: 2, if_no_answer: 'post' }))
      .toBe('Version 2 not reviewed yet — they didn’t approve version 1')
    expect(clientStandingWords({ client_review: no(2), sent_version: 3, if_no_answer: 'none' }))
      .toBe('Client not asked on version 3 — they didn’t approve version 2')
  })
  it('with no earlier no: waiting, not reviewed, not asked, approved', () => {
    expect(clientStandingWords({ client_review: null, sent_version: 1, if_no_answer: 'wait' })).toBe('Waiting for client')
    expect(clientStandingWords({ client_review: null, sent_version: 1 })).toBe('Not reviewed yet')
    expect(clientStandingWords({ client_review: null, sent_version: 1, if_no_answer: 'none' })).toBe('Client not asked')
    expect(clientStandingWords({ client_review: yes(1), sent_version: 1 })).toBe('Approved')
  })
})

describe('the feed tile in the post window', () => {
  it('a no on version 1 is not the mark of a booked version 2 — that one is waited for', () => {
    expect(feedClientMark({ client_review: no(1), sent_version: 2, if_no_answer: 'wait' })).toBe('waiting')
    expect(feedClientMark({ client_review: no(1), sent_version: 2, if_no_answer: 'post' })).toBeNull()
    expect(feedClientMark({ client_review: no(1), sent_version: 1 })).toBe('not_approved')
  })
  it('the tile carries the earlier no, so it can say so', () => {
    const post = { id: 'a', channels: ['ig'], slides: [{ url: 'x.jpg', type: 'image' }], caption: 'A', per_channel: {}, scheduled_for: '2026-12-09T07:30:00Z', client_review: no(1), sent_version: 2, if_no_answer: 'wait' }
    const [tile] = networkFeedPreview(post as never, [] as never, 'ig', [])
    expect(tile).toMatchObject({ kind: 'this', client: 'waiting', earlier_no: 1 })
  })
})

describe('the schedule tile', () => {
  it('says the earlier no beside where the post stands now', () => {
    expect(clientWordLabel({ stage: 'booked', client_review: no(1), sent_version: 2, if_no_answer: 'wait' })).toBe('Waiting for client · v1 not approved')
    expect(clientWordLabel({ stage: 'booked', client_review: null, sent_version: 1, if_no_answer: 'wait' })).toBe('Waiting for client')
    expect(clientWordLabel({ stage: 'draft', client_review: no(1), sent_version: 1 })).toBeNull()
  })
})

describe('wired in', () => {
  it('the post window chip and the feed tile both use the shared words', () => {
    const line = readFileSync('app/dashboard/social/schedule/OnePortalPostLine.tsx', 'utf8')
    const feed = readFileSync('app/dashboard/social/schedule/PostFeedPreview.tsx', 'utf8')
    const views = readFileSync('app/dashboard/social/schedule/views.tsx', 'utf8')
    expect(line).toContain('clientStandingWords(post')
    expect(feed).toContain('t.earlier_no')
    expect(views).toContain('clientWordLabel(post)')
  })
})

describe('the post window hands its feed tile the version that was sent', () => {
  // caught on the live site, 30 Nov 2026: the window built the tile's post without sent_version, so the tile still
  // read the old no while the chip beside it was right
  it('so the tile can tell an old no from a standing one', () => {
    const win = readFileSync('app/dashboard/social/schedule/PostWindow.tsx', 'utf8')
    expect(win).toContain('sent_version: saved?.sent_version ?? null,')
  })
})
