import 'server-only'
import { authFor, mdGraph } from '../md-app'
import {
  IG_MONTH_METRICS, IG_POST_METRICS, META_DIRECT_FROM, addRows, breakdownAsZernio, breakdownRows, cappedAt, codeOf, countWindows, igMonthAsZernio,
  lastValue, metricValues, monthWindow, peopleNote, peopleWindow, postAnalytics,
} from './meta-direct-core'
import type { RawAccountMonth, ZernioAnswer } from './types'
import { previousMonth } from '../client-report-core'

/**
 * THE REPORT, STRAIGHT FROM META — the half that asks (meta-direct-core.ts has the why and the rules).
 *
 * `metaDirectOnto(clientId, raw, zone, posts)` is called for a client's Instagram or Facebook month before it is
 * worked out. When the client is connected through our own Meta app and has that account ticked, Meta's own figures
 * are put in the place of Zernio's on `raw`; it returns what to say on the report, or null when nothing was replaced
 * (not connected, the account not ticked, an older month, Meta refusing). READ ONLY, and it never throws: a report
 * that cannot reach Meta is the report it was before.
 */
const { get, pageAuth } = mdGraph
type Auth = Parameters<typeof get>[0]

const ok = (data: unknown): ZernioAnswer => ({ ok: true, data: data as never })

async function pooled<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) await work(items[next++]) }))
}

export type MetaDirect = { used: boolean; notes: string[]; detail?: Record<string, unknown> }

export async function metaDirectOnto(clientId: string, raw: RawAccountMonth, zone: string, posts: boolean, now = new Date()): Promise<MetaDirect | null> {
  const platform = raw.account.platform
  if (platform !== 'instagram' && platform !== 'facebook') return null
  if (raw.month < META_DIRECT_FROM) return null
  let auth: Auth, assetId: string | null
  try {
    const a = await authFor(clientId)
    auth = a.auth
    assetId = a.picked.find(r => r.kind === (platform === 'instagram' ? 'instagram' : 'page'))?.asset_id ?? null
  } catch { return null }   // not connected through our Meta app: the report is Zernio's, as before
  if (!assetId) return null
  try {
    return platform === 'instagram' ? await instagramOnto(auth, assetId, raw, zone, posts, now) : await facebookOnto(auth, assetId, raw, zone, now)
  } catch (e) {
    console.error('[report] Meta could not be read for', platform, e instanceof Error ? e.message : e)
    return { used: false, notes: [`Meta could not be read for this account just now (${e instanceof Error ? e.message.slice(0, 140) : 'no answer'}), so these are Zernio’s figures`] }
  }
}

async function instagramOnto(auth: Auth, ig: string, raw: RawAccountMonth, zone: string, posts: boolean, now: Date): Promise<MetaDirect> {
  const notes: string[] = []
  const insights = (win: { since: number; until: number }, metric: string, breakdown?: string) =>
    get(auth, `${ig}/insights`, { metric, period: 'day', metric_type: 'total_value', since: win.since, until: win.until, ...(breakdown ? { breakdown } : {}) })
  /** one month from Meta: counts over every window, people over the one window, and the two follow-type breakdowns */
  const readMonth = async (m: string) => {
    const w = cappedAt(monthWindow(m, zone), Math.floor(now.getTime() / 1000))
    const counts = countWindows(w), people = peopleWindow(w)
    const pieces = await Promise.all(counts.map(c => insights(c, IG_MONTH_METRICS.join(','))))
    const peopleAnswer = people.whole && counts.length === 1 ? pieces[0] : await insights(people, 'reach,accounts_engaged')
    const month = igMonthAsZernio(pieces, peopleAnswer)
    if (!Object.keys(month.metrics).length) throw new Error('Meta answered with no figures')
    // views by follower / non-follower, and follows − unfollows: counts, so every window is added
    const split = addRows(await Promise.all(counts.map(async c => breakdownRows(await insights(c, 'views', 'follow_type').catch(() => null), 'views'))))
    const net = addRows(await Promise.all(counts.map(async c => breakdownRows(await insights(c, 'follows_and_unfollows', 'follow_type').catch(() => null), 'follows_and_unfollows'))))
    return { w, counts, people, month, split, net }
  }
  const { w, counts, people, month, split, net } = await readMonth(raw.month)
  if (raw.ig) raw.ig.insights = ok(month)
  raw.fromMeta = true
  const said = peopleNote(raw.month, people, zone); if (said) notes.push(said)
  if (raw.ig && split.length) raw.ig.split = ok(breakdownAsZernio('views', split))
  if (raw.ig && net.length) raw.ig.net = ok(breakdownAsZernio('follows_and_unfollows', net))
  // "last month" on the card is read the same way once last month is itself a Meta month (never October 2026 or before)
  const before = previousMonth(raw.month as never)
  if (raw.ig && before >= META_DIRECT_FROM) {
    const prev = await readMonth(before).catch(() => null)
    if (prev) { raw.ig.prevInsights = ok(prev.month); if (prev.net.length) raw.ig.prevNet = ok(breakdownAsZernio('follows_and_unfollows', prev.net)) }
  }

  // the month's posts, each read from Meta and laid over Zernio's copy of the same post (matched by its link)
  let matched = 0, listed = 0
  if (posts) {
    const mine = new Map<string, Record<string, unknown>>()
    for (const a of raw.posts) if (a.ok) for (const p of (Array.isArray((a.data as { posts?: unknown }).posts) ? (a.data as { posts: Record<string, unknown>[] }).posts : [])) {
      const link = String(p.platformPostUrl ?? (Array.isArray(p.platforms) ? (p.platforms as { platform?: string; platformPostUrl?: string }[]).find(x => x?.platform === 'instagram')?.platformPostUrl : '') ?? '')
      const code = codeOf(link); if (code) mine.set(code, p)
    }
    const media: { id: string; permalink?: string; media_product_type?: string }[] = []
    let page: { data?: unknown; paging?: { cursors?: { after?: string }; next?: string } } | null =
      await get(auth, `${ig}/media`, { fields: 'id,permalink,timestamp,media_type,media_product_type', since: w.since, until: w.until, limit: 100 })
    for (let i = 0; i < 5 && page; i++) {
      for (const m of Array.isArray(page.data) ? page.data as typeof media : []) media.push(m)
      const after: string | undefined = page.paging?.next ? page.paging.cursors?.after : undefined
      page = after ? await get(auth, `${ig}/media`, { fields: 'id,permalink,timestamp,media_type,media_product_type', since: w.since, until: w.until, limit: 100, after }) : null
    }
    listed = media.length
    const at = now.toISOString()
    await pooled(media.filter(m => String(m.media_product_type ?? '').toUpperCase() !== 'STORY'), 6, async m => {
      const post = mine.get(codeOf(m.permalink) ?? ''); if (!post) return
      const read = await get(auth, `${m.id}/insights`, { metric: IG_POST_METRICS.join(',') }).catch(() => null)
      const stats = postAnalytics(read)
      if (!Object.keys(stats).length) return
      const held = post.analytics ?? post.metrics
      post.analytics = { ...(held && typeof held === 'object' ? held : {}), ...stats, liveReadAt: at, readFrom: 'meta' }
      matched++
    })
  }
  notes.unshift(`Read straight from Meta through this client’s own connection: the month’s Instagram figures${posts ? `, and ${matched} of its posts` : ''}`)
  return { used: true, notes, detail: { windows: counts.length, people_whole_month: people.whole, month: month.metrics, split, net, media_listed: listed, posts_matched: matched } }
}

async function facebookOnto(auth: Auth, pageId: string, raw: RawAccountMonth, zone: string, now: Date): Promise<MetaDirect> {
  const pa = await pageAuth(auth, pageId)
  const w = cappedAt(monthWindow(raw.month, zone), Math.floor(now.getTime() / 1000))
  // views are counts: every day of the month added. People reached is NOT added across days (meta-direct-core.ts):
  // Meta's own 28-day figure ending on the month's last day is the one used.
  const days = await get(pa, `${pageId}/insights`, { metric: 'page_media_view', period: 'day', since: w.since, until: w.until })
  const views = metricValues(days).page_media_view ?? null
  const reach28 = lastValue(await get(pa, `${pageId}/insights`, { metric: 'page_total_media_view_unique', period: 'days_28', since: w.until - 3 * 86400, until: w.until }).catch(() => null), 'page_total_media_view_unique')
  if (views == null && reach28 == null) throw new Error('Meta answered with no figures')
  if (raw.dash.ok) {
    const d = raw.dash.data as { totals?: Record<string, unknown> }
    d.totals = { ...(d.totals ?? {}), ...(views != null ? { views, impressions: views } : {}), ...(reach28 != null ? { reach: reach28 } : {}) }
  }
  const notes = [`Read straight from Meta through this client’s own connection: the Page’s views for the month${reach28 != null ? ', and people reached as Meta’s own 28-day figure ending on the month’s last day (a person is counted once, which adding the days up would not do)' : ''}. Likes, comments and shares are Zernio’s`]
  return { used: true, notes, detail: { views, reach_28_days: reach28 } }
}
