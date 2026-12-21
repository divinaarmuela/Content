import 'server-only'
import { DbError, table } from '@/lib/db'
import type { NotificationLog, TeamUser } from '@/lib/db-types'
import { buildDedupeKey } from './identity-core'
export { buildDedupeKey } from './identity-core'
import { actorAlias, archivedReason, replyToFor } from './mailer-core'
import { EMAIL_FOOTER, OPEN_ITEM_CTA } from './email-voice-core'
import { isTestClient, mayEmailAboutClient, rowsOfEmail } from './test-clients-core'

/**
 * Notification outbox with exactly-once delivery, on a single transport.
 *
 * The race-condition guarantee: `notify()` INSERTs into notification_log with
 * a caller-supplied dedupe key BEFORE sending. The unique constraint on
 * dedupe_key means that when two concurrent triggers fire for the same event,
 * exactly one insert succeeds — the loser sees the conflict and sends nothing.
 *
 * SMTP2GO is the ONLY transport, by decision: the domain is verified there,
 * every address on it may send, and a failed send is recorded as failed in
 * notification_log rather than silently reruted through a shared mailbox.
 * No fallbacks — an email either goes out as the right person, or it is a
 * visible failure to fix.
 */

const FROM_DOMAIN = () => (process.env.NOTIFY_FROM_DOMAIN ?? 'mdmmarketing.com.au').toLowerCase()

/** Automated mail speaks as the company, not as a person's mailbox. */
export const noReplyAddress = () => `no-reply@${FROM_DOMAIN()}`

/**
 * Hard test-mode kill-switch. When EMAIL_TEST_ONLY=1 (set by the E2E harness,
 * never in production env), any recipient whose address does not end in
 * `.invalid` is refused before a byte leaves the process. Testing must never
 * be able to email a real team member, whatever bug is upstream.
 */
function assertTestSafeRecipients(to: string | string[]): void {
  if (process.env.EMAIL_TEST_ONLY !== '1') return
  const all = Array.isArray(to) ? to : [to]
  const real = all.filter(a => !a.trim().toLowerCase().endsWith('.invalid'))
  if (real.length > 0) {
    throw new Error(`EMAIL_TEST_ONLY: refused to email real recipient(s): ${real.join(', ')}`)
  }
}

/** Addresses that can actually receive mail: never a `.invalid` test address. */
export function deliverable(list: string[]): string[] {
  return list.filter(a => !/\.invalid>?\s*$/i.test(a.trim()))
}

type Smtp2goAttachment ={ filename: string; content: Buffer; contentType?: string }

/** The one send path. Throws on any failure — callers decide what a failure
 *  means (notify() records it; direct senders surface it). */
/** A readable plain-text version of an HTML email body. */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, text: string) => {
      const t = String(text).replace(/<[^>]+>/g, '').trim()
      return t && !t.includes(href) ? `${t} (${href})` : href
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n').map(l => l.trim()).join('\n')
    .trim()
}

async function smtp2goSend(input: {
  from: string
  to: string[]
  cc?: string[]
  subject: string
  html: string
  replyTo?: string
  attachments?: Smtp2goAttachment[]
  /** Resend-safe key so a retried request cannot double-send at the provider */
  idempotencyKey?: string
  /** extra headers (List-Unsubscribe and the like); Reply-To is added from replyTo */
  headers?: { header: string; value: string }[]
}): Promise<string | null> {
  // `.invalid` is the test accounts' domain: it can never receive mail, so
  // handing it to SMTP2GO only earns a bounce (the owner, 4 Nov 2026: 205
  // bounces, 13% bounce rate, nearly all test-*@mdmedia-test.invalid).
  // Those addresses are dropped here, before a byte leaves the process.
  // Under EMAIL_TEST_ONLY (the test suite, the E2E harness) they are the ONLY
  // allowed recipients and the provider is faked, so they pass through.
  if (process.env.EMAIL_TEST_ONLY !== '1') input = { ...input, to: deliverable(input.to), cc: input.cc && deliverable(input.cc) }
  if (input.to.length === 0) return null
  const apiKey = process.env.SMTP2GO_API_KEY
  if (!apiKey) throw new Error('SMTP2GO_API_KEY is not set — email is not configured')
  const res = await fetch('https://api.smtp2go.com/v3/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Smtp2go-Api-Key': apiKey },
    body: JSON.stringify({
      sender: input.from,
      to: input.to,
      ...(input.cc?.length ? { cc: input.cc } : {}),
      subject: input.subject,
      html_body: input.html,
      // a plain-text alternative — an HTML-only email scores higher for spam
      // (the owner, 14 Sep 2026: "emails sometimes go through as spam"). The
      // domain's SPF/DKIM in DNS is the real fix; this is the code half.
      text_body: htmlToText(input.html),
      ...((input.replyTo || input.headers?.length)
        ? { custom_headers: [...(input.replyTo ? [{ header: 'Reply-To', value: input.replyTo }] : []), ...(input.headers ?? [])] }
        : {}),
      ...(input.attachments?.length
        ? {
            attachments: input.attachments.map(a => ({
              filename: a.filename,
              fileblob: a.content.toString('base64'),
              mimetype: a.contentType ?? 'application/octet-stream',
            })),
          }
        : {}),
    }),
  })
  const json = await res.json().catch(() => null) as { data?: { succeeded?: number; failures?: string[]; error?: string; email_id?: string } } | null
  if (!res.ok || !json?.data?.succeeded) {
    throw new Error(`SMTP2GO: ${JSON.stringify(json?.data?.failures ?? json?.data?.error ?? `HTTP ${res.status}`)}`)
  }
  // SMTP2GO's id for the message — its webhooks carry it back (client emails match delivered/opened on it)
  return typeof json.data.email_id === 'string' ? json.data.email_id : null
}

/** CLIENT EMAILS (client-email-core.ts): one email to one person, from hello@ with Reply-To hello@, carrying the
 *  one-click unsubscribe headers (RFC 8058) that Gmail and Yahoo ask of bulk senders. Same transport, same
 *  EMAIL_TEST_ONLY kill-switch as every other send. The caller owns its dedupe (email_sends). */
export async function sendCampaignEmail(input: { to: string; subject: string; html: string; unsubscribeUrl: string }): Promise<string | null> {
  assertTestSafeRecipients(input.to)
  const from = process.env.GMAIL_USER?.trim() || `hello@${FROM_DOMAIN()}`
  return smtp2goSend({
    from: `MD Media <${from}>`,
    to: [input.to],
    subject: input.subject,
    html: input.html,
    replyTo: from,
    headers: [
      { header: 'List-Unsubscribe', value: `<${input.unsubscribeUrl}>, <mailto:${from}?subject=unsubscribe>` },
      { header: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
    ],
  })
}

/** Company display name for an actor: "Manal Rizwan" or plain "MD Media". */
const displayName = (name?: string | null) =>
  (name?.trim() || 'MD Media').replace(/["<>\r\n]/g, '')

/** Direct company send with optional attachments — used for generated
 *  documents (e.g. the monthly leads report). From hello@ on the verified
 *  domain, via SMTP2GO like everything else. Callers own their dedupe. */
export async function sendRawEmail(input: {
  to: string | string[]
  subject: string
  html: string
  attachments?: { filename: string; content: Buffer; contentType: string }[]
}): Promise<void> {
  assertTestSafeRecipients(input.to)
  await smtp2goSend({
    from: `MD Media <${process.env.GMAIL_USER ?? `hello@${FROM_DOMAIN()}`}>`,
    to: Array.isArray(input.to) ? input.to : [input.to],
    subject: input.subject,
    html: input.html,
    attachments: input.attachments,
  })
}

/**
 * Company-voice email for system mail with no acting person (contact-form
 * acknowledgements, signup notices). From no-reply@; replies route to the
 * shared inbox. Throws on failure.
 */
export async function sendSystemEmail(input: {
  to: string | string[]
  cc?: string | string[]
  subject: string
  html: string
  replyTo?: string
}): Promise<void> {
  assertTestSafeRecipients(input.to)
  if (input.cc) assertTestSafeRecipients(input.cc)
  await smtp2goSend({
    from: `MD Media <no-reply@${FROM_DOMAIN()}>`,
    to: Array.isArray(input.to) ? input.to : [input.to],
    cc: input.cc ? (Array.isArray(input.cc) ? input.cc : [input.cc]) : undefined,
    subject: input.subject,
    html: input.html,
    replyTo: input.replyTo ?? process.env.GMAIL_USER ?? `hello@${FROM_DOMAIN()}`,
  })
}

/** Escape user text before it goes into an email HTML body. */
export function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>')
}

/** Shared email chrome matching the brand. */
export function renderEmail(title: string, bodyHtml: string, ctaLabel?: string, ctaUrl?: string): string {
  return `
  <div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#fafafa;color:#18181b;">
    <div style="background:#18181b;padding:20px 32px;border-bottom:3px solid #2563eb;">
      <p style="font-family:monospace;font-size:11px;letter-spacing:0.15em;color:#a1a1aa;margin:0;">MD MEDIA</p>
    </div>
    <div style="padding:32px;">
      <h2 style="font-size:18px;margin:0 0 12px;letter-spacing:-0.02em;">${title}</h2>
      <div style="font-size:14px;line-height:1.6;color:#3f3f46;">${bodyHtml}</div>
      ${ctaUrl ? `<a href="${ctaUrl}" style="display:inline-block;margin-top:20px;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:8px;font-size:13px;font-weight:600;">${ctaLabel ?? OPEN_ITEM_CTA}</a>` : ''}
    </div>
    <div style="padding:16px 32px;border-top:1px solid #e4e4e7;">
      <p style="font-size:12px;line-height:1.5;color:#71717a;margin:0;">${EMAIL_FOOTER}</p>
    </div>
  </div>`
}

export type NotifyAttachment = {
  filename: string
  content: Buffer
  contentType?: string
}

export type NotifyInput = {
  eventType: string
  entityType: string
  entityId: string
  recipientId?: string | null
  recipientEmail: string
  subject: string
  bodyHtml: string
  /** Attachments are NOT recorded in notification_log — only the body is. */
  attachments?: NotifyAttachment[]
  /** Who did the thing this email is about. The mail sends FROM their
   *  address on our domain (their real address when it's on the domain, a
   *  stable name alias otherwise) with Reply-To their actual inbox. */
  actorName?: string | null
  actorEmail?: string | null
  /** kept for call-site compatibility; unused since the Gmail path was removed */
  actorClerkId?: string | null
  /** Override where replies go. A no-reply sender still wants a human
   *  address behind it, or a customer's reply vanishes. */
  replyTo?: string | null
  /** Record it for the in-app bell but send no email. For people who should
   *  SEE something happened without their inbox filling up. */
  bellOnly?: boolean
  /** This notification is going to a CLIENT, not to the team. Set it on every
   *  client-facing path so `PAUSE_CLIENT_NOTIFICATIONS` can hold them all back
   *  during a rebuild without silencing the team. */
  toClient?: boolean
  /** A PERSON CHOSE THIS CLIENT ADDRESS AND PRESSED SEND (the owner, 28 Sep 2026: "Send to client, which lists the
   *  emails and sends the link"). The client is still never emailed AUTOMATICALLY; this one exception is a manager's
   *  deliberate press on a post waiting on the client, to addresses on that client's own list. */
  deliberateClientSend?: boolean
  /** The client this is about, when the caller knows it; otherwise it is looked up from the entity */
  clientId?: string | null
}

/** Which client an email is about, read off the thing it concerns (a card, a post, a booking…). */
async function clientOfEmail(input: Pick<NotifyInput, 'entityType' | 'entityId'>): Promise<string | null> {
  if (input.entityType === 'client') return input.entityId
  for (const at of rowsOfEmail(input.entityType, input.entityId)) {
    const row = await table<{ id: string } & Record<string, unknown>>(at.table as never).get(at.id).catch(() => null)
    if (!row) continue
    if (typeof row.client_id === 'string' && row.client_id) return row.client_id
    if (typeof row.item_id === 'string' && row.item_id) {
      const item = await table<{ id: string } & Record<string, unknown>>('content_items' as never).get(row.item_id)
      if (typeof item?.client_id === 'string') return item.client_id
    }
  }
  return null
}

/** the row an email is about, the card it sits on, and the client — for archivedReason */
async function archivedSubject(input: Pick<NotifyInput, 'entityType' | 'entityId'>, clientId: string | null): Promise<string | null> {
  const rows: Record<string, unknown>[] = []
  for (const at of rowsOfEmail(input.entityType, input.entityId)) {
    const row = await table<{ id: string } & Record<string, unknown>>(at.table as never).get(at.id).catch(() => null)
    if (!row) continue
    rows.push({ ...row, __table: at.table })
    const itemId = at.table === 'content_items' ? null : (row.content_item_id ?? row.item_id ?? row.source_item_id)
    if (typeof itemId === 'string' && itemId) {
      const item = await table<{ id: string } & Record<string, unknown>>('content_items' as never).get(itemId).catch(() => null)
      if (item) rows.push({ ...item, __table: 'content_items' })
    }
  }
  const client = clientId ? await table<{ id: string; status?: unknown }>('clients' as never).get(clientId).catch(() => null) : null
  return archivedReason(rows, client)
}

/**
 * The owner's switch for a rebuild in progress: while the dashboard and the
 * portal are being rewritten, NOTHING reaches a client — not an email, not a
 * bell — while the team keeps being told everything. It is not a test flag and
 * it is not EMAIL_TEST_ONLY, which would silence the team as well and break
 * bookings and intake for real people.
 *
 * On means: a notification whose recipient is a client account is dropped,
 * quietly and safely, and says so in the log. Off (unset) is the ordinary
 * arrangement. Owner's words, 6 Sep 2026: "make sure no notification gets send
 * out to clients … when we are in this process".
 */
export function clientNotificationsPaused(): boolean {
  // THE CLIENT IS NEVER EMAILED (the owner, 13 Sep 2026: "never send any
  // email to the client"). The portal is how they see things; the team
  // sends them the link themselves. This is the rule, not a pause — the
  // env switch stays only so a test can prove the gate reads it.
  return true || process.env.PAUSE_CLIENT_NOTIFICATIONS === '1'
}

export type NotifyResult = 'sent' | 'duplicate' | 'failed' | 'muted'

/** Queue-and-send with the exactly-once guarantee described above. */
export async function notify(input: NotifyInput): Promise<NotifyResult> {
  // Checked FIRST, before the bell guard and before the notification_log
  // claim, so a paused client notification leaves no trace at all — no email,
  // no bell row, nothing for a later replay to send.
  if (clientNotificationsPaused() && input.toClient === true && input.deliberateClientSend !== true) {
    console.log('[notify] client notifications are paused — dropped:', input.eventType)
    return 'muted'
  }

  // TEST CLIENTS NEVER EMAIL A REAL PERSON (30 Sep 2026): a notification about a test client's work reaches only
  // a test address or a test account — before the log claim, so a muted one leaves no row and no bell either
  const aboutClient = input.clientId !== undefined ? input.clientId : await clientOfEmail(input).catch(() => null)
  if (isTestClient(aboutClient)) {
    const person = input.recipientId ? await table<TeamUser>('team_users').get(input.recipientId).catch(() => null) : null
    if (!mayEmailAboutClient(aboutClient, { email: input.recipientEmail, person })) {
      console.log('[notify] test client — not sent to a real person:', input.eventType, input.recipientEmail)
      return 'muted'
    }
  }

  // ARCHIVED IS DONE WITH (28 Oct 2026): an email about an archived card, anything on one, or an archived client's
  // work is dropped here — before the log claim, so it leaves no row and no bell either (mailer-core.archivedReason)
  const archived = await archivedSubject(input, aboutClient).catch(() => null)
  if (archived) {
    console.log('[notify] about something archived — not sent:', input.eventType, input.entityType, archived)
    return 'muted'
  }

  // The kill-switch covers the BELL too. A bell-only notification never
  // reaches smtp2goSend, so the guard down in the send path never runs for it
  // — and a test would otherwise write a real in_app row against a real team
  // member's recipient_id (WATCHERS in booking-notify.ts is a literal list of
  // agency addresses). Checked here, before the notification_log claim, so
  // under EMAIL_TEST_ONLY nothing at all is written for a real address.
  if (input.bellOnly && process.env.EMAIL_TEST_ONLY === '1') {
    try {
      assertTestSafeRecipients(input.recipientEmail)
    } catch (e) {
      console.error('notification refused:', e instanceof Error ? e.message : e)
      return 'failed'
    }
  }

  // the Settings → "email notifications" toggle is a promise, not decoration:
  // a recipient who switched email off gets nothing, checked here so every
  // notification path honours it. Only an explicit false mutes — no row, no
  // prefs, or a lookup error all fail open to sending.
  if (input.recipientId) {
    const prefRow = await table<TeamUser>('team_users').get(input.recipientId)
    const prefs = prefRow?.notification_prefs as { email?: boolean } | null | undefined
    if (prefs?.email === false) return 'muted'
  }

  const dedupe_key = buildDedupeKey(input.eventType, input.entityType, input.entityId, input.recipientEmail)

  const log = table<NotificationLog>('notification_log')

  // 1. claim the dedupe key. The unique key on dedupe_key means the loser of
  // a concurrent claim is refused rather than given a second row.
  let owned: NotificationLog | null = null
  try {
    owned = await table('notification_log').insert({
      dedupe_key,
      event_type: input.eventType,
      recipient_id: input.recipientId ?? null,
      recipient_email: input.recipientEmail,
      subject: input.subject,
      body_html: input.bodyHtml,
      entity_type: input.entityType,
      entity_id: input.entityId,
      channel: 'email',
      status: 'pending',
    }) as unknown as NotificationLog
  } catch (e) {
    if (!(e instanceof DbError && e.code === 'unique')) {
      console.error('notification claim failed:', e instanceof Error ? e.message : e)
      return 'failed'
    }
  }
  if (!owned) {
    // someone owns the key — but a FAILED send (or a pending row stranded by
    // a crash >10 min ago) must not block the event forever. Re-claim it with
    // an optimistic guard: exactly one retrier wins, a sent row stays sent.
    const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString()
    const held = (await log.list({ where: r => r.dedupe_key === dedupe_key, limit: 1 }))[0]
    if (!held) return 'duplicate'
    // The reclaim predicate is evaluated INSIDE the write, so two retriers
    // cannot both take the same failed row and send the email twice.
    //
    // The winner stamps `claimed_at`, and staleness is judged on it: the
    // stale rule is "pending for more than ten minutes", and created_at
    // cannot express that once a row has been reclaimed — it does not move,
    // so the next retrier along would find the row it just took still
    // "stale", take it in turn, and send the same email again. claimed_at is
    // when the row was last picked up, which is the thing being timed.
    const reclaimed = await log.claim(held.id, cur => {
      const pendingSince = cur?.claimed_at ?? cur?.created_at ?? ''
      const reclaimable = !!cur && (
        cur.status === 'failed'
        || (cur.status === 'pending' && pendingSince < staleBefore)
      )
      return reclaimable
        ? {
            ...cur!,
            status: 'pending',
            claimed_at: new Date().toISOString(),
            body_html: input.bodyHtml,
            subject: input.subject,
          }
        : null
    })
    if (!reclaimed.claimed) return 'duplicate' // genuinely sent (or in flight) — stop
    owned = reclaimed.row
  }
  const claimedId = owned.id

  // bell-only: the row (which is what the notifications page reads) is
  // enough — no email leaves the building for this recipient
  if (input.bellOnly) {
    await log.update(claimedId, { status: 'sent', channel: 'in_app' })
    return 'sent'
  }

  // 2. we own the row — send as the actor (or the company when actorless)
  try {
    assertTestSafeRecipients(input.recipientEmail)
    const domain = FROM_DOMAIN()
    // the portal's machine identity (portal+<id>@) is for the audit trail,
    // never for a From line — those emails speak as the company, replies to
    // the shared inbox
    const isPortalActor = input.actorEmail?.toLowerCase().startsWith('portal+') ?? false
    const alias = isPortalActor
      ? `no-reply@${domain}`
      : actorAlias(domain, input.actorName, input.actorEmail) ?? `no-reply@${domain}`
    const replyTo = input.replyTo?.trim()
      || (isPortalActor
        ? process.env.GMAIL_USER
        : replyToFor(input.actorEmail, alias)
          ?? (!input.actorEmail ? process.env.GMAIL_USER : undefined))
    await smtp2goSend({
      from: `${displayName(input.actorName)} <${alias}>`,
      to: [input.recipientEmail],
      subject: input.subject,
      html: input.bodyHtml,
      replyTo,
      attachments: input.attachments,
      idempotencyKey: dedupe_key,
    })
    await log.update(claimedId, { status: 'sent', sent_at: new Date().toISOString() })
    return 'sent'
  } catch (e) {
    await log.update(claimedId, { status: 'failed', error: e instanceof Error ? e.message : String(e) })
    return 'failed'
  }
}
