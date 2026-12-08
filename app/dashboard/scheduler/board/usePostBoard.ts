'use client'

import { isAgencyClient, onePortal } from '@/app/lib/one-portal-core'
import { latestActivity } from '../../../lib/pager-core'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTable } from '@/lib/db-client'
import type { Client, ClientContact, ContentItem, SocialPost, TeamUser, TeamUserClient } from '@/lib/db-types'
import { personLabel } from '../../../lib/identity-core'
import {
  hatsFor, readPostState,
  type AccountRef, type PostHat, type PostState, type TransitionContext,
} from '../../../lib/post-stage-core'
import {
  onBoard, postCardFace, postVisibleTo, searchPool,
  type PostCardFace,
} from '../../../lib/post-board-core'
import { clientRecipients, type ClientRecipient } from '../../../lib/client-recipients-core'
import { approvalOnly } from '../../../lib/approval-only-core'
import type { ScopeViewer } from '../../../lib/production-access-core'
import { todayKey } from '../../ui/tone'
import type { Assignee } from './usePostActs'

/** The clock the page reads: once a minute, so "missed" and "since" move while it is open (audit S12). */
export function useMinuteClock(): { now: string; today: string } {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  return useMemo(() => ({ now: now.toISOString(), today: todayKey(now) }), [now])
}

/** Roles in the posting flow — the people a change can be given to (decision 7: not editors or designers). */
const POSTING_ROLES = ['super_admin', 'account_manager', 'scheduler', 'general', 'quality_checker']

/** How long a cancelled post stays in the folded Cancelled list, in days. */
const CANCELLED_DAYS = 30

export type BoardPost = {
  post: PostState
  face: PostCardFace
  /** when this post was last made, edited or moved (pager-core.latestActivity) — the columns sort on it */
  activityAt: string
  hats: PostHat[]
  ctx: Omit<TransitionContext, 'now'>
  /** the client's one portal, when this post can be seen on it: its link token (null = no link made yet). Null for
   *  a client not on the one portal, and for MD Media's own posts — there is nobody to ask. */
  portal: { token: string | null } | null
  /** "Approval only": one of its accounts is not connected — it posts once that is connected again (approval-only-core) */
  approvalOnly: { label: string; line: string } | null
}

/**
 * EVERYTHING THE POST APPROVAL PAGE READS, live and read-only.
 *
 * The posts are `social_posts` rows read through `readPostState` — a row the
 * migration has not given a stage yet reads as null and is left off, and the
 * page says how many there are rather than showing them in a made-up place.
 *
 * IT READS ONLY ITS OWN SIX TABLES (the owner, 4 Dec 2026: "why does this page sometimes take so long to load …
 * maybe we can remove unnecessary fetches"). It used to take every table the Shoots and Editor boards read
 * (`useWorkRows`): measured in the browser that day, 7.4 MB came down the one live connection, one table after
 * another, and the posts were LAST in the queue, behind the whole activity history (3.7 MB), the file versions and
 * the shoots' planning canvases, none of which this page draws. The board took 19 to 26 seconds to appear.
 * Now: the posts are asked for first, then the small tables the cards need, and the edit cards (wanted only for
 * the "made from" title on a card) come last and are not waited for. Nothing waits on `/api/team/me` to start.
 */
export function usePostBoard(person: ScopeViewer | null) {
  const clock = useMinuteClock()
  // the order here is the order they arrive in: one connection, one table at a time
  const { rows: postRows, loading: postsLoading } = useTable<SocialPost>('social_posts')
  const { rows: clients, loading: clientsLoading } = useTable<Client>('clients')
  const { rows: team, loading: teamLoading } = useTable<TeamUser>('team_users')
  const { rows: assignmentRows, loading: assignmentsLoading } = useTable<TeamUserClient>('team_user_clients')
  const { rows: contacts } = useTable<ClientContact>('client_contacts')
  /** only for a card's "made from" title: last in the queue, and the board does not wait for it */
  const { rows: itemRows } = useTable<ContentItem>('content_items')

  /** the client's connected channels, for the logos and the send check */
  const [accounts, setAccounts] = useState<(AccountRef & { client_id: string })[] | null>(null)
  useEffect(() => {
    if (!person) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/social/accounts', { cache: 'no-store' })
        if (!res.ok) return
        const json = await res.json() as { accounts?: { id: string; client_id: string; platform: string; active: boolean; name?: string | null }[] }
        if (!cancelled) setAccounts((json.accounts ?? []).map(a => ({ id: a.id, client_id: String(a.client_id ?? ''), platform: a.platform, live: a.active, name: a.name ?? null })))
      } catch { /* the board still draws; the rules that need channels say they were not loaded */ }
    })()
    return () => { cancelled = true }
  }, [person])

  const names = useMemo(() => new Map(team.map(u => [u.id, personLabel(u.name, u.email)])), [team])
  const nameOf = useCallback((id: string | null | undefined) => (id ? names.get(id) ?? null : null), [names])
  const assignees: Assignee[] = useMemo(
    () => team
      .filter(u => POSTING_ROLES.includes(String(u.role)) && u.active_status !== false)
      .map(u => ({ id: u.id, name: personLabel(u.name, u.email) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [team])

  const clientById = useMemo(() => new Map(clients.map(c => [c.id, c])), [clients])
  const platformOf = useMemo(() => {
    const m = new Map((accounts ?? []).map(a => [a.id, a.platform]))
    return (id: string) => m.get(id) ?? null
  }, [accounts])
  const itemTitle = useMemo(() => new Map(itemRows.map(i => [i.id, i.title])), [itemRows])

  /** the client's own approval setting, for the steps a post starts from */
  const clientOf = useCallback((post: Pick<PostState, 'client_id'>) => {
    const c = clientById.get(post.client_id)
    return c ? { client_approval_required: c.client_approval_required } : null
  }, [clientById])

  const choicesFor = useCallback((post: Pick<PostState, 'client_id'>): ClientRecipient[] => {
    const c = clientById.get(post.client_id)
    return clientRecipients(c ?? null, contacts.filter(x => x.client_id === post.client_id))
  }, [clientById, contacts])

  /** every post with a stage, as the rules read it */
  const states = useMemo(() => {
    const out: PostState[] = []
    let unstaged = 0
    for (const r of postRows) {
      const s = readPostState(r as unknown as Record<string, unknown>)
      if (s) out.push(s)
      else unstaged++
    }
    return { posts: out, unstaged }
  }, [postRows])

  /** each post's latest activity, read off its own row (the rules' PostState does not carry created/edited) */
  const activityOf = useMemo(() => new Map(postRows.map(r => {
    const row = r as unknown as Record<string, unknown>
    return [String(row.id ?? ''), latestActivity(row)] as const
  })), [postRows])

  const visible = useMemo(
    () => (person ? states.posts.filter(p => postVisibleTo(p, person, assignmentRows)) : []),
    [states.posts, person, assignmentRows])

  const decorate = useCallback((post: PostState): BoardPost => {
    const client = clientById.get(post.client_id) ?? null
    const ctx: Omit<TransitionContext, 'now'> = {
      accounts,
      clientHasContact: choicesFor(post).length > 0,
      client: client ? { client_approval_required: client.client_approval_required } : null,
    }
    return {
      post,
      activityAt: activityOf.get(post.id) ?? String(post.stage_at ?? ''),
      hats: hatsFor(person, post),
      ctx,
      approvalOnly: approvalOnly(post, accounts),
      portal: onePortal(client as never) && !isAgencyClient(post.client_id)
        ? { token: typeof (client as { share_token?: unknown } | null)?.share_token === 'string' ? String((client as { share_token?: string }).share_token).trim() || null : null }
        : null,
      face: postCardFace(post, {
        now: clock.now,
        today: clock.today,
        clientName: client?.name ?? null,
        client: ctx.client,
        sourceTitle: post.source_item_id ? itemTitle.get(post.source_item_id) ?? null : null,
        nameOf,
        platformOf: accounts ? platformOf : undefined,
        zone: client?.timezone ?? null,
      }),
    }
  }, [clientById, accounts, choicesFor, person, clock, itemTitle, nameOf, platformOf, activityOf])

  const onLanes = useMemo(
    () => visible.filter(p => onBoard(p, clock.now)).map(decorate),
    [visible, clock.now, decorate])
  /** EVERY POST A LANE COULD HOLD, however long ago it went out: what the search box looks through (searchPool) */
  const searchable = useMemo(
    () => searchPool(visible, clock.now, 'x').map(decorate),
    [visible, clock.now, decorate])
  /** THE CALENDAR'S POSTS: every post with a time that is not cancelled, however long ago it went out (the board
   *  drops a posted post after two weeks; a calendar is where you look back) */
  const onCalendar = useMemo(
    () => visible.filter(p => p.stage !== 'cancelled' && !!p.scheduled_for).map(decorate),
    [visible, decorate])
  const cancelled = useMemo(() => {
    const cutoff = Date.parse(clock.now) - CANCELLED_DAYS * 24 * 60 * 60_000
    return visible
      .filter(p => p.stage === 'cancelled' && !(Date.parse(p.stage_at ?? '') < cutoff))
      .sort((a, b) => String(b.stage_at ?? '').localeCompare(String(a.stage_at ?? '')))
      .map(decorate)
  }, [visible, clock.now, decorate])

  /** the batch planner's channels: this client's connected accounts (null while they load) */
  const channelsOf = useCallback(
    (clientId: string) => (accounts ? accounts.filter(a => a.client_id === clientId) : null), [accounts])
  /** the client's own time zone — every posting time is the client's */
  const zoneOf = useCallback(
    (clientId: string) => (clientById.get(clientId)?.timezone as string | null | undefined) ?? null, [clientById])

  return {
    clock,
    channelsOf,
    zoneOf,
    // who may see a post rests on the team and who looks after whom, so the first paint waits for those too
    loading: person === null || postsLoading || clientsLoading || teamLoading || assignmentsLoading,
    onLanes,
    searchable,
    onCalendar,
    cancelled,
    unstaged: states.unstaged,
    clients,
    nameOf,
    assignees,
    choicesFor,
    clientOf,
    accountsLoaded: accounts !== null,
  }
}
