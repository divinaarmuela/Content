import { describe, expect, it } from 'vitest'
import { crmCompanies, crmDeals, crmPeople, crmStageOf, crmTimeline, mayUseCrm, CRM_STAGES } from '../app/lib/crm-core'

/**
 * THE CRM, the pure half (the owner, 8 Dec 2026: "I just want CRM … AI scan to work robustly across emails, move into
 * one contact timeline"). One person however they reached us, one timeline across every channel, and the four pages
 * drawn from it: Inbox, Contacts, Companies, Deals.
 */

const prospect = (over: Record<string, unknown> = {}) => ({
  id: 'pr1', business: 'Sample Beauty Co', contact_name: 'Sam Lee', email: null, instagram: 'sam_lee', website: 'https://samplebeauty.example',
  phone: null, stage: 'qualified', owner_id: 'u1', deal_value: 4800, lead_id: null, client_id: null, not_now_at: null,
  created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-30T00:00:00Z', source: 'organic_social', ...over,
})
const lead = (over: Record<string, unknown> = {}) => ({
  id: 'ld1', fname: 'Lucy', lname: 'Brown', email: 'lucy@venue.example', phone: '0400 000 000', biz: 'Sample Venue Co',
  stage: null, owner_id: null, deal_value: null, source: 'web_form', created_at: '2026-11-10T00:00:00Z', need: 'Event video', not_now_at: null, ...over,
})
const pev = (over: Record<string, unknown>) => ({ id: 'e', prospect_id: 'pr1', kind: 'note', at: '2026-11-21T00:00:00Z', source: 'agent', detail: '', confidence: null, confirmed: true, ...over })

describe('who a person is', () => {
  it('a prospect and a lead are each one person, named and filed under their business', () => {
    const people = crmPeople({ prospects: [prospect()], leads: [lead()] })
    expect(people.map(p => [p.name, p.company])).toEqual([['Sam Lee', 'Sample Beauty Co'], ['Lucy Brown', 'Sample Venue Co']])
    expect(people[0].id).toBe('p_pr1')
    expect(people[1].id).toBe('l_ld1')
  })
  it('a prospect brought from a lead, or sharing its email, is the SAME person, not two', () => {
    const linked = crmPeople({ prospects: [prospect({ lead_id: 'ld1' })], leads: [lead()] })
    expect(linked).toHaveLength(1)
    expect(linked[0]).toMatchObject({ prospectId: 'pr1', leadId: 'ld1', email: 'lucy@venue.example', instagram: 'sam_lee' })
    const sameEmail = crmPeople({ prospects: [prospect({ email: 'LUCY@venue.example ' })], leads: [lead()] })
    expect(sameEmail).toHaveLength(1)
  })
  it('a prospect with no person named goes by its business, and a lead with no business has none', () => {
    const [p] = crmPeople({ prospects: [prospect({ contact_name: null })], leads: [] })
    expect(p.name).toBe('Sample Beauty Co')
    const [l] = crmPeople({ prospects: [], leads: [lead({ biz: null })] })
    expect(l.company).toBeNull()
  })
})

describe('the four stages', () => {
  it('every stage of both old pipelines lands in one of New, In talks, Proposal sent, Won', () => {
    expect(CRM_STAGES.map(s => s.label)).toEqual(['New', 'In talks', 'Proposal sent', 'Won'])
    expect(crmStageOf({ kind: 'prospect', stage: 'target' })).toBe('new')
    expect(crmStageOf({ kind: 'prospect', stage: 'engaged' })).toBe('talks')
    expect(crmStageOf({ kind: 'prospect', stage: 'deposit_sent' })).toBe('proposal')
    expect(crmStageOf({ kind: 'prospect', stage: 'signed' })).toBe('won')
    expect(crmStageOf({ kind: 'lead', stage: null })).toBe('new')
    expect(crmStageOf({ kind: 'lead', stage: 'qualified' })).toBe('talks')
    expect(crmStageOf({ kind: 'lead', stage: 'walkthrough' })).toBe('proposal')
    expect(crmStageOf({ kind: 'lead', stage: 'delivered' })).toBe('won')
    // set aside for now: off the board, still a contact
    expect(crmStageOf({ kind: 'prospect', stage: 'engaged', notNow: true })).toBe('lost')
  })
})

describe('one timeline, every channel', () => {
  const p = crmPeople({ prospects: [prospect({ lead_id: 'ld1' })], leads: [lead()] })[0]
  const events = [
    pev({ id: 'a', kind: 'outreach_sent', at: '2026-11-21T01:00:00Z', detail: 'MD Media sent its first DM. “Hey thanks for following” — from an Instagram DM (@mdmedia._) · 90% sure' }),
    pev({ id: 'b', kind: 'reply', at: '2026-11-22T01:00:00Z', detail: 'Sam asked for ad examples. “Do you have examples?” — from an Instagram DM (@sam_lee) · 85% sure', confidence: 0.85 }),
    pev({ id: 'c', kind: 'call_booked', at: '2026-11-23T01:00:00Z', source: 'system', detail: 'Booked a discovery call' }),
    pev({ id: 'x', prospect_id: 'someone-else', kind: 'reply', at: '2026-11-24T01:00:00Z', detail: 'not theirs' }),
  ]
  const leadEvents = [{ id: 'f', lead_id: 'ld1', at: '2026-11-10T00:00:00Z', kind: 'form', title: 'Filled in the website form', detail: null }]
  const emails = [
    { id: 'm1', lead_id: 'ld1', from_email: 'lucy@venue.example', subject: 'Re: proposal', received_at: '2026-11-25T01:00:00Z', mailbox: 'hello@md.example' },
    { id: 'm2', lead_id: null, from_email: 'Lucy@Venue.example', subject: 'One more question', received_at: '2026-11-26T01:00:00Z', mailbox: 'hello@md.example' },
    { id: 'm3', lead_id: null, from_email: 'stranger@other.example', subject: 'not theirs', received_at: '2026-11-27T01:00:00Z' },
  ]
  const tl = crmTimeline(p, { prospectEvents: events, leadEvents, emails })

  it('is in date order, oldest first, and holds only this person', () => {
    expect(tl.map(e => e.id)).toEqual(['le_f', 'pe_a', 'pe_b', 'pe_c', 'em_m1', 'em_m2'])
  })
  it('names the channel and which way each message went', () => {
    expect(tl.map(e => [e.channel, e.direction])).toEqual([
      ['Form', 'in'], ['Instagram', 'out'], ['Instagram', 'in'], ['Booking', 'none'], ['Email', 'in'], ['Email', 'in'],
    ])
  })
  it('a message whose line does not name its channel is on the one they are reached on, and their own name is not a company', () => {
    const [solo] = crmPeople({ prospects: [prospect({ business: 'Sam Lee' })], leads: [] })
    expect(solo.company).toBeNull()
    const dm = crmTimeline(solo, { prospectEvents: [pev({ id: 'q', kind: 'reply', detail: 'They wrote to us first: “Hey!”' })] })
    expect(dm[0].channel).toBe('Instagram')
    const mail = crmTimeline({ ...solo, email: 'sam@x.example' }, { prospectEvents: [pev({ id: 'q', kind: 'reply', detail: 'They wrote to us first: “Hey!”' })] })
    expect(mail[0].channel).toBe('Email')
  })
  it('says when the scan filed it, and how sure it was', () => {
    expect(tl[2].filedBy).toBe('Filed by the AI scan · 85% sure')
    expect(tl[3].filedBy).toBeNull()
  })
  it('a person waits on a reply when the last message either way was theirs', () => {
    const [waiting] = crmPeople({ prospects: [prospect({ lead_id: 'ld1' })], leads: [lead()], prospectEvents: events, leadEvents, emails })
    expect(waiting.needsReply).toBe(true)
    expect(waiting.lastChannel).toBe('Email')
    expect(waiting.lastAt).toBe('2026-11-26T01:00:00Z')
    const answered = [...events, pev({ id: 'd', kind: 'follow_up', at: '2026-11-28T01:00:00Z', detail: 'We replied — from an Instagram DM (@mdmedia._)' })]
    const [done] = crmPeople({ prospects: [prospect({ lead_id: 'ld1' })], leads: [lead()], prospectEvents: answered, leadEvents, emails })
    expect(done.needsReply).toBe(false)
  })
  it('an email the scanner only logged does not say they are waiting: it never sees our side of it', () => {
    const quiet = events.filter(e => e.kind !== 'reply')   // we reached out, a call was booked, then they emailed
    const [p2] = crmPeople({ prospects: [prospect({ lead_id: 'ld1' })], leads: [lead()], prospectEvents: quiet, leadEvents: [], emails })
    expect(p2.lastChannel).toBe('Email')
    expect(p2.needsReply).toBe(false)
  })
  it('the newest activity is first in the list of people', () => {
    const people = crmPeople({
      prospects: [prospect()], leads: [lead()],
      prospectEvents: [pev({ id: 'z', kind: 'reply', at: '2026-12-01T00:00:00Z', detail: 'x — from an Instagram DM (@sam_lee)' })],
    })
    expect(people.map(p2 => p2.id)).toEqual(['p_pr1', 'l_ld1'])
  })
})

describe('companies and deals', () => {
  const people = crmPeople({
    prospects: [prospect(), prospect({ id: 'pr2', business: 'sample beauty co ', contact_name: 'Kim Roe', instagram: 'kim', deal_value: null, stage: 'engaged' })],
    leads: [lead(), lead({ id: 'ld2', biz: null, fname: 'Ana', lname: '', email: 'ana@gmail.com' })],
  })
  it('people of the same business sit under one company; a person with none is not invented one', () => {
    const companies = crmCompanies(people)
    expect(companies.map(c => [c.name, c.people.length])).toEqual([['Sample Beauty Co', 2], ['Sample Venue Co', 1]])
    expect(companies[0].value).toBe(4800)
  })
  it('the board has the four stages, and a person set aside is on none of them', () => {
    const board = crmDeals([...people, ...crmPeople({ prospects: [prospect({ id: 'pr3', not_now_at: '2026-12-01T00:00:00Z' })], leads: [] })])
    expect(board.map(c => [c.label, c.people.length])).toEqual([['New', 2], ['In talks', 2], ['Proposal sent', 0], ['Won', 0]])
  })
})

describe('who may open the CRM (the owner, 8 Dec 2026: "only super admins can see, except Yusuf")', () => {
  it('a super admin may, any other role may not, and the one named super admin may not', () => {
    const blocked = ['u-yusuf']
    expect(mayUseCrm({ id: 'u1', role: 'super_admin', active_status: true }, blocked)).toBe(true)
    expect(mayUseCrm({ id: 'u2', role: 'account_manager', active_status: true }, blocked)).toBe(false)
    expect(mayUseCrm({ id: 'u-yusuf', role: 'super_admin', active_status: true }, blocked)).toBe(false)
    expect(mayUseCrm({ id: 'u3', role: 'super_admin', active_status: false }, blocked)).toBe(false)
    expect(mayUseCrm(null, blocked)).toBe(false)
  })
})
