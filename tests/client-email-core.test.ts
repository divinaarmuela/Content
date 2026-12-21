import { describe, it, expect } from 'vitest'
import { buildRecipients, defaultSelection, personalise, selectedSends, sendId, summaryLine } from '@/app/lib/client-email-core'
import { BATCH_CAP, isLimitError, runSends, signUnsubscribe, unsubscribeUrl, verifyUnsubscribe, type SendDeps } from '@/app/lib/client-email-send-core'

describe('personalisation', () => {
  it('fills first name and business, with fallbacks', () => {
    expect(personalise('Hi {first_name} at {business}', { firstName: 'Sam', business: 'Acme' })).toBe('Hi Sam at Acme')
    expect(personalise('Hi {first_name}', {})).toBe('Hi there')
  })
})

describe('the cross-check', () => {
  const clients = [
    { id: 'a', name: 'Alpha', status: 'active', email: 'office@alpha.com.au', contact_name: 'Office' },
    { id: 'b', name: 'Bravo', status: 'active', email: null },
    { id: 'c', name: 'Charlie', status: 'archived', email: 'c@charlie.com' },
    { id: 't', name: 'ZZ Test', status: 'active', email: 'z@test.com' },
    { id: 'd', name: 'Delta', status: 'active', email: null },
  ]
  const contacts = [
    { client_id: 'a', name: 'Sam Smith', email: 'Sam@Alpha.com.au', is_primary: true },
    { client_id: 'a', name: 'Office', email: 'office@alpha.com.au' }, // same as the client record → once
    { client_id: 'b', name: 'Sam Smith', email: 'sam@alpha.com.au' }, // also under Alpha → duplicate
    { client_id: 'b', name: 'Gone', email: 'gone@bravo.com' },
    { client_id: 'b', name: 'Typo', email: 'typo@bravo' },
  ]
  const rows = buildRecipients(clients, contacts, new Map([['gone@bravo.com', 'link']]), id => id === 't')
  it('excludes archived and test clients, and flags missing email', () => {
    expect(rows.map(r => r.clientName)).toEqual(['Alpha', 'Bravo', 'Delta'])
    expect(rows.find(r => r.clientId === 'd')!.noEmail).toBe(true)
  })
  it('shows bounced and spam opt-outs by name', () => {
    const r = buildRecipients([{ id: 'x', name: 'X', email: 'b@x.com' }, { id: 'y', name: 'Y', email: 's@y.com' }], [], new Map([['b@x.com', 'bounce'], ['s@y.com', 'spam']]), () => false)
    expect(r.map(c => c.addresses[0].flag)).toEqual(['bounced', 'spam'])
  })
  it('flags duplicate, unsubscribed and invalid', () => {
    const a = rows.find(r => r.clientId === 'a')!.addresses
    expect(a.map(x => x.email)).toEqual(['sam@alpha.com.au', 'office@alpha.com.au'])
    expect(a[0].firstName).toBe('Sam')
    const b = Object.fromEntries(rows.find(r => r.clientId === 'b')!.addresses.map(x => [x.email, x.flag]))
    expect(b).toEqual({ 'sam@alpha.com.au': 'duplicate', 'gone@bravo.com': 'unsubscribed', 'typo@bravo': 'invalid' })
  })
  it('sends once per address and only to ok ones, even if a flagged key is selected', () => {
    const keys = [...defaultSelection(rows), 'b|sam@alpha.com.au', 'b|gone@bravo.com']
    const s = selectedSends(rows, keys)
    expect(s.map(x => x.email)).toEqual(['sam@alpha.com.au', 'office@alpha.com.au'])
    expect(summaryLine(s)).toBe('This goes to 2 people at 1 client')
  })
})

describe('unsubscribe token', () => {
  it('signs and verifies, case-insensitive on the address; refuses forgeries', () => {
    const t = signUnsubscribe('k', 'A@B.com')
    expect(verifyUnsubscribe('k', 'a@b.com', t)).toBe(true)
    expect(verifyUnsubscribe('k', 'c@b.com', t)).toBe(false)
    expect(verifyUnsubscribe('other', 'a@b.com', t)).toBe(false)
    expect(verifyUnsubscribe('', 'a@b.com', t)).toBe(false)
    expect(verifyUnsubscribe('k', 'a@b.com', 'x')).toBe(false)
    expect(unsubscribeUrl('https://x/', 'k', 'a@b.com')).toBe(`https://x/api/email-unsubscribe?e=a%40b.com&t=${t}`)
  })
})

describe('idempotent send', () => {
  function fakeStore(opted: string[] = [], failFor = '') {
    const rows = new Map<string, Record<string, unknown>>()
    const sent: string[] = []
    const deps: SendDeps = {
      async claim(id, row) { if (rows.has(id)) return false; rows.set(id, { ...row }); return true },
      async mark(id, patch) { rows.set(id, { ...rows.get(id), ...patch }) },
      async release(id) { rows.delete(id) },
      async isOptedOut(e) { return opted.includes(e) },
      async send(t) { if (t.email === failFor) throw new Error('boom'); sent.push(t.email) },
      async pause() {},
    }
    return { rows, sent, deps }
  }
  const T = (email: string) => ({ clientId: 'a', clientName: 'Alpha', email, firstName: '' })
  it('a second attempt (double-click, retry) never resends', async () => {
    const s = fakeStore()
    const first = await runSends('camp1', [T('a@x.invalid'), T('b@x.invalid')], s.deps)
    const second = await runSends('camp1', [T('A@x.invalid'), T('b@x.invalid')], s.deps)
    expect(first.results.map(r => r.status)).toEqual(['sent', 'sent'])
    expect(second.results.map(r => r.status)).toEqual(['skipped', 'skipped'])
    expect(s.sent).toEqual(['a@x.invalid', 'b@x.invalid'])
    expect(s.rows.get(sendId('camp1', 'a@x.invalid'))!.status).toBe('sent')
  })
  it('two at once send once', async () => {
    const s = fakeStore()
    await Promise.all([runSends('c', [T('a@x.invalid')], s.deps), runSends('c', [T('a@x.invalid')], s.deps)])
    expect(s.sent).toEqual(['a@x.invalid'])
  })
  it('skips the unsubscribed and records a failure', async () => {
    const s = fakeStore(['o@x.invalid'], 'f@x.invalid')
    const r = await runSends('c', [T('o@x.invalid'), T('f@x.invalid')], s.deps)
    expect(r.results).toEqual([{ email: 'o@x.invalid', status: 'skipped', error: 'Unsubscribed' }, { email: 'f@x.invalid', status: 'failed', error: 'boom' }])
    expect(s.sent).toEqual([])
  })
  it('stops the chunk at a sending limit and leaves the rest for Continue', async () => {
    const s = fakeStore()
    let n = 0
    s.deps.send = async t => { if (++n === 2) throw new Error('SMTP2GO: ["Hourly sending limit exceeded"]'); s.sent.push(t.email); return 'id' + n }
    const r = await runSends('c', [T('a@x.invalid'), T('b@x.invalid'), T('c@x.invalid')], s.deps)
    expect(r).toMatchObject({ limitHit: true, unsent: 2 })
    expect(r.results.map(x => x.status)).toEqual(['sent'])
    expect(s.rows.has(sendId('c', 'b@x.invalid'))).toBe(false) // released, not marked failed
    expect(s.rows.get(sendId('c', 'a@x.invalid'))!.provider_id).toBe('id1')
    s.deps.send = async t => { s.sent.push(t.email); return null }
    const again = await runSends('c', [T('a@x.invalid'), T('b@x.invalid'), T('c@x.invalid')], s.deps)
    expect(again.results.map(x => x.status)).toEqual(['skipped', 'sent', 'sent'])
    expect(s.sent).toEqual(['a@x.invalid', 'b@x.invalid', 'c@x.invalid'])
    expect(isLimitError('Invalid recipient')).toBe(false)
  })
  it('caps a request at 50', () => { expect(BATCH_CAP).toBe(50) })
  it('refuses more than the cap in one request', async () => {
    await expect(runSends('c', Array.from({ length: BATCH_CAP + 1 }, (_, i) => T(`${i}@x.invalid`)), fakeStore().deps)).rejects.toThrow()
  })
})

import { previewIndex, previewLabel, searchSends, stepPreview, type PlannedSend } from '@/app/lib/client-email-core'
import { renderDesignHtml, BUILT_IN_TEMPLATES } from '@/app/lib/email-design-core'

describe('Preview as — every ticked person', () => {
  const list: PlannedSend[] = [
    { clientId: 'a', clientName: 'Acme Cafe', email: 'sam@acme.invalid', firstName: 'Sam', name: 'Sam Smith' },
    { clientId: 'b', clientName: 'TKBG', email: 'justin@tkbg.invalid', firstName: 'Justin', name: 'Justin Engelke' },
    { clientId: 'c', clientName: 'Cafe C', email: 'info@c.invalid', firstName: '', name: '' },
  ]
  it('labels each person', () => {
    expect(previewLabel(list[1])).toBe('TKBG · Justin Engelke · justin@tkbg.invalid')
    expect(previewLabel(list[2])).toBe('Cafe C · info@c.invalid')
  })
  it('steps with wrap-around', () => {
    expect(stepPreview(0, 1, 3)).toBe(1)
    expect(stepPreview(2, 1, 3)).toBe(0)
    expect(stepPreview(0, -1, 3)).toBe(2)
    expect(stepPreview(0, 1, 0)).toBe(0)
  })
  it('defaults to the first ticked, and falls back when the chosen one is unticked', () => {
    expect(previewIndex(list, null)).toBe(0)
    expect(previewIndex(list, 'justin@tkbg.invalid')).toBe(1)
    expect(previewIndex(list, 'gone@x.invalid')).toBe(0)
  })
  it('searches by client, name or address', () => {
    expect(searchSends(list, 'engelke').map(s => s.email)).toEqual(['justin@tkbg.invalid'])
    expect(searchSends(list, ' ')).toHaveLength(3)
  })
  it('each person gets their own name and business in the email', () => {
    const d = BUILT_IN_TEMPLATES[2].design
    const html = (s: PlannedSend) => renderDesignHtml(d, { subject: 's', preheader: 'p', firstName: s.firstName, business: s.clientName, unsubscribeUrl: 'https://u' })
    expect(html(list[1])).toContain('Hi Justin,')
    expect(html(list[1])).toContain('What it means for TKBG')
    expect(html(list[2])).toContain('Hi there,')
    expect(html(list[0])).not.toContain('Justin')
  })
})
