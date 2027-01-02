import type { AgentLead } from './site-agent-core'
import { calendlyService, calendlyShare } from './book-call-core'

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

/**
 * THE VISITOR SAYS WHEN THEY ARE FREE, AND THAT IS WHAT IS CHECKED (the owner, 3 Dec 2026: "ask them when are they
 * free and check the time that suits them … calendar should never open here but conversation only").
 * `want.date` is a day in the visitor's timezone (YYYY-MM-DD); `want.part` narrows it to a part of that day.
 * Returns the open times inside what they asked for (`matched: true`), spread across it rather than the first four
 * in a row. When nothing they asked for is open, returns the nearest open times instead (`matched: false`): the
 * rest of that day first, then the days after it, so the agent can say "that's taken, how about …".
 */
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'any'
export type Want = { date?: string | null; part?: DayPart | null }
const DATE = /^\d{4}-\d{2}-\d{2}$/
const localDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: tz })
const localHour = (iso: string, tz: string) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)))
const inPart = (hour: number, part: DayPart) => part === 'morning' ? hour < 12 : part === 'afternoon' ? hour >= 12 && hour < 17 : part === 'evening' ? hour >= 17 : true
const spread = (list: readonly string[], max: number) => list.length <= max ? [...list] : Array.from({ length: max }, (_, i) => list[Math.round(i * (list.length - 1) / (max - 1))])

export function slotsFor(startTimes: readonly string[], tz: string, nowMs: number, want: Want | null | undefined, max = 4): { matched: boolean; slots: Slot[] } {
  const soonest = nowMs + 2 * 3_600_000
  const open = [...new Set(startTimes)].filter(s => { const t = new Date(s).getTime(); return Number.isFinite(t) && t >= soonest }).sort()
  const date = want?.date && DATE.test(want.date) ? want.date : null
  const part: DayPart = want?.part ?? 'any'
  const label = (list: readonly string[]) => list.map(start => ({ start, label: slotLabel(start, tz) }))
  if (!date && part === 'any') return { matched: true, slots: offerSlots(open, tz, nowMs, max) }
  const wanted = open.filter(s => (!date || localDay(s, tz) === date) && inPart(localHour(s, tz), part))
  if (wanted.length > 0) return { matched: true, slots: label(date ? spread(wanted, max) : spread(wanted.slice(0, 12), max)) }
  // nothing they asked for is open: the rest of that day, then what is open from that day on
  const sameDay = date ? open.filter(s => localDay(s, tz) === date) : []
  if (sameDay.length > 0) return { matched: false, slots: label(spread(sameDay, max)) }
  const after = date ? open.filter(s => localDay(s, tz) > date) : open
  return { matched: false, slots: offerSlots(after.length > 0 ? after : open, tz, nowMs, max) }
}

/** The first moment worth asking Calendly about for a wanted day: that day's start, never the past. */
export function windowStart(want: Want | null | undefined, nowMs: number): number {
  const date = want?.date && DATE.test(want.date) ? want.date : null
  if (!date) return nowMs
  // a day early covers every timezone's version of "that day"; the filter above does the exact cut
  const t = Date.parse(`${date}T00:00:00Z`) - 14 * 3_600_000
  return Number.isFinite(t) ? Math.max(nowMs, Math.min(t, nowMs + 60 * 86_400_000)) : nowMs
}

/** Our answers, in the order the booking form asks them (book-call-core: a1 … a6). */
function answersInOrder(l: AgentLead): string[] {
  const t = (v: unknown) => String(v ?? '').trim()
  return [calendlyService(l.service), calendlyShare(l.need, l.budget), t(l.goal), t(l.struggles), t(l.budget), t(l.found)]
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
  // a question that asks for their number (a video-call event has no phone location to carry it) takes the number
  // and is not one of our six, so the answers after it keep their places (9 Dec 2026)
  const asksPhone = (name: string) => /\b(phone|mobile)\b/i.test(name)
  let i = 0
  questions.forEach(q => {
    if (asksPhone(q.name)) {
      const phone = t(input.phone) || (q.required ? 'Not provided' : '')
      if (phone) qa.push({ question: q.name, answer: phone, position: q.position })
      return
    }
    let answer = ours[i++] ?? ''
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
