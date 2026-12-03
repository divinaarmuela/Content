import { NextResponse } from 'next/server'
import { withRequestCache } from '@/lib/db'
import { requireSignedIn, authzErrorResponse } from '@/app/lib/authz'
import { mayReadClientComments } from '@/app/lib/client-comments-core'
import { loadClientCommentRows } from '@/app/lib/client-comments'

export const dynamic = 'force-dynamic'

/**
 * GET /api/social/client-comments — the clients' recent comments on posts, newest first, for the Post approval
 * page's Comments view. Account managers, quality checkers and super admins only; each sees their own clients.
 */
export async function GET() {
  return withRequestCache(async () => {
    try {
      const user = await requireSignedIn()
      if (!mayReadClientComments(user as never)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      // one loader for the view and its PDF (client-comments.ts), so both list exactly the same rows
      const { rows } = await loadClientCommentRows(user)
      return NextResponse.json({ rows })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
