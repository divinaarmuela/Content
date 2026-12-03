import type { AgentLead } from './site-agent-core'

/**
 * BOOKING THE CALL FROM THE CHAT — the pure half (the owner, 3 Dec 2026: "can't it be filling up in the backend and
 * books it there?"). Calendly's Scheduling API: read the open times, offer a few in the conversation, create the
 * invitee for the one they pick. Read from Calendly's own developer pages on 3 Dec 2026:
 *   GET  /event_type_available_times?event_type=&start_time=&end_time=   → { collection: [{ status, start_time }] } (UTC)
 *   POST /invitees { event_type, start_time, invitee: { name, email, timezone }, location?, questions_and_answers?, tracking? }
 * "Standard notifications, calendar invites, reschedules, and workflows run as if booked via the Calendly UI."
 *
 * NOTHING ABOUT THE EVENT IS WRITTEN DOWN HERE. Calendly refuses a booking whose question text does not match the
 * event's own, word for word, so the questions, their order, which are required, and how the phone number travels
 * are READ from the event type each time (`inviteeBody` takes it as an argument). If the team edits the form in
 * Calendly, this follows; and whenever Calendly says no, the chat falls back to the calendar it always had.
 */

export type CalQuestion = { name: string; position: number; required?: boolean; enabled?: boolean; answer_choices?: string[] | null }
export type CalEventType = {
  uri: string
  scheduling_url: string
  name?: string
  duration?: number
  locations?: { kind: string }[] | null
  custom_questions?: CalQuestion[] | null
}

const bare = (u: string) => String(u ?? '').trim().toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '')

/** The event type the site's "Book a call" link points at — matched by its public address, never by position. */
export function pickEventType(types: readonly CalEventType[], callUrl: string): CalEventType | null {
  const want = bare(callUrl)
  return types.find(t => bare(t.scheduling_url) === want) ?? null
}

export type Slot = { start: string; label: string }

/** "Thu 4 Dec, 10:30 am" in the visitor's timezone. */
export function slotLabel(startIso: string, tz: string): string {
  const d = new Date(startIso)
  const day = d.toLocaleDateString('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
  const time = d.toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?(am|pm)/i, (_, m) => ` ${String(m).toLowerCase()}`)
  return `${day}, ${time}`
}

/**
 * A few times worth offering out of everything that is open: not within the next two hours (nobody is ready for a
 * call that soon), at most two a day, spread over the first days that have any — so the choice is "Thursday morning
 * or Friday afternoon", not six slots ten minutes apart.
 */
export function offerSlots(startTimes: readonly string[], tz: string, nowMs: number, max = 4): Slot[] {
  const soonest = nowMs + 2 * 3_600_000
  const open = [...new Set(startTimes)].filter(s => { const t = new Date(s).getTime(); return Number.isFinite(t) && t >= soonest }).sort()
  const byDay = new Map<string, string[]>()
  for (const s of open) {
    const key = new Date(s).toLocaleDateString('en-CA', { timeZone: tz })
    byDay.set(key, [...(byDay.get(key) ?? []), s])
  }
  const out: string[] = []
  for (const list of byDay.values()) {
    if (out.length >= max) break
    // the first of the day, and one from its later half when the day has several
    out.push(list[0])
    if (list.length > 2 && out.length < max) out.push(list[Math.floor(list.length / 2)])
  }
  return out.slice(0, max).map(start => ({ start, label: slotLabel(start, tz) }))
}

/** Our answers, in the order the booking form asks them (book-call-core: a1 … a6). */
function answersInOrder(l: AgentLead): string[] {
  const t = (v: unknown) => String(v ?? '').trim()
  return [t(l.service), t(l.need), t(l.goal), t(l.struggles), t(l.budget), t(l.found)]
}

/**
 * The body for POST /invitees. The questions are the EVENT'S, in its order; ours fill them by position, as the
 * prefilled calendar link does. A required question we hold no answer for is answered "Not provided" (Calendly
 * refuses a blank), and a dropdown is only ever given one of its own choices.
 */
export function inviteeBody(input: {
  eventType: CalEventType; start: string; lead: AgentLead; phone: string; tz: string
  utm?: Record<string, string | null | undefined> | null
}): Record<string, unknown> {
  const { eventType, lead } = input
  const t = (v: unknown) => String(v ?? '').trim()
  const ours = answersInOrder(lead)
  const questions = [...(eventType.custom_questions ?? [])].filter(q => q.enabled !== false).sort((a, b) => a.position - b.position)
  const qa: { question: string; answer: string; position: number }[] = []
  questions.forEach((q, i) => {
    let answer = ours[i] ?? ''
    const choices = (q.answer_choices ?? []).filter(Boolean)
    if (choices.length > 0 && answer && !choices.includes(answer)) {
      // Calendly keeps a choice exactly as it was typed, stray spaces and all (read live, 3 Dec 2026: "Podcast Studio ",
      // "Studio Hire ", "Not Sure "), so ours is matched ignoring case and outer spaces, and THEIR spelling is what is sent
      const loose = choices.find(c => c.trim().toLowerCase() === answer.trim().toLowerCase())
      answer = loose ?? ''
    }
    if (!answer && q.required) answer = choices.length > 0 ? choices[choices.length - 1] : 'Not provided'
    if (answer) qa.push({ question: q.name, answer: answer.slice(0, 1000), position: q.position })
  })
  const kinds = (eventType.locations ?? []).map(l => l.kind)
  // a phone-call event: the invitee's number rides on the location, as it does on Calendly's own form
  const location = kinds.includes('outbound_call') ? { kind: 'outbound_call', location: input.phone }
    : kinds.includes('ask_invitee') ? { kind: 'ask_invitee', location: input.phone }
    : kinds.length === 1 && !['physical', 'custom', 'inbound_call'].includes(kinds[0]) ? { kind: kinds[0] }
    : null
  const u = input.utm ?? {}
  const utm = (k: string) => { const v = t(u[k]); return v ? v.slice(0, 255) : null }
  return {
    event_type: eventType.uri,
    start_time: input.start,
    invitee: { name: `${t(lead.first_name)} ${t(lead.last_name)}`.trim(), first_name: t(lead.first_name), last_name: t(lead.last_name), email: t(lead.email), timezone: input.tz },
    ...(location ? { location } : {}),
    ...(qa.length ? { questions_and_answers: qa } : {}),
    tracking: {
      utm_source: utm('utm_source') ?? 'website', utm_medium: utm('utm_medium') ?? 'chat', utm_campaign: utm('utm_campaign'),
      utm_content: utm('utm_content'), utm_term: utm('utm_term'), salesforce_uuid: null,
    },
  }
}

/** The time they picked, if it is one of the times still open — the exact stored instant, or null. */
export function matchSlot(wanted: string, open: readonly string[]): string | null {
  const w = new Date(wanted).getTime()
  if (!Number.isFinite(w)) return null
  return open.find(s => new Date(s).getTime() === w) ?? null
}
