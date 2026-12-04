import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import { requireRole, authzErrorResponse } from '../../../lib/authz'
import { postRequest, postStatsFrom } from '../../../lib/scrape-stats-core'
import { followerDaysFor, recordFollowersToday, scrapeGet, scrapeKeySet } from '../../../lib/scrape-stats'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * OUR OWN READ OF THE PUBLIC NUMBERS, LOOKED AT (super admins only; scrape-stats-core.ts).
 *
 *   GET ?platform=instagram&post=<link>   one post's live views / likes / comments, as the report would read them
 *   GET ?account=<social_accounts id>     the follower days we hold for that account, this month and last
 *   POST                                  record today's follower count for every connected account now
 *   POST ?account=<social_accounts id>    …or for one
 *
 * It exists because these numbers are read from another company's answer at run time: this is where to see what came
 * back, before a client does. The key is never shown.
 */
export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      await requireRole('super_admin')
      const q = new URL(req.url).searchParams
      const out: Record<string, unknown> = { key_set: scrapeKeySet() }
      const post = q.get('post'), platform = q.get('platform') ?? 'instagram'
      if (post) {
        const request = postRequest(platform, post)
        if (!request) out.post = { error: 'That link is not one this platform is read from' }
        else {
          const a = await scrapeGet(request)
          out.post = a.ok ? { request, live: postStatsFrom(platform, a.data), top_level_keys: a.data && typeof a.data === 'object' ? Object.keys(a.data as object).slice(0, 30) : null } : { request, error: a.error }
        }
      }
      const account = q.get('account')
      if (account) {
        const now = new Date()
        const months = [new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)), now].map(d => d.toISOString().slice(0, 7))
        out.account = { row: await table('social_accounts').get(account).then(r => r ? { platform: (r as { platform?: string }).platform, username: (r as { username?: string }).username } : null), days: await followerDaysFor(account, months) }
      }
      return NextResponse.json(out)
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function POST(req: Request) {
  return withRequestCache(async () => {
    try {
      await requireRole('super_admin')
      const account = new URL(req.url).searchParams.get('account') ?? undefined
      const r = await recordFollowersToday(new Date(), { onlyAccountId: account })
      return NextResponse.json({ key_set: scrapeKeySet(), ...r })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
