import { describe, expect, it } from 'vitest'
import {
  REVIEW_CHECKS, allChecked, change, isMonthKey, mayDeleteReport, mayOpenReports, monthLabel, monthRange, previousMonth,
  readReportData, recentMonths, reportHtml, reportId, reportPrompt, toBreakdown, type ReportData,
} from '@/app/lib/client-report-core'

// the owner, 26 Oct 2026: "we need to build a client reporting page" — the team's Monthly Client Reports Guide
describe('the month', () => {
  it('runs 1st to last day, and knows the month before', () => {
    expect(monthRange('2026-09')).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(previousMonth('2026-01')).toBe('2025-12')
    expect(monthLabel('2026-10')).toBe('October 2026')
    expect(recentMonths(new Date('2026-10-26T00:00:00Z'), 3)).toEqual(['2026-10', '2026-09', '2026-08'])
    expect(isMonthKey('2026-13')).toBe(false)
    expect(reportId('c1', '2026-09')).toBe('c1_2026-09')
  })
})

describe('who', () => {
  it('super admins and account managers open it; only a super admin deletes', () => {
    expect(mayOpenReports('super_admin')).toBe(true)
    expect(mayOpenReports('account_manager')).toBe(true)
    for (const r of ['editor', 'scheduler', 'quality_checker', 'general', 'client']) expect(mayOpenReports(r)).toBe(false)
    expect(mayDeleteReport('super_admin')).toBe(true)
    expect(mayDeleteReport('account_manager')).toBe(false)
  })
})

describe('the figures', () => {
  it('shares, biggest first; a change in words', () => {
    expect(toBreakdown([{ dimension: 'F', value: 3 }, { dimension: 'M', value: 1 }], 5, s => ({ F: 'Women', M: 'Men' } as Record<string, string>)[s] ?? s))
      .toEqual([{ label: 'Women', value: 3, pct: 75 }, { label: 'Men', value: 1, pct: 25 }])
    expect(change(120, 100)).toEqual({ text: '+20%', up: true })
    expect(change(80, 100)).toEqual({ text: '−20%', up: false })
    expect(change(5, 0)).toBeNull() // last month's 0 is no comparison (5 Nov 2026)
    expect(change(null, 100)).toBeNull()
  })
})

describe('the written report', () => {
  it('is escaped — nothing written can become markup', () => {
    const html = reportHtml('## Summary\n\n**Views** rose <script>alert(1)</script>\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    expect(html).toContain('<h3>Summary</h3>')
    expect(html).toContain('<strong>Views</strong>')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('<ul>')
    expect(html).toContain('<td>1</td>')
  })
  it('is ready when every check of the guide is ticked', () => {
    expect(allChecked({})).toBe(false)
    expect(allChecked(Object.fromEntries(REVIEW_CHECKS.map(c => [c.key, true])))).toBe(true)
  })
  it('the prompt carries the guide\'s rules and the figures as read', () => {
    const data: ReportData = { clientId: 'c', clientName: 'Jordan Wilson', industry: 'Finance', month: '2026-09', fetchedAt: 'x', platforms: [], audience: null, gaps: [] }
    const { system, user } = reportPrompt({ data, objective: 'Growth', notes: 'push carousels', shootConcepts: ['Shoot 4 (2026-11-03): office day'], previousReport: null })
    expect(system).toMatch(/Never invent/)
    expect(system).toMatch(/Do not use dashes/)
    expect(user).toContain('Client: Jordan Wilson')
    expect(user).toContain('Time period: 2026-09-01 to 2026-09-30')
    expect(user).toContain('push carousels')
    expect(user).toContain('Shoot 4 (2026-11-03): office day')
    expect(user).toMatch(/Do not include ads/)
  })
})

describe('a saved report read back', () => {
  it('gets every list back the database dropped (live: an empty gaps list crashed a month)', () => {
    const d = readReportData({ clientId: 'c', month: '2026-10', platforms: [{ platform: 'instagram', followers: { end: 5 } }], audience: { asOf: 'x' } })!
    expect(d.gaps).toEqual([])
    expect(d.platforms[0].topPosts).toEqual([])
    expect(d.platforms[0].daily).toEqual([])
    expect(d.platforms[0].followers.end).toBe(5)
    expect(d.audience!.cities).toEqual([])
    expect(readReportData(null)).toBeNull()
  })
})

import { availableStats as av } from '../app/lib/client-report-core'
import { it as it2, expect as ex2 } from 'vitest'
it2('Instagram carousels give saves even when none got one (5 Nov 2026)', () => {
  const m = av([{ platform: 'instagram', format: 'carousel', views: 10, reach: 5, likes: 2, comments: 0, shares: 0, saves: 0 }])
  ex2(m.get('instagram:carousel')?.has('saves')).toBe(true)
  const f = av([{ platform: 'facebook', format: 'carousel', reach: 5, likes: 0 }])
  ex2(f.get('facebook:carousel')?.has('views')).toBe(false)
})
it2('TikTok and LinkedIn: a 0 is not "not given" (5 Nov 2026)', () => {
  const t = av([{ platform: 'tiktok', format: 'video', views: 10, shares: 0, saves: 0 }])
  ex2(t.get('tiktok:reel')?.has('shares')).toBe(true)
  const l = av([{ platform: 'linkedin', format: 'image', reach: 5, shares: 0 }])
  ex2(l.get('linkedin:image')?.has('shares')).toBe(true)
  ex2(l.get('linkedin:image')?.has('saves')).toBe(false)
})

/* 9 Dec 2026, Shan Personal (Instagram and Facebook only): the rule "use reach where there are no views" was only
   sent when a client also had TikTok or LinkedIn, so a Facebook Page of carousels was written up as "0 views". */
describe('the prompt says how to write a post that has reach and no view count, for every client', () => {
  const data = (platforms: string[]): ReportData => ({ clientId: 'c', clientName: 'X', industry: 'Finance', month: '2026-11', fetchedAt: 'x', platforms: platforms.map(p => ({ platform: p, handle: 'x', followers: { start: 1, end: 2 } })) as never, audience: null, gaps: [] })
  const user = (p: string[]) => reportPrompt({ data: data(p), objective: 'Growth', notes: '', shootConcepts: [], previousReport: null }).user
  it('Instagram and Facebook alone still get the rule', () => {
    expect(user(['instagram', 'facebook'])).toMatch(/never write "0 views"/i)
    expect(user(['instagram', 'facebook'])).toMatch(/videos and reels have views/i)
  })
  it('and it is said once, with TikTok or LinkedIn or without', () => {
    expect(user(['instagram', 'facebook', 'linkedin']).match(/never write "0 views"/gi)).toHaveLength(1)
  })
})
