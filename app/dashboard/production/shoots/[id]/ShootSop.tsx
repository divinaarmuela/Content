'use client'

import ShootFor from '../../ShootFor'
import ScriptsEditor from './ScriptsEditor'
import TickBox from '../../../ui/TickBox'

import { useState } from 'react'
import Link from 'next/link'
import { Check, ChevronRight, Circle, FileDown, Link as LinkIcon, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import CallTimePicker from '../../CallTimePicker'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { groupPeople, personWords } from '../../../../lib/people-groups-core'
import {
  BRIEF_ITEMS, FOOTAGE_ONLY_WORDS, STAGE_LABEL, STAGE_STRIP, ackState, briefChecklist, briefIsLate, maySkipBriefItem, skippedBriefKeys, briefItemFilled, briefItemSource,
  REVIEW_DEFAULT_QUALITY, maySkipPlanReview, clientPlanWords, clientShareReady, clockWords, goReady, isFootageOnly, nextStepWords, overrideWords, planReviewPassed, reviewWords, shootStage, stageHappened, stageIndex, stageMove,
  rowsFor, shootManagerChoices, stampLines, stampWords,
  type BriefItemKey, type MoveRole, type NameOf, type ShootStage, type SopShoot,
} from '../../../../lib/shoot-sop-core'
import { newLineId, planLines, plannedCount, shootCardId } from '../../../../lib/deliverable-group-core'
import type { ShotRow } from '../../../../lib/batch-brief-core'
import Chip from '../../../ui/Chip'
import LocationSearch from './LocationSearch'
import DrivePullBar from '../../../board/DrivePullBar'
import { copyText } from '../../../../lib/copy-text-client'
import { NotifyClientButton } from '../../../board/NotifyClientDialog'
import { LinksIn } from '../../../../components/LinkedText'
import { PlanPartThreads, usePickFromBox } from '../../../../components/PlanComments'

/**
 * THE SHOOT PAGE, AS THE SHOOT BRIEF SOP §3 READS (rebuilt 13 Sep 2026 —
 * the owner: "revamp this whole shoot page, make sure it's easy to use").
 *
 *   StageStrip    the six stages and ONE "Next: …" line
 *   PlanParts     THE SHOOT PLAN — the nine parts, each ticked as it is
 *                 filled, every field INSIDE its row (the deliverables, the
 *                 shot list, the date, call time and location included)
 *   WherePanel    WHERE IT IS — the stage, the late line, the two ticks, one
 *                 next button (greyed with its reason), "Share the plan with
 *                 the client", the footage folder, and every stamp with who
 *                 and when
 *   PeoplePanel   WHO IS ON THIS SHOOT — the editor, the crew, who has read
 *                 the plan (on their card or from their email)
 *   EditorCard    THE EDITOR'S CARD — one line and "Open on Editor"
 *   PortalPanel   CLIENT PORTAL — the switch, the PDF, the portal link
 *
 * Everyone who reaches this page may work it (the server refuses anyone
 * else), so nothing here is greyed by role — only by the SOP's rules, and
 * every greyed button says why in a line under it.
 */

export type ShootSopBatch = SopShoot & {
  title: string
  status?: string | null
  shot_list?: ShotRow[]
  scripts?: unknown
  planned_deliverables?: unknown[]
  location?: string | null
  deliver_only?: boolean | null
}
export type CrewRow = { id: string; name: string; role: string | null; acknowledged_at: string | null }
export type TeamRow = { id: string; name: string; role: string }

const H = 'font-mono text-[12px] uppercase tracking-widest text-muted-foreground'
const primaryBtn = 'h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90'
const outlineBtn = 'h-11 rounded-full px-4 text-[14px] font-semibold'

/* ── the flow, on the page ─────────────────────────────────────────────── */

export function StageStrip({ batch, today, role, itemCount, planReviewRequired = false }: {
  batch: SopShoot
  today: string
  role: MoveRole
  itemCount: number
  /** the quality gate applies — the strip shows the Quality review step */
  planReviewRequired?: boolean
}) {
  const planReview = { required: planReviewRequired }
  const stage = shootStage(batch, today, { planReview: planReviewRequired })
  // a plan the gate does not apply to never has the Quality review step
  const strip = planReviewRequired ? STAGE_STRIP : STAGE_STRIP.filter(s => s.key !== 'quality_review')
  const at = strip.findIndex(s => s.key === stage)
  const line = nextStepWords(batch, today, { itemCount, role, planReview })
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5" aria-label="Where this shoot is">
        {strip.map((s, i) => {
          const past = i < at
          const done = past && stageHappened(batch, s.key, today)
          const skipped = past && !done
          const now = i === at
          return (
            <li key={s.key} className="flex items-center gap-1">
              <span
                aria-current={now ? 'step' : undefined}
                className={
                  'inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold ' +
                  (now ? 'bg-foreground text-background' : done ? 'text-foreground' : 'text-muted-foreground')
                }
              >
                {done && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}
                {s.label}
                <span className="sr-only">{now ? ' — now' : done ? ' — done' : skipped ? ' — skipped' : ' — to come'}</span>
              </span>
              {i < strip.length - 1 && <span aria-hidden className="text-muted-foreground">›</span>}
            </li>
          )
        })}
      </ol>
      <p className="text-[14px]" role="status">{line}</p>
    </div>
  )
}

/* ── the nine parts, every field in its row ────────────────────────────── */

const Tick = ({ on }: { on: boolean }) => on
  ? <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-green text-ink" aria-hidden><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>
  : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground" aria-hidden><Circle className="h-3 w-3" /></span>

export function PlanParts({ batch, itemCount, booked, onPatch, onShots, team }: {
  batch: ShootSopBatch
  itemCount: number
  /** a booked date moves only through "Change date" with a reason */
  booked: boolean
  onPatch: (field: string, value: unknown) => Promise<boolean>
  /** the shot list saves through a coalescer — instant on screen, one request */
  onShots: (next: ShotRow[]) => void
  team?: readonly { id: string; name: string; role: string }[]
}) {
  const list = briefChecklist(batch, { itemCount })
  // COMMENTS ON THE PLAN'S WORDS (29 Oct 2026): select words in a box → comment on them (TeamPlanComments, on the page)
  const pick = usePickFromBox()
  const COMMENTABLE = ['objective', 'talent', 'props_wardrobe', 'editor_priorities', 'location']
  const [newLine, setNewLine] = useState('')
  const planned = planLines(batch.planned_deliverables)
  const shots = batch.shot_list ?? []
  const save = (field: keyof ShootSopBatch) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value.trim()
    if (v !== String(batch[field] ?? '').trim()) void onPatch(field, v || null)
  }
  // THE PARTS THIS SHOOT DOES NOT NEED (shoot-sop-core, 21 Sep 2026): a part marked
  // not needed leaves the plan and the count; what was typed in it is kept
  const skipped = skippedBriefKeys(batch)
  const setSkipped = (next: BriefItemKey[]) => void onPatch('brief_skipped', next)
  const row = (key: BriefItemKey, field: React.ReactNode) => {
    if (skipped.includes(key)) return null
    const item = BRIEF_ITEMS.find(i => i.key === key)!
    const on = briefItemFilled(batch, key, { itemCount })
    const fromCanvas = briefItemSource(batch, key, { itemCount }) === 'canvas'
    return (
      // EACH PART READS AS A HEADING OVER ITS BOX (the owner, 2 Nov 2026: "hard to read with all the text
      // looking the same"): a rule between parts, the name larger than what is typed, the hint on its own line
      <div key={key} className="flex gap-3 border-t border-border pt-4">
        <Tick on={on} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[17px] font-semibold leading-snug">{item.label}</span>
            {fromCanvas && <Chip tone="green" className="text-[12px]">from the canvas</Chip>}
            {maySkipBriefItem(key) && (
              <button type="button" onClick={() => setSkipped([...skipped, key])}
                className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`${item.label} is not needed for this shoot`}>
                <X className="h-3.5 w-3.5" aria-hidden /> Not needed
              </button>
            )}
            <span className="sr-only">{on ? (fromCanvas ? 'filled in, on the canvas' : 'filled in') : 'still to fill in'}</span>
            <span className="basis-full text-[13px] text-muted-foreground">{item.hint}</span>
          </div>
          {field}
        </div>
      </div>
    )
  }
  // A LINK TYPED IN A FIELD OPENS (29 Oct 2026: "when we input it in the shoots will it come out as hyperlink? like the
  // input fields") — a box being typed in cannot hold a pressable link, so each address in it is shown under it
  const area = (field: keyof ShootSopBatch, placeholder: string, rows = 2) => (
    <>
      <Textarea key={String(batch[field] ?? '')} defaultValue={String(batch[field] ?? '')} rows={rowsFor(String(batch[field] ?? ''), rows, 14, 55)}
        placeholder={placeholder} aria-label={placeholder} className="min-h-11 text-[15px]" onBlur={save(field)}
        onSelect={COMMENTABLE.includes(String(field)) ? pick(String(field)) : undefined} />
      <LinksIn text={String(batch[field] ?? '')} className="mt-1.5" />
      {COMMENTABLE.includes(String(field)) && <PlanPartThreads part={String(field)} />}
    </>
  )
  const line = (field: keyof ShootSopBatch, placeholder: string) => (
    <>
      <Input key={String(batch[field] ?? '')} defaultValue={String(batch[field] ?? '')}
        placeholder={placeholder} aria-label={placeholder} className="h-11 text-[15px]" onBlur={save(field)}
        onSelect={COMMENTABLE.includes(String(field)) ? pick(String(field)) : undefined} />
      <LinksIn text={String(batch[field] ?? '')} className="mt-1.5" />
      {COMMENTABLE.includes(String(field)) && <PlanPartThreads part={String(field)} />}
    </>
  )
  const addLine = async () => {
    const title = newLine.trim()
    if (!title) return
    setNewLine('')
    await onPatch('planned_deliverables', [...planned, { id: newLineId(), title }])
  }
  const finals = plannedCount(batch.planned_deliverables)

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className={H}>The shoot plan</p>
          <Chip tone={list.complete ? 'green' : 'amber'} className="ml-auto"><span role="status">{list.words}</span></Chip>
        </div>
        <p className="-mt-2 text-[13px] text-muted-foreground">
          {list.total} {list.total === 1 ? 'part' : 'parts'}{skipped.length > 0 ? `, ${skipped.length} marked not needed` : ''}. Once every part is filled in and the editor or crew are named{batch.plan_review_skipped === true ? '' : ' (and quality has passed it, where it needs a check)'}, it goes to the team by itself — unless “The client approves this plan first” is ticked, then it goes when they approve. A part this shoot does not need can be taken off with “Not needed”.
        </p>

        {row('objective', area('objective', 'What this shoot is meant to achieve, and which pillar or campaign it serves'))}

        {row('deliverables', (
          <div className="flex flex-col gap-1.5">
            {planned.length === 0 && itemCount === 0 && (
              <p className="text-[13px] text-muted-foreground">Nothing listed yet. One line for each thing coming out — 5 reels, 1 long-form, 1 photo set. The editor gets one card for the whole shoot.</p>
            )}
            {planned.map((l, i) => (
              <div key={l.id} className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5">
                <span className="w-5 shrink-0 text-right font-mono text-[12px] text-muted-foreground">{i + 1}</span>
                <Input key={`${l.id}:${l.title}`} defaultValue={l.title} aria-label={`Line ${i + 1} of what is coming out`}
                  onSelect={pick(`deliverable:${l.id}`)}
                  className="h-11 min-w-0 flex-1 text-[15px]"
                  onBlur={e => {
                    const title = e.target.value.trim()
                    if (title && title !== l.title) void onPatch('planned_deliverables', planned.map((x, j) => j === i ? { ...x, title } : x))
                  }} />
                <button type="button" aria-label={`Remove line ${i + 1}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-accent-red-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue"
                  onClick={() => void onPatch('planned_deliverables', planned.filter((_, j) => j !== i))}>
                  <X className="h-4 w-4" />
                </button>
              </div>
              <LinksIn text={l.title} className="pl-7" />
              <div className="pl-7"><PlanPartThreads part={`deliverable:${l.id}`} /></div>
              </div>
            ))}
            <div className="flex items-center gap-1.5">
              <span className="w-5 shrink-0 text-right font-mono text-[12px] text-muted-foreground">{planned.length + 1}</span>
              <Input value={newLine} placeholder="Add a line — e.g. 5 reels" aria-label="Add a line of what is coming out"
                className="h-11 min-w-0 flex-1 text-[15px]"
                onChange={e => setNewLine(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addLine() } }} />
              <Button variant="outline" className={outlineBtn} disabled={!newLine.trim()} onClick={() => void addLine()}>
                <Plus className="h-4 w-4" aria-hidden /> Add
              </Button>
            </div>
            {(finals > 0 || itemCount > 0) && (
              <p className="text-[12px] text-muted-foreground">
                {finals > 0 ? `${finals} final${finals === 1 ? '' : 's'} expected` : ''}{finals > 0 && itemCount > 0 ? ' · ' : ''}{itemCount > 0 ? `${itemCount} card${itemCount === 1 ? '' : 's'} on Editor` : ''}
              </p>
            )}
          </div>
        ))}

        {row('shot_list', (
          <div className="flex flex-col gap-1.5">
            {shots.length === 0 && <p className="text-[13px] text-muted-foreground">No shots yet. Scene by scene, what needs to be captured on the day.</p>}
            {shots.map((shot, i) => (
              <div key={shot.id} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <TickBox checked={shot.done} label={`Shot ${i + 1} captured`}
                  onChange={on => onShots(shots.map((s, j) => j === i ? { ...s, done: on } : s))} />
                {/* keyed by the shot's id ONLY — keying on the text remounted
                    the field on every echo and dropped focus mid-word */}
                <Input key={shot.id} defaultValue={shot.text} aria-label={`Shot ${i + 1}`}
                  onSelect={pick(`shot:${shot.id}`)}
                  className="h-11 min-w-0 flex-1 text-[15px]"
                  onBlur={e => {
                    const v = e.target.value.trim()
                    if (v !== shot.text) onShots(v === '' ? shots.filter((_, j) => j !== i) : shots.map((s, j) => j === i ? { ...s, text: v } : s))
                  }} />
                <button type="button" aria-label={`Remove shot ${i + 1}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-accent-red-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue"
                  onClick={() => onShots(shots.filter((_, j) => j !== i))}>
                  <X className="h-4 w-4" />
                </button>
              </div>
              <LinksIn text={shot.text} className="pl-9" />
              <div className="pl-9"><PlanPartThreads part={`shot:${shot.id}`} /></div>
              </div>
            ))}
            <Button variant="outline" className={`${outlineBtn} w-fit`}
              onClick={() => onShots([...shots, { id: Math.random().toString(36).slice(2, 10), text: 'New shot', done: false }])}>
              <Plus className="h-4 w-4" aria-hidden /> Add shot
            </Button>
          </div>
        ))}

        {row('script', (
          <div className="flex flex-col gap-3">
            {/* THE SCRIPTS, ONE PER VIDEO (the owner, 15 Sep 2026: "there will be
                multiple scripts per brief — a script name, the body, then add
                another"; later that day: "remove the script and talking points"
                box): each prints as its own section on the PDF and on the
                editor's card. A plan's older one-box script still prints. */}
            <ScriptsEditor scripts={batch.scripts} onSave={v => void onPatch('scripts', v)} />
          </div>
        ))}

        {row('when_where', (
          <div className="grid gap-2 sm:grid-cols-[180px_250px_minmax(0,1fr)]">
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              Shoot date
              <Input type="date" key={batch.shoot_date ?? ''} defaultValue={batch.shoot_date ?? ''} disabled={booked}
                className="h-11 font-mono text-[14px] font-normal"
                onBlur={e => { if ((e.target.value || null) !== (batch.shoot_date ?? null)) void onPatch('shoot_date', e.target.value || null) }} />
              <span className="text-[12px] font-normal text-muted-foreground">{batch.shoot_date ? stampWords(batch.shoot_date) : 'Read back in words once set'}{booked ? ' · booked — use Change date' : ''}</span>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              Call time
              <CallTimePicker value={batch.call_time} onSave={v => { if (v !== (batch.call_time ?? '')) void onPatch('call_time', v) }} />
              <span className="text-[12px] font-normal text-muted-foreground">{String(batch.call_time ?? '').trim() ? `Everyone on set by ${String(batch.call_time).trim()}` : 'When everyone has to be on set, ready'}</span>
            </label>
            <div className="flex flex-col gap-1 text-[12px] font-semibold">
              Location
              <LocationSearch value={batch.location ?? ''} onSave={v => void onPatch('location', v)} />
            </div>
          </div>
        ))}

        {row('talent', line('talent', 'Who is on camera, confirmed and briefed'))}
        {row('props', area('props_wardrobe', 'What is needed and who is bringing it'))}
        {row('editor', (
          <div className="flex flex-col gap-1.5">
            {area('editor_priorities', 'What to cut first, and what the video is meant to achieve')}
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              Editor deadline
              <Input type="date" key={batch.edit_deadline ?? ''} defaultValue={batch.edit_deadline ?? ''}
                className="h-11 max-w-[200px] font-mono text-[14px] font-normal" onBlur={save('edit_deadline')} />
            </label>
          </div>
        ))}
        {skipped.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-inner border border-dashed border-border p-3 text-[13px]" data-brief-skipped>
            <span className="font-semibold">Not needed for this shoot:</span>
            {skipped.map(k => (
              <button key={k} type="button" onClick={() => setSkipped(skipped.filter(x => x !== k))}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[12px] font-semibold hover:bg-muted"
                aria-label={`Bring back ${BRIEF_ITEMS.find(i => i.key === k)?.label ?? k}`}>
                {BRIEF_ITEMS.find(i => i.key === k)?.label ?? k} <span className="text-muted-foreground">· bring back</span>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/* ── where it is, and the one next move ────────────────────────────────── */

export type WherePart = 'all' | 'step' | 'client' | 'more' | 'history'

export function WherePanel({ batch, role, viewerId, today, itemCount, busy, nameOf, clientEmail, onPatch, onMove, onDecide, onShareClient, onAskReview, team, planReviewRequired, viewerIsReviewer, onPlanReview, portalToken = null, part = 'all' }: {
  /** ONE PART OF THE PANEL, WITHOUT ITS CARD (19 Nov 2026, ShootNow.tsx): the same rows and buttons, drawn inside a
   *  popup that holds only what was asked for. 'all' is the whole panel, as it always was. */
  part?: WherePart
  batch: ShootSopBatch
  /** the client's portal token — the links to copy once the plan is on it */
  portalToken?: string | null
  role: MoveRole
  viewerId: string
  today: string
  itemCount: number
  busy: boolean
  nameOf: NameOf
  /** the client's email on file — null means the share cannot email anyone */
  clientEmail: string | null
  onPatch: (field: string, value: unknown) => Promise<boolean>
  onMove: (to: ShootStage, opts?: { reason?: string; force?: boolean }) => Promise<void>
  onDecide?: (action: 'client_approved' | 'done' | 'reopen') => Promise<void>
  onShareClient: () => Promise<void>
  /** "Ask for a review": the ids to ask, or [] for the account managers on the client */
  onAskReview?: (to: string[]) => Promise<void>
  team?: readonly { id: string; name: string; role: string }[]
  /** THE QUALITY GATE (13 Sep 2026): this plan needs the quality checker's
   *  pass before Go — worked out by the route from who wrote and holds it */
  planReviewRequired?: boolean
  /** the viewer answers the gate: a quality checker, or a super admin */
  viewerIsReviewer?: boolean
  onPlanReview?: (pass: boolean, note?: string) => Promise<void>
}) {
  const gate = planReviewRequired === true
  const stage = shootStage(batch, today, { planReview: gate })
  const [reviewer, setReviewer] = useState('')
  const [pickOpen, setPickOpen] = useState(false)
  const [sendBack, setSendBack] = useState(false)
  const [sendBackNote, setSendBackNote] = useState('')
  const late = briefIsLate(batch, today)
  const clock = clockWords(batch, today)
  const [reason, setReason] = useState('')
  const [sureDone, setSureDone] = useState(false)
  const planReview = { required: gate }
  const go = goReady(batch, { itemCount, role, overrideReason: reason, planReview })
  const can = (to: ShootStage) => stageMove(batch, to, { role, today, checklist: { itemCount }, overrideReason: reason, planReview, reviewer: viewerIsReviewer === true }, 'now', viewerId)
  const askOverride = stage === 'shared' && role === 'super_admin' && goReady(batch, { itemCount, planReview }).needsOverride
  // every reason Go is held back, drawn as one list (a late plan's own line is asked about under it, not listed)
  const whatsLeft = stage === 'shared' && !batch.go_at && !go.ok && !askOverride && batch.status !== 'wrapped'
  const [folder, setFolder] = useState(batch.footage_url ?? '')
  // THE LINK IS CONFIRMED BEFORE IT IS USED (the owner, 16 Sep 2026: "I
  // submitted the wrong footage — confirm with the user, let me resubmit a
  // link"): typing changes nothing; a press shows the link back with what
  // will happen, and a second press does it. A saved link can be replaced
  // the same way, and the old link's copy in progress stops.
  const [confirmFolder, setConfirmFolder] = useState(false)
  const [savingFolder, setSavingFolder] = useState(false)
  const folderChanged = folder.trim() !== (batch.footage_url ?? '')
  const editorName = nameOf(batch.editor_id)
  // ONE next button: the stage's own move
  const next: { to: ShootStage; label: string } | null =
    // a gated plan's one action while drafting is the review row (Ask for a
    // review); Share appears once the quality checker passed it
    stage === 'drafting' && gate && !planReviewPassed(batch) ? null
    : stage === 'drafting' || (stage === 'quality_review' && planReviewPassed(batch)) ? { to: 'shared', label: 'Share the plan with the team' }
    // the calendar carried it on before it was shared (14 Sep 2026): the
    // review row is the action while the gate is open, then Share, then Footage
    : (stage === 'reminder_sent' || stage === 'shoot_day') && !batch.brief_shared_at && gate && !planReviewPassed(batch) ? null
    : (stage === 'reminder_sent' || stage === 'shoot_day') && !batch.brief_shared_at ? { to: 'shared', label: 'Share the plan with the team' }
    : stage === 'shared' ? { to: 'confirmed', label: askOverride ? 'Go anyway (super admin)' : 'Confirm — it is go' }
    : stage === 'confirmed' ? { to: 'reminder_sent', label: 'Reminder sent to everyone' }
    : stage === 'reminder_sent' || stage === 'shoot_day' ? { to: 'footage_handed', label: 'Footage is in' }
    : null
  const check = next ? can(next.to) : null
  // THE FOLDER BOX FOLLOWS THE BUTTON (the owner, 14 Sep 2026: "why is the
  // bar here when the Footage is in button is not there?"): it appears only
  // when "Footage is in" is the step in front of you, or once it is in
  const folderShown = next?.to === 'footage_handed' || stage === 'footage_handed'
  const shareReady = clientShareReady(batch, { itemCount }, role)
  const clientLine = clientPlanWords(batch)
  const lines = stampLines(batch, nameOf, { planReview: gate })
  // a shoot typed by name on the Editor page: already shot, no plan — no
  // ticks, no Go, no share; the footage folder and the log still apply
  const footageOnly = isFootageOnly(batch)
  const show = (x: WherePart) => part === 'all' || part === x

  return (
    <Card className={part !== 'all' ? 'border-0 bg-transparent shadow-none' : late ? 'border-accent-red/40 bg-tint-red' : undefined}>
      <CardContent className={part !== 'all' ? 'flex flex-col gap-3 p-0' : 'flex flex-col gap-3 p-4'}>
        {part === 'all' && (<>
        <div className="flex flex-wrap items-center gap-2">
          <p className={H}>Where it is</p>
          <Chip tone={stage === 'footage_handed' ? 'green' : stage === 'shoot_day' ? 'amber' : 'ink'} className="ml-auto">{STAGE_LABEL[stage]}</Chip>
        </div>
        {clock && (
          <p className={`text-[15px] font-semibold ${late ? 'text-accent-red-deep' : ''}`} role={late ? 'alert' : undefined}>{clock}</p>
        )}
        {overrideWords(batch) && <Chip tone="amber" className="w-fit">{overrideWords(batch)}</Chip>}
        {footageOnly && <Chip tone="surface" className="w-fit">{FOOTAGE_ONLY_WORDS}</Chip>}

        </>)}
        {show('step') && (<>
        {stage !== 'footage_handed' && (
          <div className="flex flex-col gap-1">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px]">
              <TickBox checked={!!batch.aligned_at} disabled={busy} onChange={on => void onPatch('aligned', on)} />
              <span>Aligned with the strategist or creative director{batch.aligned_at && <span className="text-[12px] text-muted-foreground"> · {nameOf(batch.aligned_by) ?? 'the team'}, {stampWords(batch.aligned_at)}</span>}</span>
            </label>
            {/* ASK FOR A REVIEW (13 Sep 2026): whoever wrote the plan asks
                the account managers, or one person, to look at it; the
                tick above is their sign-off. THE QUALITY GATE: a plan written
                or held by anyone but a super admin goes to the quality
                checker, who passes it or sends it back — Go waits on that. */}
            {/* THE QUALITY REVIEW, ONE STATE AT A TIME (the owner, 13 Sep 2026:
                "again, you are making this super confusing"). Not sent ·
                with the checker · passed. Only a plan the gate applies to
                draws any of it. */}
            {/* …and only until Go: a confirmed shoot's plan is past its review
                (the owner, 14 Sep 2026: "make sure no quality review popover
                is shown there") */}
            {gate && !batch.go_at && (() => {
              const passed = planReviewPassed(batch)
              const asked = !passed && !!batch.review_asked_at
              const askedTo = (Array.isArray(batch.review_asked_to) ? batch.review_asked_to : []).map(id => nameOf(String(id)) ?? 'the quality checker')
              const withWho = askedTo.length > 0 ? askedTo.join(', ') : 'the quality checker'
              const sentBack = !asked && !passed && batch.plan_sent_back_note
                ? `Sent back by ${nameOf(batch.plan_sent_back_by) ?? 'the quality checker'}: ${batch.plan_sent_back_note}` : null
              return (
                <div className="flex flex-col gap-1.5" data-plan-review>
                  <p className="flex min-h-11 items-center gap-3 text-[14px]">
                    <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${passed ? 'border-accent-green bg-accent-green text-ink' : 'border-border'}`}>{passed ? '✓' : ''}</span>
                    <span>
                      {passed
                        ? <>Quality review passed by {nameOf(batch.plan_reviewed_by) ?? 'the team'}, {stampWords(batch.plan_reviewed_at)}</>
                        : asked
                          ? <>With {withWho} for quality review since {stampWords(batch.review_asked_at)}</>
                          : 'Quality review — not sent yet'}
                    </span>
                  </p>
                  {/* NOT SENT YET: one button; a small link opens the picker */}
                  {!asked && !passed && onAskReview && (
                    <div className="flex flex-col gap-2 pl-8" data-review-state="not-sent">
                      {sentBack && <p className="rounded-inner border border-border bg-tint-amber p-2.5 text-[13px]" role="status">{sentBack}</p>}
                      {pickOpen && (
                        <select value={reviewer} onChange={e => setReviewer(e.target.value)} aria-label="Who should review the plan"
                          className="h-11 min-w-0 rounded-inner border border-border bg-surface px-2 text-[13px]">
                          <option value="">{REVIEW_DEFAULT_QUALITY}</option>
                          {(team ?? []).filter(t => t.id !== viewerId && t.role !== 'client').map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        <Button className={primaryBtn} disabled={busy} onClick={() => void onAskReview(reviewer ? [reviewer] : [])}>
                          Send the plan for quality review
                        </Button>
                        {!pickOpen && (
                          <button type="button" onClick={() => setPickOpen(true)} className="min-h-11 text-[13px] underline underline-offset-4">or pick a person</button>
                        )}
                      </div>
                    </div>
                  )}
                  {/* WITH THE CHECKER: the reviewer's two answers; a "Send again" link for the asker */}
                  {asked && (
                    <div className="flex flex-col gap-2 pl-8" data-review-state="asked">
                      {viewerIsReviewer && onPlanReview && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button className={primaryBtn} disabled={busy} onClick={() => void onPlanReview(true)}>Pass the plan</Button>
                          {!sendBack && (
                            <Button variant="outline" className={outlineBtn} disabled={busy} onClick={() => setSendBack(true)}>Send back with a note</Button>
                          )}
                        </div>
                      )}
                      {viewerIsReviewer && onPlanReview && sendBack && (
                        <div className="flex flex-col gap-2 rounded-inner border border-border p-3">
                          <label htmlFor="plan-send-back" className="text-[13px] font-semibold">What should change? One line.</label>
                          <Input id="plan-send-back" value={sendBackNote} onChange={e => setSendBackNote(e.target.value)} maxLength={2000}
                            placeholder="The objective does not say which pillar this serves" className="h-11 text-[15px] font-normal" />
                          <div className="flex items-center gap-2">
                            <Button className={primaryBtn} disabled={busy || !sendBackNote.trim()}
                              onClick={async () => { await onPlanReview(false, sendBackNote.trim()); setSendBack(false); setSendBackNote('') }}>Send back</Button>
                            <Button variant="ghost" className={outlineBtn} onClick={() => { setSendBack(false); setSendBackNote('') }}>Cancel</Button>
                          </div>
                        </div>
                      )}
                      {onAskReview && batch.review_asked_by === viewerId && (
                        <button type="button" disabled={busy} onClick={() => void onAskReview([])} className="min-h-11 w-fit text-[13px] underline underline-offset-4">Send again</button>
                      )}
                    </div>
                  )}
                  {/* PASSED: nothing to press; a super admin can take it back */}
                  {passed && onPlanReview && role === 'super_admin' && (
                    <div className="pl-8" data-review-state="passed">
                      <button type="button" disabled={busy} onClick={() => void onPlanReview(false, 'Pass taken back')} className="min-h-11 text-[13px] underline underline-offset-4">Take the pass back</button>
                    </div>
                  )}
                </div>
              )
            })()}
            {/* NO QUALITY CHECK NEEDED (29 Oct 2026, Manal for StretchWorks: "I send to the client I don't send to anyone
                else to approve"; the owner: "allow shoot briefs to skip quality check"). Offered where the gate applies,
                to a manager, until Go; once said, who said it stays on the list */}
            {(gate || batch.plan_review_skipped === true) && !batch.go_at && !planReviewPassed(batch) && (
              maySkipPlanReview(role)
                ? (
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[14px]" data-skip-review>
                    <TickBox className="mt-0.5" checked={batch.plan_review_skipped === true} disabled={busy} onChange={on => void onPatch('plan_review_skipped', on)} />
                    <span>
                      <span className="font-semibold">No quality check needed</span> — this plan goes to the client without a quality review
                      {batch.plan_review_skipped === true && batch.plan_review_skipped_at && (
                        <span className="text-[12px] text-muted-foreground"> · {nameOf(batch.plan_review_skipped_by) ?? 'the team'}, {stampWords(batch.plan_review_skipped_at)}</span>
                      )}
                    </span>
                  </label>
                )
                : batch.plan_review_skipped === true
                  ? <p className="flex min-h-11 items-center gap-3 text-[14px]" data-skip-review>No quality check needed{batch.plan_review_skipped_at && <span className="text-[12px] text-muted-foreground"> · {nameOf(batch.plan_review_skipped_by) ?? 'the team'}, {stampWords(batch.plan_review_skipped_at)}</span>}</p>
                  : null
            )}
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px]">
              <TickBox checked={!!batch.client_confirmed_at} disabled={busy} onChange={on => void onPatch('client_confirmed', on)} />
              <span>Location confirmed{batch.client_confirmed_at && <span className="text-[12px] text-muted-foreground"> · {nameOf(batch.client_confirmed_by) ?? 'the team'}, {stampWords(batch.client_confirmed_at)}</span>}</span>
            </label>
          </div>
        )}

        {askOverride && (
          <label className="flex flex-col gap-1 text-[12px] font-semibold">
            Why is it going ahead late? Ops is told, with your reason.
            <Input value={reason} onChange={e => setReason(e.target.value)} maxLength={300}
              placeholder="One line — the client moved the date, the crew is already booked…"
              className="h-11 text-[15px] font-normal" aria-label="Reason for going ahead late" />
          </label>
        )}

        {/* EVERYTHING STILL TO DO, IN ONE LIST (the owner, 19 Nov 2026: "the ui and ux is bad for this"): the strip said
            "add the editor and the crew" while the button said "Tick Location confirmed" — both true, and nowhere said
            together. Go's own reasons, all of them, right above the button they hold back. */}
        {whatsLeft && (
          <div className="flex flex-col gap-1 rounded-inner border border-accent-amber/40 bg-tint-amber p-3" role="status" data-whats-left>
            <p className="text-[13px] font-semibold">Still to do before it can be confirmed</p>
            <ul className="flex list-disc flex-col gap-0.5 pl-5 text-[13px]">
              {go.reasons.map(r => <li key={r}>{r}</li>)}
            </ul>
          </div>
        )}
        {next && check && (
          <div className="flex flex-col gap-1">
            <Button className={primaryBtn} disabled={busy || !check.ok}
              onClick={() => void onMove(next.to, askOverride ? { reason: reason.trim() } : undefined)}>
              {next.label}
            </Button>
            {/* the one reason, where the list above is not drawn */}
            {!whatsLeft && (
              <>
                {!check.ok && <p className="text-[12px] text-muted-foreground" role="status">{check.reason}</p>}
                {check.ok && stage === 'shared' && !go.ok && <p className="text-[12px] text-muted-foreground">{go.reasons[0]}</p>}
              </>
            )}
          </div>
        )}
        {stage === 'footage_handed' && !footageOnly && (
          <p className="text-[13px]">Footage should be in — the editor has been told. The work is on the Editor page{batch.edit_deadline ? `, due ${stampWords(batch.edit_deadline)}` : ''}.</p>
        )}
        {footageOnly && (
          <p className="text-[13px] text-muted-foreground">This shoot was typed in from the Editor page — it was never planned here, so there is nothing to confirm. Its cards are on the Editor page.</p>
        )}
        {/* THE FOLDER BOX SITS UNDER THE BUTTON THAT NEEDS IT (the owner, 14 Sep
            2026: "footage link, why is it under there?") */}
        {folderShown && (
          <div className="flex flex-col gap-2" data-footage-folder>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              Footage folder
              <Input
                value={folder}
                onChange={e => { setFolder(e.target.value); setConfirmFolder(false) }}
                onKeyDown={e => { if (e.key === 'Enter' && folderChanged) { e.preventDefault(); setConfirmFolder(true) } }}
                placeholder="https://drive.google.com/… or https://www.dropbox.com/…"
                className="h-11 text-[15px] font-normal"
                aria-label="Footage folder link"
                inputMode="url"
              />
            </label>
            {/* SHARED WITH ANYONE WHO HAS THE LINK (the owner, 16 Sep 2026: "let the
                user know to upload the Drive link as anyone with the link, so it's
                easier") */}
            <p className="text-[12px] text-muted-foreground">
              In Drive, set the folder to <span className="font-semibold text-foreground">Anyone with the link</span> before pasting it — then the files copy in straight away, with nothing to share first.
            </p>
            {folderChanged && !confirmFolder && (
              <div className="flex flex-wrap items-center gap-2">
                <Button className="h-11 rounded-full px-4 text-[13px] font-semibold" onClick={() => setConfirmFolder(true)}>
                  {!folder.trim() ? 'Take the folder off' : batch.footage_url ? 'Replace the footage folder' : 'Use this footage folder'}
                </Button>
                <Button variant="outline" className="h-11 rounded-full px-4 text-[13px] font-semibold" onClick={() => { setFolder(batch.footage_url ?? ''); setConfirmFolder(false) }}>
                  Cancel
                </Button>
              </div>
            )}
            {folderChanged && confirmFolder && (
              <div className="flex flex-col gap-2 rounded-inner border border-border bg-surface p-3" role="group" aria-label="Confirm the footage folder">
                <p className="text-[13px] font-semibold">
                  {!folder.trim()
                    ? 'Take the footage folder off this shoot?'
                    : batch.footage_url
                      ? 'Replace the footage folder with this link?'
                      : 'Use this link as the footage folder?'}
                </p>
                {folder.trim() && <p className="break-all font-mono text-[12px] text-muted-foreground">{folder.trim()}</p>}
                <p className="text-[13px] text-muted-foreground">
                  {!folder.trim()
                    ? 'It comes off the editor’s card too.'
                    : batch.footage_url
                      ? `The old link’s copy stops if it is still running, this one is copied in, and it is swapped onto the editor’s card${editorName ? ` — ${editorName} is told` : ''}.`
                      : batch.footage_handed_at
                        ? `The files are copied in and put on the editor’s card${editorName ? ` — ${editorName} is told` : ''}.`
                        : `The files are copied in${editorName ? `, and ${editorName} is handed the footage and told` : ' and the footage is handed to the editor once one is named'}.`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button className="h-11 rounded-full px-4 text-[13px] font-semibold" disabled={savingFolder}
                    onClick={async () => {
                      setSavingFolder(true)
                      try {
                        const ok = await onPatch('footage_url', folder.trim() || null)
                        if (ok) setConfirmFolder(false)
                      } finally { setSavingFolder(false) }
                    }}>
                    {savingFolder ? 'Saving…' : !folder.trim() ? 'Yes, take it off' : 'Yes, use this link'}
                  </Button>
                  <Button variant="outline" className="h-11 rounded-full px-4 text-[13px] font-semibold" disabled={savingFolder} onClick={() => setConfirmFolder(false)}>
                    Not this one
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {/* THE PULL (16 Sep 2026): the footage copied into our storage, with the
            bar and the time left while it lands, then every file with a Download */}
        {folderShown && batch.footage_url && <DrivePullBar kind="batch" scopeId={batch.id} folderUrl={batch.footage_url} mayStart />}

        </>)}
        {/* THE CLIENT, IN ONE PLACE (the owner, 13 Sep 2026: "share button to
            client should be named differently, and there's another Client
            portal card at the bottom — confusing"). Not on the portal: one
            button puts it there. On the portal: the links to send and the
            way to take it off. No email is ever sent to a client. */}
        {show('client') && batch.status !== 'wrapped' && !footageOnly && (
          <ClientBlock batch={batch} portalToken={portalToken} busy={busy} shareReady={shareReady} clientLine={clientLine}
            onShareClient={onShareClient} onPatch={onPatch} />
        )}

        {/* MORE OPTIONS, CLOSED UNTIL WANTED (the owner, 19 Nov 2026: "there is so many buttons on the right"). What is
            pressed on most shoots stays in view: the one next button and the client's. What is pressed on a few —
            the plan's PDF, Delivery only, and the manager's ways past the checks — waits here, one press away. */}
        {show('more') && (
        <details className={part === 'more' ? 'group' : 'group border-t border-border pt-1'} open={part === 'more' ? true : undefined} data-more-options>
          <summary className={part === 'more' ? 'hidden' : 'flex min-h-11 cursor-pointer list-none items-center gap-2 text-[14px] font-semibold [&::-webkit-details-marker]:hidden'}>
            <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
            More options
            {batch.deliver_only === true && <span className="text-[12px] font-normal text-muted-foreground">· Delivery only is on</span>}
          </summary>
          <div className="flex flex-col gap-3 pb-2 pt-1">
            <Button variant="outline" className={`${outlineBtn} w-fit`} asChild>
              <a href={`/api/production/batches/${batch.id}/pdf`} download>
                <FileDown className="h-4 w-4" aria-hidden /> Download the plan PDF
              </a>
            </Button>
        {/* DELIVERY ONLY (the owner, 14 Sep 2026: "when we finish a shoot, how
            can we set it up for only delivery — we won't be sending to a
            scheduler"): one switch; every card on the shoot takes the word,
            and the cards the plan makes are born with it */}
        {(role === 'account_manager' || role === 'super_admin' || role === 'general') && (
          <label className="flex min-h-11 w-fit cursor-pointer items-start gap-2 text-[13px]" data-deliver-only>
            <TickBox className="mt-0.5" checked={batch.deliver_only === true} disabled={busy} onChange={on => void onPatch('deliver_only', on)} />
            <span>
              <span className="font-semibold">Delivery only</span> — the client posts these themselves. Every card on this shoot ends at approval; nothing goes to a scheduler.
            </span>
          </label>
        )}
        {/* WE DECIDE (Manal, 4 Nov 2026: "some clients approve but don't tick it off", "some clients want us to
            decide", "press done and it disappears as completed"). The checks above stay for everyone else; an
            account manager or super admin can send it off by hand. Every press is stamped with who and when. */}
        {onDecide && (role === 'account_manager' || role === 'super_admin') && !footageOnly && (
          <div className="flex flex-col gap-2 rounded-inner border border-border bg-surface p-3" data-we-decide>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">We decide</p>
            {batch.status === 'wrapped' ? (
              <Button variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => void onDecide('reopen')}>
                Open this shoot again
              </Button>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(batch.client_approval_needed === true || batch.shared_with_client === true) && batch.client_decision !== 'approved' && (
                  <Button variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => void onDecide('client_approved')}>
                    Client approved — mark it ourselves
                  </Button>
                )}
                {!batch.brief_shared_at && (
                  <Button variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => void onMove('shared', { force: true })}>
                    Share with the team now
                  </Button>
                )}
                {!batch.go_at && (
                  <Button variant="outline" className="h-11 rounded-full" disabled={busy} onClick={() => void onMove('confirmed', { force: true })}>
                    Confirm now — we decided
                  </Button>
                )}
                <Button variant="outline" className="h-11 rounded-full" disabled={busy}
                  onClick={() => { if (sureDone) { setSureDone(false); void onDecide('done') } else setSureDone(true) }}>
                  {sureDone ? 'Press again to close and archive' : 'Done — close and archive'}
                </Button>
              </div>
            )}
            <p className="text-[12px] text-muted-foreground">
              {batch.status === 'wrapped'
                ? 'This shoot is done and archived. Opening it again puts it back on the Shoots page.'
                : 'Skips the checks. Done takes it off the Shoots page into Archive and stops every reminder.'}
            </p>
          </div>
        )}
          </div>
        </details>
        )}

        {/* who did what, and when — closed until wanted; the latest thing that happened is said on the row */}
        {show('history') && (
        <details className={part === 'history' ? 'group' : 'group border-t border-border pt-1'} open={part === 'history' ? true : undefined} data-what-happened>
          <summary className={part === 'history' ? 'hidden' : 'flex min-h-11 cursor-pointer list-none items-center gap-2 text-[14px] font-semibold [&::-webkit-details-marker]:hidden'}>
            <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
            What happened
            <span className="min-w-0 truncate text-[12px] font-normal text-muted-foreground">· {lines.filter(l => l.done).length} of {lines.length} steps done</span>
          </summary>
          <ul className="flex flex-col gap-1 pb-2" aria-label="Who did what, and when">
            {lines.map(l => (
              <li key={l.key} className={`flex gap-2 text-[13px] ${l.done ? '' : 'text-muted-foreground'}`}>
                {/* a tick for what happened; nothing for what has not — the dots read
                    as strays (the owner, 14 Sep 2026) */}
                <span aria-hidden className="w-4 shrink-0 text-center">{l.done ? '✓' : ''}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        </details>
        )}
      </CardContent>
    </Card>
  )
}

/* ── who is on the shoot ───────────────────────────────────────────────── */

export function PeoplePanel({ batch, crew, team, busy, onPatch, onUnack, viewerId, onAck, onResend, bare = false }: {
  /** inside a popup: the same pickers, no card around them and no heading of their own */
  bare?: boolean
  batch: ShootSopBatch
  crew: CrewRow[]
  team: TeamRow[]
  busy: boolean
  onPatch: (field: string, value: unknown) => Promise<boolean>
  onUnack: (userId: string) => Promise<void>
  /** the viewer, so their own row carries "I've read the plan" (14 Sep 2026:
   *  a super admin or AM on set acknowledges here, like everyone else) */
  viewerId?: string
  onAck?: () => Promise<void>
  /** "Send the plan again" to whoever has not read it (14 Sep 2026) */
  onResend?: () => Promise<void>
}) {
  const ack = ackState(batch)
  // the editor picker: editors first, then the managers who also cut
  // (the owner, 13 Sep 2026: "can an account manager / super admin get the
  // editing feature?" — yes), each under their own header
  const editorGroups = groupPeople(team.filter(t => ['editor', 'account_manager', 'super_admin'].includes(t.role)), 'editor')
  const crewIds = Array.isArray(batch.crew_ids) ? batch.crew_ids.map(String) : []
  const addable = team.filter(t => !crewIds.includes(t.id) && t.id !== batch.editor_id)
  const [adding, setAdding] = useState('')

  return (
    <Card className={bare ? 'border-0 bg-transparent shadow-none' : undefined}>
      <CardContent className={bare ? 'flex flex-col gap-3 p-0' : 'flex flex-col gap-3 p-4'}>
        <div className={bare ? 'flex flex-wrap items-center gap-2 [&>p:first-child]:sr-only' : 'flex flex-wrap items-center gap-2'}>
          <p className={H}>Who is on this shoot</p>
          {ack.total > 0 && <Chip tone={ack.complete ? 'green' : 'amber'} className="ml-auto"><span role="status">{ack.words}</span></Chip>}
        </div>
        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          Account manager for this shoot
          <Select value={batch.owner_id ?? 'none'} onValueChange={v => void onPatch('owner_id', v === 'none' ? null : v)}>
            <SelectTrigger className="h-auto min-h-11 whitespace-normal py-2 text-left [&>span]:line-clamp-none text-[15px] font-normal" aria-label="Account manager for this shoot"><SelectValue placeholder="Pick the account manager" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Nobody yet</SelectItem>
              {shootManagerChoices(team, batch.owner_id).map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>

        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          Editor: who edits the footage after the shoot
          <Select value={batch.editor_id ?? 'none'} onValueChange={v => void onPatch('editor_id', v === 'none' ? null : v)}>
            <SelectTrigger className="h-11 text-[15px] font-normal" aria-label="Editor"><SelectValue placeholder="Pick the editor" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not picked yet</SelectItem>
              {editorGroups.map(g => (
                <SelectGroup key={g.role}>
                  <SelectLabel>{g.label}</SelectLabel>
                  {g.people.map(e => <SelectItem key={e.id} value={e.id}>{personWords(e)}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </label>

        <ul className="flex flex-col gap-1.5" aria-label="People on the shoot">
          {crew.length === 0 && <li className="text-[13px] text-muted-foreground">Nobody on the day yet. Add the videographer, the presenter and anyone else on set.</li>}
          {crew.map(c => (
            <li key={c.id} className="flex min-h-11 items-center gap-2 text-[14px]">
              {c.acknowledged_at
                ? <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-green text-ink" aria-hidden><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>
                : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border" aria-hidden />}
              <span className="min-w-0 flex-1 truncate">
                {c.name}{c.id === batch.editor_id && <span className="text-muted-foreground"> · editor</span>}
                <span className="sr-only">{c.acknowledged_at ? ', has read the plan' : ', has not read the plan yet'}</span>
              </span>
              {!c.acknowledged_at && c.id === viewerId && onAck ? (
                <Button className="h-9 rounded-full px-3 text-[13px] font-semibold" disabled={busy} onClick={() => void onAck()}>
                  I’ve read the plan
                </Button>
              ) : (
                <span className="text-[12px] text-muted-foreground">{c.acknowledged_at ? `read it ${stampWords(c.acknowledged_at) ?? ''}` : 'not yet'}</span>
              )}
              {c.acknowledged_at && (
                <button type="button" onClick={() => void onUnack(c.id)} disabled={busy}
                  className="min-h-11 rounded-full px-2 text-[12px] font-semibold text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue">
                  Undo
                </button>
              )}
              {c.id !== batch.editor_id && (
                <button type="button" aria-label={`Take ${c.name} off the shoot`} disabled={busy}
                  onClick={() => void onPatch('crew_ids', crewIds.filter(id => id !== c.id))}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-accent-red-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue">
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>

        {addable.length === 0 && (
          <p className="text-[13px] text-muted-foreground">Everyone on the team is already on this shoot. New people are added on the Team page.</p>
        )}
        {addable.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-semibold">
              Crew on the day: videographer, presenter, anyone on set
              <Select value={adding} onValueChange={v => setAdding(v ?? '')}>
                <SelectTrigger className="h-11 text-[15px] font-normal" aria-label="Crew on the day"><SelectValue placeholder="Pick a person" /></SelectTrigger>
                <SelectContent>
                  {groupPeople(addable, 'general').map(g => (
                    <SelectGroup key={g.role}>
                      <SelectLabel>{g.label}</SelectLabel>
                      {g.people.map(t => <SelectItem key={t.id} value={t.id}>{personWords(t)}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <Button variant="outline" className={outlineBtn} disabled={!adding || busy}
              onClick={async () => { const ok = await onPatch('crew_ids', [...crewIds, adding]); if (ok) setAdding('') }}>
              Add
            </Button>
          </div>
        )}
        {batch.brief_shared_at && onResend && crew.some(c => !c.acknowledged_at) && (
          <Button variant="outline" className={`${outlineBtn} w-fit`} disabled={busy} onClick={() => void onResend()}>
            Send the plan again to whoever has not read it
          </Button>
        )}
        <p className="text-[12px] text-muted-foreground">Each person here is emailed the plan when it is shared. The editor presses “I’ve read the plan” on their card; the crew press the link in their email. The shoot is not confirmed until everyone has.</p>
      </CardContent>
    </Card>
  )
}

/* ── the editor's card ─────────────────────────────────────────────────── */

export function EditorCardPanel({ batch, items, editorName }: {
  batch: ShootSopBatch
  items: { id: string; title: string; status: string; work_kinds?: { slug?: string } | null }[]
  editorName: string | null
}) {
  const cards = items.filter(i => i.work_kinds?.slug !== 'shoot_brief')
  const one = cards.find(c => c.id === shootCardId(batch.id)) ?? cards[0] ?? null
  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-4">
        <p className={H}>The editor’s card</p>
        {one ? (
          <>
            <p className="text-[14px]">
              {editorName ? `${editorName} has the card` : 'The card is made — nobody is on it yet'}{batch.edit_deadline ? ` · due ${stampWords(batch.edit_deadline)}` : ''}{batch.footage_handed_at ? ' · footage in' : ' · footage after the shoot'}
              {/* NOBODY ON IT, SAID PLAINLY (the owner, 16 Sep 2026: "make sure the
                  super admin or the AM knows who's on it — no one — and can assign") */}
              {!editorName && <span className="block text-[13px] text-muted-foreground">Pick the editor under Who is on this shoot, or open the card and press Assign an editor.</span>}
            </p>
            <Button variant="outline" className={`${outlineBtn} w-fit`} asChild>
              <Link href={`/dashboard/editor?card=${one.id}`}>Open on Editor</Link>
            </Button>
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">Made when the plan is shared with the team, from the lines under Deliverables. The editor reads the plan and presses “I’ve read the plan” on it.</p>
        )}
      </CardContent>
    </Card>
  )
}

/* ── the client, in one place ──────────────────────────────────────────── */

export function ClientBlock({ batch, portalToken, busy, shareReady, clientLine, onShareClient, onPatch }: {
  batch: ShootSopBatch
  portalToken: string | null
  busy: boolean
  shareReady: { ok: boolean; reason?: string }
  clientLine: string | null
  onShareClient: () => Promise<void>
  onPatch: (field: string, value: unknown) => Promise<boolean>
}) {
  const [copied, setCopied] = useState<string | null>(null)
  const onPortal = !!batch.shared_with_client
  /* WHO THE SHOOT IS FOR, AND WHAT THEIR PORTAL CALLS IT (the owner, 15 Sep
   * 2026): the business, or one of the client's people — with the two
   * toggles that decide the plan's title on a person's portal. A person's
   * portal is their own link, minted the first time it is copied. */
  const forWho = (batch as { for_contact_id?: string | null }).for_contact_id ?? null
  const showBusiness = (batch as { portal_show_business?: boolean | null }).portal_show_business !== false
  const showPerson = (batch as { portal_show_person?: boolean | null }).portal_show_person !== false
  const portalLinkFor = async (): Promise<string> => {
    if (!forWho) return `${window.location.origin}/portal/${portalToken}`
    const res = await fetch(`/api/website/clients/${batch.client_id}/contacts/portal-link`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contactId: forWho }),
    })
    const json = await res.json().catch(() => ({})) as { url?: string; error?: string }
    if (!res.ok || !json.url) throw new Error(json.error ?? 'Could not make their link')
    return json.url
  }
  const forBlock = (
    <div className="flex flex-col gap-1.5">
      <p className="text-[12px] font-semibold">Who this shoot is for</p>
      <ShootFor clientId={batch.client_id} value={forWho ?? ''} onChange={v => void onPatch('for_contact_id', v || null)} disabled={busy} />
      {forWho && (
        <div className="flex flex-wrap gap-4 text-[13px]">
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <TickBox checked={showBusiness} disabled={busy} onChange={on => void onPatch('portal_show_business', on)} />
            Show the business name on their portal
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <TickBox checked={showPerson} disabled={busy} onChange={on => void onPatch('portal_show_person', on)} />
            Show their name on their portal
          </label>
        </div>
      )}
      <p className="text-[12px] text-muted-foreground">{forWho ? 'This plan lands on that person’s own portal, not the business’s.' : 'This plan lands on the business’s portal.'}</p>
    </div>
  )
  // THE CLIENT APPROVES IT FIRST (the owner, 2 Nov 2026): a finished plan with its people named goes to the team by
  // itself; ticked, it waits for the client's approval on their portal
  const approvalTick = !batch.brief_shared_at && (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[14px]" data-client-approval-needed>
      <TickBox className="mt-0.5" checked={batch.client_approval_needed === true} disabled={busy} onChange={on => void onPatch('client_approval_needed', on)} />
      <span><span className="font-semibold">The client approves this plan first</span> — it goes to the team once they approve it on their portal</span>
    </label>
  )
  if (!onPortal) {
    return (
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        {forBlock}
        {approvalTick}
        <p className="text-[12px] font-semibold">The client</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className={outlineBtn} disabled={busy || !shareReady.ok} onClick={() => void onShareClient()}>
            Put the plan on the client portal
          </Button>
        </div>
        <p className="text-[12px] text-muted-foreground">
          {!shareReady.ok ? shareReady.reason : 'No email is sent — you copy the link and send it yourself once it is on.'}
        </p>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3" data-client-on-portal>
      {forBlock}
      <p className="text-[14px] font-semibold" role="status">{clientLine ?? 'On the client portal'}</p>
      {approvalTick}
      <div className="flex flex-wrap gap-2">
        {portalToken && (
          <Button variant="outline" className={outlineBtn}
            onClick={() => {
              // the copy is claimed inside the press; the link follows (Karly, 22 Sep 2026: "it's not copying")
              // this shoot's own page, not the portal's front door (the owner, 2 Oct 2026: "copy it and send it for that page")
              const link = portalLinkFor().then(l => `${l}/shoot/${batch.id}`)
              void copyText(link)
                .then(ok => ok ? setCopied(forWho ? 'Their portal link copied — send it to them' : 'Portal link copied — send it to the client') : link.then(l => setCopied(`Could not copy it here — select it: ${l}`)))
                .catch(() => setCopied('Could not make their link — copy it from the Clients page'))
            }}>
            <LinkIcon className="h-4 w-4" aria-hidden /> Copy portal link
          </Button>
        )}
        {/* NOTIFY THE CLIENT (2 Oct 2026): sharing emails nobody; this press emails the plan's own link (the business's plans) */}
        {portalToken && !forWho && <NotifyClientButton clientId={batch.client_id} tab="shoot" id={batch.id} className={outlineBtn} />}
        {/* JUST THE BOARD (13 Sep 2026): the canvas on its own page, same
            token, the client's comments land on this shoot. The board is
            switched on if an older page turned it off. */}
        {portalToken && (
          <Button variant="outline" className={outlineBtn}
            onClick={() => {
              const boardOff = (batch as { share_board?: boolean | null }).share_board === false
              const turnOn = boardOff ? onPatch('share_board', true) : Promise.resolve(true)
              const link = turnOn.then(ok => ok ? portalLinkFor() : Promise.reject(new Error('not shared'))).then(l => `${l}/board/${batch.id}`)
              void copyText(link)
                .then(ok => ok ? setCopied('Board link copied — send it to the client') : link.then(l => setCopied(`Could not copy it here — select it: ${l}`)))
                .catch(() => setCopied('Could not make the board link'))
            }}>
            <LinkIcon className="h-4 w-4" aria-hidden /> Copy board link
          </Button>
        )}
      </div>
      <p className="text-[12px] text-muted-foreground">
        {copied ?? 'They approve on their portal or ask for changes, and the answer shows here. No email is sent.'}
        {' '}
        <button type="button" className="underline underline-offset-4" disabled={busy} onClick={() => void onPatch('shared_with_client', false)}>Take it off the portal</button>
      </p>
    </div>
  )
}
