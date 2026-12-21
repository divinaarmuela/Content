import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse } from '@/app/lib/authz'
import { putObject, r2Configured } from '@/app/lib/storage'

/**
 * A PICTURE FOR A CLIENT EMAIL. POST form: file → { url } (super admins only). PNG, JPEG, GIF or WebP up to 4 MB, never
 * SVG (it can carry script, and mail apps do not show it). Stored in R2 like every other upload; the email links it
 * by its https address.
 */
export const dynamic = 'force-dynamic'

const KINDS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const MAX_BYTES = 4 * 1024 * 1024

export async function POST(req: Request) {
  try { await requireRole('super_admin') } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Pick a picture to add' }, { status: 400 })
  const ext = KINDS[file.type]
  if (!ext) return NextResponse.json({ error: 'Use a PNG, JPEG, GIF or WebP picture' }, { status: 415 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That picture is too large. Use one under 4 MB.' }, { status: 413 })
  if (!r2Configured()) return NextResponse.json({ error: 'File storage is not configured' }, { status: 503 })
  const bytes = Buffer.from(await file.arrayBuffer())
  const name = createHash('sha1').update(bytes).digest('hex').slice(0, 24)
  const { publicUrl } = await putObject(`email-picture-${name}.${ext}`, bytes, file.type)
  return NextResponse.json({ url: publicUrl })
}
