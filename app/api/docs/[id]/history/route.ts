import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser, overwriteContent } from '@/app/lib/docs'
import { getVersion, listVersions, restoreVersion } from '@/app/lib/docs-history'
import { respond } from '../../respond'

/**
 * A PAGE'S HISTORY.
 *   GET            → { versions, latest_at }      one entry per editing session, newest first (no content)
 *   GET ?v=<id>    → { version, content }         the page as it was then
 *   POST { version_id, seen_latest_at } → { restored_at }   put it back; 409 if someone saved after History was opened
 */
export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const { id } = await params
    const v = new URL(req.url).searchParams.get('v')
    if (v) return getVersion(id, v)
    const versions = await listVersions(id)
    return { versions, latest_at: versions[0]?.at ?? null }
  })
}

export async function POST(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    const b = await req.json().catch(() => null)
    if (!b?.version_id) throw new AuthzError('Pick a version', 400)
    return restoreVersion(user, id, String(b.version_id), b.seen_latest_at ? String(b.seen_latest_at) : null, content => overwriteContent(user, id, content))
  })
}
