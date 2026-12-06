import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'

/**
 * WHO HEARS ABOUT A LEAD ON A CLIENT'S AD — on the in-memory database with the
 * mailer's `notify` recorded, never sent. Nothing here reaches a real address.
 *
 * The owner, 7 Dec 2026: Joy is the quality reviewer, not the account manager.
 * "New lead for …" was 190 of her notifications in a month and none were hers.
 */

const h = vi.hoisted(() => ({ told: [] as Record<string, unknown>[] }))
vi.mock('../app/lib/mailer', () => ({
  notify: vi.fn(async (m: Record<string, unknown>) => { h.told.push(m); return 'sent' }),
}))

const { leadReceived } = await import('../app/lib/zernio-events')

const person = (id: string, role: string, quality_reviewer = false) =>
  ({ id, role, quality_reviewer, email: `${id}@x.invalid`, name: id, active_status: true })

let fake: ReturnType<typeof seedDb>
const seed = (team: ReturnType<typeof person>[], onClient: string[]) => {
  fake = seedDb({
    clients: [{ id: 'c1', name: 'ZZ TEST Client' }] as unknown as Row[],
    social_accounts: [{ id: 'acc-1', client_id: 'c1', platform: 'facebook', provider_account_id: 'prov-1', active: true }] as unknown as Row[],
    team_users: team as unknown as Row[],
    team_user_clients: onClient.map(id => ({ id: `${id}__c1`, team_user_id: id, client_id: 'c1' })) as unknown as Row[],
    notification_log: [],
  })
}
beforeEach(() => { h.told = [] })
afterEach(() => fake?.restore())

const lead = { kind: 'lead' as const, leadId: 'lead-1', accountId: 'prov-1', formName: 'Enquiry', fields: { name: 'A person' } }

describe('a lead on a client\'s ad', () => {
  it('reaches the account managers on the client, not the quality reviewer', async () => {
    seed([person('joy', 'super_admin', true), person('manal', 'account_manager')], ['joy', 'manal'])
    expect(await leadReceived(lead)).toBe(true)
    expect(h.told.map(t => t.recipientId)).toEqual(['manal'])
    expect(h.told[0]).toMatchObject({ eventType: 'social.lead.received', subject: 'New lead for ZZ TEST Client', bellOnly: true })
  })

  it('is never dropped: with only the quality reviewer on the client, the other super admins are told', async () => {
    seed([person('joy', 'super_admin', true), person('divina', 'super_admin')], ['joy'])
    expect(await leadReceived(lead)).toBe(true)
    expect(h.told.map(t => t.recipientId)).toEqual(['divina'])
  })
})
