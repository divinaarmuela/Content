import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse } from '@/app/lib/authz'
import { keepStockPhoto, searchStock, stockConfigured } from '@/app/lib/email-photos'
import { PHOTOS_NOT_SET_UP } from '@/app/lib/email-photos-core'

/**
 * "Find a photo" for a client email (super admins only). GET ?q= → Pixabay results (cached 24 hours). POST { source }
 * → the chosen photo copied into our storage, { url } of our copy (Pixabay forbids permanent hotlinking).
 */
export const dynamic = 'force-dynamic'

async function gate() {
  try { await requireRole('super_admin'); return null } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}

export async function GET(req: Request) {
  const no = await gate()
  if (no) return no
  if (!stockConfigured()) return NextResponse.json({ error: PHOTOS_NOT_SET_UP, notSetUp: true }, { status: 503 })
  try {
    return NextResponse.json({ photos: await searchStock(new URL(req.url).searchParams.get('q') ?? '') })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Photo search failed' }, { status: 502 })
  }
}

export async function POST(req: Request) {
  const no = await gate()
  if (no) return no
  const body = await req.json().catch(() => ({})) as { source?: string }
  try {
    return NextResponse.json({ url: await keepStockPhoto({ source: String(body.source ?? '') }) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The photo could not be kept' }, { status: 400 })
  }
}
