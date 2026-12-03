import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DRAFT_AFTER_MS, cleanDraft, draftDiffers, draftWords, readDraft } from '../app/lib/report-draft-core'

/**
 * A REPORT'S UNSAVED EDITS ARE KEPT (the owner, 3 Dec 2026: "can you make it autosave"). Renee's two hours of edits
 * to Intersign's November report lived only in her browser tab, behind a Save button that would not light.
 */
const NOW = '2026-12-03T04:41:00.000Z' // 3:41 pm in Melbourne

describe('what the server keeps', () => {
  it('the words and the editor’s document, with who and when', () => {
    expect(cleanDraft({ body: '# Summary\nnew words', body_doc: '{"type":"doc"}' }, 'u1', NOW)).toEqual({ body: '# Summary\nnew words', body_doc: '{"type":"doc"}', at: NOW, by: 'u1' })
  })
  it('nothing for junk, and nothing for an emptied page with no pictures or figures on it', () => {
    expect(cleanDraft(null, 'u1', NOW)).toBeNull()
    expect(cleanDraft({ body: 5 }, 'u1', NOW)).toBeNull()
    expect(cleanDraft({ body: '   ', body_doc: '{"type":"doc","content":[]}' }, 'u1', NOW)).toBeNull()
    expect(cleanDraft({ body: '', body_doc: '{"content":[{"type":"reportFigure"}]}' }, 'u1', NOW)).not.toBeNull()
  })
  it('an endless document is not stored, the words still are', () => {
    const d = cleanDraft({ body: 'x'.repeat(250_000), body_doc: 'y'.repeat(900_001) }, null, NOW)!
    expect(d.body).toHaveLength(200_000)
    expect(d.body_doc).toBeNull()
  })
})

describe('what the page reads back', () => {
  it('a draft waiting on the report, or nothing', () => {
    expect(readDraft({ draft: { body: 'a', body_doc: null, at: NOW, by: 'u1' } })).toEqual({ body: 'a', body_doc: null, at: NOW, by: 'u1' })
    expect(readDraft({})).toBeNull()
    expect(readDraft({ draft: { body: 'a' } })).toBeNull()
    expect(readDraft(null)).toBeNull()
  })
  it('a draft equal to the saved report is nothing to bring back', () => {
    const d = { body: 'same', body_doc: null, at: NOW, by: 'u1' }
    expect(draftDiffers(d, { body: 'same', body_doc: null })).toBe(false)
    expect(draftDiffers(d, { body: 'older', body_doc: null })).toBe(true)
    expect(draftDiffers({ ...d, body_doc: '{"a":1}' }, { body: 'same', body_doc: null })).toBe(true)
    expect(draftDiffers(null, { body: 'x' })).toBe(false)
  })
  it('says whose and from when, with the day when it was not today', () => {
    const d = { body: 'a', body_doc: null, at: NOW, by: 'u1' }
    const people = { u1: 'Renée YY' }
    expect(draftWords(d, people, null, Date.parse('2026-12-03T06:00:00Z'))).toBe('Unsaved edits by Renée YY, kept at 3:41 pm')
    expect(draftWords(d, people, 'u1', Date.parse('2026-12-03T06:00:00Z'))).toBe('Your unsaved edits, kept at 3:41 pm')
    expect(draftWords(d, people, null, Date.parse('2026-12-04T23:00:00Z'))).toBe('Unsaved edits by Renée YY, kept at 3:41 pm on Thu 3 Dec')
    expect(draftWords({ ...d, by: null }, people, null, Date.parse('2026-12-03T06:00:00Z'))).toBe('Unsaved edits by someone on the team, kept at 3:41 pm')
  })
})

describe('how it is wired', () => {
  const route = readFileSync('app/api/reports/monthly/route.ts', 'utf8')
  const page = readFileSync('app/dashboard/reports/page.tsx', 'utf8')
  const editor = readFileSync('app/dashboard/reports/ReportEditor.tsx', 'utf8')
  it('the editor tells the page about EVERY change, so Save can never be left grey by one missed signal', () => {
    expect(editor).toContain('onUpdate: () => { dirty.current = true; tellDirty.current(true); tellEdit.current?.() },')
    expect(DRAFT_AFTER_MS).toBeLessThanOrEqual(5000)
  })
  it('a draft is a row of its own: writing one never touches the report, so its saved time and history do not move', () => {
    const draftOnly = route.slice(route.indexOf('if (draftSent && !realChange) {'), route.indexOf("if (typeof body.body === 'string') await draftRows().remove("))
    expect(draftOnly).toContain('draftRows().claim(draftKey(id)')
    expect(draftOnly).toContain("return NextResponse.json({ ok: true, report: { ...cur, draft } })")
    expect(draftOnly).not.toContain("table<ClientReport>('client_reports').claim(")
    expect(draftOnly).not.toContain('.update(')
  })
  it('a real save clears the draft, a new build clears it, and every answer carries the draft that is waiting', () => {
    expect(route).toContain("if (typeof body.body === 'string') await draftRows().remove(draftKey(id))")
    expect(route).toContain('await draftRows().remove(draftKey(reportId(body.client_id, body.month)))')
    expect(route).toContain('report: await withDraft(put.row)')
    expect(route).toContain('report: await withDraft(report), people, portalLink')
  })
  it('the client never reads a draft: their portal takes the saved text and nothing else', () => {
    const portal = readFileSync('app/lib/portal-reports.ts', 'utf8')
    expect(portal).not.toContain('draft')
  })
  it('the editor opens on a waiting draft, and is keyed on the editing session, not on anything a tick can move', () => {
    expect(page).toContain('initial={fromDraft ? fromDraft.body : report.body}')
    expect(page).toContain('key={`${report.id}:${editSession}`}')
    expect(page).toContain('data-draft-waiting')
  })
})
