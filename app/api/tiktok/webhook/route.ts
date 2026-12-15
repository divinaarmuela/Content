import { NextRequest, NextResponse } from 'next/server'
import { recordTikTokEvent, tiktokReady } from '@/app/lib/tiktok'
import { verifyTikTokSignature } from '@/app/lib/tiktok-core'

/**
 * POST /api/tiktok/webhook — TikTok's live updates (comment.update, post.publish.*), 15 Dec 2026. PUBLIC: its
 * authority is the `Tiktok-Signature` header, checked against the body exactly as it arrived. A delivery is stored
 * once and never acted on. Unsigned or badly signed deliveries are refused and nothing is kept.
 */
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const ready = tiktokReady()
  if (!ready.ok) return NextResponse.json({ error: 'not set up' }, { status: 503 })
  const raw = await req.text()
  if (!verifyTikTokSignature(req.headers.get('tiktok-signature'), raw, ready.env.appSecret, Math.floor(Date.now() / 1000))) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  }
  let body: unknown
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'not JSON' }, { status: 400 }) }
  const out = await recordTikTokEvent(body, Date.now()).catch(() => ({ stored: false }))
  return NextResponse.json({ ok: true, stored: out.stored })
}
