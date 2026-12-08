import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { PublishJob, SocialAccount } from '@/lib/db-types'
import { requireRole } from '@/app/lib/authz'
import { assertClientAccess, scheduleErrorResponse } from '@/app/lib/social-schedule'
import { feedFor } from '@/app/lib/one-portal-schedule'
import { ourPostKeys, outsidePosts, tagPostedBy } from '@/app/lib/feed-preview-core'

const FEED_NETWORKS = new Set(['instagram', 'facebook', 'tiktok', 'linkedin'])

/**
 * GET /api/social/schedule/outside?client= — the posts on this client's accounts that did NOT go out from here, for
 * the calendars (the owner, 8 Dec 2026: "posted by MD Media tags and not posted by MD Media"). Each connected
 * account's feed is the copy the portal and the Feed preview already read (`feedFor`: kept 15 minutes, the newest 25
 * posts), so a calendar open does not call the provider on every look. Read only, and never fatal: an account whose
 * feed cannot be read adds nothing.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler')
      const clientId = String(new URL(req.url).searchParams.get('client') ?? '').trim()
      if (!clientId) return NextResponse.json({ error: 'Which client?' }, { status: 400 })
      await assertClientAccess(user, clientId)
      const [accounts, jobs] = await Promise.all([
        table<SocialAccount>('social_accounts').list({ by: { client_id: clientId } }),
        table<PublishJob>('publish_jobs').list({ by: { client_id: clientId } }).catch(() => [] as PublishJob[]),
      ])
      const ours = ourPostKeys(jobs as never[])
      const now = new Date()
      const feeds = await Promise.all(accounts
        .filter(a => a.active !== false && FEED_NETWORKS.has(String(a.platform)) && !!a.provider_account_id)
        .map(async a => {
          const { tiles } = await feedFor(a, now).catch(() => ({ tiles: [] }))
          return { account_id: a.id, platform: String(a.platform), tiles: tagPostedBy(tiles, ours) }
        }))
      return NextResponse.json({ posts: outsidePosts(feeds) })
    } catch (e) {
      return scheduleErrorResponse(e)
    }
  })
}
