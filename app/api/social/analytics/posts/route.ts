import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, SocialAccount } from '@/lib/db-types'
import { requireRole, authzErrorResponse } from '@/app/lib/authz'
import { followersFor, publishedBetween, withLivePictures } from '@/app/lib/social-analytics'
import { metaStatsFor, metaTotalsFor } from '@/app/lib/analytics-meta'
import { channelNumbers, followersTagged, sourceLabel, sumOfPosts, withMetaStats } from '@/app/lib/analytics-meta-core'
import { latestFollowers } from '@/app/lib/scrape-stats'

const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/**
 * ONE CHANNEL'S POSTS (2 Nov 2026). `GET ?account=<social_accounts id>&from&to` — every post that channel
 * published in those days with its numbers, including posts made on the platform itself. Read only, from Zernio.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      await requireRole('scheduler')
      const url = new URL(req.url)
      const from = day(url.searchParams.get('from')), to = day(url.searchParams.get('to'))
      const accountId = url.searchParams.get('account')
      if (!from || !to || !accountId) return NextResponse.json({ error: 'Pick a channel and the days to show' }, { status: 400 })

      const account = await table<SocialAccount>('social_accounts').get(accountId)
      if (!account) return NextResponse.json({ error: 'That channel is not connected' }, { status: 404 })
      const client = account.client_id ? await table<Client>('clients').get(account.client_id) : null
      const [read, followers] = await Promise.all([
        publishedBetween(from, to, { accountId: account.provider_account_id }),
        followersFor({ from, to }, [account.provider_account_id]),
      ])
      const f = followers.get(account.provider_account_id)
      const listed = await withLivePictures(
        (read?.posts ?? []).filter(p => !p.accountId || p.accountId === account.provider_account_id),
        account.provider_account_id)
      // Meta's own numbers for an Instagram channel of a client connected through our Meta app (9 Dec 2026)
      const posts = withMetaStats(listed, account.platform === 'instagram' && account.client_id ? await metaStatsFor(account.client_id, from, to) : null)

      // the channel's three numbers: Meta's own totals for the days when this is the client's connected account
      const siblings = account.client_id ? await table<SocialAccount>('social_accounts').list({ by: { client_id: account.client_id }, where: a => a.active !== false }) : [account]
      const metaTotals = account.client_id ? await metaTotalsFor(account.client_id, siblings, from, to) : {}
      const numbers = channelNumbers(sumOfPosts(posts), metaTotals[account.provider_account_id], sourceLabel(posts))

      return NextResponse.json({
        channel: {
          id: account.id, platform: account.platform, username: account.username, name: account.name,
          avatar_url: account.avatar_url, active: account.active,
          growth: f?.growth ?? null, growthSince: f?.growthSince ?? null,
          followersReadAt: f?.readAt ?? null,
          ...followersTagged({ followers: f?.followers ?? null }, await latestFollowers(account.id).catch(() => null)),
        },
        client: client ? { id: client.id, name: client.name } : null,
        posts,
        source: sourceLabel(posts),
        numbers,
        complete: read?.complete ?? false,
        asOf: read?.asOf ?? null,
        syncing: read?.syncing ?? false,
        readable: !!read,
      })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
