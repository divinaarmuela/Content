'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

/** TEMPORARY (11 Dec 2026): the upcoming Calendly calls, each with its own Cancel. Removed once the test ones are gone. */
type Call = { id: string; name: string; start_time: string; created_at: string; invitees: { name: string; email: string }[] }
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export default function TestBookings() {
  const [calls, setCalls] = useState<Call[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const res = await fetch('/api/calendly/test-bookings', { cache: 'no-store' })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error ?? 'Calendly did not answer'); return }
    setCalls(json.calls as Call[])
  }, [])
  useEffect(() => { void load() }, [load])

  const cancel = async (c: Call) => {
    setBusy(c.id); setError(null)
    const res = await fetch('/api/calendly/test-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id }) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) setError(json.error ?? 'Could not cancel')
    setBusy(null)
    await load()
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">Upcoming Calendly calls</h1>
      <p className="text-sm text-muted-foreground">Cancel takes the call off Calendly and its calendar, and Calendly emails the person who booked it.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!calls && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {calls && calls.length === 0 && <p className="text-sm">No upcoming calls.</p>}
      {calls?.map(c => (
        <div key={c.id} data-call={c.id} className="flex items-center justify-between gap-4 rounded-lg border p-4">
          <div className="min-w-0">
            <p className="font-medium">{when(c.start_time)}</p>
            <p className="text-sm">{c.invitees.map(i => `${i.name} (${i.email})`).join(', ') || 'No one'}</p>
            <p className="text-xs text-muted-foreground">{c.name} · booked {when(c.created_at)}</p>
          </div>
          <Button variant="destructive" disabled={busy !== null} onClick={() => void cancel(c)}>{busy === c.id ? 'Cancelling…' : 'Cancel call'}</Button>
        </div>
      ))}
    </div>
  )
}
