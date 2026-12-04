import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { mayScheduleForClients } from '../app/lib/identity-core'

describe('who may be picked under "Who schedules for this client" (the owner, 4 Dec 2026)', () => {
  it('anyone on the team can be picked, whatever their role ("I just want to be able to pick anyone")', () => {
    for (const role of ['scheduler', 'general', 'super_admin', 'account_manager', 'editor', 'quality_checker']) {
      expect(mayScheduleForClients({ role, active_status: true }), role).toBe(true)
    }
  })
  it('the client page adds anyone the same way an account manager is added: Add at the top right, tiles, Assign', () => {
    const card = readFileSync('app/dashboard/clients/[id]/ManagersCard.tsx', 'utf8')
    expect(card).toContain('onClick={() => setAddingScheduler(true)} data-add-scheduler')
    expect(card).toContain('{otherSchedulers.map(e => (')
    expect(card).not.toContain('<select')
  })
  it('a tick taken off removes a scheduler from the list: a test account', () => {
    expect(mayScheduleForClients({ role: 'scheduler', active_status: true, client_scheduler: false })).toBe(false)
  })
  it('never a client account, never somebody who is not active', () => {
    expect(mayScheduleForClients({ role: 'client', active_status: true, client_scheduler: true })).toBe(false)
    expect(mayScheduleForClients({ role: 'scheduler', active_status: false, client_scheduler: true })).toBe(false)
  })
  it('the client page lists and saves by that rule, and the Team page has the tick', () => {
    const route = readFileSync('app/api/clients/[id]/managers/route.ts', 'utf8')
    expect(route).toContain('where: r => mayScheduleForClients(r),')
    expect(route).toContain('r.active_status && mayScheduleForClients(r) })')
    expect(readFileSync('app/api/team/[id]/route.ts', 'utf8')).toContain("if (typeof body.client_scheduler === 'boolean') patch.client_scheduler = body.client_scheduler")
    expect(readFileSync('app/dashboard/team/page.tsx', 'utf8')).toContain('id="edit-client-scheduler"')
  })
})
