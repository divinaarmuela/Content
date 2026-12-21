import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { addComment, listComments, resolveComment } from '@/app/lib/docs-share'
import { respond } from '../../respond'

/**
 * A PAGE'S COMMENTS, from the team's side (every comment, internal notes included).
 *   GET → { comments }
 *   POST { body, parent_id?, block_id?, quote?, internal?, client_key? } → { comment }
 *   PATCH { comment_id, resolved } → { comment }   (resolve / reopen a thread — the team only)
 */
export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => { await requireDocsUser(); return { comments: await listComments((await params).id) } })
}

export async function POST(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const b = await req.json().catch(() => null)
    if (!b) throw new AuthzError('Write a comment first', 400)
    const comment = await addComment((await params).id, {
      body: String(b.body ?? ''), parent_id: b.parent_id ? String(b.parent_id) : null, block_id: b.block_id ? String(b.block_id) : null,
      quote: b.quote ? String(b.quote) : null, internal: !!b.internal, client_key: b.client_key ? String(b.client_key) : null,
    }, { kind: 'team', user })
    return { comment }
  })
}

export async function PATCH(req: Request) {
  return respond(async () => {
    const user = await requireDocsUser()
    const b = await req.json().catch(() => null)
    return { comment: await resolveComment(user, String(b?.comment_id ?? ''), b?.resolved !== false) }
  })
}
