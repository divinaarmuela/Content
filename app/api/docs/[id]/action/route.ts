import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser, trashPage, restorePage, duplicatePage, setFavourite } from '@/app/lib/docs'
import { respond } from '../../respond'

/**
 * A ONE-WORD ACTION ON A PAGE.  POST { action: 'trash' | 'restore' | 'duplicate' | 'favourite' | 'unfavourite' }
 */
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    const action = String((await req.json().catch(() => null))?.action ?? '')
    switch (action) {
      case 'trash': await trashPage(id, user); return { ok: true }
      case 'restore': return { page: await restorePage(id, user) }
      case 'duplicate': return { page: await duplicatePage(user, id) }
      case 'favourite': await setFavourite(user, id, true); return { ok: true }
      case 'unfavourite': await setFavourite(user, id, false); return { ok: true }
      default: throw new AuthzError('Unknown action', 400)
    }
  })
}
