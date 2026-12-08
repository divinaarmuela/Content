'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { LayoutGrid, List as ListIcon, MessageSquare } from 'lucide-react'
import { STAGE_MEANING, type AccountRef, type OfferedAction, type PostState } from '../../../lib/post-stage-core'
import {
  boardActions, dropOnPostLane, groupPosts, offeredList, postMoveTargets, postApprovalWindowHref, scheduleLink,
} from '../../../lib/post-board-core'
import { groupBatches } from '../../../lib/post-batch-core'
import { APPROVED_STEP, byLatestActivity, laneShown, withoutToday } from '../../../lib/pager-core'
import { BatchPlanner } from './BatchPlanner'
import { SCHEDULE_PAGE } from '../../../lib/page-access-core'
import { usePersistedChoice } from '../../production/workHooks'
import { LaneBoard, type Lane as BoardLane } from '../../production/LaneBoard'
import Chip from '../../ui/Chip'
import { PostCard, cardTint } from './PostCard'
import ClientComments from './ClientComments'
import TodayPanel from '../TodayPanel'
import type { BoardPost } from './usePostBoard'

const VIEWS = ['columns', 'list', 'comments'] as const

/** What a lane says when it is empty, in its own words. */
const LANE_EMPTY: Record<string, string> = {
  draft: 'No drafts.',
  quality_check: 'Nothing waiting on the quality check.',
  with_client: 'Nothing with a client.',
  approved: 'Nothing approved in the last two weeks.',
}

/** The one line under a lane's name, for a screen reader and a hover. */
const LANE_MEANING: Record<string, string> = {
  draft: STAGE_MEANING.draft,
  quality_check: STAGE_MEANING.quality_check,
  with_client: STAGE_MEANING.with_client,
  awaiting_client: 'Booked, but it will not go out unless the client approves — or it is set to post anyway.',
  approved: 'Approved. Booked on the Schedule page.',
}

/**
 * THE POST APPROVAL BOARD (SPEC §4.2, the owner's decision 1).
 *
 * Four lanes — Draft, Quality check, With client, Approved — each holding the
 * posts whose stage it holds (`groupPosts`, which reads `laneOf`). A card is
 * never drawn in one lane and acted on as another: its buttons, its Move menu
 * and a drop onto a lane all come from `boardActions` for the same post, and a
 * refused drop snaps back with the rule's own reason (audit B1, J9).
 *
 * The Columns or List choice is remembered; the List has ONE stage column
 * (audit B10). Cancelled posts sit folded under the board, each with Re-book.
 */
export function PostBoard({
  posts, now, busyId, errorFor, onPress, initialLane, focus, channelsOf, zoneOf, clientId = '', mayComments = false, toolbar, searching = false,
}: {
  /** the page's own controls (client, search, send several), drawn on the one line with Columns · List */
  toolbar?: React.ReactNode
  /** the page's client filter — the Going out today column and the Comments view follow it */
  clientId?: string
  /** something is typed in the search box: the Going out today column shows only the posts it found */
  searching?: boolean
  /** account managers, quality checkers and super admins get the Comments view */
  mayComments?: boolean
  posts: readonly BoardPost[]
  now: string
  busyId: string | null
  errorFor: (id: string) => string | null
  onPress: (post: PostState, action: OfferedAction) => void
  initialLane?: string | null
  /** posts named in the address (`?post=`, `?item=`): outlined so they are found */
  focus?: ReadonlySet<string>
  /** the batch planner's channels for a client — null while they load */
  channelsOf?: (clientId: string) => readonly AccountRef[] | null
  /** the client's time zone, for the planner's times */
  zoneOf?: (clientId: string) => string | null
}) {
  const [picked, setView] = usePersistedChoice('post-board-view', VIEWS, 'columns', 'view')
  const view = picked === 'comments' && !mayComments ? 'columns' : picked
  const [todayCount, setTodayCount] = useState(0)
  const [todayIdList, setTodayIdList] = useState<string[]>([])
  const todayIds = useMemo(() => new Set(todayIdList), [todayIdList])
  const foundIds = useMemo(() => (searching ? new Set(posts.map(bp => bp.post.id)) : null), [searching, posts])
  const [dragging, setDragging] = useState<BoardPost | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const justDragged = useRef(false)
  /** A CARD'S BATCH (1 Oct 2026): which batch boxes are open, by `<lane>:<batch key>` */
  const [openBatches, setOpenBatches] = useState<ReadonlySet<string>>(() => new Set())
  /** the batch the planner is open on */
  const [planning, setPlanning] = useState<{ title: string; posts: BoardPost[] } | null>(null)
  /** a batch can be planned while one of its drafts may be sent for the quality check by this person */
  const plannable = (list: readonly BoardPost[]) => list.some(bp => bp.post.stage === 'draft'
    && offeredList(boardActions(bp.post, bp.hats, now, bp.ctx)).some(a => a.action === 'send_to_qc'))

  const groupedAll = useMemo(
    () => groupPosts(posts.map(bp => ({ id: bp.post.id, stage: bp.post.stage, stage_at: bp.post.stage_at, if_no_answer: bp.post.if_no_answer, client_review: bp.post.client_review, client_id: bp.post.client_id, sent_version: bp.post.sent_version, bp }))),
    [posts])
  // a post going out today is in the Going out today column only, not in Approved as well
  // …and every column reads newest activity first, so what was just made, edited or booked is at the top
  const grouped = useMemo(
    () => withoutToday(groupedAll, todayIds).map(g => ({ ...g, posts: byLatestActivity(g.posts, x => x.bp.activityAt) })),
    [groupedAll, todayIds])
  const reachable = useMemo(() => new Set(
    dragging ? postMoveTargets(dragging.post, dragging.hats, now, dragging.ctx).map(m => m.lane) : []),
  [dragging, now])
  const firstId = grouped.find(g => g.posts.length > 0)?.posts[0]?.id ?? null

  // every column shows ten at a time; how many more each one has been asked for, by lane
  const [shownBy, setShownBy] = useState<Record<string, number>>({})

  // a post named in the address is brought into view once it is drawn
  useEffect(() => {
    const first = focus ? [...focus][0] : null
    if (!first) return
    try { document.querySelector(`[data-post-id="${CSS.escape(first)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch { /* nothing to scroll to */ }
  }, [focus])

  const drop = (laneKey: string) => {
    const held = dragging
    setDragging(null)
    setOver(null)
    if (!held) return
    const d = dropOnPostLane(held.post, laneKey, held.hats, now, held.ctx)
    // a refused move snaps back: nothing changed, and the reason is said
    if (!d.ok) { toast.error(d.reason); return }
    onPress(held.post, d.action)
  }

  const card = (bp: BoardPost) => {
    const actions = boardActions(bp.post, bp.hats, now, bp.ctx)
    return (
      <PostCard
        post={bp.post}
        face={bp.face}
        portal={bp.portal}
        approval={bp.approvalOnly}
        actions={actions}
        moves={postMoveTargets(bp.post, bp.hats, now, bp.ctx)}
        busy={busyId === bp.post.id}
        error={errorFor(bp.post.id)}
        windowHref={postApprovalWindowHref(bp.post)}
        schedule={scheduleLink(bp.post, SCHEDULE_PAGE)}
        onPress={onPress}
        tour={bp.post.id === firstId}
      />
    )
  }

  const lanes: BoardLane[] = grouped.map(({ lane, posts: inLane }) => {
    const key = lane.key
    const active = dragging !== null && reachable.has(key)
    // EVERY COLUMN SHOWS TEN AT A TIME (the owner, 13 Nov 2026: "sometimes it goes way too long", then "you only
    // did for approved, how about the other columns"). The column's number
    // still counts every post; a post named in the address is always inside what is shown.
    const groups = groupBatches(inLane, x => x.bp.post.batch)
    const shownGroups = groups.slice(0, laneShown(shownBy[key] ?? APPROVED_STEP, groups.map(g => (g.kind === 'post' ? focus?.has(g.item.id) === true : g.items.some(x => focus?.has(x.id) === true)))))
    const zone = (
      <div
        role="list"
        aria-label={`${lane.label} — drop a post here to move it`}
        onDragOver={e => { if (dragging) { e.preventDefault(); if (over !== key) setOver(key) } }}
        onDragLeave={() => { if (over === key) setOver(null) }}
        onDrop={e => { e.preventDefault(); drop(key) }}
        className={`flex min-h-[120px] flex-col gap-2.5 rounded-inner transition-colors ${
          dragging ? active ? over === key ? 'bg-tint-green ring-2 ring-accent-green' : 'bg-tint-green' : 'opacity-60' : ''
        }`}
      >
        {shownGroups.map(g => (g.kind === 'post' ? item(g.item) : (
          <BatchBox
            key={g.key}
            title={g.title}
            count={g.items.length}
            open={openBatches.has(`${key}:${g.key}`) || g.items.some(x => focus?.has(x.id) === true)}
            onToggle={() => setOpenBatches(s => { const n = new Set(s); const k = `${key}:${g.key}`; if (n.has(k)) n.delete(k); else n.add(k); return n })}
            onPlan={plannable(g.items.map(x => x.bp))
              ? () => setPlanning({ title: g.title, posts: g.items.map(x => x.bp) })
              : null}
          >
            {g.items.map(item)}
          </BatchBox>
        )))}
        {inLane.length === 0 && (
          <div className="rounded-inner border border-dashed border-border px-3 py-7 text-center text-[13px] text-muted-foreground">
            {LANE_EMPTY[key] ?? 'Nothing here.'}
          </div>
        )}
        {groups.length > shownGroups.length && (
          <button type="button" onClick={() => setShownBy(m => ({ ...m, [key]: (m[key] ?? APPROVED_STEP) + APPROVED_STEP }))}
            className="min-h-11 rounded-inner border border-border bg-surface px-3 text-[13px] font-semibold text-foreground hover:border-foreground/30">
            Show {Math.min(APPROVED_STEP, groups.length - shownGroups.length)} more · {groups.length - shownGroups.length} not shown
          </button>
        )}
      </div>
    )
    return {
      key,
      title: lane.label,
      count: inLane.length,
      empty: LANE_EMPTY[key] ?? 'Nothing here.',
      cards: [],
      replace: zone,
      hint: <span className="sr-only">{LANE_MEANING[key]}</span>,
    }
  })

  /** one card in a lane, draggable — on its own, or inside its batch */
  function item({ id, bp }: { id: string; bp: BoardPost }) {
    return (
            <div
              key={id}
              role="listitem"
              data-post-id={id}
              data-tour={id === firstId ? 'board-card' : undefined}
              draggable={!busyId}
              onDragStart={e => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', id)
                justDragged.current = true
                setDragging(bp)
              }}
              onDragEnd={() => {
                setDragging(null); setOver(null)
                setTimeout(() => { justDragged.current = false }, 0)
              }}
              onClickCapture={e => { if (justDragged.current) { e.preventDefault(); e.stopPropagation() } }}
              className={`${dragging?.post.id === id ? 'opacity-50' : ''} ${focus?.has(id) ? 'rounded-inner ring-2 ring-accent-blue' : ''}`}
            >
              {card(bp)}
            </div>
    )
  }

  // GOING OUT TODAY, AS THE LAST COLUMN (12 Nov 2026, the owner): it was a card across the top of the page
  const todayLane: BoardLane = {
    key: 'today', title: 'Going out today', count: todayCount, empty: 'Nothing going out today.', cards: [],
    replace: <TodayPanel clientId={clientId} only={foundIds} asColumn onCount={setTodayCount} onIds={setTodayIdList} />,
    hint: <span className="sr-only">Every post going out today, the earliest time first, with what the network says about it now.</span>,
  }

  return (
    <div className="flex flex-col gap-3">
      {/* ONE LINE (the owner, 13 Nov 2026: "looks unorganised … let's make it one line and a search bar"): the page's
          controls on the left, Columns · List on the right; a section a control opens takes the next line whole */}
      <div className="flex flex-wrap items-center gap-2 [&>section]:order-last [&>section]:w-full">
        {toolbar}
        <div role="group" aria-label="Columns or a list" className="ml-auto inline-flex h-11 items-center rounded-full border border-border bg-surface p-1">
          {VIEWS.filter(v => v !== 'comments' || mayComments).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${view === v ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
              {v === 'columns' ? <LayoutGrid className="h-4 w-4" aria-hidden /> : v === 'list' ? <ListIcon className="h-4 w-4" aria-hidden /> : <MessageSquare className="h-4 w-4" aria-hidden />}
              {v === 'columns' ? 'Columns' : v === 'list' ? 'List' : 'Comments'}
            </button>
          ))}
        </div>
      </div>

      {view === 'comments' ? (
        <ClientComments clientId={clientId} />
      ) : view === 'list' ? (
        <>
          <PostList groups={grouped.map(g => ({ label: g.lane.label, posts: g.posts.map(p => p.bp) }))} />
          <TodayPanel clientId={clientId} only={foundIds} />
        </>
      ) : (
        <div data-tour="board-lanes">
          <LaneBoard lanes={[...lanes, todayLane]} initialLane={initialLane ?? undefined} ariaLabel="Posts, by stage" />
        </div>
      )}

      <BatchPlanner
        title={planning?.title ?? null}
        posts={planning?.posts ?? []}
        channels={planning && channelsOf ? channelsOf(planning.posts[0]?.post.client_id ?? '') : null}
        zone={planning && zoneOf ? zoneOf(planning.posts[0]?.post.client_id ?? '') : null}
        onClose={() => setPlanning(null)}
      />
    </div>
  )
}

/**
 * ONE CARD'S POSTS, DRAWN TOGETHER (the owner, 1 Oct 2026): "WALK TEST · 8 posts", folded until it is
 * opened, with the batch planner beside it. Each post inside is the ordinary card with its own buttons —
 * the box only groups them.
 */
function BatchBox({ title, count, open, onToggle, onPlan, children }: {
  title: string
  count: number
  open: boolean
  onToggle: () => void
  /** null when this person has no draft here they could send */
  onPlan: (() => void) | null
  children: React.ReactNode
}) {
  return (
    <div role="listitem" className="flex flex-col gap-2 rounded-inner border border-border bg-surface p-2.5" data-batch>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={open} onClick={onToggle}
          // min-w-0 so a long card title wraps inside the column instead of running out of it (1 Oct 2026, the walk)
          className="inline-flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-inner px-2 py-1 text-left text-[14px] font-semibold hover:bg-foreground/[0.04]">
          <span aria-hidden className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
          <span className="min-w-0 flex-1 break-words">{title}</span>
        </button>
        {onPlan && (
          <button type="button" onClick={onPlan}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-3 text-[13px] font-semibold hover:bg-foreground/[0.04]">
            Plan all {count}
          </button>
        )}
      </div>
      {open && <div role="list" className="flex flex-col gap-2.5">{children}</div>}
    </div>
  )
}

/**
 * THE LIST: one row per post, ONE stage column (audit B10 — the old list said
 * one thing under "Column" and another under "Stage").
 */
function PostList({ groups }: { groups: { label: string; posts: BoardPost[] }[] }) {
  const rows = groups.flatMap(g => g.posts)
  if (rows.length === 0) {
    return <p className="rounded-inner border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">No posts to approve right now.</p>
  }
  return (
    <div className="overflow-x-auto rounded-card border border-border bg-surface">
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead className="border-b border-border text-[12px] uppercase tracking-[0.02em] text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-semibold">Post</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Stage</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Waiting on</th>
            <th scope="col" className="px-3 py-2.5 font-semibold">Goes out</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(bp => (
            <tr key={bp.post.id} className="border-b border-border last:border-0">
              <td className="px-3 py-2.5">
                <Link href={postApprovalWindowHref(bp.post)} className="flex min-h-11 flex-col justify-center underline-offset-4 hover:underline">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.02em] text-muted-foreground">{bp.face.client}</span>
                  <span className="font-semibold">{bp.face.title}</span>
                </Link>
              </td>
              <td className="px-3 py-2.5">
                <span className="flex flex-wrap gap-1.5">
                  <Chip tone={bp.face.stage.tone}>{bp.face.stage.label}</Chip>
                  {bp.face.missed && <Chip tone="red">{bp.face.missed}</Chip>}
                </span>
              </td>
              <td className="px-3 py-2.5">
                {bp.face.waiting.line}
                {bp.face.waiting.sinceWords && <span className="text-muted-foreground"> · {bp.face.waiting.sinceWords}</span>}
                {bp.face.problem && <span className="block font-medium">{bp.face.problem}</span>}
              </td>
              <td className={`px-3 py-2.5 ${cardTint(bp.face.tone) === 'red' ? 'font-medium' : ''}`}>{bp.face.when ?? 'No time yet'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

