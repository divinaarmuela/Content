import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser, getPageWithBody, patchPage, saveContent, deleteForever } from '@/app/lib/docs'
import { cleanMetaPatch } from '@/app/lib/docs-core'
import { respond } from '../respond'

/**
 * ONE PAGE.
 *   GET    → { page, content }
 *   PATCH  { title?, icon?, cover?, cover_y?, client_id?, full_width?, small_text?, parent_id?, sort_key? } → { page }
 *   PUT    { content: Block[], session, seq } → { stale, updated_at }   (the autosave; an older save from the same tab
 *          is refused as stale, docs-autosave-core acceptSave)
 *   DELETE → { removed }   (for good — only a page already in the trash)
 */
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const { id } = await params
    const r = await getPageWithBody(id)
    if (!r) throw new AuthzError('That page is gone', 404)
    return r
  })
}

export async function PATCH(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    const cleaned = cleanMetaPatch(await req.json().catch(() => null))
    if ('error' in cleaned) throw new AuthzError(cleaned.error, 400)
    return { page: await patchPage(user, id, cleaned.patch) }
  })
}

export async function PUT(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    const body = await req.json().catch(() => null)
    const content = body?.content
    const session = String(body?.session ?? '')
    const seq = Number(body?.seq)
    if (!Array.isArray(content)) throw new AuthzError('Nothing to save', 400)
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(session) || !Number.isInteger(seq) || seq < 1) throw new AuthzError('Bad save', 400)
    return saveContent(user, id, content, { session, seq, live: body?.live === true })
  })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    return { removed: await deleteForever(id, user) }
  })
}
