'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { POSTED_BY_SHORT, POSTED_BY_WORDS, type OutsidePost } from '@/app/lib/feed-preview-core'
import { networkName } from '@/app/lib/publish-core'
import PlatformIcon from '../PlatformIcon'
import { clockLabel } from './tiles'

/**
 * THE POSTS ON A CLIENT'S ACCOUNTS THAT DID NOT GO OUT FROM HERE, on the calendars (the owner, 8 Dec 2026: "posted by
 * MD Media tags and not posted by MD Media"). Read from /api/social/schedule/outside for ONE client — with every
 * client showing there is no single account list to read, so nothing is asked and nothing is drawn.
 */
export function useOutsidePosts(clientId: string | null | undefined): OutsidePost[] {
  const [posts, setPosts] = useState<OutsidePost[]>([])
  useEffect(() => {
    setPosts([])
    if (!clientId) return
    let live = true
    fetch(`/api/social/schedule/outside?client=${encodeURIComponent(clientId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { posts: [] }))
      .then(j => { if (live) setPosts(Array.isArray(j?.posts) ? j.posts : []) })
      .catch(() => {})
    return () => { live = false }
  }, [clientId])
  return posts
}

/** the small mark on one of OUR posted posts */
export function ByMdMediaMark({ className }: { className?: string }) {
  return <span data-posted-by="md" title={POSTED_BY_WORDS.md} className={cn('rounded-full bg-ink/85 px-1.5 py-0.5 text-[9px] font-semibold leading-tight text-cream', className)}>{POSTED_BY_SHORT.md}</span>
}

/** one outside post as a calendar line: amber and dashed, so it never reads as one of ours. Opens the real post. */
export function OutsideTile({ post, tz, roomy = false }: { post: OutsidePost; tz: string; roomy?: boolean }) {
  const time = clockLabel(post.at, tz)
  const said = [POSTED_BY_WORDS.other, networkName(post.platform), time, post.caption.slice(0, 80)].filter(Boolean).join(' · ')
  const cls = cn('relative flex w-full items-center gap-1.5 overflow-hidden rounded-tile border border-dashed border-amber-500 bg-tint-amber p-1 text-left', roomy ? 'min-h-11' : 'min-h-9')
  const inner = (
    <>
      <span className={cn('relative shrink-0 overflow-hidden rounded-[4px] bg-foreground/[0.08]', roomy ? 'h-9 w-9' : 'h-7 w-7')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {post.thumbnail && <img src={post.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[10px] font-semibold tabular-nums text-foreground/70">{time}</span>
        <span className="block truncate text-[11px] font-semibold text-foreground">{POSTED_BY_SHORT.other}</span>
      </span>
      <PlatformIcon platform={post.platform} size={11} className="shrink-0 rounded-full" />
    </>
  )
  return post.permalink
    ? <a href={post.permalink} target="_blank" rel="noopener noreferrer" aria-label={said} title={said} data-outside-post={post.id} className={cn(cls, 'hover:border-amber-700')}>{inner}</a>
    : <span aria-label={said} title={said} data-outside-post={post.id} className={cls}>{inner}</span>
}

/** the week's outside posts in one line above the week grid (as Stories has its own line) */
export function OutsideStrip({ posts, tz }: { posts: OutsidePost[]; tz: string }) {
  if (posts.length === 0) return null
  const day = (iso: string) => { try { return new Date(iso).toLocaleDateString('en-AU', { timeZone: tz, weekday: 'short' }) } catch { return '' } }
  return (
    <div data-outside-strip className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-muted-foreground">
      <span className="w-12 shrink-0" aria-hidden />
      <span className="rounded-full bg-amber-400 px-2 py-0.5 text-black">{POSTED_BY_WORDS.other} · {posts.length}</span>
      {posts.map(p => (
        <a key={p.id} href={p.permalink ?? undefined} target="_blank" rel="noopener noreferrer" title={p.caption.slice(0, 120) || undefined}
          className="inline-flex min-h-7 items-center gap-1 underline-offset-4 hover:underline">
          <PlatformIcon platform={p.platform} size={11} className="rounded-full" /> {day(p.at)} {clockLabel(p.at, tz)}
        </a>
      ))}
    </div>
  )
}
