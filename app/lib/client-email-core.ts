/**
 * CLIENT EMAILS (the owner, 21 Dec 2026: "create beautiful email templates using AI … send bulk email using SMTP to
 * clients … cross-check which emails it will go to per client"). Pure: no I/O, no node-only imports, so the page can
 * draw the same preview the server sends, and the tests can prove both.
 *
 * This file holds the shared pieces (sender, escaping, personalisation) and the recipient cross-check. The email's
 * design and its rendering are email-design-core.ts.
 */

export const BRAND_BLUE = '#1838E0'
export const INK = '#0b1020'
export const SITE = 'https://www.mdmmarketing.com.au'
export const LOGO_URL = `${SITE}/MDLogo-trim.png`
export const SENDER = {
  company: 'MD Media Marketing Pty Ltd',
  abn: '75 681 730 512',
  address: 'Unit 56/23 Chambers Rd, Altona North VIC 3025',
  email: 'hello@mdmmarketing.com.au',
  phone: '0447 764 477',
}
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
export interface PlannedSend { clientId: string; clientName: string; email: string; firstName: string; name: string }
export function selectedSends(rows: RecipientClient[], keys: Iterable<string>): PlannedSend[] {
  const want = new Set(keys)
  const once = new Set<string>()
  const out: PlannedSend[] = []
  for (const r of rows) {
    for (const a of r.addresses) {
      if (!want.has(a.key) || a.flag !== 'ok' || once.has(a.email)) continue
      once.add(a.email)
      out.push({ clientId: r.clientId, clientName: r.clientName, email: a.email, firstName: a.firstName, name: a.name })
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

// ---- "Preview as": each person the email will go to ------------------------------------------------------------

export const SAMPLE_PERSON = { firstName: 'Sarah', clientName: 'Your Business' }

/** "Acme Cafe · Sam Smith · sam@acme.com.au" — the line in the Preview as list. */
export function previewLabel(s: PlannedSend): string {
  return [s.clientName, s.name || s.firstName, s.email].filter(Boolean).join(' · ')
}
/** Step through the ticked people with ‹ ›, wrapping round at either end. */
export function stepPreview(i: number, delta: number, n: number): number {
  if (n <= 0) return 0
  return (((i + delta) % n) + n) % n
}
/** Who is previewed: the chosen address while it is still ticked, otherwise the first ticked person. */
export function previewIndex(list: PlannedSend[], email: string | null): number {
  const i = email ? list.findIndex(s => s.email === email) : -1
  return i < 0 ? 0 : i
}
export function searchSends(list: PlannedSend[], q: string): PlannedSend[] {
  const t = q.trim().toLowerCase()
  return t ? list.filter(s => previewLabel(s).toLowerCase().includes(t)) : list
}
