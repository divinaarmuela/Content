import { NextResponse } from 'next/server'
import { withRequestCache } from '@/lib/db'
import { authzErrorResponse } from '../../../lib/authz'
import { loadCrm, requireCrm } from '../../../lib/crm'

/**
 * GET /api/leads/crm — the CRM's four pages in one answer: every person with their timeline, the companies and the
 * deals board (crm-core.ts). Super admins only, less the people the owner named (crm.ts `requireCrm`). Read only.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return withRequestCache(async () => {
    try {
      await requireCrm()
      return NextResponse.json(await loadCrm())
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
