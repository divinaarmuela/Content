import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { getRow, patchRow, trashRow, duplicateRow, deleteRowForever } from '@/app/lib/docs-db'
import { respond } from '../../respond'

/**
 * ONE DATABASE ROW (every row is a page; its body saves through PUT /api/docs/[id] like any page).
 *   GET    → { row, schema, database, content }
 *   PATCH  { patch: { title?, icon?, values?, sort_key? }, session, seq } → { row, taken }   (cell by cell; an older
 *          save from the same tab never overwrites a newer one — docs-db-core mergeRowPatch)
 *   POST   { action: 'trash' | 'restore' | 'duplicate' } → { row }
 *   DELETE → { ok }   (for good — only a row already deleted)
 */
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const r = await getRow((await params).id)
    if (!r) throw new AuthzError('That row is gone', 404)
    return r
  })
}

export async function PATCH(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const body = await req.json().catch(() => null)
    const session = String(body?.session ?? '')
    const seq = Number(body?.seq)
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(session) || !Number.isInteger(seq) || seq < 1) throw new AuthzError('Bad save', 400)
    return patchRow(user, (await params).id, body?.patch, { session, seq })
  })
}

export async function POST(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const { id } = await params
    const action = String((await req.json().catch(() => null))?.action ?? '')
    switch (action) {
      case 'trash': return { row: await trashRow(id, true, user) }
      case 'restore': return { row: await trashRow(id, false, user) }
      case 'duplicate': return { row: await duplicateRow(user, id) }
      default: throw new AuthzError('Unknown action', 400)
    }
  })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    await deleteRowForever((await params).id)
    return { ok: true }
  })
}
