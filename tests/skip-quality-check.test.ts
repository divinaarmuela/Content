import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkTransitionAs } from '../app/lib/workflow-core'
import { failedHandInIds } from '../app/lib/card-upload-core'

/* ── anyone on the team may skip the quality check on a card (the owner, 4 Dec 2026; a super admin since 2 Oct 2026) ── */

describe('skip quality check', () => {
  const src = readFileSync('app/dashboard/board/EditorCardDrawer.tsx', 'utf8')
  const route = readFileSync('app/api/production/items/[id]/transition/route.ts', 'utf8')
  it('is two moves, into the check and passed; the pass is the reviewer\'s by rule', () => {
    expect(checkTransitionAs(['super_admin'], 'draft_uploaded', 'quality_check').ok).toBe(true)
    expect(checkTransitionAs(['super_admin'], 'quality_check', 'client_review').ok).toBe(true)
    expect(checkTransitionAs(['account_manager'], 'quality_check', 'client_review').ok).toBe(false)
    expect(checkTransitionAs(['editor'], 'quality_check', 'client_review').ok).toBe(false)
    // …and with the reviewer's hat lent for the skip, an account manager's or an editor's pass goes through
    expect(checkTransitionAs(['account_manager', 'quality_reviewer'], 'quality_check', 'client_review').ok).toBe(true)
    expect(checkTransitionAs(['editor', 'quality_reviewer'], 'quality_check', 'colour_grade').ok).toBe(true)
  })
  it('everyone on the team sees it ("everyone roles should be able to do this"), never a client, never while Drive files are copying', () => {
    expect(src).toContain("{me && me.role !== 'client' && (")
    expect(src).toContain('disabled={busy || !workIn || driveCopying} onClick={() => void skipCheck()} data-skip-check')
    // skipping the colour grade as well stays a super admin's
    expect(src).toContain('{isSuper && gradeNext && (')
  })
  it('the server lends the reviewer\'s hat only to a team member who says they are skipping, only out of the check', () => {
    expect(route).toContain("const skipping = body.skip_check === true && user.role !== 'client' && String(item.status) === 'quality_check'")
    expect(route).toContain("&& ['client_review', 'approved_for_scheduling', 'colour_grade'].includes(to)")
    expect(route).toContain('...(skipping ? { grantedHats: [QUALITY_HAT as never] } : {}),')
  })
  it('a card ALREADY waiting on the quality check can be skipped too (Manal, on the December graphics of Cubiic, 8 Dec 2026)', () => {
    // the card was submitted at 1:16 am and sat in the check until a super admin passed it at 1:07 pm: once a card
    // was in the check the skip was gone, because the button only stood beside "Submit for quality check"
    expect(src).toContain("item.status === 'quality_check' && mayFile && !isReviewer && (")
    expect(src).toContain('onClick={() => void skipFromCheck()} data-skip-from-check')
    // one move, the same one the server already lends the reviewer's hat for — and the same words in the history
    expect(src).toContain("const skipFromCheck = async () => {")
    expect((src.match(/skip_check: true, note: `Quality check skipped by \$\{me\?\.name \?\? 'the team'\}\.`/g) ?? []).length).toBe(2)
  })
  it('the history says who skipped it', () => {
    expect(src).toContain("skip_check: true, note: `Quality check skipped by ${me?.name ?? 'the team'}.`")
  })
})

/* ── a hand-in that failed is tried again (Renée, 4 Dec 2026: 41 pictures uploaded to a card, 2 on it) ── */

describe('the files a failed hand-in left behind', () => {
  const ids = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `d${from + i}`)
  it('her case: 41 failed, then 2 others went on — the 41 are still to hand in', () => {
    const again = failedHandInIds([{ status: 'failed', drive_ids: ids(41) }, { status: 'done', drive_ids: ['d42', 'd43'] }])
    expect(again.size).toBe(41)
    expect(again.has('d39')).toBe(true)
    expect(again.has('d42')).toBe(false)
  })
  it('a file that went on in a later hand-in, or is copying now, is not taken twice', () => {
    expect(failedHandInIds([{ status: 'failed', drive_ids: ['a', 'b'] }, { status: 'done', drive_ids: ['a'] }, { status: 'copying', drive_ids: ['b'] }]).size).toBe(0)
  })
  it('a file that has failed three times is left alone, so one bad file is not retried for ever', () => {
    const f = { status: 'failed', drive_ids: ['x'] }
    expect(failedHandInIds([f, f]).has('x')).toBe(true)
    expect(failedHandInIds([f, f, f]).has('x')).toBe(false)
  })
  it('the card hands them in again, counts them as waiting, and the page has a button for it', () => {
    const lib = readFileSync('app/lib/card-upload.ts', 'utf8')
    expect(lib).toContain('const again = failedHandInIds(driveHandInsOf(fresh as never))')
    expect(lib).toContain("(!r.copied_at || again.has(String(r.drive_file_id)))")
    const page = readFileSync('app/dashboard/editor/[id]/CardDriveUpload.tsx', 'utf8')
    expect(page).toContain('onClick={() => void finish([])}')
  })
})
