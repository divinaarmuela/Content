import { AuthzError } from '@/app/lib/authz'
import { requireDocsUser } from '@/app/lib/docs'
import { deleteForm, deleteResponse, getForm, listResponses, notifyList, updateForm } from '@/app/lib/forms'
import { table } from '@/lib/db'
import type { TeamUser as TeamUserRow } from '@/lib/db-types'
import { respond } from '../../docs/respond'

/**
 * ONE FORM (22 Dec 2026).
 *   GET    → { form, responses }
 *   PATCH  { title?, description?, questions?, status? } → { form }
 *   DELETE            → the form and all its answers
 *   DELETE ?response=<id> → one answer
 */
export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const { id } = await params
    const form = await getForm(id)
    if (!form) throw new AuthzError('That form was not found', 404)
    const team = (await table<TeamUserRow>('team_users').list()).filter(u => u.active_status !== false && u.role !== 'client' && !!u.email)
      .map(u => ({ id: String(u.id), name: String(u.name || u.email) })).sort((a, b) => a.name.localeCompare(b.name))
    return { form, responses: await listResponses(id), team, notify: notifyList(form) }
  })
}

export async function PATCH(req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const { id } = await params
    if (!(await getForm(id))) throw new AuthzError('That form was not found', 404)
    return { form: await updateForm(id, (await req.json().catch(() => ({}))) ?? {}) }
  })
}

export async function DELETE(req: Request, { params }: Ctx) {
  return respond(async () => {
    await requireDocsUser()
    const { id } = await params
    const rid = new URL(req.url).searchParams.get('response')
    if (rid) { await deleteResponse(rid); return { ok: true } }
    await deleteForm(id)
    return { ok: true }
  })
}
