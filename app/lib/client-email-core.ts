/**
 * CLIENT EMAILS (the owner, 21 Dec 2026: "create beautiful email templates using AI … send bulk email using SMTP to
 * clients … cross-check which emails it will go to per client"). Pure: no I/O, no node-only imports, so the page can
 * draw the same preview the server sends, and the tests can prove both.
 *
 * The AI never writes HTML. It returns the words in a fixed shape (EmailContent); this file turns those words into
 * the email, escaping every one of them, inside a hand-made template that follows email-client practice: a 600px
 * table layout, inline styles only, web-safe fonts, a hidden preheader, a bulletproof (table-cell) button, alt text
 * on the logo, light/dark colour-scheme hints, and a footer that names the sender and carries an unsubscribe link
 * (Spam Act 2003 (Cth): identify the sender, offer a working unsubscribe).
 */

export type EmailLook = 'clean' | 'bold' | 'announcement'
export const LOOKS: { id: EmailLook; label: string; hint: string }[] = [
  { id: 'clean', label: 'Clean', hint: 'White, simple, like a letter' },
  { id: 'bold', label: 'Bold header', hint: 'A blue band with the heading in it' },
  { id: 'announcement', label: 'Announcement', hint: 'A big centred heading for news' },
]

export interface EmailContent {
  subject: string
  preheader: string
  heading: string
  paragraphs: string[]
  ctaLabel?: string
  ctaUrl?: string
  signoff: string
}

export const BRAND_BLUE = '#1838E0'
const INK = '#0b1020'
export const SITE = 'https://www.mdmmarketing.com.au'
export const LOGO_URL = `${SITE}/MDLogo-trim.png`
export const SENDER = {
  company: 'MD Media Marketing Pty Ltd',
  abn: '75 681 730 512',
  address: 'Unit 56/23 Chambers Rd, Altona North VIC 3025',
  email: 'hello@mdmmarketing.com.au',
  phone: '0447 764 477',
}
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"

export function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Only an http(s) address may be a button's link — never javascript:, data: or anything else. */
export function safeUrl(u: string | undefined | null): string | null {
  const s = String(u ?? '').trim()
  if (!s) return null
  try {
    const url = new URL(s)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

export interface Personal { firstName?: string | null; business?: string | null }

/** {first_name} → the person's first name ("there" when unknown), {business} → the client's name. Plain text in,
 *  plain text out: escaping happens after, so a name cannot inject markup either. */
export function personalise(text: string, p: Personal): string {
  const first = (p.firstName ?? '').trim() || 'there'
  const biz = (p.business ?? '').trim() || 'your business'
  return String(text ?? '').replace(/\{\s*first_name\s*\}/gi, first).replace(/\{\s*business\s*\}/gi, biz)
}

/** "Sarah Jones" → "Sarah"; an empty or email-looking name gives nothing (the greeting falls back to "there"). */
export function firstNameOf(name: string | null | undefined): string {
  const s = String(name ?? '').trim()
  if (!s || s.includes('@')) return ''
  return s.split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu, '')
}

/** Text with line breaks kept, escaped. */
const para = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>')

export function renderEmailHtml(
  content: EmailContent,
  look: EmailLook,
  p: Personal & { unsubscribeUrl: string },
): string {
  const t = (s: string) => personalise(s, p)
  const subject = escapeHtml(t(content.subject))
  const pre = escapeHtml(t(content.preheader))
  const heading = escapeHtml(t(content.heading))
  const paragraphs = (content.paragraphs ?? []).map(x => t(x)).filter(x => x.trim())
  const ctaUrl = safeUrl(content.ctaUrl)
  const ctaLabel = (content.ctaLabel ?? '').trim()
  const unsub = escapeHtml(p.unsubscribeUrl)

  const bodyText = paragraphs
    .map(x => `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:26px;color:#1f2430;">${para(x)}</p>`)
    .join('\n')

  const button = ctaUrl && ctaLabel
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 24px 0;${look === 'announcement' ? 'margin-left:auto;margin-right:auto;' : ''}">
<tr><td align="center" bgcolor="${BRAND_BLUE}" style="border-radius:8px;background:${BRAND_BLUE};">
<a href="${escapeHtml(ctaUrl)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:20px;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(t(ctaLabel))}</a>
</td></tr></table>`
    : ''

  // the logo is white with a blue stroke (public/MDLogo-trim.png, never inverted), so it always sits on the dark bar
  const logoBar = (center: boolean) => `<tr><td bgcolor="${INK}" align="${center ? 'center' : 'left'}" style="background:${INK};padding:22px 40px;">
<img src="${LOGO_URL}" width="132" alt="MD Media" style="display:${center ? 'inline-block' : 'block'};width:132px;max-width:132px;height:auto;border:0;outline:none;text-decoration:none;">
</td></tr>`

  let header: string
  let headingBlock: string
  if (look === 'bold') {
    header = `${logoBar(false)}
<tr><td bgcolor="${BRAND_BLUE}" style="background:${BRAND_BLUE};padding:32px 40px;">
<h1 style="margin:0;font-family:${FONT};font-size:28px;line-height:36px;font-weight:bold;color:#ffffff;">${heading}</h1>
</td></tr>`
    headingBlock = ''
  } else if (look === 'announcement') {
    header = `${logoBar(true)}
<tr><td bgcolor="${BRAND_BLUE}" style="background:${BRAND_BLUE};height:6px;line-height:6px;font-size:6px;">&nbsp;</td></tr>`
    headingBlock = `<h1 style="margin:8px 0 20px 0;font-family:${FONT};font-size:32px;line-height:40px;font-weight:bold;color:#0b1020;text-align:center;">${heading}</h1>`
  } else {
    header = logoBar(false)
    headingBlock = `<h1 style="margin:0 0 20px 0;font-family:${FONT};font-size:26px;line-height:34px;font-weight:bold;color:#0b1020;">${heading}</h1>`
  }

  const signoff = para(t(content.signoff || 'The MD Media team'))

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
</head>
<body style="margin:0;padding:0;width:100%;background:#f3f4f8;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${pre}${'&nbsp;&zwnj;'.repeat(40)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f4f8;">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
${header}
<tr><td style="padding:28px 40px 12px 40px;${look === 'announcement' ? 'text-align:center;' : ''}">
${headingBlock}
${bodyText}
${button}
<p style="margin:8px 0 0 0;font-family:${FONT};font-size:16px;line-height:26px;color:#1f2430;">${signoff}</p>
</td></tr>
<tr><td style="padding:24px 40px 32px 40px;">
<div style="border-top:1px solid #e5e7ef;height:1px;line-height:1px;font-size:1px;">&nbsp;</div>
</td></tr>
</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;">
<tr><td style="padding:20px 40px;font-family:${FONT};font-size:12px;line-height:18px;color:#6b7080;text-align:center;">
<strong style="color:#3a3f4d;">MD Media</strong> &middot; ${escapeHtml(SENDER.company)} &middot; ABN ${SENDER.abn}<br>
${escapeHtml(SENDER.address)}<br>
<a href="mailto:${SENDER.email}" style="color:#6b7080;text-decoration:underline;">${SENDER.email}</a> &middot; ${SENDER.phone} &middot; <a href="${SITE}" style="color:#6b7080;text-decoration:underline;">mdmmarketing.com.au</a><br><br>
You’re getting this because ${escapeHtml(((p.business ?? '').trim()) || 'your business')} works with MD Media.<br>
<a href="${unsub}" style="color:#6b7080;text-decoration:underline;">Unsubscribe</a> from these emails.
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`
}

// ---- the AI's answer ------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * The AI's reply → EmailContent, or an error in words. Takes the first {...} block in the reply (models wrap JSON in
 * prose or code fences); anything that is not the fixed shape is refused rather than guessed. Tags are stripped from
 * every field: the template escapes anyway, but a field full of `<table>` is a sign the model did not follow orders.
 */
export function parseAiEmail(text: string): { ok: true; content: EmailContent } | { ok: false; error: string } {
  const raw = String(text ?? '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return { ok: false, error: 'The AI did not send back an email. Try again.' }
  let j: Record<string, unknown>
  try {
    j = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return { ok: false, error: 'The AI’s answer was cut off or garbled. Try again.' }
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ok: false, error: 'The AI did not send back an email. Try again.' }
  const clean = (s: string) => s.replace(/<[^>]*>/g, '').trim()
  const paragraphs = Array.isArray(j.paragraphs)
    ? j.paragraphs.map(x => clean(str(x, 2000))).filter(Boolean).slice(0, 12)
    : typeof j.paragraphs === 'string' ? clean(str(j.paragraphs, 6000)).split(/\n{2,}/).map(s => s.trim()).filter(Boolean) : []
  const content: EmailContent = {
    subject: clean(str(j.subject, 150)),
    preheader: clean(str(j.preheader, 200)),
    heading: clean(str(j.heading, 150)),
    paragraphs,
    signoff: clean(str(j.signoff, 300)) || 'Warm regards,\nThe MD Media team',
  }
  const ctaLabel = clean(str(j.ctaLabel, 60))
  const ctaUrl = safeUrl(str(j.ctaUrl, 500))
  if (ctaLabel && ctaUrl) { content.ctaLabel = ctaLabel; content.ctaUrl = ctaUrl }
  if (!content.subject || !content.heading || paragraphs.length === 0) {
    return { ok: false, error: 'The AI left out the subject, heading or body. Try again.' }
  }
  return { ok: true, content }
}

/** Is the content complete enough to send? A sentence in words, or null when it is. */
export function contentProblem(c: EmailContent): string | null {
  if (!c.subject.trim()) return 'Add a subject line.'
  if (!c.heading.trim()) return 'Add a heading.'
  if (!c.paragraphs.some(p => p.trim())) return 'Write the body of the email.'
  if ((c.ctaLabel ?? '').trim() && !safeUrl(c.ctaUrl)) return 'The button needs a web address starting with https://'
  return null
}

// ---- the cross-check: who it goes to ----------------------------------------------------------------------------

export function normEmail(e: string | null | undefined): string {
  return String(e ?? '').trim().toLowerCase()
}

/** A plain check: one @, a dot in the domain, no spaces. Not RFC 5322 — it catches the typos people actually make. */
export function looksLikeEmail(e: string): boolean {
  return /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i.test(e.trim())
}

export type AddressFlag = 'ok' | 'unsubscribed' | 'bounced' | 'spam' | 'duplicate' | 'invalid'
export interface RecipientAddress {
  /** stable key for the checkbox: client id + address */
  key: string
  email: string
  name: string
  firstName: string
  source: 'contact' | 'client'
  flag: AddressFlag
  /** for a duplicate: the client it is already going to */
  duplicateOf?: string
}
export interface RecipientClient {
  clientId: string
  clientName: string
  addresses: RecipientAddress[]
  /** no address at all on the record */
  noEmail: boolean
}

export interface ClientLike { id: string; name: string; status?: string | null; email?: string | null; contact_name?: string | null; archived_at?: string | null }
export interface ContactLike { client_id: string; name?: string | null; email?: string | null; is_primary?: boolean | null }

/**
 * Every active client (not archived, not a test client) with every address the email would go to. The client
 * record's own email counts as a contact too (older clients keep their person there). One address under two clients
 * goes once: its first appearance is kept, later ones are flagged "duplicate" and not sendable.
 */
export function buildRecipients(
  clients: ClientLike[],
  contacts: ContactLike[],
  /** address → why it is opted out (link | unsubscribe | bounce | spam); a plain Set means "unsubscribed" */
  optedOut: Map<string, string> | Set<string>,
  isTestClient: (id: string) => boolean,
): RecipientClient[] {
  const active = clients
    .filter(c => c.status !== 'archived' && !c.archived_at && !isTestClient(c.id))
    .sort((a, b) => a.name.localeCompare(b.name))
  const seen = new Map<string, string>() // email → client name that has it
  const out: RecipientClient[] = []
  for (const c of active) {
    const mine = contacts
      .filter(x => x.client_id === c.id)
      .sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary))
    const raw: { email: string; name: string; source: 'contact' | 'client' }[] = []
    for (const x of mine) if (normEmail(x.email)) raw.push({ email: String(x.email).trim(), name: (x.name ?? '').trim(), source: 'contact' })
    if (normEmail(c.email)) raw.push({ email: String(c.email).trim(), name: (c.contact_name ?? '').trim(), source: 'client' })
    const addresses: RecipientAddress[] = []
    const local = new Set<string>()
    for (const r of raw) {
      const n = normEmail(r.email)
      if (local.has(n)) continue // the same person on the contact list and the client record
      local.add(n)
      let flag: AddressFlag = 'ok'
      let duplicateOf: string | undefined
      if (!looksLikeEmail(n)) flag = 'invalid'
      else if (optedOut.has(n)) {
        const why = optedOut instanceof Map ? optedOut.get(n) : 'link'
        flag = why === 'bounce' ? 'bounced' : why === 'spam' ? 'spam' : 'unsubscribed'
      }
      else if (seen.has(n)) { flag = 'duplicate'; duplicateOf = seen.get(n) }
      if (flag === 'ok') seen.set(n, c.name)
      addresses.push({ key: `${c.id}|${n}`, email: n, name: r.name, firstName: firstNameOf(r.name), source: r.source, flag, duplicateOf })
    }
    out.push({ clientId: c.id, clientName: c.name, addresses, noEmail: addresses.length === 0 })
  }
  return out
}

/** The addresses that are sendable by default (every "ok" one). */
export function defaultSelection(rows: RecipientClient[]): string[] {
  return rows.flatMap(r => r.addresses.filter(a => a.flag === 'ok').map(a => a.key))
}

/** What will actually be sent from a selection: only "ok" addresses, one per address across clients. */
export function selectedSends(rows: RecipientClient[], keys: Iterable<string>): { clientId: string; clientName: string; email: string; firstName: string }[] {
  const want = new Set(keys)
  const once = new Set<string>()
  const out: { clientId: string; clientName: string; email: string; firstName: string }[] = []
  for (const r of rows) {
    for (const a of r.addresses) {
      if (!want.has(a.key) || a.flag !== 'ok' || once.has(a.email)) continue
      once.add(a.email)
      out.push({ clientId: r.clientId, clientName: r.clientName, email: a.email, firstName: a.firstName })
    }
  }
  return out
}

export function summaryLine(sends: { clientId: string }[]): string {
  const people = sends.length
  const clients = new Set(sends.map(s => s.clientId)).size
  return `This goes to ${people} ${people === 1 ? 'person' : 'people'} at ${clients} ${clients === 1 ? 'client' : 'clients'}`
}

/** The ids the stores use: an address made safe as a database key. */
export function emailKey(email: string): string {
  return normEmail(email).replace(/[.#$\[\]\/%]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
}
export function sendId(campaignId: string, email: string): string {
  return `${campaignId}__${emailKey(email)}`
}

/** The AI's brief. The words only — the app owns the design. */
export const WRITER_SYSTEM = `You write short, warm, professional emails from MD Media (a Melbourne social media and content marketing agency) to the businesses it looks after (its clients).
Write in Australian English. Plain, friendly, clear; no jargon, no emojis, no exclamation-mark overload.
You may use the placeholders {first_name} (the reader's first name) and {business} (their business name) — the greeting should normally be "Hi {first_name},".
Return ONLY a JSON object, no prose, no code fences, no HTML or markdown, in exactly this shape:
{"subject": "under 60 characters", "preheader": "one sentence shown after the subject in the inbox, under 100 characters", "heading": "a short headline", "paragraphs": ["2 to 5 short paragraphs, the first is the greeting line"], "ctaLabel": "optional button text, or empty", "ctaUrl": "optional https link, only if the brief gives one, or empty", "signoff": "e.g. Warm regards,\\nThe MD Media team"}`
