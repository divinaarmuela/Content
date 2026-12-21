import 'server-only'
import { randomUUID } from 'node:crypto'
import { DbError, NULL_ETAG, table } from '@/lib/db'
import type { Client, ClientContact, EmailCampaign, EmailOptout, EmailSend } from '@/lib/db-types'
import { aiClient, aiError, writerModel } from './ai-gateway'
import { sendCampaignEmail } from './mailer'
import { isTestClient } from './test-clients-core'
import {
  buildRecipients, contentProblem, emailKey, looksLikeEmail, normEmail, parseAiEmail, personalise, renderEmailHtml,
  WRITER_SYSTEM, type EmailContent, type EmailLook, type RecipientClient,
} from './client-email-core'
import { BATCH_CAP, runSends, unsubscribeUrl, type ChunkResult, type SendTarget } from './client-email-send-core'
import { campaignStats, sendStage, type CampaignStats, type ParsedEvent, type SendPatch, type TrackedSend } from './client-email-events-core'

/** The database and transport side of client emails; every rule is in client-email-core / client-email-send-core. */

const secret = () => process.env.CREDENTIALS_KEY ?? ''
export const appBase = () =>
  (process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'https://app.mdmmarketing.com.au').replace(/\/$/, '')

/** address → why it is never sent to again (link | bounce | spam | unsubscribe) */
export async function optedOutMap(): Promise<Map<string, string>> {
  const rows = await table<EmailOptout>('email_optouts').list({ fresh: true })
  return new Map(rows.map(r => [normEmail(r.email), r.source ?? 'link']))
}

export async function loadRecipients(): Promise<RecipientClient[]> {
  const [clients, contacts, out] = await Promise.all([
    table<Client>('clients').list(),
    table<ClientContact>('client_contacts').list(),
    optedOutMap(),
  ])
  return buildRecipients(clients, contacts, out, isTestClient)
}

export async function listCampaigns(): Promise<(Omit<EmailCampaign, 'html' | 'content'> & { stats: CampaignStats })[]> {
  const [rows, sends] = await Promise.all([
    table<EmailCampaign>('email_campaigns').list({ fresh: true }),
    table<EmailSend>('email_sends').list({ fresh: true }),
  ])
  return rows
    .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))
    .map(({ html: _h, content: _c, ...rest }) => ({ ...rest, stats: campaignStats(sends.filter(x => x.campaign_id === rest.id) as unknown as TrackedSend[]) }))
}

export async function getCampaign(id: string) {
  const c = await table<EmailCampaign>('email_campaigns').get(id, { fresh: true })
  if (!c) return null
  const sends = await table<EmailSend>('email_sends').list({ where: r => r.campaign_id === id, fresh: true })
  const recipients = sends
    .sort((a, b) => a.client_name.localeCompare(b.client_name) || a.email.localeCompare(b.email))
    .map(x => ({
      clientName: x.client_name, email: x.email, stage: sendStage(x as unknown as TrackedSend), error: x.error,
      sentAt: x.sent_at, deliveredAt: x.delivered_at, openedAt: x.opened_at, openCount: x.open_count ?? 0,
      clickedAt: x.clicked_at, bounceReason: x.bounce_reason,
    }))
  return { ...c, recipients }
}

export async function writeWithAi(brief: string): Promise<{ ok: true; content: EmailContent } | { ok: false; error: string }> {
  const b = brief.trim().slice(0, 4000)
  if (!b) return { ok: false, error: 'Say what the email is about first.' }
  try {
    const msg = await aiClient().messages.create({
      model: writerModel(),
      max_tokens: 2000,
      system: WRITER_SYSTEM,
      messages: [{ role: 'user', content: `What this email is about:\n${b}` }],
    })
    const text = msg.content.map(c => (c.type === 'text' ? c.text : '')).join('')
    return parseAiEmail(text)
  } catch (e) {
    return { ok: false, error: aiError(e, 'write the email') }
  }
}

/** Saves a contact onto the client record, so it is there next time. */
export async function addContact(clientId: string, name: string, email: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const e = normEmail(email)
  if (!looksLikeEmail(e)) return { ok: false, error: 'That email address does not look right.' }
  const client = await table<Client>('clients').get(clientId)
  if (!client) return { ok: false, error: 'Client not found.' }
  const contacts = await table<ClientContact>('client_contacts').list({ by: { client_id: clientId } })
  if (contacts.some(c => normEmail(c.email) === e)) return { ok: true }
  await table('client_contacts').insert({
    id: randomUUID(), client_id: clientId, name: name.trim().slice(0, 120) || '', role: '', email: e, phone: '',
    is_primary: !contacts.some(c => c.is_primary), notes: 'Added on the Client emails page',
  })
  return { ok: true }
}

const LOOKS: EmailLook[] = ['clean', 'bold', 'announcement']
export const asLook = (v: unknown): EmailLook => (LOOKS.includes(v as EmailLook) ? (v as EmailLook) : 'clean')

export function asContent(v: unknown): EmailContent {
  const o = (v ?? {}) as Record<string, unknown>
  const s = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '')
  return {
    subject: s(o.subject, 200), preheader: s(o.preheader, 250), heading: s(o.heading, 200),
    paragraphs: Array.isArray(o.paragraphs) ? o.paragraphs.slice(0, 20).map(p => s(p, 4000)) : [],
    ctaLabel: s(o.ctaLabel, 80) || undefined, ctaUrl: s(o.ctaUrl, 600) || undefined, signoff: s(o.signoff, 400),
  }
}

function renderFor(content: EmailContent, look: EmailLook, t: { email: string; firstName: string; clientName: string }) {
  const p = { firstName: t.firstName, business: t.clientName }
  return {
    subject: personalise(content.subject, p).replace(/[\r\n]+/g, ' ').trim(),
    html: renderEmailHtml(content, look, { ...p, unsubscribeUrl: unsubscribeUrl(appBase(), secret(), t.email) }),
    unsub: unsubscribeUrl(appBase(), secret(), t.email),
  }
}

export async function sendTest(to: string, content: EmailContent, look: EmailLook, sample: { firstName: string; clientName: string }) {
  const problem = contentProblem(content)
  if (problem) throw new Error(problem)
  const r = renderFor(content, look, { email: to, ...sample })
  await sendCampaignEmail({ to, subject: `[TEST] ${r.subject}`, html: r.html, unsubscribeUrl: r.unsub })
}

/** Creates the campaign row once (the id is the page's, so a retry lands on the same row). */
async function ensureCampaign(id: string, content: EmailContent, look: EmailLook, by: { id: string; name: string | null }, total: number) {
  await table<EmailCampaign>('email_campaigns').claim(id, cur => cur ? null : {
    id, created_at: new Date().toISOString(), subject: content.subject, look, content, sent_by: by.id,
    sent_by_name: by.name, sent_at: new Date().toISOString(), total, sent_count: 0, failed_count: 0, skipped_count: 0,
    html: renderEmailHtml(content, look, { firstName: '', business: '', unsubscribeUrl: `${appBase()}/api/email-unsubscribe` }),
  } as EmailCampaign)
}

async function recount(id: string) {
  const sends = await table<EmailSend>('email_sends').list({ where: r => r.campaign_id === id, fresh: true })
  const n = (s: string) => sends.filter(x => x.status === s).length
  await table<EmailCampaign>('email_campaigns').update(id, { sent_count: n('sent'), failed_count: n('failed'), skipped_count: n('skipped') })
}

export async function sendChunk(input: {
  campaignId: string; content: EmailContent; look: EmailLook; totalPlanned: number
  targets: SendTarget[]; by: { id: string; name: string | null }
}): Promise<ChunkResult & { dropped: number }> {
  const problem = contentProblem(input.content)
  if (problem) throw new Error(problem)
  if (!/^[a-z0-9-]{8,64}$/i.test(input.campaignId)) throw new Error('Bad campaign id')
  if (input.targets.length > BATCH_CAP) throw new Error(`At most ${BATCH_CAP} at a time`)
  // only addresses the cross-check would offer today: never an archived/test client's, never an unsubscribed one
  const allowed = new Map<string, string>()
  for (const r of await loadRecipients()) for (const a of r.addresses) if (a.flag === 'ok') allowed.set(`${r.clientId}|${a.email}`, r.clientName)
  const targets = input.targets
    .map(t => ({ ...t, email: normEmail(t.email) }))
    .filter(t => allowed.has(`${t.clientId}|${t.email}`))
    .map(t => ({ ...t, clientName: allowed.get(`${t.clientId}|${t.email}`)! }))

  await ensureCampaign(input.campaignId, input.content, input.look, input.by, input.totalPlanned)
  const sends = table<EmailSend>('email_sends')
  const out = await runSends(input.campaignId, targets, {
    async claim(id, row) {
      try {
        const res = await sends.compareAndSet(id, NULL_ETAG, { id, created_at: new Date().toISOString(), error: null, sent_at: null, ...row } as EmailSend)
        return res.ok
      } catch (e) {
        if (e instanceof DbError) return false
        throw e
      }
    },
    async mark(id, patch) { await sends.update(id, patch) },
    async release(id) { await sends.remove(id) },
    async isOptedOut(email) { return !!(await table<EmailOptout>('email_optouts').get(emailKey(email), { fresh: true })) },
    async send(t) {
      const r = renderFor(input.content, input.look, t)
      return sendCampaignEmail({ to: t.email, subject: r.subject, html: r.html, unsubscribeUrl: r.unsub })
    },
    pause: ms => new Promise(res => setTimeout(res, ms)),
  })
  const dropped = input.targets.length - targets.length
  await recount(input.campaignId)
  return { ...out, dropped }
}

export async function optOut(email: string, source: string, reason?: string): Promise<void> {
  const e = normEmail(email)
  const t = table<EmailOptout>('email_optouts')
  const existing = await t.get(emailKey(e), { fresh: true })
  // the first reason stands: a person who unsubscribed and later bounces stays "unsubscribed"
  if (existing) return
  await t.insert({ id: emailKey(e), email: e, source, reason: reason ?? null, created_at: new Date().toISOString() })
}

/** the webhook's store (client-email-events-core handleWebhook) */
export const webhookDeps = {
  async sendsFor(events: ParsedEvent[]): Promise<TrackedSend[]> {
    const ids = new Set(events.map(e => e.providerId).filter(Boolean))
    const emails = new Set(events.map(e => e.email))
    const rows = await table<EmailSend>('email_sends').list({ where: r => (!!r.provider_id && ids.has(r.provider_id)) || emails.has(r.email), fresh: true })
    return rows as unknown as TrackedSend[]
  },
  async update(id: string, patch: SendPatch) { await table<EmailSend>('email_sends').update(id, patch as Partial<EmailSend>) },
  async optOut(email: string, source: string, reason: string) { await optOut(email, source, reason) },
}
