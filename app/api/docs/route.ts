import { requireDocsUser, workspace, createPage } from '@/app/lib/docs'
import { respond } from './respond'

/**
 * DOCS — the whole sidebar in one read, and new pages.
 *   GET  → { pages, favourites, me, people, clients }   (page metadata only; content is per page)
 *   POST { parent_id?, title?, after_id?, kind?: 'database' } → { page }
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return respond(async () => workspace(await requireDocsUser()))
}

export async function POST(req: Request) {
  return respond(async () => {
    const user = await requireDocsUser()
    const body = await req.json().catch(() => ({}))
    const page = await createPage(user, {
      parent_id: body?.parent_id ? String(body.parent_id) : null,
      title: typeof body?.title === 'string' ? body.title : '',
      after_id: body?.after_id ? String(body.after_id) : null,
      kind: body?.kind === 'database' ? 'database' : null,
    })
    return { page }
  })
}
