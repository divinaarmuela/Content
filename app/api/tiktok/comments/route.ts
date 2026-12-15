import { NextRequest, NextResponse } from 'next/server'
import { tiktokCommentAct, tiktokComments } from '@/app/lib/tiktok'
import { isCommentAction } from '@/app/lib/tiktok-core'
import { clientIdOf, fail, requireClient } from '../access'

/**
 * /api/tiktok/comments (15 Dec 2026). Account manager+ on their client.
 * GET  ?clientId=&videoId=                                   the comments on one post, hidden ones included
 * POST { clientId, action, videoId, commentId, text?, ours? } reply · hide · unhide · delete (own only) · like · unlike
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const clientId = clientIdOf(req.nextUrl.searchParams.get('clientId'))
  const videoId = clientIdOf(req.nextUrl.searchParams.get('videoId'))
  if (!clientId || !videoId) return NextResponse.json({ error: 'clientId and videoId are required' }, { status: 400 })
  try {
    await requireClient(clientId)
    return NextResponse.json({ comments: await tiktokComments(clientId, videoId, Date.now()) })
  } catch (e) { return fail(e) }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const clientId = clientIdOf(body?.clientId)
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  if (!isCommentAction(body?.action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  try {
    await requireClient(clientId)
    await tiktokCommentAct(clientId, {
      action: body.action, videoId: clientIdOf(body.videoId), commentId: clientIdOf(body.commentId),
      text: typeof body.text === 'string' ? body.text : undefined, ours: typeof body.ours === 'boolean' ? body.ours : undefined,
    }, Date.now())
    return NextResponse.json({ ok: true })
  } catch (e) { return fail(e) }
}
