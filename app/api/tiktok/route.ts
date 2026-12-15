import { NextRequest, NextResponse } from 'next/server'
import { disconnectTikTok, recentTikTokEvents, statusFor, tiktokReady } from '@/app/lib/tiktok'
import { liveLine } from '@/app/lib/tiktok-core'
import { clientIdOf, fail, requireClient } from './access'

/**
 * /api/tiktok (15 Dec 2026) — TikTok, direct: the card on a client's Social tab.
 * GET ?clientId=   whether TikTok is switched on, the connection (never a token), and the latest live updates.
 *                  Account manager+ on their client.
 * POST { clientId, action: 'disconnect' }   super admins only: TikTok is told to revoke, our copy is deleted.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const clientId = clientIdOf(req.nextUrl.searchParams.get('clientId'))
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  try { await requireClient(clientId) } catch (e) { return fail(e) }
  const ready = tiktokReady()
  const [{ connection }, events] = await Promise.all([statusFor(clientId), recentTikTokEvents(clientId).catch(() => [])])
  return NextResponse.json({
    configured: ready.ok, reason: ready.ok ? null : ready.reason, connection,
    live: events.flatMap(e => { const line = liveLine({ event: e.event, content: (e.content ?? {}) as Record<string, unknown> }); return line ? [{ id: e.id, line, at: e.received_at }] : [] }),
  })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const clientId = clientIdOf(body?.clientId)
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  try { await requireClient(clientId, 'super_admin') } catch (e) { return fail(e) }
  if (body?.action !== 'disconnect') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  try {
    const out = await disconnectTikTok(clientId)
    return out.removed ? NextResponse.json({ ok: true, revoked: out.revoked }) : NextResponse.json({ error: 'Not connected' }, { status: 404 })
  } catch (e) { return fail(e) }
}
