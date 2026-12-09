import { NextResponse } from 'next/server'
import { withRequestCache } from '@/lib/db'
import { requireRole, authzErrorResponse } from '@/app/lib/authz'
import { getPublisher } from '@/app/lib/publisher'
import { channelsWithFollowers, publishedBetween } from '@/app/lib/social-analytics'
import { sortPosts, summariseByAccount, type AnalyticsPost, type ChannelSummary } from '@/app/lib/social-analytics-core'
import { metaStatsFor, metaTotalsFor } from '@/app/lib/analytics-meta'
import { channelNumbers, sourceLabel, withMetaStats, type ChannelNumbers } from '@/app/lib/analytics-meta-core'

const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/**
 * ANALYTICS BY CLIENT (2 Nov 2026). `GET ?from&to` — every client with its channels and each channel's numbers
 * for those days; `&clientId=` — one client, each channel asked on its own (exact, not one shared list cut down),
 * plus that client's best posts. Read only, from Zernio.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      await requireRole('scheduler')
      const url = new URL(req.url)
      const from = day(url.searchParams.get('from')), to = day(url.searchParams.get('to'))
      if (!from || !to) return NextResponse.json({ error: 'Pick the days to show' }, { status: 400 })
      const clientId = url.searchParams.get('clientId')

      const { channels, clients } = await channelsWithFollowers(clientId, { from, to })
      let posts: AnalyticsPost[] = []
      let complete = true
      let readable = true
      let asOf: string | null = null
      let syncing = false
      const note = (r: { asOf: string | null; syncing: boolean } | null) => {
        if (!r) return
        // the oldest reading is the honest "as of" for the whole page
        if (r.asOf && (!asOf || r.asOf < asOf)) asOf = r.asOf
        if (r.syncing) syncing = true
      }
      if (clientId) {
        // two channels at a time: Zernio allows about 6 analytics calls a second
        const each: Awaited<ReturnType<typeof publishedBetween>>[] = []
        for (let i = 0; i < channels.length; i += 2) {
          each.push(...await Promise.all(channels.slice(i, i + 2).map(c => publishedBetween(from, to, { accountId: c.provider_account_id }))))
        }
        readable = each.some(Boolean) || channels.length === 0
        for (const r of each) { posts.push(...(r?.posts ?? [])); if (r && !r.complete) complete = false; note(r) }
      } else {
        const r = await publishedBetween(from, to)
        readable = !!r
        posts = r?.posts ?? []
        complete = r?.complete ?? false
        note(r)
      }
      const mine = new Set(channels.map(c => c.provider_account_id))
      posts = posts.filter(p => p.accountId && mine.has(p.accountId))
      // META'S OWN NUMBERS WHERE META HAS THEM (9 Dec 2026): one client's page only. All clients at once would be a
      // Graph read per post per client, so that page stays on the publisher's figures and says so.
      posts = withMetaStats(posts, clientId ? await metaStatsFor(clientId, from, to) : null)
      const sources: Record<string, string> = {}
      for (const c of channels) sources[c.provider_account_id] = sourceLabel(posts.filter(p => p.accountId === c.provider_account_id))
      const summaries: Record<string, ChannelSummary> = Object.fromEntries(summariseByAccount(posts))
      // each channel's three numbers and who gave each: Meta's own totals for a connected Instagram or Facebook channel
      const metaTotals = clientId ? await metaTotalsFor(clientId, channels, from, to) : {}
      const numbers: Record<string, ChannelNumbers> = {}
      for (const c of channels) numbers[c.provider_account_id] = channelNumbers(summaries[c.provider_account_id]?.totals, metaTotals[c.provider_account_id], sources[c.provider_account_id])

      return NextResponse.json({
        clients: clientId ? clients.filter(c => c.id === clientId) : clients,
        channels,
        summaries,
        sources,
        numbers,
        source: sourceLabel(posts),
        top: clientId ? sortPosts(posts, 'views').slice(0, 6) : [],
        complete,
        readable,
        asOf,
        syncing,
        configured: getPublisher().configured(),
      })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
