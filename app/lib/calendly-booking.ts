import 'server-only'
import { CALENDLY_CALL_URL } from './book-call-core'
import { inviteeBody, matchSlot, pickEventType, type CalEventType } from './calendly-booking-core'
import { fullAgentPhone, type AgentLead } from './site-agent-core'

/**
 * BOOKING THE CALL FROM THE CHAT — the I/O half (calendly-booking-core has the rules and the endpoints' shapes).
 * Uses CALENDLY_TOKEN, the personal access token already in Vercel for the bookings webhook. Every function here
 * THROWS when Calendly says no; the agent's route catches that and tells the visitor the team will ring to lock a
 * time in (their details are already saved). The chat never opens a calendar.
 */
const API = 'https://api.calendly.com'

async function cal(path: string, init: RequestInit = {}): Promise<any> {
  const token = process.env.CALENDLY_TOKEN?.trim()
  if (!token) throw new Error('CALENDLY_TOKEN is not set')
  const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }, cache: 'no-store' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`Calendly ${r.status}: ${j?.message ?? j?.title ?? 'request failed'}${j?.details ? ' — ' + JSON.stringify(j.details).slice(0, 400) : ''}`)
  return j
}

export const bookingIsOn = (): boolean => Boolean(process.env.CALENDLY_TOKEN?.trim())

let cached: { at: number; type: CalEventType } | null = null

/** The event type behind the site's "Book a call", with its questions and its location — read fresh every ten minutes. */
export async function callEventType(): Promise<CalEventType> {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.type
  const me = (await cal('/users/me')).resource
  const list = (await cal(`/event_types?${new URLSearchParams({ user: me.uri, count: '100' })}`)).collection as CalEventType[]
  const found = pickEventType(list ?? [], CALENDLY_CALL_URL)
  if (!found) throw new Error('The call’s event type was not found on this Calendly account')
  // the single read carries the questions and locations whether or not the list did
  const full = (await cal(found.uri.replace(API, ''))).resource as CalEventType
  cached = { at: Date.now(), type: { ...found, ...full } }
  return cached.type
}

/** Every open start time in the seven days from `from` (Calendly answers a week at a time), in UTC. */
export async function openTimes(from = Date.now()): Promise<string[]> {
  const type = await callEventType()
  const start = Math.max(from, Date.now()) + 5 * 60_000
  const q = new URLSearchParams({
    event_type: type.uri,
    start_time: new Date(start).toISOString(),
    end_time: new Date(start + 7 * 86_400_000 - 6 * 60_000).toISOString(),
  })
  const j = await cal(`/event_type_available_times?${q}`)
  return ((j.collection ?? []) as { status?: string; start_time?: string }[])
    .filter(s => s.status === 'available' && s.start_time).map(s => String(s.start_time))
}

/** Book it. The time must still be open — asked again here, so a slot somebody else took is refused before Calendly is. */
export async function bookCall(input: { lead: AgentLead; start: string; tz: string; utm?: Record<string, string | null | undefined> | null }):
  Promise<{ start: string; cancel_url: string | null; reschedule_url: string | null; event: string | null }> {
  // the week that holds the chosen time: a visitor may have asked for a day well past this week
  const [type, open] = await Promise.all([callEventType(), openTimes(new Date(input.start).getTime() - 86_400_000)])
  const start = matchSlot(input.start, open)
  if (!start) throw new Error('That time is no longer open')
  const body = inviteeBody({ eventType: type, start, lead: input.lead, phone: fullAgentPhone(String(input.lead.phone ?? '')), tz: input.tz, utm: input.utm })
  const r = (await cal('/invitees', { method: 'POST', body: JSON.stringify(body) })).resource ?? {}
  return { start, cancel_url: r.cancel_url ?? null, reschedule_url: r.reschedule_url ?? null, event: r.event ?? null }
}
