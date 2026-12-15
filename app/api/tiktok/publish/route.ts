import { NextRequest, NextResponse } from 'next/server'
import { tiktokPublish, tiktokPublishStatus, tiktokSettings } from '@/app/lib/tiktok'
import { isPrivacyLevel, type Promotion, type TikTokPublishRequest } from '@/app/lib/tiktok-core'
import { clientIdOf, fail, requireClient } from '../access'

/**
 * /api/tiktok/publish (15 Dec 2026). Account manager+ on their client.
 * GET  ?clientId=              the account's own posting settings (who can see a post, what it allows)
 * GET  ?clientId=&publishId=   where a post is up to
 * POST { clientId, post }      publish one video or photo post — ONE call to TikTok, never retried here
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const clientId = clientIdOf(req.nextUrl.searchParams.get('clientId'))
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  try {
    await requireClient(clientId)
    const publishId = req.nextUrl.searchParams.get('publishId')?.trim()
    if (publishId) return NextResponse.json({ status: await tiktokPublishStatus(clientId, publishId, Date.now()) })
    return NextResponse.json({ settings: await tiktokSettings(clientId, Date.now()) })
  } catch (e) { return fail(e) }
}

const PROMOTIONS: readonly Promotion[] = ['none', 'own_brand', 'paid_partnership']
const text = (v: unknown) => (typeof v === 'string' ? v : '')

/** the browser's post → the typed request, or null when it is not one */
function readPost(p: Record<string, unknown> | null | undefined): TikTokPublishRequest | null {
  if (!p) return null
  const promotion = PROMOTIONS.includes(p.promotion as Promotion) ? p.promotion as Promotion : 'none'
  if (p.kind === 'video') {
    return { kind: 'video', videoUrl: text(p.videoUrl), caption: text(p.caption), promotion, allowComments: p.allowComments === true, allowDuet: p.allowDuet === true, allowStitch: p.allowStitch === true, draft: p.draft === true }
  }
  if (p.kind === 'photo') {
    return {
      kind: 'photo', photoUrls: Array.isArray(p.photoUrls) ? p.photoUrls.filter((u): u is string => typeof u === 'string') : [],
      coverIndex: typeof p.coverIndex === 'number' ? p.coverIndex : 0, title: text(p.title), caption: text(p.caption),
      privacy: isPrivacyLevel(p.privacy) ? p.privacy : null, promotion, allowComments: p.allowComments === true, draft: p.draft === true,
    }
  }
  return null
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const clientId = clientIdOf(body?.clientId)
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
  const post = readPost(body?.post as Record<string, unknown> | null)
  if (!post) return NextResponse.json({ error: 'Say whether this is a video or a photo post.' }, { status: 400 })
  // the person confirms what they are posting and that they may post it — the tick on the Publish tab
  if (body?.consent !== true) return NextResponse.json({ error: 'Tick the box to confirm before posting.' }, { status: 400 })
  try {
    await requireClient(clientId)
    return NextResponse.json(await tiktokPublish(clientId, post, Date.now()))
  } catch (e) { return fail(e) }
}
