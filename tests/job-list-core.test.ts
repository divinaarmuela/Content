import { describe, expect, it } from 'vitest'
import {
  commentPlace, fileStates, filesAskedAbout, filterOfColumn, jobCounts, jobDue, jobMatches, jobView, sortJobs, type JobCard,
} from '../app/lib/job-list-core'
import { reviewPath } from '../app/lib/video-review-core'

/** THE EDITOR PAGE AS ONE LIST (the owner, 24 Dec 2026). A tag is read off the card, never stored. */
const f = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `${id}.mp4`, url: `https://x.test/${id}.mp4`, mime: 'video/mp4', size: 1, version: 1, uploaded_at: '2026-12-01T00:00:00.000Z', uploaded_by: 'ed', ...over,
})
const card = (over: JobCard = {}): JobCard => ({ status: 'client_review', owner_id: 'ed', final_files: [f('a'), f('b'), f('c')], ...over })
const states = (c: JobCard) => [...fileStates(c).values()]

describe('each file wears its own tag', () => {
  it('follows the job’s stage', () => {
    expect(states(card({ status: 'quality_check' }))).toEqual(['check', 'check', 'check'])
    // no colour grade on this page (24 Dec 2026): the job is still found, under To check
    expect(jobView(card({ status: 'colour_grade' }))).toMatchObject({ bucket: 'check', next: 'With the colourist' })
    expect(states(card())).toEqual(['client', 'client', 'client'])
    for (const status of ['approved_for_scheduling', 'scheduled', 'published']) expect(states(card({ status }))).toEqual(['approved', 'approved', 'approved'])
  })
  it('one the client approved is Approved while the others are still with them', () => {
    const c = card({ clip_approvals: [{ file_id: 'a', by: 'Jo', at: '2026-12-02T00:00:00.000Z' }] })
    expect(states(c)).toEqual(['approved', 'client', 'client'])
    expect(jobView(c)).toMatchObject({ files: '1 of 3 approved', bucket: 'client', next: '2 with client' })
  })
  it('sent back with one named: that one needs replacing, and the others do not', () => {
    const c = card({ status: 'revision_required', change_assets: ['b'], change_note_at: '2026-12-03T00:00:00.000Z' })
    expect(states(c)).toEqual(['check', 'fix', 'check'])
    expect(jobView(c)).toMatchObject({ bucket: 'fix', next: '1 to replace' })
  })
  it('the replacement in its place clears the tag, and the job is ready to send, not "to check"', () => {
    const c = card({
      status: 'revision_required', change_assets: ['b'], change_note_at: '2026-12-03T00:00:00.000Z',
      final_files: [f('a'), f('b'), f('c'), f('b2', { asset_id: 'b', version: 2, uploaded_at: '2026-12-04T00:00:00.000Z' })],
    })
    expect(states(c)).not.toContain('fix')
    expect(jobView(c)).toMatchObject({ bucket: 'check', next: 'Ready to send for checking', files: '0 of 3 approved' })
  })
  it('sent back with none named is the whole job', () => {
    expect(states(card({ status: 'revision_required', change_note_at: '2026-12-03T00:00:00.000Z' }))).toEqual(['fix', 'fix', 'fix'])
  })
})

describe('what the job needs next', () => {
  it('no files: waiting for them, or for an editor', () => {
    expect(jobView(card({ status: 'draft_uploaded', final_files: [] }))).toMatchObject({ bucket: 'none', next: 'Waiting for files', files: 'No files yet' })
    expect(jobView(card({ status: 'draft_uploaded', final_files: [], owner_id: null })).next).toBe('Needs an editor')
  })
  it('booked, posted and done say so', () => {
    expect(jobView(card({ status: 'approved_for_scheduling' })).next).toBe('All approved')
    expect(jobView(card({ status: 'scheduled' })).next).toBe('Booked in')
    expect(jobView(card({ status: 'published' })).next).toBe('Posted')
    expect(jobView(card({ done_at: '2026-12-03T00:00:00.000Z' })).next).toBe('Done')
  })
  it('counts, sorts and finds', () => {
    const rows = [
      { card: card({ status: 'approved_for_scheduling' }), due_date: '2026-01-01' },
      { card: card(), due_date: null },
      { card: card({ status: 'quality_check' }), due_date: '2026-12-30' },
    ].map(r => { const c = { ...r.card, due_date: r.due_date }; return { card: c, view: jobView(c) } })
    expect(jobCounts(rows)).toEqual({ all: 3, none: 0, check: 1, client: 1, fix: 0, approved: 1 })
    expect(sortJobs(rows).map(r => r.view.bucket)).toEqual(['check', 'client', 'approved'])
    expect(jobMatches('reel park', 'Spring reel', 'Park Noire', 'Sam')).toBe(true)
    expect(jobMatches('reel dani', 'Spring reel', 'Park Noire', 'Sam')).toBe(false)
  })
  it('the due date, and never overdue once finished', () => {
    expect(jobDue({ due_date: '2026-12-06' }, '2026-12-24', false)).toEqual({ words: 'Overdue, 6 Dec', late: true })
    expect(jobDue({ due_date: '2026-12-06' }, '2026-12-24', true)).toEqual({ words: '6 Dec', late: false })
    expect(jobDue({ due_date: '2026-12-24' }, '2026-12-24', false).words).toBe('Today')
    expect(jobDue({}, '2026-12-24', false).words).toBe('No date')
  })
  it('an old column link lands on the filter holding the same jobs', () => {
    expect(filterOfColumn('quality_check')).toBe('check')
    expect(filterOfColumn('posted')).toBe('approved')
    expect(filterOfColumn(null)).toBe('all')
  })
})

describe('a comment says its video, its version and its second', () => {
  const files = [{ id: 'b', name: 'b.mp4', version: 1 }, { id: 'b2', name: 'b.mp4', version: 2 }]
  it('by the file it was left on, so an old version’s comment stays on the old version', () => {
    expect(commentPlace({ video_file_id: 'b', video_timestamp_sec: 4 }, files)).toEqual({ file_id: 'b', name: 'b.mp4', version: 1, at: 4 })
    expect(commentPlace({ video_file_id: 'b2' }, files)).toMatchObject({ version: 2, at: null })
    expect(commentPlace({}, files)).toBeNull()
    expect(commentPlace({ video_file_id: 'gone', video_file_name: 'old.mp4' }, files)).toMatchObject({ name: 'old.mp4', version: null })
  })
  it('the link opens at that second', () => {
    expect(reviewPath('i', 'b', 'b.mp4', 4.7)).toBe('/dashboard/editor/i/video/b?name=b.mp4&t=4')
    expect(reviewPath('i', 'b', 'b.mp4', 0)).toBe('/dashboard/editor/i/video/b?name=b.mp4')
  })
})

describe('the files a client’s change request is about', () => {
  it('those they wrote on and have not approved', () => {
    const c = card({ clip_approvals: [{ file_id: 'a', by: 'Jo', at: '2026-12-02T00:00:00.000Z' }] })
    expect(filesAskedAbout(c, [{ video_file_id: 'a' }, { video_file_id: 'b' }, { video_file_id: null }])).toEqual(['b'])
    expect(filesAskedAbout(c, [{ video_file_id: null }])).toEqual([])
  })
})
