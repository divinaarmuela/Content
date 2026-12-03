import { NextResponse } from 'next/server'
import { withRequestCache } from '@/lib/db'
import { requireSignedIn, authzErrorResponse } from '@/app/lib/authz'
import { commentsPdfName, filterForExport, mayReadClientComments, readExportChoice } from '@/app/lib/client-comments-core'
import { loadClientCommentRows, withThumbs } from '@/app/lib/client-comments'
import { clientCommentsPdf } from '@/app/lib/client-comments-pdf'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/social/client-comments/pdf[?client=<id>&which=not_approved&days=7|30|90] — the Comments view, as a PDF to
 * download (the owner, 3 Dec 2026). The same people, the same rows as the view: account managers, quality checkers
 * and super admins, each their own clients; the three choices narrow it, as the export panel shows.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await requireSignedIn()
      if (!mayReadClientComments(user as never)) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      // whose, which and how far back — the export panel's three choices (client-comments-core)
      const choice = readExportChoice(new URL(req.url).searchParams)
      const clientId = choice.clientId
      const { rows, clientName, posts } = await loadClientCommentRows(user)
      const shown = filterForExport(rows, choice, Date.now())
      const name = clientId ? clientName(clientId) ?? shown[0]?.client ?? null : null
      const madeAt = new Date().toISOString()
      // each post's card: its picture (a small copy, best effort), its networks, its words, a link that opens it
      const origin = new URL(req.url).origin
      const onShow = new Set(shown.map(r => r.post_id))
      const cards = new Map([...posts.entries()].filter(([id]) => onShow.has(id)))
      await withThumbs(cards, origin)
      const pdf = await clientCommentsPdf(shown, { clientName: name, madeAt, posts: cards, origin })
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${commentsPdfName(name, madeAt)}"`,
          'Cache-Control': 'no-store',
        },
      })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
