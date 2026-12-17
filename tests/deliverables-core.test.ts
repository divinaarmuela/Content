import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  cleanDeliverablesPatch, cleanPackages, countFrom, deliverableRows, matchesDeliverable, mayEditDeliverables, packageName, packageOptions,
  packageTone, readDeliverables,
} from '../app/lib/deliverables-core'

describe('the deliverables sheet (the owner, 17 Dec 2026)', () => {
  it('everyone reads; a super admin changes any row, an account manager only their own clients', () => {
    expect(mayEditDeliverables('super_admin', null, 'c1')).toBe(true)
    expect(mayEditDeliverables('account_manager', ['c1'], 'c1')).toBe(true)
    expect(mayEditDeliverables('account_manager', ['c1'], 'c2')).toBe(false)
    for (const role of ['scheduler', 'editor', 'quality_checker', 'general', 'client', null]) {
      expect(mayEditDeliverables(role, ['c1'], 'c1')).toBe(false)
    }
  })

  it('the server checks who is asking before it writes, and anyone on the team may read', () => {
    const route = readFileSync('app/api/website/clients/deliverables/route.ts', 'utf8')
    expect(route).toContain("const me = await requireRole('scheduler')")
    expect(route).toContain("const me = await requireRole('account_manager')")
    expect(route).toContain('if (!mayEditDeliverables(me.role, mine, clientId)) {')
    expect(route.indexOf('if (!mayEditDeliverables(me.role, mine, clientId)) {')).toBeLessThan(route.indexOf('.upsert('))
  })

  it('a count is a whole number from 0, or empty', () => {
    expect(countFrom('')).toBeNull()
    expect(countFrom(' 12 ')).toBe(12)
    expect(countFrom('0')).toBe(0)
    expect(countFrom('1.5')).toBeUndefined()
    expect(countFrom('-3')).toBeUndefined()
    expect(countFrom('twelve')).toBeUndefined()
  })

  it('takes a good change and trims it', () => {
    expect(cleanDeliverablesPatch({ reels: 8, ads: true, notes: '  1 reel a week  ', packages: ['SMM', 'Content Creation'] }))
      .toEqual({ ok: true, patch: { reels: 8, ads: true, notes: '1 reel a week', packages: ['Content Creation', 'SMM'] } })
    expect(cleanDeliverablesPatch({ linkedin: '', blog: null, ads: null })).toEqual({ ok: true, patch: { linkedin: null, blog: null, ads: null } })
  })

  it('refuses a column that is not on the sheet, a wrong kind, or nothing at all', () => {
    for (const bad of [{ id: 'x' }, { client_id: 'other' }, { reels: '8' }, { reels: -1 }, { reels: 1.5 }, { ads: 'yes' }, { packages: [''] }, { packages: ['x'.repeat(31)] }, { packages: 'SMM' }, { packages: Array.from({ length: 9 }, (_, i) => 'P' + i) }, { notes: 5 }, {}, null, 'x', []]) {
      expect(cleanDeliverablesPatch(bad).ok).toBe(false)
    }
    expect(cleanDeliverablesPatch({ notes: 'x'.repeat(2001) }).ok).toBe(false)
  })

  it('reads a stored row without trusting it', () => {
    expect(readDeliverables(undefined)).toEqual({ ads: null, reels: null, graphics: null, stories: null, blog: null, linkedin: null, assigned_to: null, scheduler: null, notes: null, packages: [] })
    expect(readDeliverables({ ads: false, reels: 16, linkedin: '12 (3/week)', packages: { 0: 'Ads', 1: 7 } }))
      .toMatchObject({ ads: false, reels: 16, linkedin: '12 (3/week)', packages: ['Ads'] })
    expect(cleanPackages(['SMM', 'SMM', 'Project-based'])).toEqual(['SMM', 'Project-based'])
  })

  it('lists every client that is not archived, active first, A to Z, with their row or an empty one', () => {
    const rows = deliverableRows(
      [{ id: 'p', name: 'Zed', status: 'prospect' }, { id: 'b', name: 'basfoods', status: 'active' }, { id: 'x', name: 'Old', status: 'archived' }, { id: 'a', name: 'Alia', status: 'active' }],
      [{ id: 'b', reels: 8 } as { id: string }],
      id => id === 'b',
    )
    expect(rows.map(r => r.name)).toEqual(['Alia', 'basfoods', 'Zed'])
    expect(rows[1]).toMatchObject({ client_id: 'b', reels: 8, can_edit: true })
    expect(rows[0]).toMatchObject({ reels: null, can_edit: false })
    expect(matchesDeliverable(rows[1], 'BAS')).toBe(true)
    expect(matchesDeliverable(rows[1], 'manal')).toBe(false)
  })

  it('is the Clients page’s second tab, and loads with one request and no live listener', () => {
    const page = readFileSync('app/dashboard/clients/page.tsx', 'utf8')
    expect(page).toContain("{tab === 'deliverables' && <Deliverables />}")
    const sheet = readFileSync('app/dashboard/clients/Deliverables.tsx', 'utf8')
    expect(sheet).not.toMatch(/useTable|useRow|onValue/)
    expect(sheet).toContain('const Row = memo(')
  })

  it('a package that is not on the list can be typed, wears one colour, and is offered on every row after', () => {
    expect(cleanDeliverablesPatch({ packages: ['  Email   Marketing ', 'smm'] })).toEqual({ ok: true, patch: { packages: ['SMM', 'Email Marketing'] } })
    expect(packageName('content creation')).toBe('Content Creation')
    expect(cleanPackages(['Website', 'website', 'WEBSITE'])).toEqual(['Website'])
    // the starting four keep their colours; a new one always gets the same one
    expect([packageTone('Content Creation'), packageTone('SMM'), packageTone('Ads'), packageTone('Project-based')]).toEqual(['green', 'red', 'amber', 'grey'])
    expect(packageTone('Email Marketing')).toBe(packageTone('  email marketing '))
    expect(packageOptions([{ packages: ['SMM', 'Website'] }, { packages: ['Email Marketing', 'website'] }, {}]))
      .toEqual(['Content Creation', 'SMM', 'Ads', 'Project-based', 'Email Marketing', 'Website'])
  })
})
