import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  commentsPdfName, coverOf, exportQuery, filterForExport, groupCommentsByPost, pdfSafe, readExportChoice, type ClientCommentRow,
} from '../app/lib/client-comments-core'

/**
 * EXPORT THE CLIENTS' COMMENTS AS A PDF (the owner, 3 Dec 2026: "add a feature to export comments … make it look
 * nice, so we know which post … simple, so they only export what they want for that client").
 */
const NOW = Date.parse('2026-12-03T04:00:00Z')
const row = (id: string, post: string, client: string, at: string, answer: ClientCommentRow['answer'] = null): ClientCommentRow => ({
  id, post_id: post, client_id: client, client: client === 'c1' ? 'Basfoods' : 'Intersign', title: `Post ${post}`, author: 'Lynda', body: `words ${id}`,
  at, answer, stage: 'with_client', scheduled_for: null, earlier_version: false,
})
const rows = [
  row('a', 'p1', 'c1', '2026-12-02T00:00:00Z', 'not_approved'),
  row('b', 'p1', 'c1', '2026-12-01T00:00:00Z'),
  row('c', 'p2', 'c1', '2026-10-01T00:00:00Z', 'approved'),
  row('d', 'p3', 'c2', '2026-12-02T12:00:00Z', 'not_approved'),
]

describe('the three choices: whose, which, how far back', () => {
  it('everything by default', () => {
    expect(filterForExport(rows, { clientId: null, which: 'all', days: null }, NOW).map(r => r.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('one client', () => {
    expect(filterForExport(rows, { clientId: 'c1', which: 'all', days: null }, NOW).map(r => r.id)).toEqual(['a', 'b', 'c'])
  })
  it('only the ones the client did not approve', () => {
    expect(filterForExport(rows, { clientId: 'c1', which: 'not_approved', days: null }, NOW).map(r => r.id)).toEqual(['a'])
  })
  it('only the last 7 days', () => {
    expect(filterForExport(rows, { clientId: 'c1', which: 'all', days: 7 }, NOW).map(r => r.id)).toEqual(['a', 'b'])
  })
  it('the link carries exactly the choices, and the route reads them back the same', () => {
    const c = { clientId: 'c1', which: 'not_approved' as const, days: 30 }
    expect(exportQuery(c)).toBe('?client=c1&which=not_approved&days=30')
    expect(readExportChoice(new URLSearchParams(exportQuery(c).slice(1)))).toEqual(c)
    expect(exportQuery({ clientId: null, which: 'all', days: null })).toBe('')
    // a made-up number of days is not a choice
    expect(readExportChoice(new URLSearchParams('days=3&which=nonsense'))).toEqual({ clientId: null, which: 'all', days: null })
  })
  it('the panel counts with the rule the file is made with', () => {
    const page = readFileSync('app/dashboard/scheduler/board/ClientComments.tsx', 'utf8')
    const route = readFileSync('app/api/social/client-comments/pdf/route.ts', 'utf8')
    expect(page).toContain('filterForExport(rows ?? [], pick, Date.now())')
    expect(route).toContain('filterForExport(rows, choice, Date.now())')
    expect(route).toContain('if (!mayReadClientComments(user as never))')
  })
})

describe('so we know which post', () => {
  it('comments sit under their post; posts by their newest comment; a post’s comments read oldest first', () => {
    const g = groupCommentsByPost(rows)
    expect(g.map(x => x.post_id)).toEqual(['p3', 'p1', 'p2'])
    expect(g[1].comments.map(r => r.id)).toEqual(['b', 'a'])
  })
  it('a post’s picture is its first slide’s still; a video uses its poster; nothing else is tried', () => {
    expect(coverOf([{ url: 'https://x.r2.dev/a.png', type: 'image' }])).toBe('https://x.r2.dev/a.png')
    expect(coverOf([{ url: 'https://x.r2.dev/a.mp4', type: 'video', poster: 'https://x.r2.dev/a.jpg' }])).toBe('https://x.r2.dev/a.jpg')
    expect(coverOf([{ url: 'https://x.r2.dev/a.mp4', type: 'video' }])).toBeNull()
    expect(coverOf([])).toBeNull()
    expect(coverOf([{ url: 'http://x/a.png', type: 'image' }])).toBeNull()
  })
})

describe('the file', () => {
  it('is named for the client and the day in Melbourne', () => {
    expect(commentsPdfName('Luxe Laser & Skin Solutions', '2026-12-03T04:00:00Z')).toBe('client-comments-luxe-laser-skin-solutions-2026-12-03.pdf')
    expect(commentsPdfName(null, '2026-12-03T14:30:00Z')).toBe('client-comments-2026-12-04.pdf')
  })
  it('keeps the words a phone types and drops what the PDF’s fonts cannot print', () => {
    expect(pdfSafe('It’s “good” — nearly… 🎉')).toBe('It\'s "good" - nearly...')
    expect(pdfSafe('Café déjà vu\r\nline two')).toBe('Café déjà vu\nline two')
    expect(pdfSafe(null)).toBe('')
  })
  it('the footer cannot start blank pages', () => {
    expect(readFileSync('app/lib/client-comments-pdf.ts', 'utf8')).toContain('doc.page.margins.bottom = 0')
  })
})
