import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse } from '../../../lib/authz'
import { callEventType, openTimes } from '../../../lib/calendly-booking'
import { inviteeBody, offerSlots } from '../../../lib/calendly-booking-core'

export const dynamic = 'force-dynamic'

/**
 * GET /api/site-agent/check — WHAT THE CHAT WOULD BOOK, READ ONLY, for a super admin. It asks Calendly for the call's
 * own setup (its questions, in order, and how the phone number travels) and the open times, and shows the booking it
 * WOULD send for a made-up visitor. Nothing is booked and nobody is emailed. The token is never shown.
 *
 * It exists because the booking is built against what Calendly says at run time, not against a copy of it: this is
 * the one place to see that, before a real visitor does.
 */
export async function GET() {
  try {
    await requireRole('super_admin')
    const type = await callEventType()
    const times = await openTimes()
    const slots = offerSlots(times, 'Australia/Melbourne', Date.now())
    const sample = inviteeBody({
      eventType: type, start: slots[0]?.start ?? new Date().toISOString(), phone: '+61 400 000 000', tz: 'Australia/Melbourne',
      lead: { first_name: 'Sample', last_name: 'Visitor', email: 'sample@example.invalid', phone: '0400 000 000', business: 'Sample Co', service: 'Not Sure', need: 'A sample answer', found: 'Instagram', budget: null },
    })
    return NextResponse.json({
      event: { name: type.name ?? null, duration: type.duration ?? null, scheduling_url: type.scheduling_url },
      locations: (type.locations ?? []).map(l => l.kind),
      questions: [...(type.custom_questions ?? [])].sort((a, b) => a.position - b.position).map(q => ({ position: q.position, name: q.name, required: q.required === true, enabled: q.enabled !== false, choices: q.answer_choices ?? [] })),
      open_times_next_7_days: times.length,
      would_offer: slots,
      would_send: sample,
    })
  } catch (e) {
    if (e instanceof Error && /^Calendly |CALENDLY_TOKEN|event type/.test(e.message)) return NextResponse.json({ error: e.message }, { status: 502 })
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}
