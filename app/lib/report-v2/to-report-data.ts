/**
 * THE REBUILT FIGURES INTO THE WRITER (the owner, 5 Nov 2026: "replace the current reports page with the new one").
 * Build report's AI writes from ReportData (client-report-core's reportPrompt). The page shows report v2's figures, so
 * the writer is given those same numbers: each account's month figures, last month's, and the followers are laid over
 * the saved ReportData. A figure v2 has no value for (not tracked, not given, unreadable) becomes null — the prompt
 * then says nothing about it rather than a 0. Posts, audience and candidates stay the saved ones. Pure.
 */
import type { PlatformFigures, ReportData } from '../client-report-core'
import { hasValue, type Figure } from './definitions'
import type { V2Platform, V2Post, V2Report } from './types'

const n = (f: Figure | null | undefined): number | null => (hasValue(f) ? f.value : null)

export function overlayPlatform(old: PlatformFigures, v: V2Platform): PlatformFigures {
  const f = v.figures
  // A META-READ ACCOUNT'S FOLLOWERS (4 Dec 2026: Alia's October said "started at 86, ended at 113, gained 34"): the
  // gain is Meta's follows − unfollows, and the daily count's first day is not the month's start when it does not
  // agree with it. The end and the gain are kept; a start that contradicts them is not said.
  const gainedNow = n(v.followers.gained)
  const startAgrees = v.followers.start != null && v.followers.end != null && gainedNow != null && v.followers.end - v.followers.start === gainedNow
  const start = v.via === 'meta' && !startAgrees ? null : v.followers.start
  // the views day by day, when Meta gave them: the report's chart then adds up to the tile beside it
  const byDay = new Map((v.dailyViews ?? []).map(d => [d.date, d.views] as const))
  const daily = byDay.size
    ? [...new Set([...old.daily.map(d => d.date), ...byDay.keys()])].sort().map(date => { const o = old.daily.find(d => d.date === date); return { date, views: byDay.get(date) ?? o?.views ?? 0, engagement: o?.engagement ?? 0, followersGained: o?.followersGained ?? 0 } })
    : old.daily
  return {
    ...old,
    daily,
    countedAs: v.countedAs,
    views: n(f.views), reach: n(f.reach), interactions: n(f.interactions),
    likes: n(f.likes), comments: n(f.comments), shares: n(f.shares), saves: n(f.saves),
    interactionParts: { likes: n(f.likes), comments: n(f.comments), shares: n(f.shares), saves: n(f.saves) },
    profileVisits: n(f.profileVisits), linkTaps: n(f.linkTaps),
    previous: { views: n(v.previous.views), reach: n(v.previous.reach), interactions: n(v.previous.interactions) },
    followers: {
      start, end: v.followers.end, previousEnd: start,
      gained: n(v.followers.gained), previousGained: n(v.followers.previousGained),
      followsIn: v.followers.follows, unfollowsOut: v.followers.unfollows, trackedFrom: v.followers.trackedFrom,
    },
  }
}

/**
 * A SAVED POST WITH THE NUMBERS THE PAGE SHOWS NOW (the owner, 4 Dec 2026: "how will build report work now"). The
 * page reads each post's views, likes and comments live; the written report's posts were the ones saved when the
 * month was first read, so it would have quoted the older count beside a page showing the newer one. Same post id,
 * the page's number; a number the page has no value for keeps the saved one.
 */
export function freshPost<T extends { id: string; views: number; likes?: number; comments?: number; shares?: number }>(old: T, byId: ReadonlyMap<string, V2Post>): T {
  const v = byId.get(old.id)
  if (!v) return old
  const pick = (k: 'views' | 'likes' | 'comments' | 'shares') => n(v.stats[k])
  return {
    ...old,
    views: pick('views') ?? old.views,
    ...(pick('likes') != null ? { likes: pick('likes')! } : {}),
    ...(pick('comments') != null ? { comments: pick('comments')! } : {}),
    ...(pick('shares') != null ? { shares: pick('shares')! } : {}),
  }
}

/** the saved ReportData with every account's figures replaced by report v2's (accounts v2 did not read are kept) */
export function overlayV2(data: ReportData, v2: V2Report): ReportData {
  const byId = new Map(v2.platforms.flatMap(p => p.posts.map(x => [x.id, x] as const)))
  return {
    ...data,
    platforms: data.platforms.map(p => {
      const v = v2.platforms.find(x => x.platform === p.platform)
      const laid = v ? overlayPlatform(p, v) : p
      return { ...laid, topPosts: (laid.topPosts ?? []).map(t => freshPost(t, byId)) }
    }),
    ...(data.candidates ? { candidates: data.candidates.map(c => freshPost(c, byId)) } : {}),
    gaps: [...new Set([...data.gaps, ...v2.gaps])],
  }
}
