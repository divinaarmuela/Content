import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import { requireRole, authzErrorResponse } from '../../../lib/authz'
import { postRequest, postStatsFrom } from '../../../lib/scrape-stats-core'
import { followerDaysFor, recordFollowersToday, scrapeGet, scrapeKeySet } from '../../../lib/scrape-stats'
import { officeReelPlays, officeStatus } from '../../../lib/office-reader'
import { readReportV2 } from '../../../lib/report-v2/read'
import { tokenFacts } from '../../../lib/md-app'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * OUR OWN READ OF THE PUBLIC NUMBERS, LOOKED AT (super admins only; scrape-stats-core.ts).
 *
 *   GET ?platform=instagram&post=<link>   one post's live views / likes / comments, as the report would read them
 *   GET ?account=<social_accounts id>     the follower days we hold for that account, this month and last
 *   GET (always)                          whether our own office Instagram reader can be asked, and today's reads
 *   GET ?office_reels=<instagram handle>  ask the office reader for that account's reel views (spends 1 or 2 of the
 *                                         day's reads; none when the last six hours' answer is still held)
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
      const out: Record<string, unknown> = { key_set: scrapeKeySet(), office: await officeStatus() }
      const reelsOf = q.get('office_reels')
      if (reelsOf) {
        const r = await officeReelPlays(reelsOf)
        out.office_reels = r.ok ? { from: r.from, read_at: r.readAt, reels: Object.keys(r.plays).length, plays: r.plays } : r
        out.office_after = await officeStatus()
      }
      // ?meta_token=<client id>: what that client's Meta connection holds, as Meta says it (never the token itself)
      const tokenOf = q.get('meta_token')
      if (tokenOf) out.meta_token = await tokenFacts(tokenOf).catch(e => ({ error: e instanceof Error ? e.message : 'failed' }))
      // ?meta_page=<client id>&month=YYYY-MM: what Meta answers for that client's Page, call by call (read only)
      const pageOf = q.get('meta_page')
      if (pageOf) { const { metaPageFacts } = await import('../../../lib/report-v2/meta-direct'); out.meta_page = await metaPageFacts(pageOf, q.get('month') ?? '2026-11', 'Australia/Melbourne').catch(e => ({ error: e instanceof Error ? e.message : 'failed' })) }
      // ?report=<client id>&month=YYYY-MM: the report as it is read now, cut down to what shows where each number came from
      const reportOf = q.get('report')
      if (reportOf) {
        const r = await readReportV2(reportOf, q.get('month') ?? new Date().toISOString().slice(0, 7))
        out.report = r.platforms.map(p => ({
          platform: p.platform, notes: p.notes,
          figures: Object.fromEntries(Object.entries(p.figures).filter(([, f]) => f.state === 'value').map(([k, f]) => [k, f.value])),
          previous: Object.fromEntries(Object.entries(p.previous).map(([k, f]) => [k, f.state === 'value' ? f.value : f.state])),
          followers: { gained: p.followers.gained.value ?? p.followers.gained.state, follows: p.followers.follows, unfollows: p.followers.unfollows, start: p.followers.start, end: p.followers.end, now: p.followers.latest?.count ?? null },
          posts: p.posts.map(x => ({ code: (x.url ?? '').split('/').filter(Boolean).pop(), kind: x.kind, views: x.stats.views.value ?? null, reach: x.stats.reach.value ?? null, likes: x.stats.likes.value ?? null, comments: x.stats.comments.value ?? null, shares: x.stats.shares.value ?? null, saves: x.stats.saves.value ?? null })),
        }))
      }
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
