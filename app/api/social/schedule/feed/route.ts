import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { PublishJob, SocialAccount } from '@/lib/db-types'
import { requireRole } from '@/app/lib/authz'
import { assertClientAccess } from '@/app/lib/social-schedule'
import { scheduleErrorResponse } from '@/app/lib/social-schedule'
import { feedFor } from '@/app/lib/one-portal-schedule'
import { ourPostKeys, tagPostedBy } from '@/app/lib/feed-preview-core'

const FEED_NETWORKS = new Set(['instagram', 'facebook', 'tiktok', 'linkedin'])

/**
 * THE ACCOUNT'S OWN FEED, for the Preview, the post window's "How it sits on the client's Instagram" and its Feed
 * preview tab (Instagram, Facebook, TikTok, LinkedIn) (the
 * owner, 24 Sep 2026, pointing at Later's visual planner). The 25 most recent posts that exist on the Instagram
 * account, including everything published outside this dashboard, so the planned posts can be judged against
 * the grid they will join.
 *
 * THE SAME FEED THE CLIENT PORTAL DRAWS (the owner, 2 Nov 2026: "like client portal"): `feedFor` is the portal's
 * own reader — the `portal_feeds` copy, refreshed from Zernio when older than 15 minutes — so the dashboard and
 * "Your feed" show the same posts, and a dashboard open does not call Zernio on every look.
 *
 * Read only towards the client's account, and never fatal: a feed that cannot be read gives an empty feed and
 * the page says so, rather than failing.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler')
      const url = new URL(req.url)
      const accountId = String(url.searchParams.get('account') ?? '').trim()
      if (!accountId) return NextResponse.json({ error: 'Which account?' }, { status: 400 })

      const account = await table<SocialAccount>('social_accounts').get(accountId)
      if (!account || !account.client_id) return NextResponse.json({ error: 'Account not found' }, { status: 404 })
      await assertClientAccess(user, account.client_id)
      // THE FEED PREVIEW TAB (the owner, 2 Nov 2026: "instagram facebook tiktok or linkedin"): `feedFor` reads any
      // account through Zernio's /accounts/{id}/posts — live read that day: Instagram 25, Facebook 25, TikTok 10,
      // LinkedIn none (Zernio answers `posts: []` for a LinkedIn profile, so the tab says so)
      if (!FEED_NETWORKS.has(String(account.platform))) return NextResponse.json({ tiles: [], reason: 'unsupported' })

      const providerId = String((account as { provider_account_id?: string }).provider_account_id ?? '')
      if (!providerId) return NextResponse.json({ tiles: [], reason: 'not_connected' })

      const { tiles: read, problem } = await feedFor(account, new Date())
      // WHO POSTED EACH ONE (the owner, 8 Dec 2026): ours when one of this client's publishes recorded its link
      const jobs = await table<PublishJob>('publish_jobs').list({ by: { client_id: account.client_id } }).catch(() => [] as PublishJob[])
      const tiles = tagPostedBy(read, ourPostKeys(jobs as never[]))
      return NextResponse.json({
        tiles,
        handle: account.username ?? null,
        ...(problem ? { reason: 'unreadable' as const } : {}),
      })
    } catch (e) {
      return scheduleErrorResponse(e)
    }
  })
}
