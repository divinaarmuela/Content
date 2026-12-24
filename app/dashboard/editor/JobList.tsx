'use client'

import Link from 'next/link'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, CheckCircle2, MoreHorizontal, Search, SlidersHorizontal, Trash2, Undo2, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { mayArchiveCard } from '../../lib/archive-core'
import type { BoardColumnKey } from '../../lib/board-core'
import {
  SHOW_LABELS, applyShow, cardActions, isAssignedTo, mayDeleteCard, type BoardViewCard, type BoardViewer, type CardAction, type ShowFilter,
} from '../../lib/board-view-core'
import { isMarkedDone, mayMarkDone } from '../../lib/done-core'
import {
  JOB_FILTERS, JOB_FILTER_KEYS, filterOfColumn, jobCounts, jobDue, jobMatches, jobView, sortJobs, type FileState, type JobBucket, type JobRow,
} from '../../lib/job-list-core'
import { priorityChip } from '../../lib/priority-core'
import { DeleteDialog, HandToDialog } from '../board/BoardDialogs'
import type { BoardCardRow } from '../board/Board'
import { useCardActs } from '../board/useCardActs'
import { usePersistedChoice } from '../production/workHooks'
import { setArchived } from '../ui/Archived'
import EditorSelect, { type SelectPerson } from './EditorSelect'

/**
 * THE EDITOR PAGE'S JOBS, ONE LIST (the owner, 24 Dec 2026: "im think of rebuilding this instead of having columns" —
 * "just make it simple and amazing ui ux"). One row a job: its name and client, who edits it (changed right there), when
 * it is due, how many of its files are approved, and the one thing that happens next. The words and the filters come
 * from job-list-core. A press opens the job; everything the old card's menu did is under the row's three dots.
 */

/** the coloured mark each file wears, here and on the job's own page */
export const STATE_BAR: Record<FileState, string> = {
  check: 'bg-accent-amber', grade: 'bg-muted-foreground', client: 'bg-accent-blue', fix: 'bg-accent-red', approved: 'bg-accent-green',
}
export const STATE_PILL: Record<JobBucket, string> = {
  none: 'bg-muted text-foreground', check: 'bg-tint-amber', grade: 'bg-muted', client: 'bg-tint-blue', fix: 'bg-tint-red', approved: 'bg-tint-green',
}

const COLS = 'md:grid md:grid-cols-[minmax(0,1fr)_180px_120px_150px_190px_44px] md:items-center md:gap-4'

type RowProps = {
  row: JobRow<BoardCardRow>
  viewer: BoardViewer
  team: readonly SelectPerson[]
  today: string
  comments: number
  busy: boolean
  onAction: (card: BoardCardRow, action: CardAction) => void
  onHand: (card: BoardCardRow) => void
  onDone: (card: BoardCardRow, done: boolean) => void
  onArchive: (card: BoardCardRow) => void
  onDelete: (card: BoardCardRow) => void
  onAcknowledge: (card: BoardCardRow) => void
}

const JobRowView = memo(function JobRowView({ row: { card, view }, viewer, team, today, comments, busy, onAction, onHand, onDone, onArchive, onDelete, onAcknowledge }: RowProps) {
  const done = isMarkedDone(card)
  const finished = done || view.bucket === 'approved'
  const due = jobDue(card, today, finished)
  const priority = priorityChip(card)
  const manager = viewer.role === 'account_manager' || viewer.role === 'super_admin'
  const { primary, more } = cardActions(card, viewer)
  // the maker's submit sits behind the seven checks on the job's own page, so it is not offered here
  const actions = [...(primary ? [primary] : []), ...more].filter(a => !(a.kind === 'transition' && ['quality_check', 'internal_review', 'revision_complete'].includes(a.to)))
  const mayHand = (manager || (viewer.role === 'general' && isAssignedTo(card, viewer.id))) && !['scheduled', 'published'].includes(String(card.status))
  const mayDone = mayMarkDone(viewer), mayArchive = mayArchiveCard(viewer, card as never), mayDelete = mayDeleteCard(viewer, card as never)
  const askAck = card.owner_id === viewer.id && card.acknowledged === false && ['draft_uploaded', 'revision_required'].includes(String(card.status))
  const said = card.my_open_task === true

  return (
    <li className={cn('relative flex flex-col gap-3 px-4 py-4 hover:bg-muted/50 md:px-5', COLS)} data-job={card.id}>
      <div className="flex min-w-0 items-start gap-2 pr-10 md:pr-0">
        <div className="min-w-0 flex-1">
          {/* the whole row opens the job; the controls sit above this link */}
          <Link href={`/dashboard/editor/${card.id}`} className="block text-[16px] font-bold leading-snug after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-inner focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {card.title || 'Untitled'}
          </Link>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
            <span className="truncate">{card.clients?.name ?? 'No client'}</span>
            {priority && <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold text-foreground', priority.tone === 'red' ? 'bg-tint-red' : 'bg-tint-amber')}>{priority.label}</span>}
          </p>
        </div>
      </div>

      <div className="relative z-10"><EditorSelect item={card} team={team} viewer={viewer} /></div>

      <div className="flex items-center justify-between gap-4 md:contents">
        <p className={cn('text-[14px] font-semibold', due.late ? 'text-accent-red-deep' : card.due_date ? '' : 'text-muted-foreground')}><span className="font-normal text-muted-foreground md:hidden">Due </span>{due.words}</p>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold">{view.files}</p>
          {view.states.length > 0 && !view.linkOnly && (
            <span className="mt-1.5 flex flex-wrap gap-1" aria-hidden>
              {view.states.slice(0, 24).map((s, i) => <span key={i} className={cn('h-1.5 rounded-full', view.states.length > 8 ? 'w-2.5' : 'w-[22px]', STATE_BAR[s])} />)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 md:flex-col md:items-start">
        <span className={cn('rounded-full px-3 py-1.5 text-[13px] font-semibold', done ? 'bg-muted' : STATE_PILL[view.bucket])}>{view.next}</span>
        {(comments > 0 || said) && (
          <span className={cn('text-[13px]', said ? 'font-semibold' : 'text-muted-foreground')}>
            {said ? 'A comment for you' : `${comments} ${comments === 1 ? 'comment' : 'comments'}`}
          </span>
        )}
        {askAck && (
          <button type="button" disabled={busy} onClick={() => onAcknowledge(card)}
            className="relative z-10 min-h-11 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted md:min-h-9">I am on it</button>
        )}
      </div>

      <div className="absolute right-2 top-3 z-10 md:static">
        {(actions.length > 0 || mayHand || mayDone || mayArchive || mayDelete) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" disabled={busy} aria-label={`More for ${card.title || 'this job'}`}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {actions.map(a => <DropdownMenuItem key={`${a.kind}-${a.to}`} className="min-h-10" onClick={() => onAction(card, a)}>{a.label}</DropdownMenuItem>)}
              {mayHand && <DropdownMenuItem className="min-h-10" onClick={() => onHand(card)}><UserPlus className="h-4 w-4" aria-hidden /> Hand to…</DropdownMenuItem>}
              {actions.length > 0 && (mayDone || mayArchive || mayDelete) && <DropdownMenuSeparator />}
              {mayDone && (done
                ? <DropdownMenuItem className="min-h-10" onClick={() => onDone(card, false)}><Undo2 className="h-4 w-4" aria-hidden /> Not done, put it back</DropdownMenuItem>
                : <DropdownMenuItem className="min-h-10" onClick={() => onDone(card, true)}><CheckCircle2 className="h-4 w-4" aria-hidden /> Mark done</DropdownMenuItem>)}
              {mayArchive && <DropdownMenuItem className="min-h-10" onClick={() => onArchive(card)}><Archive className="h-4 w-4" aria-hidden /> Archive</DropdownMenuItem>}
              {mayDelete && <DropdownMenuItem className="min-h-10 text-accent-red-deep focus:text-accent-red-deep" onClick={() => onDelete(card)}><Trash2 className="h-4 w-4" aria-hidden /> Delete this job</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  )
})

export default function JobList({ cards, viewer, team, names, today, commentsOn, initialColumn, show, onClearShow, onAcknowledge, filters, narrowed, filterNote }: {
  cards: readonly BoardCardRow[]
  viewer: BoardViewer
  team: readonly SelectPerson[]
  names: ReadonlyMap<string, string>
  today: string
  /** how many comments this viewer can read on each job */
  commentsOn: ReadonlyMap<string, number>
  initialColumn?: BoardColumnKey | null
  show?: ShowFilter | null
  onClearShow?: () => void
  onAcknowledge: (card: BoardCardRow) => void
  /** client, person, files, version and priority: kept behind one button, since search answers most of it */
  filters?: React.ReactNode
  narrowed: boolean
  filterNote?: string | null
}) {
  const { busyId, act, dialogs } = useCardActs<BoardCardRow>(viewer)
  const [tab, setTab] = usePersistedChoice('editor-jobs.filter', JOB_FILTER_KEYS, 'all')
  useEffect(() => { if (initialColumn) setTab(filterOfColumn(initialColumn)) }, [initialColumn, setTab])
  const [query, setQuery] = useState('')
  const [moreFilters, setMoreFilters] = useState(false)
  const [handFor, setHandFor] = useState<BoardCardRow | null>(null)
  const [deleteFor, setDeleteFor] = useState<BoardCardRow | null>(null)

  // a job that did not change keeps its row object, so only the changed one is drawn again
  const kept = useRef(new WeakMap<BoardCardRow, JobRow<BoardCardRow>>())
  const rows = useMemo(() => applyShow(cards, show ?? null, { viewer, today })
    .map(card => {
      const had = kept.current.get(card)
      if (had) return had
      const row = { card, view: jobView(card as never) }
      kept.current.set(card, row)
      return row
    })
    .filter(r => jobMatches(query, r.card.title, r.card.clients?.name, r.card.owner_id ? names.get(r.card.owner_id) : 'nobody')),
  [cards, show, viewer, today, query, names])
  const counts = useMemo(() => jobCounts(rows), [rows])
  const shown = useMemo(() => sortJobs(tab === 'all' ? rows : rows.filter(r => r.view.bucket === tab)), [rows, tab])

  const markDone = useCallback((card: BoardCardRow, done: boolean) => {
    void fetch(`/api/production/items/${card.id}/done`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done }) })
      .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Could not do that'); toast.success(done ? 'Marked done. It leaves this list in a week and a half' : 'Back where it was') })
      .catch(e => toast.error(e instanceof Error ? e.message : 'Could not do that'))
  }, [])
  const archive = useCallback((card: BoardCardRow) => { void setArchived('card', card.id, true) }, [])
  const actRef = useRef(act); actRef.current = act
  const onAction = useCallback((card: BoardCardRow, a: CardAction) => actRef.current(card, a), [])
  const ackRef = useRef(onAcknowledge); ackRef.current = onAcknowledge
  const ack = useCallback((card: BoardCardRow) => ackRef.current(card), [])

  const label = JOB_FILTERS.find(f => f.key === tab)?.label ?? 'All'
  return (
    <div className="flex flex-col gap-4" data-job-list>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Which jobs" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:min-w-0 lg:flex-1 lg:flex-wrap lg:pb-0">
          {JOB_FILTERS.map(f => (
            <button key={f.key} type="button" aria-pressed={tab === f.key} onClick={() => setTab(f.key)}
              className={cn('inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold lg:min-h-10',
                tab === f.key ? 'border-foreground bg-foreground text-background' : 'border-border bg-surface hover:bg-muted')}>
              {f.label} <span className="tabular-nums opacity-60">{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <div className="flex shrink-0 gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-surface px-4 lg:w-60 lg:flex-none">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a job, client or editor" aria-label="Find a job, client or editor"
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground md:text-[14px]" />
          </label>
          {filters && (
            <button type="button" aria-expanded={moreFilters || narrowed} aria-label="More filters" title="More filters" onClick={() => setMoreFilters(v => !v)}
              className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border hover:bg-muted', moreFilters || narrowed ? 'bg-muted' : 'bg-surface')}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      {/* a choice still narrowing the list is never hidden */}
      {filters && (moreFilters || narrowed) && filters}
      {filterNote && !show && <p className="text-[13px] text-muted-foreground">{filterNote}</p>}
      {show && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          Showing <b className="text-foreground">{SHOW_LABELS[show]}</b>
          {onClearShow && <button type="button" onClick={onClearShow} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface px-3 font-semibold text-foreground hover:bg-muted"><X className="h-3.5 w-3.5" aria-hidden /> Show all</button>}
        </p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-card border border-border bg-card px-6 py-14 text-center">
          <p className="text-[16px] font-semibold">{query.trim() ? `No job matches “${query.trim()}”` : tab === 'all' ? 'No jobs here yet' : `Nothing under ${label}`}</p>
          {(tab !== 'all' || query.trim()) && (
            <button type="button" onClick={() => { setTab('all'); setQuery('') }} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-5 text-[14px] font-semibold hover:bg-muted">Show every job</button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-card border border-border bg-card">
          <div className={cn('hidden border-b border-border px-5 py-3 text-[13px] font-semibold text-muted-foreground', COLS)} aria-hidden>
            <span>Job</span><span>Editor</span><span>Due</span><span>Files</span><span>What is next</span><span />
          </div>
          <ul className="divide-y divide-border" aria-label={`${label} jobs`}>
            {shown.map(row => (
              <JobRowView key={row.card.id} row={row} viewer={viewer} team={team} today={today} comments={commentsOn.get(row.card.id) ?? 0}
                busy={busyId === row.card.id} onAction={onAction} onHand={setHandFor} onDone={markDone} onArchive={archive} onDelete={setDeleteFor} onAcknowledge={ack} />
            ))}
          </ul>
        </div>
      )}

      {dialogs}
      <HandToDialog card={handFor as BoardViewCard | null} viewer={viewer} viewerName={names.get(viewer.id) ?? null} onClose={() => setHandFor(null)} />
      <DeleteDialog card={deleteFor as BoardViewCard | null} onClose={() => setDeleteFor(null)} />
    </div>
  )
}
