import { requireDocsUser } from '@/app/lib/docs'
import { createForm, listForms } from '@/app/lib/forms'
import { respond } from '../docs/respond'

/**
 * FORMS (22 Dec 2026) — the team's list, and new forms.
 *   GET  → { forms }   POST { title?, description?, questions? } → { form }
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return respond(async () => { await requireDocsUser(); return { forms: await listForms() } })
}

export async function POST(req: Request) {
  return respond(async () => {
    const user = await requireDocsUser()
    const body = await req.json().catch(() => ({}))
    return { form: await createForm(user, body ?? {}) }
  })
}
