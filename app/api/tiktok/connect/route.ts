import { NextRequest, NextResponse } from 'next/server'
import { table } from '@/lib/db'
import { tiktokReady } from '@/app/lib/tiktok'
import { signTikTokState, tiktokAuthUrl } from '@/app/lib/tiktok-core'
import { clientIdOf, fail, requireClient } from '../access'

/**
 * GET /api/tiktok/connect?clientId= — send the person to TikTok's own permission screen for one client
 * (15 Dec 2026). Account manager+, on a client of theirs. 503 with a plain reason until TikTok has approved the app
 * and its details are set. The signed `state` (client, person, 10 minutes) is the callback's only authority.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const clientId = clientIdOf(req.nextUrl.searchParams.get('clientId'))
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  let userId: string
  try { userId = (await requireClient(clientId)).id } catch (e) { return fail(e) }
  const ready = tiktokReady()
  if (!ready.ok) return NextResponse.json({ error: ready.reason }, { status: 503 })
  const client = await table('clients').get(clientId)
  if (!client) return NextResponse.json({ error: 'No such client' }, { status: 404 })
  const state = signTikTokState({ clientId, userId, now: Date.now() }, ready.env.appSecret)
  return NextResponse.redirect(tiktokAuthUrl(ready.env.authUrl, state), 302)
}
