import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { uploadProblem } from '@/app/lib/docs-core'
import { r2Configured, signUpload } from '@/app/lib/storage'
import { respond } from '../respond'

/**
 * A FILE FOR A PAGE (picture, video, audio, any document; a cover). The browser uploads straight to R2 with the
 * presigned URL, so files bigger than Vercel's 4.5 MB request limit work.
 *   POST { name, type, size } → { signedUrl, publicUrl, contentType }
 */
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  return respond(async () => {
    await requireDocsUser()
    const body = await req.json().catch(() => null)
    const name = String(body?.name ?? '').slice(0, 200)
    const type = String(body?.type ?? '') || 'application/octet-stream'
    const size = Number(body?.size ?? 0)
    const why = uploadProblem(name, type, size)
    if (why) throw new AuthzError(why, 415)
    if (!r2Configured()) throw new AuthzError('File storage is not set up', 503)
    const signed = await signUpload(`docs-${name}`, type, { expiresIn: 60 * 30 })
    return { signedUrl: signed.signedUrl, publicUrl: signed.publicUrl, contentType: type }
  })
}
