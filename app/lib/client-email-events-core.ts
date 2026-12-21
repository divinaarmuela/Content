import { timingSafeEqual } from 'node:crypto'
import { normEmail } from './client-email-core'

/**
 * SMTP2GO'S WEBHOOK FOR CLIENT EMAILS (the owner, 21 Dec 2026: "delivered, open … for smtp", as Martin's site does on
 * the same SMTP2GO account). SMTP2GO does not sign its hooks, so the URL carries a secret (?key=, env
 * CLIENT_EMAIL_WEBHOOK_SECRET, as ?key= or an `Authorization: Bearer` header). The account is SHARED (Martin's site, the app's notifications), so an event only counts
 * when it matches one of OUR email_sends rows: by SMTP2GO's email_id first, else the most recent send to that
 * address in the last 30 days. Pure: the store is handed in.
 */

export type EventKind = 'delivered' | 'open' | 'click' | 'hard_bounce' | 'soft_bounce' | 'rejected' | 'spam' | 'unsubscribe'

const NAMES: Record<string, EventKind> = {
  delivered: 'delivered', delivery: 'delivered',
  open: 'open', opened: 'open',
  click: 'click', clicked: 'click',
  hard_bounce: 'hard_bounce', soft_bounce: 'soft_bounce',
  reject: 'rejected', rejected: 'rejected',
  spam: 'spam', spam_complaint: 'spam', complaint: 'spam',
  unsubscribe: 'unsubscribe', unsubscribed: 'unsubscribe',
}

/** "Soft Bounce", "bounce" + bounce=soft, "hard-bounce"… → one kind, or null for anything we do not record. */
export function normaliseEvent(name: unknown, bounceType?: unknown): EventKind | null {
  const n = String(name ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (NAMES[n]) return NAMES[n]
  if (n.includes('bounce')) return String(bounceType ?? '').toLowerCase().includes('soft') || n.includes('soft') ? 'soft_bounce' : 'hard_bounce'
  if (n.includes('reject')) return 'rejected'
  if (n.includes('spam')) return 'spam'
  if (n.includes('deliver')) return 'delivered'
  return null
}

export function keyOk(secret: string | undefined, given: string | null): boolean {
  if (!secret || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** JSON (one event, a list, or {events: [...]}) or a form post → a list of plain records. Never throws. */
export function readEvents(contentType: string, raw: string): Record<string, unknown>[] {
  if (/json/i.test(contentType) || /^\s*[[{]/.test(raw)) {
    try {
      const body = JSON.parse(raw) as unknown
      if (Array.isArray(body)) return body.filter(x => x && typeof x === 'object') as Record<string, unknown>[]
      if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>
        return Array.isArray(b.events) ? (b.events as Record<string, unknown>[]) : [b]
      }
    } catch { /* fall through */ }
    return []
  }
  const form = new URLSearchParams(raw)
  return [...form.keys()].length ? [Object.fromEntries(form.entries())] : []
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

export interface ParsedEvent { kind: EventKind; email: string; providerId: string; at: string; reason: string }

export function parseEvent(ev: Record<string, unknown>, now = new Date()): ParsedEvent | null {
  const kind = normaliseEvent(ev.event, ev.bounce ?? ev.bounce_type ?? ev.type)
  const email = normEmail(str(ev.rcpt) || str(ev.email) || str(ev.recipient))
  if (!kind || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  const t = Date.parse(str(ev.time) || str(ev.timestamp))
  return {
    kind, email, providerId: str(ev.email_id) || str(ev.message_id),
    at: Number.isFinite(t) ? new Date(t).toISOString() : now.toISOString(),
    reason: (str(ev.message) || str(ev.reason) || str(ev.bounce_reason) || str(ev.context)).slice(0, 300),
  }
}

export interface TrackedSend {
  id: string; email: string; status: string; sent_at: string | null; created_at: string; provider_id: string | null
  delivered_at: string | null; opened_at: string | null; open_count: number | null; clicked_at: string | null
  click_count: number | null; bounce: string | null; bounce_reason: string | null; spam_at: string | null
}
export type SendPatch = Partial<Omit<TrackedSend, 'id' | 'email' | 'created_at'>>

/** What one event changes on a send, or null when it changes nothing (a repeat "delivered", say). */
export function applyEvent(s: TrackedSend, e: ParsedEvent): SendPatch | null {
  switch (e.kind) {
    case 'delivered':
      return s.delivered_at ? null : { delivered_at: e.at }
    case 'open':
      return { opened_at: s.opened_at && s.opened_at <= e.at ? s.opened_at : e.at, open_count: (s.open_count ?? 0) + 1 }
    case 'click':
      // a click proves an open, even when the pixel was blocked
      return { clicked_at: s.clicked_at ?? e.at, click_count: (s.click_count ?? 0) + 1, ...(s.opened_at ? {} : { opened_at: e.at, open_count: Math.max(1, s.open_count ?? 0) }) }
    case 'hard_bounce':
      return s.bounce === 'hard' ? null : { bounce: 'hard', bounce_reason: e.reason || null }
    case 'soft_bounce':
      return s.bounce ? null : { bounce: 'soft', bounce_reason: e.reason || null }
    case 'rejected':
      return s.bounce === 'hard' || s.bounce === 'rejected' ? null : { bounce: 'rejected', bounce_reason: e.reason || null }
    case 'spam':
      return s.spam_at ? null : { spam_at: e.at }
    case 'unsubscribe':
      return null
  }
}

/** The opt-out an event earns: a hard bounce or a spam complaint is never sent to again. */
export function optOutFor(e: ParsedEvent): { source: 'bounce' | 'spam' | 'unsubscribe'; reason: string } | null {
  if (e.kind === 'hard_bounce') return { source: 'bounce', reason: e.reason || 'Hard bounce' }
  // a rejection is only final when SMTP2GO says why and the why is permanent (a 5xx, no such user…)
  if (e.kind === 'rejected' && isPermanent(e.reason)) return { source: 'bounce', reason: e.reason }
  if (e.kind === 'spam') return { source: 'spam', reason: 'Marked as spam' }
  if (e.kind === 'unsubscribe') return { source: 'unsubscribe', reason: 'Unsubscribed through the mail provider' }
  return null
}

export function isPermanent(reason: string): boolean {
  return /\b5\d\d\b|\b5\.\d+\.\d+|permanent|does not exist|no such|unknown (user|recipient)|user unknown|invalid (recipient|address|mailbox)|mailbox unavailable|address rejected|suppress|blacklist|blocklist/i.test(reason)
}

export const MATCH_WINDOW_MS = 30 * 24 * 60 * 60_000

/** Ours or not: SMTP2GO's id first; else the latest send to that address within 30 days. */
export function matchSend(sends: TrackedSend[], e: ParsedEvent, now = new Date()): TrackedSend | null {
  if (e.providerId) {
    const byId = sends.find(s => s.provider_id === e.providerId)
    if (byId) return byId
  }
  const since = now.getTime() - MATCH_WINDOW_MS
  const mine = sends
    .filter(s => s.email === e.email && s.status === 'sent' && Date.parse(s.sent_at ?? s.created_at) >= since)
    .sort((a, b) => String(b.sent_at ?? b.created_at).localeCompare(String(a.sent_at ?? a.created_at)))
  return mine[0] ?? null
}

export interface WebhookDeps {
  /** our sends that could match these events (by provider id or address) */
  sendsFor(events: ParsedEvent[]): Promise<TrackedSend[]>
  update(id: string, patch: SendPatch): Promise<void>
  optOut(email: string, source: string, reason: string): Promise<void>
}

/** The whole hook: key check, read, match, apply. 403 on a wrong key; otherwise 200 even on a bad payload, so
 *  SMTP2GO does not retry it forever. */
export async function handleWebhook(
  input: { secret: string | undefined; key: string | null; authorization?: string | null; contentType: string; body: string },
  deps: WebhookDeps,
  now = new Date(),
): Promise<{ status: number; body: { ok: boolean; recorded?: number; ignored?: number; error?: string } }> {
  const bearer = (input.authorization ?? '').match(/^\s*Bearer\s+(.+?)\s*$/i)?.[1] ?? null
  if (!keyOk(input.secret, input.key) && !keyOk(input.secret, bearer)) return { status: 403, body: { ok: false, error: 'Forbidden' } }
  try {
    const events = readEvents(input.contentType, input.body).map(e => parseEvent(e, now)).filter((e): e is ParsedEvent => !!e)
    if (!events.length) return { status: 200, body: { ok: true, recorded: 0, ignored: 0 } }
    const sends = await deps.sendsFor(events)
    let recorded = 0, ignored = 0
    for (const e of events) {
      const s = matchSend(sends, e, now)
      if (!s) { ignored++; continue } // not one of ours: Martin's site or an app notification
      const patch = applyEvent(s, e)
      if (patch) { await deps.update(s.id, patch); Object.assign(s, patch) }
      const out = optOutFor(e)
      if (out) await deps.optOut(e.email, out.source, out.reason)
      recorded++
    }
    return { status: 200, body: { ok: true, recorded, ignored } }
  } catch (err) {
    console.error('[smtp2go-campaigns] webhook failed:', err)
    return { status: 200, body: { ok: false } }
  }
}

/** The per-recipient line on the Sent list. */
export function sendStage(s: Pick<TrackedSend, 'status' | 'delivered_at' | 'opened_at' | 'clicked_at' | 'bounce' | 'spam_at'>): string {
  if (s.status === 'failed') return 'Failed'
  if (s.status === 'skipped') return 'Skipped'
  if (s.status === 'sending') return 'Sending'
  if (s.spam_at) return 'Marked as spam'
  if (s.bounce === 'hard') return 'Bounced'
  if (s.clicked_at) return 'Clicked'
  if (s.opened_at) return 'Opened'
  if (s.bounce === 'rejected') return 'Rejected'
  if (s.bounce === 'soft') return 'Soft bounce'
  if (s.delivered_at) return 'Delivered'
  return 'Sent'
}

export interface CampaignStats { sent: number; delivered: number; opened: number; clicked: number; bounced: number; failed: number; openRate: number | null }
export function campaignStats(sends: Pick<TrackedSend, 'status' | 'delivered_at' | 'opened_at' | 'clicked_at' | 'bounce'>[]): CampaignStats {
  const sent = sends.filter(s => s.status === 'sent')
  const delivered = sent.filter(s => s.delivered_at || s.opened_at || s.clicked_at).length
  const opened = sent.filter(s => s.opened_at || s.clicked_at).length
  return {
    sent: sent.length, delivered, opened,
    clicked: sent.filter(s => s.clicked_at).length,
    bounced: sent.filter(s => s.bounce === 'hard').length,
    failed: sends.filter(s => s.status === 'failed').length,
    openRate: delivered ? Math.round((opened / delivered) * 100) : null,
  }
}
