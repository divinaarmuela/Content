import { describe, it, expect } from 'vitest'
import {
  applyEvent, campaignStats, handleWebhook, normaliseEvent, parseEvent, readEvents, sendStage,
  type TrackedSend, type WebhookDeps,
} from '@/app/lib/client-email-events-core'

const NOW = new Date('2026-12-21T00:00:00Z')
const SECRET = 'unit-test-only'
function send(over: Partial<TrackedSend> = {}): TrackedSend {
  return {
    id: 'c1__a@x.invalid', email: 'a@x.invalid', status: 'sent', sent_at: '2026-12-20T00:00:00.000Z', created_at: '2026-12-20T00:00:00.000Z',
    provider_id: 'P1', delivered_at: null, opened_at: null, open_count: null, clicked_at: null, click_count: null,
    bounce: null, bounce_reason: null, spam_at: null, ...over,
  }
}
function store(rows: TrackedSend[]) {
  const optouts: { email: string; source: string; reason: string }[] = []
  const deps: WebhookDeps = {
    async sendsFor() { return rows.map(r => ({ ...r })) },
    async update(id, patch) { Object.assign(rows.find(r => r.id === id)!, patch) },
    async optOut(email, source, reason) { optouts.push({ email, source, reason }) },
  }
  return { rows, optouts, deps }
}
const hook = (deps: WebhookDeps, body: unknown, opts: { key?: string | null; auth?: string; type?: string } = {}) =>
  handleWebhook({
    secret: SECRET, key: opts.key === undefined ? SECRET : opts.key, authorization: opts.auth ?? null,
    contentType: opts.type ?? 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body),
  }, deps, NOW)

describe('event names', () => {
  it('normalises SMTP2GO spellings', () => {
    expect(normaliseEvent('Delivered')).toBe('delivered')
    expect(normaliseEvent('opened')).toBe('open')
    expect(normaliseEvent('Link Clicked')).toBe(null)
    expect(normaliseEvent('click')).toBe('click')
    expect(normaliseEvent('Soft Bounce')).toBe('soft_bounce')
    expect(normaliseEvent('bounce', 'soft')).toBe('soft_bounce')
    expect(normaliseEvent('bounce', 'hard')).toBe('hard_bounce')
    expect(normaliseEvent('hard-bounce')).toBe('hard_bounce')
    expect(normaliseEvent('reject')).toBe('rejected')
    expect(normaliseEvent('spam')).toBe('spam')
    expect(normaliseEvent('processed')).toBe(null)
  })
})

describe('payloads', () => {
  it('reads JSON single, list, {events}, and form', () => {
    expect(readEvents('application/json', '{"event":"delivered","rcpt":"a@x.invalid"}')).toHaveLength(1)
    expect(readEvents('application/json', '[{"event":"open"},{"event":"click"}]')).toHaveLength(2)
    expect(readEvents('application/json', '{"events":[{"event":"open"}]}')).toHaveLength(1)
    expect(readEvents('application/x-www-form-urlencoded', 'event=delivered&rcpt=a%40x.invalid')).toEqual([{ event: 'delivered', rcpt: 'a@x.invalid' }])
    expect(readEvents('application/json', '{not json')).toEqual([])
  })
  it('parses time, id and reason', () => {
    const e = parseEvent({ event: 'bounce', bounce: 'hard', rcpt: 'A@X.invalid', email_id: 'P1', time: '2026-12-20T01:00:00Z', message: '550 no such user' }, NOW)!
    expect(e).toEqual({ kind: 'hard_bounce', email: 'a@x.invalid', providerId: 'P1', at: '2026-12-20T01:00:00.000Z', reason: '550 no such user' })
  })
})

describe('the webhook', () => {
  it('refuses a wrong or missing key with 403', async () => {
    const s = store([send()])
    expect((await hook(s.deps, { event: 'delivered', rcpt: 'a@x.invalid' }, { key: 'nope' })).status).toBe(403)
    expect((await hook(s.deps, { event: 'delivered', rcpt: 'a@x.invalid' }, { key: null })).status).toBe(403)
    const none = await handleWebhook({ secret: undefined, key: 'x', contentType: 'application/json', body: '{}' }, s.deps)
    expect(none.status).toBe(403)
    expect(s.rows[0].delivered_at).toBeNull()
  })
  it('accepts the key as a Bearer header', async () => {
    const s = store([send()])
    const r = await hook(s.deps, { event: 'delivered', rcpt: 'a@x.invalid', email_id: 'P1' }, { key: null, auth: `Bearer ${SECRET}` })
    expect(r.status).toBe(200)
    expect(s.rows[0].delivered_at).not.toBeNull()
  })
  it('ignores events for addresses we never sent (Martin, notifications)', async () => {
    const s = store([send()])
    const r = await hook(s.deps, [{ event: 'open', rcpt: 'stranger@y.invalid', email_id: 'OTHER' }, { event: 'open', rcpt: 'a@x.invalid', email_id: 'P1' }])
    expect(r.body).toMatchObject({ ok: true, recorded: 1, ignored: 1 })
  })
  it('falls back to the latest send to the address within 30 days', async () => {
    const s = store([send({ id: 'old', provider_id: null, sent_at: '2026-10-01T00:00:00Z' })])
    expect((await hook(s.deps, { event: 'open', rcpt: 'a@x.invalid' })).body.ignored).toBe(1)
    const t = store([send({ id: 'recent', provider_id: null })])
    expect((await hook(t.deps, { event: 'open', rcpt: 'a@x.invalid' })).body.recorded).toBe(1)
  })
  it('keeps the first open and counts every open; a repeat delivered changes nothing', async () => {
    const s = store([send()])
    await hook(s.deps, { event: 'delivered', rcpt: 'a@x.invalid', email_id: 'P1', time: '2026-12-20T01:00:00Z' })
    await hook(s.deps, { event: 'delivered', rcpt: 'a@x.invalid', email_id: 'P1', time: '2026-12-20T05:00:00Z' })
    await hook(s.deps, { event: 'open', rcpt: 'a@x.invalid', email_id: 'P1', time: '2026-12-20T02:00:00Z' })
    await hook(s.deps, { event: 'open', rcpt: 'a@x.invalid', email_id: 'P1', time: '2026-12-20T03:00:00Z' })
    expect(s.rows[0]).toMatchObject({ delivered_at: '2026-12-20T01:00:00.000Z', opened_at: '2026-12-20T02:00:00.000Z', open_count: 2 })
    expect(sendStage(s.rows[0])).toBe('Opened')
  })
  it('hard bounce and spam opt the address out; soft bounce does not', async () => {
    const s = store([send()])
    await hook(s.deps, { event: 'bounce', bounce: 'soft', rcpt: 'a@x.invalid', email_id: 'P1' })
    expect(s.optouts).toEqual([])
    await hook(s.deps, { event: 'bounce', bounce: 'hard', rcpt: 'a@x.invalid', email_id: 'P1', message: '550 5.1.1 user unknown' })
    expect(s.optouts[0]).toMatchObject({ email: 'a@x.invalid', source: 'bounce' })
    expect(sendStage(s.rows[0])).toBe('Bounced')
    await hook(s.deps, { event: 'spam', rcpt: 'a@x.invalid', email_id: 'P1' })
    expect(s.optouts[1]).toMatchObject({ source: 'spam' })
  })
  it('a rejection opts out only with a permanent reason', async () => {
    const s = store([send()])
    await hook(s.deps, { event: 'reject', rcpt: 'a@x.invalid', email_id: 'P1', message: 'temporarily deferred' })
    expect(s.optouts).toEqual([])
    expect(s.rows[0].bounce).toBe('rejected')
    await hook(s.deps, { event: 'reject', rcpt: 'a@x.invalid', email_id: 'P1', message: 'Recipient on suppression list' })
    expect(s.optouts).toHaveLength(1)
  })
  it('answers 200 on a bad payload', async () => {
    expect((await hook(store([]).deps, '{oops')).status).toBe(200)
  })
})

describe('stats', () => {
  it('counts and rates', () => {
    const st = campaignStats([
      send({ delivered_at: 'x', opened_at: 'x' }), send({ delivered_at: 'x' }), send({ bounce: 'hard' }), send({ status: 'failed' }),
    ])
    expect(st).toEqual({ sent: 3, delivered: 2, opened: 1, clicked: 0, bounced: 1, failed: 1, openRate: 50 })
    expect(applyEvent(send({ opened_at: null }), { kind: 'click', email: 'a', providerId: '', at: 't', reason: '' })).toMatchObject({ opened_at: 't', open_count: 1, click_count: 1 })
  })
})
