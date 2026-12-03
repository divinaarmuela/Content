import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Lead } from '@/lib/db-types'
import { requireRole, authzErrorResponse } from '../../lib/authz'
import { userMaySeePage } from '../../lib/page-access'

/** Every lead in the business.
 *
 *  Middleware only proves the caller is signed in, and clients sign in too
 *  (the /client portal). A team role is required here so a client account
 *  cannot read the agency's entire pipeline. */
export async function GET() {
  return withRequestCache(async () => {
  try {
    const user = await requireRole('scheduler') // a team member; excludes `client`
    // …and one who may open Leads (3 Dec 2026): hiding the page while this still answered was decoration
    if (!(await userMaySeePage(user, '/dashboard/leads'))) return NextResponse.json({ error: 'Leads is not one of your pages' }, { status: 403 })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }

  try {
    const data = await table<Lead>('leads').list({ orderBy: [['created_at', 'desc']] })
    return NextResponse.json(data)
  } catch (e) {
    console.error('Leads fetch error:', e)
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  })
}
