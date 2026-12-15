import { NextRequest, NextResponse } from 'next/server'
import { connectTikTok, tiktokReady } from '@/app/lib/tiktok'
import { verifyTikTokState } from '@/app/lib/tiktok-core'

/**
 * GET /api/tiktok/callback/ — where TikTok sends the person back (15 Dec 2026). PUBLIC and Clerk-free: its only
 * authority is the signed `state`. Code → tokens (stored encrypted) → back to the client's Social page with
 * `?tiktok=`. No token is logged, returned or put in a URL we build.
 *
 * TikTok registers the address WITH its trailing slash (its rule); Next answers that with a redirect to the same
 * path without it, keeping the query, so the code arrives here either way.
 */
export const dynamic = 'force-dynamic'

const plain = (body: string, status: number) =>
  new NextResponse(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

const back = (req: NextRequest, clientId: string, result: Record<string, string>) => {
  const u = new URL(`/dashboard/clients/${encodeURIComponent(clientId)}/social`, req.url)
  for (const [k, v] of Object.entries(result)) u.searchParams.set(k, v)
  return NextResponse.redirect(u, 302)
}

export async function GET(req: NextRequest) {
  const ready = tiktokReady()
  if (!ready.ok) return plain(ready.reason, 503)
  const q = req.nextUrl.searchParams
  const state = verifyTikTokState(q.get('state'), ready.env.appSecret, Date.now())
  if (!state.ok) {
    return plain(state.reason === 'expired'
      ? 'This connect link has expired. Go back to the client and press Connect again.'
      : 'This connect link is not valid. Go back to the client and press Connect again.', 400)
  }
  const { clientId, userId } = state.payload
  // TikTok's guide names the value `auth_code`; `code` is read too, as the redirect has been seen written both ways
  const code = q.get('auth_code') ?? q.get('code')
  if (!code) return back(req, clientId, { tiktok: q.get('error') ? 'denied' : 'error', ...(q.get('error') ? {} : { reason: 'TikTok sent no code back' }) })
  try {
    await connectTikTok(ready, { code, clientId, userId, now: Date.now() })
    return back(req, clientId, { tiktok: 'connected' })
  } catch (e) {
    const reason = (e instanceof Error ? e.message : 'failed').slice(0, 160)
    console.warn('[tiktok] connect failed:', reason)
    return back(req, clientId, { tiktok: 'error', reason })
  }
}
