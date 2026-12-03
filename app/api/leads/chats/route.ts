import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import { requireRole, authzErrorResponse } from '../../../lib/authz'
import { userMaySeePage } from '../../../lib/page-access'
import { chatsForReading, type ChatLogRow } from '../../../lib/site-chat-log-core'

export const dynamic = 'force-dynamic'

/**
 * THE WEBSITE ASSISTANT'S CHATS, FOR THE TEAM TO READ (the owner, 3 Dec 2026: "there should be a chat logs page
 * here … AI agent logs"). Read only. Whoever may open Leads may read these: a chat is an enquiry before it is a lead.
 * `?email=` narrows to one person's chats, for a lead's own page.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler') // a team member; excludes `client`
      if (!(await userMaySeePage(user, '/dashboard/leads'))) return NextResponse.json({ error: 'Leads is not one of your pages' }, { status: 403 })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
    try {
      const email = new URL(req.url).searchParams.get('email')
      const rows = await table<ChatLogRow>('site_chats' as never).list()
      return NextResponse.json({ chats: chatsForReading(rows as ChatLogRow[], email) })
    } catch (e) {
      console.error('chat logs fetch error:', e)
      return NextResponse.json({ error: (e as Error).message }, { status: 500 })
    }
  })
}
