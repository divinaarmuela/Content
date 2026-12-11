import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse } from '@/app/lib/authz'
import { cancelCall, listUpcomingCalls } from '@/app/lib/calendly'

/**
 * TEMPORARY, super admin only (11 Dec 2026): see the upcoming Calendly calls and cancel the test ones, one at a
 * time. Removed again once they are gone.
 */
export const dynamic = 'force-dynamic'

async function gate() {
  try { await requireRole('super_admin'); return null } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}

export async function GET() {
  const no = await gate()
  if (no) return no
  try {
    return NextResponse.json({ calls: await listUpcomingCalls() })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Calendly did not answer' }, { status: 502 })
  }
}

export async function POST(req: Request) {
  const no = await gate()
  if (no) return no
  try {
    const { id } = await req.json()
    await cancelCall(String(id ?? ''))
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Calendly did not answer' }, { status: 502 })
  }
}
