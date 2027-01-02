import { PAGE_PARAM, UTM_KEYS, type Utm } from './utm-core'

/**
 * ONE BOOKING PAGE (11 Nov 2026, the owner: "do a revamp of call to action booking call for the md media site to one
 * dedicated booking page embedded … make it book-call"). Every "Book a call" on the site goes to /book-call on our own
 * domain, where the Calendly calendar is embedded inline, instead of sending people off to calendly.com.
 *
 * Tracking is kept exactly as before:
 *   - the page they came FROM travels as ?from=/services/strategy and reaches Calendly as salesforce_uuid
 *     (Calendly passes it to the webhook → "Booked from" on Leads)
 *   - an ad's utm_* tags (kept 30 days by UtmPassthrough) win; without an ad, the button's own tag
 *     (utm_source=website, utm_medium=book-a-call, utm_campaign=<cta>) is used, as the old links did
 * Calendly's embed docs: utm_* and salesforce_uuid may be passed in the embed URL; only those six are supported.
 */

export const BOOK_CALL_PATH = '/book-call'
export const CALENDLY_CALL_URL = 'https://calendly.com/mdmmarketing-info/10-minute-content-subscription-discovery-call-m-clone'

/** a "Book a call" link: /book-call?cta=<which button> (the page is added at click time by UtmPassthrough) */
export function bookCallHref(cta?: string): string {
  return cta ? `${BOOK_CALL_PATH}?cta=${encodeURIComponent(cta)}` : BOOK_CALL_PATH
}

/** only our own paths count as "from" (a page path, never a full URL someone typed in) */
export function cleanFrom(v: string | null | undefined): string | null {
  if (!v || !v.startsWith('/') || v.startsWith('//')) return null
  return v.slice(0, 200)
}

const clip = (v: string) => v.slice(0, 255) // Calendly: "UTM values must be 255 characters or less"

/**
 * The calendar URL the embed loads. Built by hand with encodeURIComponent (spaces as %20), NOT URLSearchParams:
 * Calendly's widget.js re-encodes the query, so URLSearchParams' "+" for a space arrived as a literal "+" —
 * checked live 11 Nov 2026, "Nov Leads" reached Calendly as "Nov+Leads", which would have put "+" in every
 * campaign / ad set / ad name on the Leads page.
 */
/**
 * THE CALENDLY FORM'S OWN QUESTIONS (read off the live booking form, 11 Nov 2026; owner: "phone number is empty, the
 * dropdown is empty — did you even see what questions are there"). Calendly prefills custom questions by position,
 * a1 = the first custom question, and phone through `location` (this is a phone-call event). Checked live:
 *   location → Phone number · a1 → Which service are you after? (dropdown: the value must be one of its options,
 *   word for word) · a2 → Please share anything… · a3 → #1 goal in the next 90 days · a4 → struggles ·
 *   a5 → monthly marketing budget (ticks: the option's exact words) · a6 → How did you find MD Marketing?
 * If questions are added, removed or reordered in Calendly, these positions move: re-read the form.
 */
// Calendly's question 1, word for word, in Calendly's order (read from the live "Inquiry call - MD Media" form,
// 17 Dec 2026, after the owner added the website's current services)
export const CALENDLY_SERVICES = ['Ongoing Marketing Services', 'Podcast Studio', 'Studio Hire', 'Content Creation Packages', 'Content Subscriptions', 'Strategy & Consulting', 'Branding Suite', 'Custom Websites', 'Content & Visibility', 'Campaign Shoots', 'Hospitality Marketing', 'Attribution Tracking', 'AI Agents', 'Not Sure'] as const
export const CALENDLY_BUDGETS = ['$2,000 – $3,500/month', '$4,000 – $7,500/month', '$8,000+/month', 'Not sure yet / Still figuring it out'] as const
/**
 * WHAT WE ASK ON OUR OWN SITE (mobile audit, 2 Jan 2027): today's services and the budget bands of the Q1 application.
 * Calendly's own form still holds the lists above, so the retainer goes across as its "Ongoing Marketing Services",
 * and a band Calendly does not have travels in the "anything that will help" answer instead.
 */
export const BOOK_CALL_SERVICES = ['Growth Partner Retainer', 'Strategy & Consulting', 'Branding Suite', 'Custom Websites', 'Content & Visibility', 'Campaign Shoots', 'Hospitality Marketing', 'Attribution Tracking', 'AI Agents', 'Not Sure'] as const
export const BOOK_CALL_BUDGETS = ['Under $4,500/month', '$4,500 to $6,000/month', '$6,000 to $10,000/month', '$10,000+/month', 'Not sure yet / Still figuring it out'] as const
export function calendlyService(s?: string | null): string {
  const t = String(s ?? '').trim()
  return t === 'Growth Partner Retainer' ? 'Ongoing Marketing Services' : t
}
/** Calendly's required "tell me about your business" answer: their words, plus a budget band Calendly cannot hold */
export function calendlyShare(share?: string | null, budget?: string | null): string {
  const words = String(share ?? '').trim(), b = String(budget ?? '').trim()
  const band = b && !(CALENDLY_BUDGETS as readonly string[]).includes(b) ? `Monthly budget: ${b}` : ''
  return [words, band].filter(Boolean).join('\n') || 'Not provided'
}

export type CallAnswers = { phone?: string; service?: string; share?: string; goal?: string; struggles?: string; budget?: string; found?: string }

export function calendlyEmbedUrl(opts: { utm: Utm; from?: string | null; cta?: string | null; prefill?: { name?: string; email?: string }; answers?: CallAnswers }): string {
  const pairs: [string, string][] = []
  const hasAd = UTM_KEYS.some(k => opts.utm[k])
  if (hasAd) {
    for (const k of UTM_KEYS) if (opts.utm[k]) pairs.push([k, clip(opts.utm[k]!)])
  } else {
    pairs.push(['utm_source', 'website'], ['utm_medium', 'book-a-call'])
    if (opts.cta) pairs.push(['utm_campaign', clip(opts.cta)])
  }
  const from = cleanFrom(opts.from)
  if (from) pairs.push([PAGE_PARAM, from])
  // step 1's answers fill Calendly's name and email (owner, 11 Nov 2026: "calendly comes in prefill details"), so the
  // booking carries the same email as the New lead and the webhook turns THAT lead into "Call booked"
  const name = opts.prefill?.name?.trim()
  const email = opts.prefill?.email?.trim()
  if (name) pairs.push(['name', name.slice(0, 120)])
  if (email) pairs.push(['email', email.slice(0, 200)])
  const a = opts.answers ?? {}
  const put = (k: string, v?: string) => { const t = v?.trim(); if (t) pairs.push([k, t.slice(0, 1000)]) }
  put('location', a.phone)
  const service = calendlyService(a.service)
  if ((CALENDLY_SERVICES as readonly string[]).includes(service)) put('a1', service)
  // a2 and a6 are required in Calendly and optional with us: answered here, so the calendar does not ask again
  if (opts.answers) put('a2', calendlyShare(a.share, a.budget))
  put('a3', a.goal); put('a4', a.struggles)
  if (a.budget && (CALENDLY_BUDGETS as readonly string[]).includes(a.budget)) put('a5', a.budget)
  if (opts.answers) put('a6', a.found?.trim() || 'Not provided')
  // the event's own "Phone number" question, the 7th (9 Dec 2026: the call became a Google Meet, so there is no
  // phone location to carry the number). Ignored by Calendly while the event has no 7th question.
  put('a7', a.phone)
  // Calendly's own embed flag: no cookie banner inside the frame
  pairs.push(['hide_gdpr_banner', '1'])
  return `${CALENDLY_CALL_URL}?${pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`
}

/** a link to /book-call gets the page it was clicked on (once — an existing from is kept) */
export function withFrom(href: string, origin: string, page: string): string {
  let u: URL
  try { u = new URL(href, origin) } catch { return href }
  if (u.origin !== origin || u.pathname !== BOOK_CALL_PATH) return href
  if (!u.searchParams.get('from')) u.searchParams.set('from', page.slice(0, 200))
  return u.pathname + u.search
}
