import { describe, it, expect } from 'vitest'
import {
  extendsSession, retentionDrops, blockLines, diffLines, diffBlocks, mayRestore, activityText, coalescesWith, filterActivity,
  sessionLabel, MAX_PER_PAGE, type VersionLite, type ActivityLite,
} from '@/app/lib/docs-history-core'

const NOW = Date.parse('2026-12-21T12:00:00Z')
const v = (id: string, at: string, extra: Partial<VersionLite> = {}): VersionLite => ({ id, page_id: 'p', at, started_at: at, actor_id: 'u1', actor_name: 'Manal', reason: 'edit', ...extra })
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MIN = 60_000, DAY = 86_400_000

describe('sessions', () => {
  it('same person, same kind, under 10 minutes extends', () => {
    expect(extendsSession(v('a', ago(9 * MIN)), 'u1', 'edit', NOW)).toBe(true)
    expect(extendsSession(v('a', ago(11 * MIN)), 'u1', 'edit', NOW)).toBe(false)
    expect(extendsSession(v('a', ago(MIN)), 'u2', 'edit', NOW)).toBe(false)
    expect(extendsSession(v('a', ago(MIN)), 'u1', 'title', NOW)).toBe(false)
    expect(extendsSession(v('a', ago(MIN)), 'u1', 'restore', NOW)).toBe(false)
    expect(extendsSession(v('a', ago(MIN), { reason: 'restore' }), 'u1', 'edit', NOW)).toBe(false)
    expect(extendsSession(null, 'u1', 'edit', NOW)).toBe(false)
  })
  it('labels a session', () => {
    expect(sessionLabel({ actor_name: 'Manal', reason: 'edit', at: '2026-12-21T04:42:00Z' })).toBe('Manal edited · Mon 21 Dec, 3:42pm')
  })
})

describe('retention', () => {
  it('keeps everything for 30 days, one a day to a year, nothing after', () => {
    const list = [
      v('new1', ago(DAY)), v('new2', ago(DAY + MIN)),
      v('old-late', '2026-10-01T10:00:00Z'), v('old-early', '2026-10-01T02:00:00Z'), v('old-other', '2026-10-02T10:00:00Z'),
      v('ancient', ago(400 * DAY)),
    ]
    expect(retentionDrops(list, NOW).sort()).toEqual(['ancient', 'old-early'])
  })
  it('caps a page', () => {
    const list = Array.from({ length: MAX_PER_PAGE + 5 }, (_, i) => v(`v${i}`, ago(i * MIN)))
    expect(retentionDrops(list, NOW)).toHaveLength(5)
  })
})

describe('diff', () => {
  const blocks = (texts: string[]) => texts.map((t, i) => ({ id: `b${i}`, type: 'paragraph', content: [{ type: 'text', text: t, styles: {} }] }))
  it('reads blocks as lines', () => {
    expect(blockLines([{ type: 'heading', content: 'Hi' }, { type: 'checkListItem', props: { checked: true }, content: 'Done', children: [{ type: 'paragraph', content: 'kid' }] }]))
      .toEqual(['# Hi', '☑ Done', '  kid'])
  })
  it('added, removed, same', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual([{ kind: 'same', text: 'a' }, { kind: 'removed', text: 'b' }, { kind: 'added', text: 'x' }, { kind: 'same', text: 'c' }])
    expect(diffBlocks(blocks(['one']), blocks(['one', 'two'])).map(d => d.kind)).toEqual(['same', 'added'])
  })
  it('a restore only over the version that was seen', () => {
    expect(mayRestore('2026-12-21T01:00:00Z', '2026-12-21T01:00:00Z')).toBe(true)
    expect(mayRestore('2026-12-21T01:05:00Z', '2026-12-21T01:00:00Z')).toBe(false)
  })
})

describe('activity', () => {
  const a = (kind: string, extra: Partial<ActivityLite> = {}): ActivityLite => ({ id: 'x', at: ago(MIN), actor_id: 'u1', actor_name: 'Joy', kind, page_id: 'p', page_title: 'Shoot plan', detail: null, ...extra })
  it('reads as a sentence', () => {
    expect(activityText(a('cell', { detail: 'Status → Done' }))).toBe('Joy set Status → Done on ‘Shoot plan’')
    expect(activityText(a('trashed'))).toBe('Joy moved ‘Shoot plan’ to the Trash')
    expect(activityText(a('shared', { detail: 'can comment' }))).toBe('Joy shared ‘Shoot plan’ with the client (can comment)')
    expect(activityText(a('moved'))).toBe('Joy moved ‘Shoot plan’ to the top level')
  })
  it('a burst of the same edit is one line', () => {
    expect(coalescesWith(a('renamed'), { actor_id: 'u1', kind: 'renamed', page_id: 'p' }, NOW)).toBe(true)
    expect(coalescesWith(a('renamed', { at: ago(11 * MIN) }), { actor_id: 'u1', kind: 'renamed', page_id: 'p' }, NOW)).toBe(false)
    expect(coalescesWith(a('trashed'), { actor_id: 'u1', kind: 'trashed', page_id: 'p' }, NOW)).toBe(false)
    expect(coalescesWith(a('cell'), { actor_id: 'u1', kind: 'cell', page_id: 'p', key: 'r1:status' }, NOW, 'r1:other')).toBe(false)
  })
  it('filters by person, page and date, newest first', () => {
    const l = [a('created', { id: '1', at: '2026-12-01T01:00:00Z' }), a('trashed', { id: '2', at: '2026-12-20T01:00:00Z', actor_id: 'u2' }), a('restored', { id: '3', at: '2026-12-21T01:00:00Z', page_id: 'q' })]
    expect(filterActivity(l, {}).map(x => x.id)).toEqual(['3', '2', '1'])
    expect(filterActivity(l, { person: 'u2' }).map(x => x.id)).toEqual(['2'])
    expect(filterActivity(l, { page: 'q' }).map(x => x.id)).toEqual(['3'])
    expect(filterActivity(l, { from: '2026-12-10', to: '2026-12-20' }).map(x => x.id)).toEqual(['2'])
  })
})
