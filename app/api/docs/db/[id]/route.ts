import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { getDatabase, changeSchema } from '@/app/lib/docs-db'
import { cleanSchemaOp } from '@/app/lib/docs-db-core'
import { respond } from '../../respond'

/**
 * ONE DATABASE (the page id).
 *   GET  → { schema, rev, rows }
 *   POST { op: SchemaOp } → { schema, rev }   (one change to its properties or views, applied in claim())
 */
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    return getDatabase((await params).id)
  })
}

export async function POST(req: Request, { params }: Ctx) {
  return respond(async () => {
    const user = await requireDocsUser()
    const op = cleanSchemaOp((await req.json().catch(() => null))?.op)
    if ('error' in op) throw new AuthzError(op.error, 400)
    return changeSchema((await params).id, op, user)
  })
}
