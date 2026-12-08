import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, ContentItem, PublishJob, SocialAccount, SocialPost } from '@/lib/db-types'
import { requireRole } from '@/app/lib/authz'
import { scheduleErrorResponse } from '@/app/lib/social-schedule'
import { accessibleClientIds } from '@/app/lib/production-access'
import { feedFor } from '@/app/lib/one-portal-schedule'
import { ourPostKeys, outsidePosts, tagPostedBy } from '@/app/lib/feed-preview-core'
import { longEnough, mergeHits, searchOurPosts, searchOutside } from '@/app/lib/schedule-search-core'

const FEED_NETWORKS = new Set(['instagram', 'facebook', 'tiktok', 'linkedin'])

/**
 * GET /api/social/schedule/search?q=&client= — the Schedule's caption search (schedule-search-core has the reasons).
 * OUR POSTS: every post of every client this person may see, at any stage and any date, whose title, client or
 * captions hold what was typed. THE REST: for the client on screen (`client`), the posts on their accounts that did
 * not go out from here, read from the same 15-minute feed copy the calendars use. Read only.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await requireRole('scheduler')
      const url = new URL(req.url)
      const typed = String(url.searchParams.get('q') ?? '').slice(0, 120)
      const clientId = String(url.searchParams.get('client') ?? '').trim()
      if (!longEnough(typed)) return NextResponse.json({ hits: [], more: 0 })

      const mine = await accessibleClientIds(user)
      const may = (id: string | null | undefined) => !!id && (mine === null || mine.includes(id))
      const [posts, clients, accounts] = await Promise.all([
        table<SocialPost>('social_posts').list({ where: p => may(p.client_id) }),
        table<Client>('clients').list(),
        table<SocialAccount>('social_accounts').list(),
      ])
      const clientName = new Map(clients.map(c => [c.id, String(c.name ?? '')]))
      const platformOf = new Map(accounts.map(a => [a.id, String(a.platform)]))
      // a card's title is asked for only once a post is found some other way, never for the whole table
      const titles = new Map<string, string>()
      const draft = searchOurPosts(posts as never[], typed, { clientName: id => clientName.get(id) ?? null, titleOf: () => null, platformOf: id => platformOf.get(id) ?? null })
      const itemIds = [...new Set(draft.map(h => (posts.find(p => p.id === h.id) as { item_id?: string | null } | undefined)?.item_id).filter((x): x is string => !!x))].slice(0, 80)
      await Promise.all(itemIds.map(async id => {
        const item = await table<ContentItem>('content_items').get(id).catch(() => null)
        if (item?.title) titles.set(id, String(item.title))
      }))
      const ours = searchOurPosts(posts as never[], typed, { clientName: id => clientName.get(id) ?? null, titleOf: id => titles.get(id) ?? null, platformOf: id => platformOf.get(id) ?? null })

      let outside: ReturnType<typeof searchOutside> = []
      if (clientId && may(clientId)) {
        const jobs = await table<PublishJob>('publish_jobs').list({ by: { client_id: clientId } }).catch(() => [] as PublishJob[])
        const keys = ourPostKeys(jobs as never[])
        const now = new Date()
        const feeds = await Promise.all(accounts
          .filter(a => a.client_id === clientId && a.active !== false && FEED_NETWORKS.has(String(a.platform)) && !!a.provider_account_id)
          .map(async a => {
            const { tiles } = await feedFor(a, now).catch(() => ({ tiles: [] }))
            return { account_id: a.id, platform: String(a.platform), tiles: tagPostedBy(tiles, keys) }
          }))
        outside = searchOutside(outsidePosts(feeds), typed, { id: clientId, name: clientName.get(clientId) ?? null })
      }
      return NextResponse.json(mergeHits(ours, outside))
    } catch (e) {
      return scheduleErrorResponse(e)
    }
  })
}
