import { NextRequest, NextResponse } from 'next/server'
import { tiktokInsights } from '@/app/lib/tiktok'
import { clientIdOf, fail, requireClient } from '../access'

/** GET /api/tiktok/insights?clientId= — the account's figures and its recent posts' (15 Dec 2026). Account manager+ on their client. */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const clientId = clientIdOf(req.nextUrl.searchParams.get('clientId'))
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  try {
    await requireClient(clientId)
    return NextResponse.json(await tiktokInsights(clientId, Date.now()))
  } catch (e) { return fail(e) }
}
