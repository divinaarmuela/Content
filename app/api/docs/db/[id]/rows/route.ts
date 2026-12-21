import { requireDocsUser } from '@/app/lib/docs'
import { createRow } from '@/app/lib/docs-db'
import { respond } from '../../../respond'

/** A NEW ROW.  POST { id?, sort_key?, title?, values? } → { row }  (a repeat with the same id changes nothing) */
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireDocsUser()
    const body = await req.json().catch(() => ({}))
    return { row: await createRow(user, (await params).id, body ?? {}) }
  })
}
