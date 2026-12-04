import 'server-only'
import { table } from '@/lib/db'
import type { ClientReport } from '@/lib/db-types'
import { monthRange, readReportData, reportId, type MonthKey, type TopPost, includedIds, postKindOf } from './client-report-core'
import { accountsOf, postsBetween } from './client-report'
import { keepPictures } from './report-pictures'
import { aiClient, aiError, inlinePicture, postsModel } from './ai-gateway'
import {
  BREAKDOWN_SYSTEM, BREAKDOWN_TOOL, buildBreakdownPrompt, codesFor, evidenceFor, indexPosts, pickComparison, postKind,
  postsToExplain, tidyBreakdown, type ExplainedPost, type PostsExplained,
} from './post-breakdown-core'

/**
 * THE POST BREAKDOWNS — the server half (post-breakdown-core.ts has the why). For one client's month: every Instagram
 * post of the month and the 90 days before it, read from Zernio (read only), scored against the account's own normal;
 * the five best and up to three that fell behind each get their ranked reasons and the AI's breakdown (ai-gateway.ts: UNLK's Qwen through Vercel's AI Gateway, or Claude), kept on the
 * month's report (`client_reports.posts_explained`). The numbers are kept even when the AI cannot be asked.
 */

const HISTORY_DAYS = 90

const minusDays = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10)

async function ask(prompt: string, pictureUrls: string[]): Promise<{ ok: true; input: unknown } | { ok: false; error: string }> {
  // fetched by us and sent inline — the providers cannot always download Instagram's links themselves
  const pictures = (await Promise.all(pictureUrls.map(inlinePicture))).filter(p => p !== null)
  const note = pictureUrls.length && !pictures.length ? '\n\n(The pictures could not be loaded: judge from the numbers and the caption only, and leave firstLook empty.)' : ''
  let msg
  try {
    msg = await aiClient().messages.create({
      model: postsModel(),
      max_tokens: 4000,
      system: BREAKDOWN_SYSTEM,
      tools: [BREAKDOWN_TOOL],
      tool_choice: { type: 'tool', name: BREAKDOWN_TOOL.name },
      messages: [{ role: 'user', content: [...pictures, { type: 'text' as const, text: prompt + note }] }],
    })
  } catch (e) {
    return { ok: false, error: aiError(e, 'explain this post') }
  }
  if (msg.stop_reason === 'refusal') return { ok: false, error: 'The AI declined to explain this post' }
  const use = msg.content.find(b => b.type === 'tool_use')
  if (!use || use.type !== 'tool_use') return { ok: false, error: 'The AI returned no breakdown — try again' }
  return { ok: true, input: use.input }
}

/** run `f` over `xs`, `n` at a time */
async function inBatches<T, R>(xs: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < xs.length; i += n) out.push(...await Promise.all(xs.slice(i, i + n).map(f)))
  return out
}

export async function explainMonth(clientId: string, m: MonthKey): Promise<{ ok: true; explained: PostsExplained } | { ok: false; error: string }> {
  const ig = (await accountsOf(clientId)).find(a => a.platform === 'instagram')
  if (!ig) return { ok: false, error: 'This client has no Instagram account connected in Zernio' }
  const id = reportId(clientId, m)
  const saved = await table<ClientReport>('client_reports').get(id)
  const data = readReportData(saved?.data)
  const followers = data?.platforms.find(p => p.platform === 'instagram')?.followers.end ?? null

  const { from, to } = monthRange(m)
  // A STORY IS NOT JUDGED AS A POST (the owner, 4 Dec 2026: "things that didn't work, why does it include stories"): it is
  // seen by a fraction of the people a reel or carousel reaches and is gone in a day, so against the account's posts it
  // always "fell behind". Stories are left out of what is explained and out of what a post is compared with.
  const history = (await postsBetween(ig, minusDays(from, HISTORY_DAYS), to)).filter(p => postKindOf(p.format) !== 'story')
  // META'S OWN NUMBERS FOR A CLIENT CONNECTED THROUGH OUR META APP (the owner, 4 Dec 2026: "is it using Meta's posts,
  // right?"): each post's views, reach, likes, comments, shares and saves are Meta's, laid over Zernio's copy by the
  // post's link, so the scores and reasons rest on the same figures the report shows. Not connected: nothing changes.
  try {
    const { metaInstagramStats } = await import('./report-v2/meta-direct')
    const { codeOf } = await import('./report-v2/meta-direct-core')
    const zone = String(((await table<{ id: string; timezone?: string | null }>('clients').get(clientId).catch(() => null))?.timezone) ?? '').trim() || 'Australia/Melbourne'
    const meta = await metaInstagramStats(clientId, minusDays(from, HISTORY_DAYS), to, zone)
    if (meta) for (const p of history) {
      const s = meta.get(codeOf(p.url) ?? '')
      if (s) Object.assign(p, { ...(s.views != null ? { views: s.views } : {}), ...(s.reach != null ? { reach: s.reach } : {}), ...(s.likes != null ? { likes: s.likes } : {}), ...(s.comments != null ? { comments: s.comments } : {}), ...(s.shares != null ? { shares: s.shares } : {}), ...(s.saves != null ? { saves: s.saves } : {}) })
    }
  } catch (e) { console.error('[post-breakdown] Meta could not be read', e instanceof Error ? e.message : e) }
  const inMonth = (p: TopPost) => { const d = (p.publishedAt ?? '').slice(0, 10); return d >= from && d <= to }
  // only the posts in this report (5 Nov 2026), compared, still, with the whole account's usual
  const picked = data?.candidates?.length ? includedIds(saved?.included_post_ids, data.candidates) : null
  const month = history.filter(inMonth).filter(p => !picked || picked.has(p.id))
  if (!month.length) return { ok: false, error: picked ? 'None of the posts in this report is on Instagram to explain' : 'No Instagram posts this month to explain' }
  const index = indexPosts(history)
  const chosen = postsToExplain(month, index)
  if (!chosen.length) return { ok: false, error: 'Not enough posts yet to compare them with the account’s usual' }

  const items: ExplainedPost[] = await inBatches(chosen, 3, async ({ post, mode }) => {
    const factors = evidenceFor(post, history, followers, index)
    const { hits, flops } = pickComparison(history, post.id, index)
    const codes = codesFor([post, ...hits, ...flops])
    const prompt = buildBreakdownPrompt({ post, mode, account: `@${ig.handle ?? 'the account'}`, followers, index, hits, flops, factors, codes })
    const pictures = postKind(post) === 'carousel' && post.images?.length ? post.images.slice(0, 3) : post.thumbnail ? [post.thumbnail] : []
    const base = { postId: post.id, mode, index: index.get(post.id)!, factors }
    const r = await ask(prompt, pictures)
    if (!r.ok) return { ...base, breakdown: null, error: r.error }
    const breakdown = tidyBreakdown(r.input, codes)
    return breakdown ? { ...base, breakdown } : { ...base, breakdown: null, error: 'The AI’s answer could not be read — try again' }
  })

  // the posts each breakdown names (the explained ones and every hit and flop they cite), so the page can show them
  // without reading Zernio again
  const named = new Set(items.flatMap(i => [i.postId, ...(i.breakdown?.vsFlops ?? []).flatMap(c => [...c.hitIds, ...c.flopIds])]))
  const explained: PostsExplained = {
    at: new Date().toISOString(),
    model: postsModel(),
    items,
    // pictures Instagram signs to expire are kept as our own copies, so the cards never go blank (report-pictures.ts)
    posts: await keepPictures(history.filter(p => named.has(p.id)).map(p => ({ ...p, images: undefined }))),
  }
  const now = explained.at
  await table<ClientReport>('client_reports').claim(id, cur => ({
    ...(cur ?? { id, client_id: clientId, month: m, created_at: now }), posts_explained: explained as never, updated_at: now,
  } as ClientReport))
  // every post failed the same way (no credit, a bad key): say that one thing
  const errors = [...new Set(items.filter(i => !i.breakdown).map(i => i.error))]
  if (items.every(i => !i.breakdown) && errors.length === 1) return { ok: false, error: `${errors[0]} — the scores and reasons are saved` }
  return { ok: true, explained }
}
