import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { getShare, setShare } from '@/app/lib/docs-share'
import { respond } from '../../respond'

/**
 * SHARING A PAGE TO ITS CLIENT'S PORTAL (stage 3).
 *   GET → ShareState     PUT { access: 'off' | 'view' | 'comment', include_subpages } → ShareState
 */
export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => { await requireDocsUser(); return getShare((await params).id) })
}

export async function PUT(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const body = await req.json().catch(() => null)
    const access = body?.access
    if (access !== 'off' && access !== 'view' && access !== 'comment') throw new AuthzError('Pick who can see it', 400)
    return setShare(user, (await params).id, { access, include_subpages: body?.include_subpages !== false })
  })
}
