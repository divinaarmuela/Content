import 'server-only'
import { randomUUID } from 'node:crypto'
import { DbError, NULL_ETAG, table } from '@/lib/db'
import type { Client, ClientContact, EmailCampaign, EmailOptout, EmailSend, EmailTemplate } from '@/lib/db-types'
import Anthropic from '@anthropic-ai/sdk'
import { aiClient, aiError, writerModel } from './ai-gateway'
import { designEmail, editEmail, type AnyBlock, type DesignAnswer, type EditAnswer, type OnStep, type RedesignOpts } from './email-ai-core'
import { keepStockPhoto, searchStock, stockConfigured } from './email-photos'
import { sendCampaignEmail } from './mailer'
import { isTestClient } from './test-clients-core'
import {
  buildRecipients, emailKey, looksLikeEmail, normEmail, personalise, type RecipientClient,
} from './client-email-core'
import {
  WORDS_SYSTEM, designWords, docProblem, fromTemplate, parseAiWords, renderDesignHtml,
  sanitizeDoc, toTemplate, type Design, type EmailDoc,
} from './email-design-core'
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

async function askAi(system: string, user: string): Promise<string> {
  const msg = await aiClient().messages.create({ model: writerModel(), max_tokens: 6000, system, messages: [{ role: 'user', content: user }] })
  return msg.content.map(c => (c.type === 'text' ? c.text : '')).join('')
}

/** THE EMAIL DESIGNER IS ALWAYS CLAUDE, with web search (the owner, 21 Dec 2026: "find inspos online") — Anthropic
 *  directly on ANTHROPIC_API_KEY, never the gateway's other models. Without that key: the usual AI, no search. */
export const EMAIL_DESIGN_MODEL = 'claude-opus-5-5'
function directClaude(): Anthropic | null {
  const k = (process.env.ANT_API_KEY || process.env.ANTHROPIC_API_KEY)?.trim()
  return k ? new Anthropic({ apiKey: k }) : null
}

async function claudeWithSearch(client: Anthropic, system: string, user: string, on?: (b: AnyBlock) => void): Promise<AnyBlock[]> {
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: user }]
  const all: AnyBlock[] = []
  // a server tool may pause a long turn; hand it back to carry on (a few times at most)
  for (let i = 0; i < 4; i++) {
    // streamed, so each search shows on the page the moment Claude makes it
    const stream = client.messages.stream({
      model: EMAIL_DESIGN_MODEL, max_tokens: 8000, system, messages,
      tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 5, allowed_callers: ['direct'] }],
    })
    if (on) stream.on('contentBlock', b => on(b as unknown as AnyBlock))
    const msg = await stream.finalMessage()
    all.push(...(msg.content as unknown as AnyBlock[]))
    if (msg.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content: msg.content })
  }
  return all
}

/** "Design with AI" and "Change the design": a whole design (JSON, never HTML), then licensed photos for its slots. */
function aiDeps() {
  const claude = directClaude()
  return {
    search: claude ? (system: string, user: string, on?: (b: AnyBlock) => void) => claudeWithSearch(claude, system, user, on) : null,
    plain: askAi,
    photos: stockConfigured() ? { search: searchStock, keep: keepStockPhoto } : null,
  }
}

export async function designWithAi(brief: string, opts: { different?: Design | null } & RedesignOpts = {}, onStep?: OnStep): Promise<DesignAnswer> {
  try {
    return await designEmail(brief, opts.different ?? null, aiDeps(), onStep, { keepPhotos: opts.keepPhotos, keepWords: opts.keepWords })
  } catch (e) { return { ok: false, error: aiError(e, 'design the email') } }
}

/** "Ask AI to change it": only what the instruction asks changes (email-edit-core holds it to that). */
export async function editWithAi(current: EmailDoc, instruction: string, onStep?: OnStep): Promise<EditAnswer> {
  try { return await editEmail(current, instruction, aiDeps(), onStep) } catch (e) { return { ok: false, error: aiError(e, 'change the email') } }
}

/** "Write the words with AI": the layout stays exactly as it is; only the words change. */
export async function wordsWithAi(brief: string, design: Design) {
  const b = brief.trim().slice(0, 4000)
  if (!b) return { ok: false as const, error: 'Say what the email is about first.' }
  const user = `New brief:\n${b}\n\nThe layout (keep every block, same order, same type):\n${JSON.stringify(designWords(design))}`
  try { return parseAiWords(await askAi(WORDS_SYSTEM, user), design) } catch (e) { return { ok: false as const, error: aiError(e, 'write the words') } }
}

// ---- templates ----
export async function listTemplates() {
  const rows = await table<EmailTemplate>('email_templates').list({ fresh: true })
  return rows.sort((a, b) => a.name.localeCompare(b.name)).map(r => ({ id: r.id, name: r.name, design: fromTemplate(r), created_by_name: r.created_by_name }))
}
export async function saveTemplate(name: string, design: unknown, by: { id: string; name: string | null }) {
  const t = toTemplate(name, design as Design)
  return table<EmailTemplate>('email_templates').insert({ id: randomUUID(), name: t.name, design: t.design, created_by: by.id, created_by_name: by.name } as EmailTemplate)
}
export async function renameTemplate(id: string, name: string) {
  const n = name.trim().slice(0, 80)
  if (!n) throw new Error('Give the template a name.')
  if (!(await table<EmailTemplate>('email_templates').update(id, { name: n }))) throw new Error('Template not found.')
}
export async function deleteTemplate(id: string) { await table('email_templates').remove(id) }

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

export const asDoc = (v: unknown): EmailDoc => sanitizeDoc(v)

function renderFor(doc: EmailDoc, t: { email: string; firstName: string; clientName: string }) {
  const p = { firstName: t.firstName, business: t.clientName }
  const unsub = unsubscribeUrl(appBase(), secret(), t.email)
  return {
    subject: personalise(doc.subject, p).replace(/[\r\n]+/g, ' ').trim(),
    html: renderDesignHtml(doc.design, { ...p, subject: doc.subject, preheader: doc.preheader, unsubscribeUrl: unsub }),
    unsub,
  }
}

export async function sendTest(to: string, doc: EmailDoc, sample: { firstName: string; clientName: string }) {
  const problem = docProblem(doc)
  if (problem) throw new Error(problem)
  const r = renderFor(doc, { email: to, ...sample })
  await sendCampaignEmail({ to, subject: `[TEST] ${r.subject}`, html: r.html, unsubscribeUrl: r.unsub })
}

/** Creates the campaign row once (the id is the page's, so a retry lands on the same row). */
async function ensureCampaign(id: string, doc: EmailDoc, by: { id: string; name: string | null }, total: number) {
  await table<EmailCampaign>('email_campaigns').claim(id, cur => cur ? null : {
    id, created_at: new Date().toISOString(), subject: doc.subject, look: 'design', content: doc, sent_by: by.id,
    sent_by_name: by.name, sent_at: new Date().toISOString(), total, sent_count: 0, failed_count: 0, skipped_count: 0,
    html: renderDesignHtml(doc.design, { firstName: '', business: '', subject: doc.subject, preheader: doc.preheader, unsubscribeUrl: `${appBase()}/api/email-unsubscribe` }),
  } as EmailCampaign)
}

async function recount(id: string) {
  const sends = await table<EmailSend>('email_sends').list({ where: r => r.campaign_id === id, fresh: true })
  const n = (s: string) => sends.filter(x => x.status === s).length
  await table<EmailCampaign>('email_campaigns').update(id, { sent_count: n('sent'), failed_count: n('failed'), skipped_count: n('skipped') })
}

export async function sendChunk(input: {
  campaignId: string; doc: EmailDoc; totalPlanned: number
  targets: SendTarget[]; by: { id: string; name: string | null }
}): Promise<ChunkResult & { dropped: number }> {
  const problem = docProblem(input.doc)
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

  await ensureCampaign(input.campaignId, input.doc, input.by, input.totalPlanned)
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
      const r = renderFor(input.doc, t)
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
