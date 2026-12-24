'use client'

import { ArchivedList, ArchivedToggle } from '../ui/Archived'
import { personLabel } from '../../lib/identity-core'

import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import Link from 'next/link'
import { ArrowLeft, Plus } from 'lucide-react'
import { pageCards, type BoardViewer } from '../../lib/board-view-core'
import { useWorkRows } from '../useLiveWork'
import { taggedIdsOfItem } from '@/app/lib/workflow-core'
import { useSteadyRows } from '@/lib/db-client'
import { useRole } from '../useRole'
import PageTitle from '../ui/PageTitle'
import { todayKey } from '../ui/tone'
import { AccountUnavailable } from '../production/shoot-ui'
import { useTeamMembers } from '../production/workHooks'
import { useBoardParams, type BoardCardRow } from '../board/Board'
import JobList from './JobList'
import { useRouter, useSearchParams } from 'next/navigation'
import { readCardParam } from '../../lib/card-sheet-core'
import { BoardFilters } from '../board/BoardFilters'
import { useBoardFilters } from '../board/useBoardFilters'
import {
  applyFilters, clientsOnCards, filterWords, hasFilters, mayFilterPeople, peopleOnCards, validChoice,
} from '../../lib/people-filter-core'
import { NewCardDialog } from '../board/BoardDialogs'
import { BrandTab } from '../board/BrandTab'
import { toast } from 'sonner'
import { flagsOf } from '../../lib/card-flag-core'
import { reviewerNameOf } from '../../lib/editor-sop-core'
import { visibleComments } from '../../lib/comment-access-core'
import type { Role } from '../../lib/identity-core'

/**
 * THE EDITOR PAGE — the Video Editors SOP, and nothing else (the owner,
 * 11 Sep 2026: "revamp the whole editing page … do what's from that doc").
 *
 * ONE LIST, NO COLUMNS (the owner, 24 Dec 2026: "im think of rebuilding this
 * instead of having columns"): one row a job, with its editor changed right
 * there, its due date, how many of its files are approved, and what is next
 * (`JobList`, job-list-core). Opening a job gives its files, every comment on
 * them, and the SOP's order in the panel (`EditorCardDrawer`).
 *
 * An editor sees only their own cards. An account manager or super admin
 * looking in sees every card still being made and keeps the manager's
 * drawer. The rows are live; every move is the ordinary transition route.
 */
export default function EditorPage() {
  const { me, noAccount } = useRole()
  const viewer = useMemo<BoardViewer | null>(
    () => (me && me.role !== 'client' ? { id: me.id, role: me.role, quality_reviewer: me.quality_reviewer === true, colourist: me.colourist === true } : null), [me])
  const live = useWorkRows(viewer)
  const isManager = viewer?.role === 'account_manager' || viewer?.role === 'super_admin'
  /** who may start a card here — managers, and a general user (their own work) */
  // an editor can start their own card — it lands in their In Progress and
  // takes the same road through the quality check (the owner, 13 Sep 2026)
  const canCreate = isManager || viewer?.role === 'general' || viewer?.role === 'editor'
  const team = useTeamMembers(isManager)
  const { column, show, clearShow } = useBoardParams()
  // A PRESS OPENS THE CARD'S OWN PAGE (the owner, 15 Sep 2026: "not a slider
  // anymore"): /dashboard/editor/<id>. An email or bell link still says
  // ?card=<id> — that lands here and goes on to the page.
  const router = useRouter()
  // READ FROM THE ROUTER, NOT window.location (the owner, 6 Nov 2026: "← Editor" and the sidebar bounced straight back
  // into the card): on a move back to this page window.location could still carry the card's ?card=, so it went
  // to the card again. The router's own search is this page's.
  const search = useSearchParams()
  const cardParam = search?.get('card') ?? null
  // THE BRAND TAB (the owner, 23 Dec 2026): 'all' is the list of clients, a client's id is their brand
  const brand = search?.get('brand') || null
  useEffect(() => {
    const id = readCardParam(cardParam ? `?card=${cardParam}` : '')
    if (id) router.replace(`/dashboard/editor/${id}`)
  }, [router, cardParam])
  const [today, setToday] = useState<string | null>(null)
  useEffect(() => { setToday(todayKey()) }, [])
  const [newOpen, setNewOpen] = useState(false)
  // ARCHIVE (20 Oct 2026): the cards put away, behind "Archived" by the title, each with Bring back
  const [showArchived, setShowArchived] = useState(false)
  const archivedRows = useMemo(() => (live.archivedItems as unknown as BoardCardRow[])
    .filter(c => !['shoot_brief', 'graphics'].includes(c.work_kinds?.slug ?? ''))
    .map(c => ({ id: c.id, title: c.title, client: c.clients?.name ?? null, archived_at: (c as { archived_at?: string | null }).archived_at ?? null })),
  [live.archivedItems])

  /** id → name for everyone on the team, from the rows already on the wire */
  const names = useMemo(
    () => new Map(live.tables.team.rows.map(u => [u.id, personLabel(u.name, u.email)])),
    [live.tables.team.rows])
  /** how many comments this person can read on each job: the client's and the team's, by the one rule the job uses */
  const commentsOn = useMemo(() => {
    const out = new Map<string, number>()
    if (!viewer) return out
    for (const c of visibleComments(viewer.role as Role, viewer.id, live.tables.itemComments.rows.map(c => ({
      item_id: c.item_id, author_id: c.author_id, visibility: String(c.visibility ?? 'internal'), assigned_to: c.assigned_to ?? null, parent_id: c.parent_id ?? null, id: c.id,
    })) as never[]) as { item_id: string }[]) out.set(c.item_id, (out.get(c.item_id) ?? 0) + 1)
    return out
  }, [live.tables.itemComments.rows, viewer])

  const allCards = useMemo(() => {
    if (!viewer) return [] as BoardCardRow[]
    // a shoot plan lives on Production; everything else somebody is making
    // is a card here
    // …and a graphics card is the designer's, on the Designer board only (22 Sep 2026)
    // …unless this person is tagged on a graphics card: a card you are tagged on is on your board too (the owner,
    // 3 Nov 2026: "anyone that's tagged from now on will have that card also in their page")
    const base = (live.items as unknown as BoardCardRow[]).filter(c => {
      const slug = c.work_kinds?.slug ?? ''
      return slug !== 'shoot_brief' && (slug !== 'graphics' || taggedIdsOfItem(c as { tagged_ids?: unknown }).includes(viewer.id))
    })
    // WHAT THE VIDEO EDITORS SOP ASKS OF A CARD, read off what is already on
    // the wire: which shoot it came from (the shoot board makes these
    // cards), whether the holder acknowledged it, and a standing risk
    const shootTitle = new Map(live.tables.batches.rows.map(b => [b.id, String(b.title ?? '')]))
    const shootDate = new Map(live.tables.batches.rows.map(b => [b.id, (b as { shoot_date?: string | null }).shoot_date ?? null]))
    const activityByItem = new Map<string, typeof live.tables.activity.rows>()
    for (const a of live.tables.activity.rows) {
      if (a.entity_type !== 'content_item') continue
      const key = String(a.entity_id ?? '')
      activityByItem.set(key, [...(activityByItem.get(key) ?? []), a])
    }
    const reviewerName = reviewerNameOf(live.tables.team.rows as never)
    const rows = base.map(c => {
      const flags = flagsOf(activityByItem.get(c.id) ?? [], viewer.id)
      return {
        ...c,
        reviewer_name: reviewerName,
        shoot_title: c.batch_id ? (shootTitle.get(c.batch_id) ?? null) : null,
        shoot_date: c.batch_id ? (shootDate.get(c.batch_id) ?? null) : null,
        // no "N of M finals in" (14 Sep 2026): the editor hands in a link, not a file count
        finals_in: null,
        acknowledged: flags.acknowledged,
        risk: flags.risk,
      }
    })
    return pageCards('editor', rows, viewer, today)
  }, [live.items, live.tables.batches.rows, live.tables.activity.rows, live.tables.versions.rows, live.tables.team.rows, viewer, today])
  /* ── who is doing what: the Client and People filters, for managers, super
        admins and the quality reviewer; an editor sees only their own cards
        and has nothing to narrow (the owner, 11 Sep 2026) ── */
  const mayFilter = viewer !== null && mayFilterPeople(viewer)
  const filter = useBoardFilters('editor')
  const who = useMemo(
    () => new Map(live.tables.team.rows.map(u => [u.id, { name: personLabel(u.name, u.email), role: String(u.role ?? '') }])),
    [live.tables.team.rows])
  const clientNames = useMemo(() => new Map(live.tables.clients.rows.map(c => [c.id, c.name])), [live.tables.clients.rows])
  const clientRows = useMemo(() => clientsOnCards(allCards, clientNames), [allCards, clientNames])
  const peopleRows = useMemo(() => peopleOnCards(allCards, who), [allCards, who])
  const chosen = useMemo(() => ({
    client: mayFilter ? validChoice(filter.client, clientRows) : null,
    person: mayFilter ? validChoice(filter.person, peopleRows) : null,
    // with files or without, and the version (16 Sep 2026)
    files: mayFilter ? filter.files ?? null : null,
    version: mayFilter ? filter.version ?? null : null,
    priority: mayFilter ? filter.priority ?? null : null,
  }), [mayFilter, filter.client, filter.person, filter.files, filter.version, filter.priority, clientRows, peopleRows])
  const filterNames = {
    person: chosen.person ? (who.get(chosen.person)?.name ?? null) : null,
    client: chosen.client ? (clientNames.get(chosen.client) ?? null) : null,
  }
  // a card that did not change stays the same object, so the board leaves it as it is (29 Oct 2026, the boards' speed)
  const steadyCards = useSteadyRows(allCards)
  const cards = useMemo(() => applyFilters(steadyCards, chosen), [steadyCards, chosen])

  /** "Acknowledge" — one press, one activity row, and the prompt goes */
  const acknowledge = async (card: BoardCardRow) => {
    try {
      const res = await fetch(`/api/production/items/${card.id}/flag`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'acknowledged' }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'Could not acknowledge it')
      toast.success('Acknowledged — the team knows you are on it')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not acknowledge it')
    }
  }

  const ready = viewer !== null && !live.loading && today !== null

  if (noAccount) return <AccountUnavailable />

  return (
    <div className="flex flex-col gap-4">
      <PageTitle
        title="Editor"
        summary={isManager ? 'Every job being made. Press one to open it.' : 'Your jobs. Press one to open it.'}
        actions={viewer && !brand && (
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/dashboard/editor?brand=all" className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-[18px] text-[14px] font-semibold hover:bg-muted">Brand</Link>
            <ArchivedToggle count={archivedRows.length} open={showArchived} onToggle={() => setShowArchived(v => !v)} />
            {/* no "AI scans" here any more (the owner, 22 Oct 2026: "we are not using ai anymore") */}
            {canCreate && (
              <Button onClick={() => setNewOpen(true)}
                className="h-10 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background hover:bg-foreground/90">
                <Plus className="h-4 w-4" /> New job
              </Button>
            )}
          </div>
        )}
      />

      {brand === 'all' && <Link href="/dashboard/editor" className="inline-flex min-h-11 w-fit items-center gap-1.5 text-[15px] font-semibold hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> All jobs</Link>}

      {brand ? (
        <BrandTab brand={brand} />
      ) : !ready ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-card" />)}
        </div>
      ) : showArchived ? (
        <ArchivedList kind="card" rows={archivedRows} empty="Nothing archived. A card you archive from its menu waits here, off this page and the client's portal, until you bring it back." />
      ) : (
        <JobList
          cards={cards}
          viewer={viewer}
          team={live.tables.team.rows}
          names={names}
          today={today}
          commentsOn={commentsOn}
          initialColumn={column}
          show={show}
          onClearShow={clearShow}
          onAcknowledge={acknowledge}
          filters={mayFilter ? (
            <BoardFilters clients={clientRows} people={peopleRows} value={chosen}
              onClient={filter.setClient} onPerson={filter.setPerson} onClear={filter.clear}
              onFiles={filter.setFiles} onVersion={filter.setVersion} onPriority={filter.setPriority} />
          ) : undefined}
          narrowed={hasFilters(chosen)}
          filterNote={filterWords(chosen, filterNames, cards.length, allCards.length)}
        />
      )}

      {viewer && (
        <NewCardDialog
          open={newOpen}
          onOpenChange={setNewOpen}
          // every active client, not only the ones this person already has
          // cards for (the owner, 13 Sep 2026: "when an editor creates a new
          // card I can't see all clients — only one option")
          clients={live.tables.clients.rows.filter(c => ((c as { status?: string | null }).status ?? 'active') === 'active').map(c => ({ id: c.id, name: c.name }))}
          kinds={live.tables.workKinds.rows}
          team={team}
          viewer={{ ...viewer, name: me?.name }}
          simple
        />
      )}
    </div>
  )
}
