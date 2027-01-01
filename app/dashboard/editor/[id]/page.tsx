'use client'

import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, ExternalLink, Film, FolderOpen, Hourglass, Link2, Lock, MoreHorizontal, Play, Plus, Search, Send, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useRow, useTable } from '@/lib/db-client'
import type { EncodeJob } from '@/lib/db-types'
import HoverClip from '../../../components/media/HoverClip'
import { encoderStills, needsPreviewCopy, playableUrl } from '../../../lib/playable-core'
import type { Batch, Client, ContentItem, ItemComment, DriveSeen, DriveSource, TeamUser, WorkKind } from '@/lib/db-types'
import { STEPS, agoWords, initialsOfName, isEditorCard, stepOf, videoNext, type NextTone } from '../../../lib/editor-preview-core'
import { KIND_WORDS, OPEN_STATES, STATE_WORDS, gradeStanding, isFootage, isVideo, stageRule, type CutKind, type SeenState } from '../../../lib/drive-scan-core'
import { assetHistory, assetIdOf, currentFiles, finalFilesOf, isRetiredAt } from '../../../lib/final-files-core'
import { handInRound, roundOf, versionLabel } from '../../../lib/edit-round-core'
import { clipApprovalsOf } from '../../../lib/clip-approvals-core'
import { gradedRoundOf, needsColourGrade } from '../../../lib/colour-grade-core'
import { formatBytes } from '../../../lib/drive-pull-core'
import { stackVersions, type Stack, type StackFile } from '../../../lib/version-stack-core'
import { editingPortalPath, portalHasWork } from '../../../lib/editing-portal-core'
import { onePortalPath, workTab } from '../../../lib/one-portal-core'
import { ColourGradePanel } from '../../board/ColourGradePanel'
import { ManagerActions } from '../../board/CardAnswers'
import { DriveHandInDialog, DriveHandInStatus, DriveLinkBox } from '../../board/DriveHandIn'
import { resubmitRefusal } from '../../../lib/drive-handin-core'
import { FILE_STATE_WORDS, fileStates, jobDue, jobFiles, jobView, type FileState } from '../../../lib/job-list-core'
import { visibleComments } from '../../../lib/comment-access-core'
import type { Role } from '../../../lib/identity-core'
import EditorSelect from '../EditorSelect'
import FilesToWorkFrom from '../../board/FilesToWorkFrom'
import { usesMakerDrawer } from '../../../lib/card-sheet-core'
import { shootCardId } from '../../../lib/deliverable-group-core'
import { cardUsesPlan, workFrom } from '../../../lib/editor-sop-core'
import { reviewPath } from '../../../lib/video-review-core'
import { deleteRefusal } from '../../../lib/card-upload-core'
import { POSTED_TAG, SCHEDULED_TAG, chipsOf, postedFiles, scheduledFiles, tagsOnCard, type PostLike } from '../../../lib/file-tags-core'
import { useRole } from '../../useRole'
import { todayKey } from '../../ui/tone'
import EditorCardClassicPage from './classic/page'
import Explained from '../../board/Explained'
import { JOB_HELP } from '../../../lib/job-help-core'
import EditorCardDrawer, { type EditorPanel } from '../../board/EditorCardDrawer'
import PreviewFrame, { AiScanning, ScanSteps, usePreviewAccess } from '../preview/PreviewFrame'

/**
 * THE NEW EDITOR — A CARD (preview). Built for the people doing the work (the owner, 22 Oct 2026: "think of the
 * editors people viewing the tasks and easy to use" — "the current ui is confusing i need to confirm and many ai
 * summary texts"):
 *   - where the card is, who holds it, and the card's own buttons — the SAME ones the live Editor card has
 *     (board/CardAnswers, ColourGradePanel), so both pages move a card the one way;
 *   - its videos FIRST, under the subfolders they came from, one row each: its version (V1, V2…), graded or not,
 *     and its next step in plain words — with the colour grade, to the portal, on the portal, approved;
 *   - a new cut found in Drive is one line on its video: Confirm, or Not this. The AI's reasoning sits behind "Why?",
 *     and the file-by-file scan record is folded away at the foot.
 */
export default function EditorCard() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { allowed, me } = usePreviewAccess(true)
  const { row: item, loading } = useRow<ContentItem>('content_items', allowed ? id : null)
  const { row: client, loading: clientLoading } = useRow<Client>('clients', item?.client_id ? String(item.client_id) : null)
  const { row: kind, loading: kindLoading } = useRow<WorkKind>('work_kinds', item?.work_kind_id ? String(item.work_kind_id) : null)
  const { row: shoot } = useRow<Batch>('batches', item?.batch_id ? String(item.batch_id) : null)
  const team = useTable<TeamUser>('team_users', { enabled: allowed })
  const seen = useTable<DriveSeen>('drive_seen', { enabled: allowed, by: { item_id: id } as Partial<DriveSeen> })
  const sources = useTable<DriveSource>('drive_sources', { enabled: allowed, by: { item_id: id } as Partial<DriveSource> })
  // the client's posts, for the "Posted" tag a video gets once a post through the app went out with it
  const posts = useTable<PostLike & { client_id?: string }>('social_posts' as never, { enabled: allowed && !!item?.client_id, by: { client_id: item?.client_id ? String(item.client_id) : '' } as never })
  // when the card went to Colour grade: after that, a new file in its links is a grade; before, it never is
  // WHAT THIS CARD NEEDS BESIDE ITS ROW, in one small answer (api/editor-preview/[id]/media): the frames and
  // storyboards of its videos, when it went to colour grade, and files in other cards' Drive matched to its videos —
  // not the whole activity history and every video's frames (live, 22 Oct 2026: ~15 s to open a card)
  const [extra, setExtra] = useState<{ gradeSince: string | null; media: Record<string, { frames: { url: string; at_s: number }[]; board: Board | null }>; incoming: DriveSeen[]; ownedElsewhere?: Record<string, { id: string; title: string }> } | null>(null)
  useEffect(() => {
    if (!allowed || !id) return
    let live = true
    const load = () => fetch(`/api/editor-preview/${id}/media`).then(r => r.ok ? r.json() : null).then(j => { if (live && j) setExtra(j) }).catch(() => undefined)
    void load()
    const t = setInterval(load, 60_000)
    return () => { live = false; clearInterval(t) }
  }, [allowed, id, seen.rows.length])
  const framesOf = useMemo(() => {
    const m = new Map<string, { url: string; at_s: number }[]>() as FramesMap
    m.boards = new Map()
    for (const [k, v] of Object.entries(extra?.media ?? {})) { m.set(k, v.frames); if (v.board?.url) m.boards.set(k, v.board) }
    return m
  }, [extra])
  const allRows = useMemo(() => {
    const owned = extra?.ownedElsewhere ?? {}
    // a Drive file another card met first is that card's: shown here as "in that card's Drive", never offered
    const mine = seen.rows.map(r => owned[r.drive_file_id] && r.state !== 'taken'
      ? { ...r, scan: { ...((r.scan as object) ?? {}), kind: 'copy', asset: `card:${owned[r.drive_file_id].id}:shared`, other_card: owned[r.drive_file_id], shared: true } } as DriveSeen
      : r)
    // every video in the card's Drive stays on the card (live, 22 Oct 2026: keeping only the confirmed ones emptied the
    // Alia and Cecconi cards — "all alia videos are not there")
    return [...mine, ...(extra?.incoming ?? []).filter(r => !seen.rows.some(x => x.id === r.id))]
  }, [seen.rows, extra])
  // Details and Brand open over the page; the maker's own buttons are drawn up in its one row
  const [panel, setPanel] = useState<EditorPanel>('comments')
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(t) }, [])
  // WHEN A PERSON LAST OPENED A CARD: stamped for the board's "Last viewed" order, as the classic card did — fire and forget
  useEffect(() => {
    if (!allowed || !id) return
    void fetch(`/api/production/items/${id}/viewed`, { method: 'POST' }).catch(() => { /* the order is a convenience */ })
  }, [allowed, id])

  if (!allowed) return <PreviewFrame tabs={false} classicHref={`/dashboard/editor/${id}/classic`}><span /></PreviewFrame>
  if (loading || (item?.work_kind_id && kindLoading)) return <PreviewFrame tabs={false} classicHref={`/dashboard/editor/${id}/classic`}><Skeleton className="h-96 w-full" /></PreviewFrame>
  if (!item) return <PreviewFrame tabs={false} classicHref={`/dashboard/editor/${id}/classic`}><p className="text-muted-foreground">This card isn’t there any more.</p></PreviewFrame>
  // a post uploaded on the Schedule page, a shoot plan or a designer's graphics keep their own card (the classic one)
  if (!isEditorCard(item as never, (kind as { slug?: string } | null)?.slug)) return <EditorCardClassicPage />

  const holder = team.rows.find(u => u.id === item.owner_id) ?? null
  const view = jobView(item as never)
  const dueAt = jobDue(item as never, todayKey(), view.bucket === 'approved')
  const due = item.due_date ? (dueAt.words === 'Today' ? 'Due today' : dueAt.late ? dueAt.words : `Due ${dueAt.words}`) : 'No due date'
  const kindSlug = (kind as { slug?: string } | null)?.slug ?? null
  const maker = usesMakerDrawer(me as never, item as never)
  const frozen = ['scheduled', 'published'].includes(String(item.status))
  const from = workFrom({ card: item as never, shoot: shoot as never, driveFolderUrl: client?.drive_folder_id ? `https://drive.google.com/drive/folders/${String(client.drive_folder_id)}` : null }, cardUsesPlan(item as never, shootCardId))
  const portalLink = client?.share_token && typeof window !== 'undefined'
    ? `${window.location.origin}${(client as { portal_one?: unknown }).portal_one === true ? onePortalPath(client.share_token, workTab(kindSlug), id) : portalHasWork(item as never) ? editingPortalPath(client.share_token, id) : `/portal/${client.share_token}?card=${encodeURIComponent(id)}`}`
    : null

  return (
    <div className="flex flex-col gap-5 pt-4" data-job-page>
      <div>
        <Link href="/dashboard/editor" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> All jobs</Link>
        <h1 className="mt-1 break-words text-page-title-sm sm:text-[32px] sm:font-semibold sm:leading-[1.12] sm:tracking-[-0.02em]">{item.title}</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">
          {[client?.name ?? (item.client_id && clientLoading ? 'Loading the client…' : 'No client'), due, view.states.length > 0 ? view.files : null].filter(Boolean).join(' · ')}
        </p>
        {/* ONE ROW: who edits it, what to do next, and the way to everything else (the approved mockup, 24 Dec 2026) */}
        <div className="mt-3.5 grid grid-cols-2 items-start gap-x-2.5 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-3">
          {me && (
            <div className="col-span-2 flex flex-col gap-1.5">
              <label className="flex w-full items-center gap-2.5 text-[15px] font-semibold sm:w-auto">Editor
                <EditorSelect item={item} team={team.rows} viewer={{ id: me.id, role: me.role }} label="Editor" className="sm:w-60" />
              </label>
              <span className="px-1 text-[13px] leading-snug text-muted-foreground">{JOB_HELP.editor}</span>
            </div>
          )}
          <span ref={setActionsSlot} className="contents" />
          {me && !maker && (
            <ManagerActions item={item} client={client ?? null} kindSlug={kindSlug} portalLink={portalLink} editorAbove only="buttons"
              viewer={{ id: me.id, role: me.role, quality_reviewer: (me as { quality_reviewer?: boolean }).quality_reviewer === true, colourist: (me as { colourist?: boolean }).colourist === true }} />
          )}
          {/* nothing of this job is on the portal until it has been sent once */}
          {portalLink && clientHasSeen(item) && (me?.role === 'account_manager' || me?.role === 'super_admin') && (
            <Explained words={JOB_HELP.client_view}><a href={portalLink} target="_blank" rel="noreferrer" className={ROW_BUTTON}>See what the client sees</a></Explained>
          )}
          {from.footage && <Explained words={JOB_HELP.footage}><a href={from.footage} target="_blank" rel="noreferrer" className={ROW_BUTTON}>Footage</a></Explained>}
          <Explained words={JOB_HELP.details}><button type="button" onClick={() => setPanel('brief')} className={ROW_BUTTON}>Details</button></Explained>
          <Explained words={JOB_HELP.brand}><button type="button" onClick={() => setPanel('brand')} className={ROW_BUTTON}>Brand</button></Explained>
        </div>
      </div>
      {me && !maker && String(item.status) === 'colour_grade' && (
        <div className="overflow-hidden rounded-card border border-border bg-card">
          <ColourGradePanel item={item as never} mayGrade={me.role === 'account_manager' || me.role === 'super_admin' || (me as { colourist?: boolean }).colourist === true} />
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        <Workspace item={item} rows={allRows} needsGrade={needsColourGrade(kindSlug)} framesOf={framesOf} holder={holder ? (holder.name || holder.email) : null}
            postsTo={item.posting_to ? (team.rows.find(t => t.id === item.posting_to)?.name ?? null) : null}
            posts={posts.rows}
            gradeSince={extra?.gradeSince ?? null}
            sourceCreated={new Map(sources.rows.map(s => [s.id, s.created_at]))} />
        <aside className="min-w-0">
          <EditorCardDrawer key={id} id={id} onClose={() => router.push('/dashboard/editor')} hideFolderFiles simple panel={panel} onPanel={setPanel} actionsSlot={actionsSlot} />
        </aside>
      </div>
    </div>
  )
}

/** the client has had a version of this job, now or before */
function clientHasSeen(item: ContentItem): boolean {
  const i = item as { client_round?: unknown; client_rounds?: unknown }
  return portalHasWork(item as never) || i.client_round != null || (Array.isArray(i.client_rounds) && i.client_rounds.length > 0)
}

const ROW_BUTTON = 'inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-[18px] text-[14px] font-semibold hover:bg-muted'

/** a person on a card: their initials in a circle, their name on hover */
function Initials({ name }: { name: string | null | undefined }) {
  return (
    <span title={name ?? undefined} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground text-[10px] font-bold text-background">
      {initialsOfName(name)}
    </span>
  )
}

/** the card's videos and the scanned Drive files, as the stacks' input */
type Board = { url: string; cols: number; rows: number; count: number; every_s: number }
type FramesMap = Map<string, { url: string; at_s: number }[]> & { boards?: Map<string, Board> }
const driveKey = (r: DriveSeen) => `drive:${r.drive_file_id}:${r.md5 ?? r.revision ?? `${r.size}@${r.modified}`}`

function stackFilesOf(item: ContentItem, rows: readonly DriveSeen[], framesOf: FramesMap = new Map()): StackFile[] {
  const round = roundOf(item)
  // EVERY VERSION HANDED IN IS ITS OWN TAB (the owner, 22 Oct 2026: "remember u click between versions of that video and
  // it opens up"): the first keeps the video's key (what the AI matches to), each later one follows the one before
  const card: StackFile[] = currentFiles(item).filter(f => !isRetiredAt(f, round) && isVideo({ mime: f.mime, name: f.name })).flatMap(f => {
    const asset = assetIdOf(f)
    const history = assetHistory(item, asset)
    return history.map((v, i) => {
      // the card's copy until it is measured itself: the frames the scan took of the same file in Drive (live, 22 Oct
      // 2026: a video Ryan confirmed showed no picture)
      const seenAs = v.drive_file_id ? rows.find(r => r.drive_file_id === v.drive_file_id) : null
      const driveFrames = ((seenAs?.scan as { frames?: (string | null)[] } | null)?.frames ?? []).map((u, k) => ({ url: String(u ?? ''), at_s: k })).filter(x => x.url)
      const own = framesOf.get(`r2:${v.url}`) ?? []
      const frames = own.length ? own : driveFrames
      return {
        key: i === 0 ? `a:${asset}` : `a:${asset}@${v.version}`, name: v.name, at: v.uploaded_at, source: 'card' as const,
        kind: i === 0 ? null : 'recut', matchKey: i === 0 ? null : (i === 1 ? `a:${asset}` : `a:${asset}@${history[i - 1].version}`),
        ask: false, busy: false, thumb: frames[0]?.url ?? null, frames, confidence: null, otherCard: null,
        board: framesOf.boards?.get(`r2:${v.url}`) ?? (seenAs ? framesOf.boards?.get(driveKey(seenAs)) ?? null : null),
        file: { id: v.id, url: v.url, name: v.name, version: v.version },
      }
    })
  })
  const onCardIds = new Set(finalFilesOf(item as never).map(f => f.drive_file_id).filter(Boolean) as string[])
  const drive: StackFile[] = rows
    // a file confirmed but not on the card yet (its copy is running, or being tried again) stays in sight, as copying
    .filter(r => (!['taken', 'ignored', 'footage'].includes(r.state) || (r.state === 'taken' && !onCardIds.has(r.drive_file_id))) && isVideo({ mime: r.mime, name: r.path }) && !isFootage({ name: r.path }))
    .map(r => {
      const scan = (r.scan ?? null) as { kind?: string; asset?: string | null; same_as?: string | null; ask?: boolean; confidence?: number; frames?: (string | null)[]; other_card?: { title?: string } | null } | null
      const a = scan?.asset ?? null
      // found in ANOTHER card's Drive and matched to a video here: it is this card's, joined to that video
      const incoming = r.item_id !== item.id
      const here = incoming && a?.startsWith(`card:${item.id}:`) ? a.slice(`card:${item.id}:`.length) : null
      const matchKey = here ? `a:${here}` : !a ? null : a.startsWith('seen:') ? `s:${a.slice(5)}` : a.startsWith('card:') ? `o:${a.slice(5)}` : `a:${a}`
      return {
        // a "graded" verdict on a file seen before the card was at colour grade is only a cut (verdictOf says so now)
        key: `s:${r.id}`, name: r.path, at: r.created_time ?? r.modified ?? r.first_seen_at, source: 'drive', kind: scan?.kind === 'graded' && r.stage_at_seen !== 'colour_grade' ? 'recut' : scan?.kind ?? null, matchKey,
        ask: !!scan?.ask, busy: r.state === 'new' || r.state === 'scanning', thumb: scan?.frames?.find(Boolean) ?? null,
        frames: (scan?.frames ?? []).map((u, i) => ({ url: String(u ?? ''), at_s: i })).filter(x => x.url),
        board: framesOf.boards?.get(driveKey(r)) ?? null,
        confidence: typeof scan?.confidence === 'number' ? scan.confidence : null, otherCard: incoming ? null : scan?.other_card?.title ?? null, otherCardId: incoming ? null : (scan?.other_card as { id?: string } | null)?.id ?? null,
        sameAs: scan?.same_as?.startsWith('seen:') ? `s:${scan.same_as.slice(5)}` : null,
      }
    })
  // a file matched to a video on ANOTHER card: that video is its earlier version (New Menu Medley's draft is on the
  // Flinders Lane card, so Ryan's cut in this card's Drive is V2 — live, 21 Oct 2026)
  const others: StackFile[] = []
  // only for files shown here, and never this card itself (live, 22 Oct 2026: "0 files are already on Olimpia" on the
  // Olimpia card — a file matched TO this card made a line pointing back at it)
  const shownIds = new Set(drive.map(d => d.key.slice(2)))
  for (const r of rows) {
    const scan = (r.scan ?? null) as { asset?: string | null; other_card?: { title?: string } | null; compared?: { asset: string; name: string }[] } | null
    const a = scan?.asset
    if (!a?.startsWith('card:') || a.startsWith(`card:${item.id}:`) || !shownIds.has(r.id) || others.some(o => o.key === `o:${a.slice(5)}`)) continue
    others.push({
      key: `o:${a.slice(5)}`, name: scan?.compared?.find(c => c.asset === a)?.name ?? 'a video', at: '', source: 'other', kind: null, matchKey: null,
      ask: false, busy: false, thumb: null, confidence: null, otherCard: scan?.other_card?.title ?? null, otherCardId: (scan?.other_card as { id?: string } | null)?.id ?? null,
    })
  }
  return [...others, ...card, ...drive]
}

const TONES: Record<NextTone, string> = {
  muted: 'bg-muted text-muted-foreground', amber: 'bg-tint-amber text-foreground', blue: 'bg-tint-blue text-foreground', green: 'bg-tint-green text-foreground',
}

/**
 * THE VIDEOS — under the subfolders they came from, first on the page (the owner, 22 Oct 2026: "the subfolder part
 * make sure its at the top"). One row per video: its picture, its name, V1 · V2 · V3 (the current one dark), Graded,
 * and its next step. A new cut in Drive is one line on the row: Confirm or Not this.
 */
function Workspace({ postsTo = null, item, rows, needsGrade, gradeSince, sourceCreated, framesOf, holder = null, posts = [] }: { /** handed over in part: who gets each video as it is approved */ postsTo?: string | null; item: ContentItem; rows: DriveSeen[]; needsGrade: boolean; gradeSince: string | null; sourceCreated: Map<string, string>; framesOf: FramesMap; holder?: string | null; posts?: PostLike[] }) {
  // our encoder's copies of this card's videos, and whether each has its poster and scrub copy (22 Nov 2026)
  const encodes = useTable<EncodeJob>('encode_jobs')
  const all = useMemo(() => stackVersions(stackFilesOf(item, rows, framesOf)), [item, rows, framesOf])
  const rowById = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows])
  const { me } = useRole()
  // DELETE ON THE VIDEO ITSELF (the owner, 25 Oct 2026: "make sure its easy to delete on the card … like the video card")
  const [delAsk, setDelAsk] = useState<string | null>(null)
  const [tagging, setTagging] = useState<string | null>(null)
  const [delBusy, setDelBusy] = useState(false)
  const deleteFile = async (fid: string) => {
    setDelBusy(true)
    try {
      const res = await fetch(`/api/production/items/${item.id}/drive-upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', file_id: fid }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not delete it')
      toast.success(j.drive === 'binned' ? `${j.name} deleted — and moved to Drive’s bin` : `${j.name} deleted`)
      setDelAsk(null)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete it') } finally { setDelBusy(false) }
  }
  // a file that is only a copy of ANOTHER card's video is that card's, not a video here (the owner, 22 Oct 2026: "why
  // are videos getting checked with their own videos?" — the Flinders draft sat in the shoot's folder and on its card)
  // A VIDEO THAT IS ANOTHER CARD'S — a copy of it, or a new cut of it — is never added here: the card says where it is,
  // a press away (the owner, 22 Oct 2026: "if videos are appearing in multiple cards dont add it but prompt the card
  // there and tell it where it is at so when they click it takes them there")
  const elsewhere = all.filter(s => s.otherCard && s.otherCardId !== item.id && s.entries.every(e => e.source !== 'card') && s.entries.some(e => e.source === 'drive'))
  const stacks = all.filter(s => !elsewhere.includes(s))
  const round = roundOf(item)
  const gradedThisRound = gradedRoundOf(item) === round
  const approvedFiles = new Set(clipApprovalsOf(item).map(a => a.file_id))
  const [relink, setRelink] = useState(false)
  // each video's own tag, by the rule the job list counts with (job-list-core)
  const states = useMemo(() => fileStates(item as never), [item])
  // how many comments sit on each video, over all its versions
  const byItem = useMemo(() => ({ item_id: item.id }), [item.id])
  const { rows: said } = useTable<ItemComment>('item_comments', { by: byItem })
  const saidOn = useMemo(() => {
    const m = new Map<string, number>()
    if (!me) return m
    const assetOf = new Map(finalFilesOf(item as never).map(f => [f.id, assetIdOf(f)]))
    for (const c of visibleComments(me.role as Role, me.id, said.map(c => ({ ...c, visibility: String(c.visibility ?? 'internal') })) as never[]) as { video_file_id?: string | null }[]) {
      const a = c.video_file_id ? assetOf.get(c.video_file_id) : null
      if (a) m.set(a, (m.get(a) ?? 0) + 1)
    }
    return m
  }, [said, item, me])
  const current = currentFiles(item)
  const posted = useMemo(() => postedFiles(item, posts), [item, posts])
  const scheduled = useMemo(() => scheduledFiles(item, posts), [item, posts])
  // READY FOR SCHEDULING ONCE APPROVED (the owner, 26 Oct 2026: "once a tag is approved can we please add a feature to
  // move it ready for scheduling") — a manager's press, logging the client's approval, once videos are approved
  const manager = me?.role === 'super_admin' || me?.role === 'account_manager'
  const approvable = current.filter(f => isVideo({ mime: f.mime, name: f.name }) || /^image\//.test(f.mime))
  const approvedN = approvable.filter(f => approvedFiles.has(f.id)).length
  const [moving, setMoving] = useState(false)
  const moveToScheduling = async () => {
    setMoving(true)
    try {
      const res = await fetch(`/api/production/items/${item.id}/transition`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: 'approved_for_scheduling' }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not move it')
      toast.success('Moved to Ready for scheduling')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not move it') } finally { setMoving(false) }
  }
  const atGrade = String(item.status) === 'colour_grade'
  const beforeGrade = new Set(atGrade ? rows.filter(r => r.state === 'scanned' && gradeStanding(r, sourceCreated.get(r.source_id), gradeSince) === 'before').map(r => r.id) : [])
  for (const r of rows) if (atGrade && r.state === 'scanned' && !beforeGrade.has(r.id) && (r.scan as { kind?: string } | null)?.kind !== 'graded') beforeGrade.add(r.id)
  // at colour grade only a grade is offered; a new cut then waits for the card to go back to editing
  const notGrade = new Set(atGrade ? rows.filter(r => r.state === 'scanned' && (r.scan as { kind?: string } | null)?.kind !== 'graded').map(r => r.id) : [])
  const offerable = (r: DriveSeen | undefined) => !!r && r.state === 'scanned' && !beforeGrade.has(r.id) && !notGrade.has(r.id)
  const folderOf = (s: Stack): string => {
    for (const e of s.entries) {
      if (e.source === 'drive') { const r = rowById.get(e.key.slice(2)); if (r) return folderName(r.path) }
      if (e.source === 'card') {
        for (const v of assetHistory(item, e.key.slice(2))) {
          const r = v.drive_file_id ? rows.find(x => x.drive_file_id === v.drive_file_id) : null
          if (r) return folderName(r.path)
          const kept = (v as { drive_path?: string | null }).drive_path
          if (kept) return folderName(kept)
        }
        return 'Uploaded to the card'
      }
    }
    return 'Main folder'
  }
  const groups = new Map<string, Stack[]>()
  for (const s of stacks) { const k = folderOf(s); groups.set(k, [...(groups.get(k) ?? []), s]) }
  const ordered = [...groups.entries()].sort((a, b) => (a[0] === 'Main folder' ? 1 : b[0] === 'Main folder' ? -1 : a[0].localeCompare(b[0])))
  const [folder, setFolder] = useState<string | null>(null)
  // FIND A VIDEO BY ITS FILE NAME (the owner, 23 Oct 2026: "a filename search it helps editors find the video") —
  // any of its versions' names, or its folder
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const hits = (f: string, s: Stack) => !q || f.toLowerCase().includes(q) || s.title.toLowerCase().includes(q) || s.entries.some(e => e.name.toLowerCase().includes(q))
  const shown = (folder ? ordered.filter(([f]) => f === folder) : ordered)
    .map(([f, list]) => [f, list.filter(s => hits(f, s))] as [string, Stack[]])
    .filter(([, list]) => list.length > 0)
  const [pick, setPick] = useState<{ stack: string; entry: string } | null>(null)
  // SIDE BY SIDE (back, the owner, 22 Oct 2026): choose videos on the card, open them side by side with their comments
  const router = useRouter()
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(() => new Set())
  // EVERY VIDEO CAN BE COMPARED (the owner, 22 Oct 2026: "why cant i do side by side feature with versions … every video
  // i should be able to") — one on the card by its file and version, one still in the editor's Drive by the app's copy
  const pickOfEntry = (e: Stack['entries'][number]): string | null => {
    if (e.file) return `${e.file.id}@${e.file.version}`
    const r = e.source === 'drive' ? rowById.get(e.key.slice(2)) : undefined
    return r ? `${r.drive_file_id}@0` : null
  }
  const pickOf = (s: Stack) => { const f = info(s).file; return f ? `${f.id}@${f.version}` : pickOfEntry(s.latest) }
  const versionPicks = (s: Stack) => [...new Set(s.entries.map(pickOfEntry).filter((k): k is string => !!k))]
  const openSideBySide = (keys: string[]) => { if (keys.length) router.push(`/dashboard/editor/${item.id}/compare?f=${encodeURIComponent(keys.join(','))}`) }
  // PLAY IN PLACE (the owner, 22 Oct 2026: "play in place its confusing"): a press opens the video in a window over the
  // list — nothing scrolls, nothing plays until you press play
  // A PRESS OPENS THE VIDEO'S OWN PAGE — the video on the left, its comments on the right (the owner, 22 Oct 2026:
  // "clicking the video shouldnt be a popup where is the part where video left and comments on the right"); the window
  // is kept only for a video the app holds no copy of
  const pageOf = (s: Stack): string | null => {
    const f = info(s).file
    if (f) return reviewPath(item.id, f.id, f.name)
    const r = s.entries.map(e => (e.source === 'drive' ? rowById.get(e.key.slice(2)) : undefined)).find(Boolean)
    return r ? reviewPath(item.id, r.drive_file_id, r.name) : null
  }
  const replaceInput = useRef<HTMLInputElement | null>(null)
  const replaceFor = useRef<{ id: string; name: string; asset_id?: string } | null>(null)
  const sel = pick ? stacks.find(s => s.key === pick.stack) ?? null : null
  const entry = sel ? (sel.entries.find(e => e.key === pick?.entry) ?? sel.latest) : null
  const info = (s: Stack) => {
    const asset = s.entries.find(e => e.source === 'card')?.key.slice(2).split('@')[0] ?? null
    const file = asset ? current.find(f => assetIdOf(f) === asset) : null
    const pending = s.entries.filter(e => e.source === 'drive' && offerable(rowById.get(e.key.slice(2))) && e.kind !== 'copy').map(e => rowById.get(e.key.slice(2))!)
    const gone = s.entries.some(e => e.source === 'drive') && s.entries.every(e => e.source !== 'drive' || rowById.get(e.key.slice(2))?.state === 'gone')
    const copying = s.entries.map(e => e.source === 'drive' ? rowById.get(e.key.slice(2)) : undefined).find(r => r?.state === 'taken')
    if (s.busy && !copying) return { file, pending, next: { words: 'In Drive', tone: 'muted' as NextTone } }
    // a check that failed says so, never the card's stage (the owner: "why does it say with editor")
    // past editing, a file in Drive that is not on the card simply waits for the next hand-in — whether or not the AI got
    // to it (live, 22 Oct 2026: 15 on September 18th at the quality check read "Couldn't check it yet")
    const editing = ['draft_uploaded', 'revision_required', 'revision_complete', 'client_changes_requested'].includes(String(item.status))
    if (!editing && !file && s.entries.every(e => e.source !== 'card') && s.entries.some(e => e.source === 'drive' && ['locked', 'failed', 'scanned'].includes(rowById.get(e.key.slice(2))?.state ?? '')))
      return { file, pending, next: { words: 'In Drive — waiting for the next hand-in', tone: 'muted' as NextTone } }
    const failed = s.entries.some(e => e.source === 'drive' && rowById.get(e.key.slice(2))?.state === 'failed') && !s.entries.some(e => e.source === 'card')
    // no AI any more (22 Oct 2026): a file the check never reached is simply in Drive
    if (failed) return { file, pending, next: { words: 'In Drive', tone: 'muted' as NextTone } }
    const tries = Number((copying?.scan as { copy_tries?: unknown } | null)?.copy_tries ?? 0)
    if (copying) return { file, pending, next: { words: tries ? `Copying onto the card — trying again (try ${tries + 1} of 6)` : 'Copying onto the card…', tone: 'blue' as NextTone } }
    const next = videoNext({ status: item.status, needsGrade, gradedThisRound: gradedThisRound && !!file, approved: !!file && approvedFiles.has(file.id), newInDrive: pending.length > 0, gone, onCard: !!asset, holder })
    return { file, pending, next }
  }

  if (!stacks.length) {
    return (
      <section className="flex flex-col gap-3.5 rounded-card border border-border bg-card p-5 sm:p-7">
        {me && currentFiles(item).length === 0 && resubmitRefusal(item) === null ? (
          <>
            <h2 className="text-[22px] font-semibold">Submit the finished files</h2>
            <p className="text-[15px] text-muted-foreground">Paste the Google Drive link once. Every video in it is copied onto this job as {versionLabel(item as never, handInRound(item as never))}.</p>
            <DriveLinkBox item={item} round={handInRound(item as never)} label={versionLabel(item as never, handInRound(item as never))} />
            <DriveHandInStatus item={item as never} />
          </>
        ) : <p className="text-[15px] text-muted-foreground">No videos yet. They show here once the finished files are submitted.</p>}
      </section>
    )
  }
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label="Videos">
      <Dialog open={!!(sel && entry)} onOpenChange={o => { if (!o) setPick(null) }}>
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto bg-popover">
          <DialogTitle className="sr-only">{sel?.title ?? 'Video'}</DialogTitle>
          {sel && entry && <Player item={item} s={sel} entry={entry} info={info(sel)} rowById={rowById} beforeGrade={beforeGrade} onEntry={k => setPick({ stack: sel.key, entry: k })} />}
        </DialogContent>
      </Dialog>
      {manager && String(item.status) === 'client_review' && approvedN > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-inner border border-accent-green/40 bg-tint-green px-4 py-3">
          <Check className="h-4 w-4 shrink-0" aria-hidden />
          <span className="mr-auto text-[14px]">
            <span className="font-semibold">{approvedN === approvable.length ? 'Every video is approved' : `${approvedN} of ${approvable.length} approved`}</span>
            {approvedN < approvable.length && <span className="text-muted-foreground"> — the rest {postsTo ? `go to ${postsTo} as they are approved` : 'have not been approved yet'}</span>}
          </span>
          {/* SOME APPROVED: tick them and post them — the card is not moved "anyway" (the owner, 26 Oct 2026: "the feature to
              post should be ticking the files there not schedule anyway") */}
          {approvedN < approvable.length && (
            <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('card-post-pick', { detail: { fileIds: approvable.filter(f => approvedFiles.has(f.id)).map(f => f.id) } }))} className="h-10 rounded-full px-4">
              Post the approved ones…
            </Button>
          )}
          {approvedN === approvable.length && (
            <Button onClick={() => void moveToScheduling()} disabled={moving} className="h-10 rounded-full px-4">
              {moving ? 'Moving…' : 'Move to Ready for scheduling'}
            </Button>
          )}
        </div>
      )}
      <DriveHandInDialog open={relink} onOpenChange={setRelink} item={item as never} replaces={jobFiles(item as never).length}
        round={handInRound(item as never)} label={versionLabel(item as never, handInRound(item as never))} />
      <div>
        <DriveHandInStatus item={item as never} untilDone />
        <div className="mb-3.5 mt-0 flex flex-wrap items-start gap-3 empty:hidden">
          {/* a search only once there are enough videos to need one */}
          {(stacks.length > 6 || query) && (
            <label className="flex min-h-11 min-w-0 flex-1 basis-[220px] items-center gap-2 rounded-full border border-border bg-surface px-4">
              <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a video by its file name"
                aria-label="Find a video by its file name" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none md:text-[14px]" />
            </label>
          )}
          {stacks.filter(x => x.entries.some(e => e.source === 'card')).length < 2 ? null : selecting
            ? <>
                <button type="button" disabled={picked.size === 0} onClick={() => openSideBySide([...picked])} className="inline-flex min-h-11 items-center rounded-full bg-foreground px-[18px] text-[14px] font-semibold text-background disabled:opacity-50">Side by side ({picked.size})</button>
                <button type="button" onClick={() => { setSelecting(false); setPicked(new Set()) }} className={ROW_BUTTON}>Cancel</button>
              </>
            : <Explained words={JOB_HELP.compare}><button type="button" onClick={() => setSelecting(true)} className={ROW_BUTTON}>Select to compare</button></Explained>}
          {/* CHANGED THEIR MIND (the owner, 24 Dec 2026): a different link takes the place of these videos. Sent back, it is
              how the fixed ones come in. Gone once the client has them or approved them: the job is sent back first */}
          {resubmitRefusal(item) === null && (
            <Explained words={String(item.status) === 'revision_required' ? JOB_HELP.new_version_link : JOB_HELP.other_link}>
              <button type="button" className={ROW_BUTTON} onClick={() => setRelink(true)}>{String(item.status) === 'revision_required' ? 'Submit the fixed videos' : 'Submit a different Drive link'}</button>
            </Explained>
          )}
          <AiScanning n={rows.filter(r => r.state === 'new' || r.state === 'scanning').length} />
        </div>
        {q && shown.length === 0 && <p className="mb-3 text-[13px] text-muted-foreground">No video here has “{query.trim()}” in its name.</p>}
        {ordered.length > 1 && (
          <nav aria-label="Folders" className="mb-3 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setFolder(null)} aria-pressed={folder === null}
              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${folder === null ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>All ({stacks.length})</button>
            {ordered.map(([f, list]) => (
              <button key={f} type="button" onClick={() => setFolder(f)} aria-pressed={folder === f}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold ${folder === f ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
                <FolderOpen className="h-3.5 w-3.5" aria-hidden />{f} ({list.length})
              </button>
            ))}
          </nav>
        )}
        <div className="flex flex-col gap-4">
          {shown.map(([f, list]) => (
            <div key={f}>
              {ordered.length > 1 && <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground"><FolderOpen className="h-3.5 w-3.5" aria-hidden />{f}</h3>}
              <ul className="grid grid-cols-2 gap-3.5 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
                {list.map(s => {
                  const { next, pending } = info(s)
                  const key = pickOf(s)
                  const on = selecting ? !!key && picked.has(key) : sel?.key === s.key
                  return (
                    <li key={s.key} className={`group relative flex flex-col overflow-hidden rounded-[20px] border bg-card transition hover:shadow-md ${on ? 'border-foreground ring-2 ring-foreground/20' : 'border-border'}`}>
                      <button type="button" disabled={selecting && !key} title={selecting && !key ? 'This video has no copy to play yet' : undefined}
                        onClick={() => selecting
                          ? key && setPicked(m => { const n = new Set(m); if (n.has(key)) n.delete(key); else n.add(key); return n })
                          : pageOf(s) ? router.push(pageOf(s)!) : setPick({ stack: s.key, entry: s.latest.key })} aria-pressed={on}
                        className="flex w-full flex-1 flex-col text-left">
                        <span className="relative block aspect-[4/5] w-full bg-muted">
                          {(() => {
                            // EVERY FRAME UNDER THE POINTER (the owner, 22 Nov 2026: "I need exact frames, so when it is hovered
                            // it is the actual hover process"; 23 Nov: "I still see my dashboard the old frame"). This page drew
                            // its tiles from the old storyboard, a picture a second, and was left behind when the board's tiles
                            // moved to our encoder's scrub copy. A video our encoder has copied shows its sharp poster at rest
                            // and the clip itself under the pointer; one it has not keeps the storyboard, and plays the small
                            // copy, never a heavy master.
                            const fileUrl = info(s).file?.url ?? s.entries.find(e => e.file)?.file?.url ?? null
                            // NOTHING IS ASKED FOR UNTIL THE COPIES ARE KNOWN (read in the owner's browser, 23 Nov 2026): in the
                            // first moment, before the copy jobs had been read, every tile was a <video> pointed at its 1.7 GB
                            // master. Dozens sat "pending" and held all six of the connections a browser gives the storage
                            // address, so the posters and scrub copies queued behind them: 3 of 27 pictures after 29 seconds.
                            if (encodes.loading) return <span className="absolute inset-0 block" data-tile-wait />
                            const own = fileUrl ? encoderStills(fileUrl, encodes.rows) : null
                            if (own && fileUrl) return (
                              <span className="absolute inset-0 block" data-tile-scrub>
                                <HoverClip src={playableUrl(fileUrl, encodes.rows)} className="h-full w-full object-cover" poster={own.poster} duration={own.duration} scrub={own.scrub} />
                              </span>
                            )
                            return (
                              // …and a master our encoder has no copy of is never a tile's video: a browser cannot draw a camera
                              // .mov, and asking for one is what jammed the page
                              <HoverFrames frames={s.latest.frames ?? []} thumb={s.latest.thumb} board={s.latest.board ?? null}
                                src={fileUrl && !(playableUrl(fileUrl, encodes.rows) === fileUrl && needsPreviewCopy(fileUrl)) ? playableUrl(fileUrl, encodes.rows) : null}
                                driveId={info(s).file?.drive_file_id ?? s.entries.map(e => (e.source === 'drive' ? rowById.get(e.key.slice(2))?.drive_file_id : undefined)).find(Boolean) ?? null} />
                            )
                          })()}
                          <span className="absolute left-2.5 top-2.5 flex gap-1">
                            {s.versions.map(v => <span key={v} className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${v === s.latest.label ? 'bg-foreground text-background' : 'bg-background/85 text-foreground'}`}>{v}</span>)}
                          </span>
                          {!selecting && (
                            <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-black transition-opacity group-hover:opacity-0">
                              <Play className="ml-0.5 h-5 w-5 fill-current" />
                            </span>
                          )}
                        </span>
                        <span className="flex flex-col items-start gap-2 p-3">
                          <span className="w-full break-words text-[15px] font-semibold">{s.title}</span>
                          <StatusBadges graded={!!s.latest.graded} unsent={['draft_uploaded', 'revision_required'].includes(String(item.status))}
                            state={info(s).file ? states.get(assetIdOf(info(s).file!)) ?? null : null}
                            auto={info(s).file ? chipsOf(item, assetIdOf(info(s).file!), info(s).file!.id, posted, scheduled).filter(c => c.auto) : []} />
                          {info(s).file && (() => { const n = saidOn.get(assetIdOf(info(s).file!)) ?? 0; return <span className="text-[13px] text-muted-foreground">{n === 0 ? 'No comments' : `${n} ${n === 1 ? 'comment' : 'comments'}`}</span> })()}
                        </span>
                      </button>
                      {!selecting && info(s).file && <FileTags item={item} fileId={info(s).file!.id} assetId={assetIdOf(info(s).file!)} posted={posted} scheduled={scheduled}
                        adding={tagging === info(s).file!.id} onAdding={on => setTagging(on ? info(s).file!.id : null)} />}
                      {/* EVERYTHING ELSE A VIDEO CAN DO, UNDER ITS THREE DOTS (24 Dec 2026, the mockup's plain picture): replaced by
                          the picture itself (22 Oct 2026), so nobody reads file names to find it */}
                      {!selecting && (info(s).file || versionPicks(s).length > 1) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" aria-label={`More for ${s.title}`} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center">
                              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-black shadow hover:bg-white"><MoreHorizontal className="h-4 w-4" aria-hidden /></span>
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-64">
                            {info(s).file && <DropdownMenuItem className="min-h-11 flex-col items-start gap-0.5 py-2.5" onClick={() => { replaceFor.current = info(s).file!; replaceInput.current?.click() }}><span className="font-semibold">Replace this video</span><span className="text-[12px] text-muted-foreground">{JOB_HELP.replace}</span></DropdownMenuItem>}
                            {versionPicks(s).length > 1 && <DropdownMenuItem className="min-h-11 flex-col items-start gap-0.5 py-2.5" onClick={() => openSideBySide(versionPicks(s))}><span className="font-semibold">Compare its {versionPicks(s).length} versions</span><span className="text-[12px] text-muted-foreground">{JOB_HELP.versions}</span></DropdownMenuItem>}
                            {info(s).file && <DropdownMenuItem className="min-h-11 flex-col items-start gap-0.5 py-2.5" onClick={() => { const f = info(s).file!.id; setTimeout(() => setTagging(f), 50) }}><span className="font-semibold">Add a tag</span><span className="text-[12px] text-muted-foreground">{JOB_HELP.tag}</span></DropdownMenuItem>}
                            {info(s).file && me && deleteRefusal(item as never, info(s).file!.id, { id: me.id, role: me.role }) === null && (
                              <DropdownMenuItem className="min-h-11 flex-col items-start gap-0.5 py-2.5 text-accent-red-deep focus:text-accent-red-deep" onClick={() => setDelAsk(info(s).file!.id)}><span className="font-semibold">Delete</span><span className="text-[12px] text-muted-foreground">{JOB_HELP.delete}</span></DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {!selecting && info(s).file && me && deleteRefusal(item as never, info(s).file!.id, { id: me.id, role: me.role }) === null && (
                        delAsk === info(s).file!.id ? (
                          <div role="alert" className="absolute inset-x-1.5 top-1.5 flex flex-col gap-1.5 rounded-inner bg-background/95 p-2 text-[12px] shadow">
                            <span className="font-semibold">Delete {info(s).file!.name}?</span>
                            <span className="text-muted-foreground">Off the card, and into Drive’s bin for 30 days.</span>
                            <span className="flex gap-1.5">
                              <Button size="sm" variant="destructive" disabled={delBusy} onClick={() => void deleteFile(info(s).file!.id)} className="h-8 rounded-full px-3 text-[12px]">{delBusy ? 'Deleting…' : 'Delete'}</Button>
                              <Button size="sm" variant="outline" disabled={delBusy} onClick={() => setDelAsk(null)} className="h-8 rounded-full px-3 text-[12px]">Keep it</Button>
                            </span>
                          </div>
                        ) : null
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
        {/* another card's videos are not listed here at all (the owner, 23 Oct 2026: "open the card whats that") */}
        {/* the new cut goes to the card's uploader (EditorCardDrawer listens): into the card's Drive folder, as this video's next version */}
        <input ref={replaceInput} type="file" accept="video/*,image/*,application/pdf" className="hidden" aria-label="The new version of this video"
          onChange={e => {
            const file = e.target.files?.[0], was = replaceFor.current
            if (file && was) window.dispatchEvent(new CustomEvent('card-replace', { detail: { assetId: assetIdOf(was as never), name: was.name, file } }))
            e.target.value = ''; replaceFor.current = null
          }} />
      </div>
    </section>
  )
}

/** where a video stands, under its name — one size, one row */
function StatusBadges({ graded, state, auto, unsent }: { /** the files are in and nobody has asked the team to check them yet */ unsent: boolean; graded: boolean; state: FileState | null; auto: { tag: string; older?: boolean; at?: string | null }[] }) {
  if (!graded && !state && auto.length === 0) return null
  const pill = 'inline-flex items-center gap-1 rounded-full px-[11px] py-1 text-[13px] font-semibold'
  return (
    <span className="flex flex-wrap gap-1.5">
      {auto.filter(c => c.tag === POSTED_TAG).map(c => (
        <span key={c.tag} title={c.older ? 'An earlier version went out through the app' : 'Went out in a post through the app'} className={`${pill} bg-accent-blue text-white`}>
          <Send className="h-3 w-3" aria-hidden />{c.older ? 'Earlier cut posted' : 'Posted'}
        </span>
      ))}
      {auto.filter(c => c.tag === SCHEDULED_TAG).map(c => (
        <span key={c.tag} title="Booked in a post through the app — it turns to Posted when it goes out" className={`${pill} bg-accent-amber text-foreground`}>
          <Hourglass className="h-3 w-3" aria-hidden />{c.at ? `Scheduled · ${new Date(c.at).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short' })}` : 'Scheduled'}
        </span>
      ))}
      {state && (
        <span className={`${pill} ${state === 'approved' ? 'bg-tint-green text-foreground' : state === 'fix' ? 'bg-tint-red text-foreground' : state === 'client' ? 'bg-tint-blue text-foreground' : 'bg-tint-amber text-foreground'}`} data-file-state={state}>
          {state === 'approved' && <Check className="h-3 w-3" aria-hidden />}{state === 'check' && unsent ? 'Not sent yet' : FILE_STATE_WORDS[state]}
        </span>
      )}
      {graded && <span className={`${pill} bg-tint-green text-foreground`}>Graded</span>}
    </span>
  )
}

/**
 * A VIDEO'S TAGS (the owner, 28 Oct 2026: "allow to add a tag in the editor files anytime … if the file has been posted
 * through our app it marks as posted automatically"): "Posted" on its own when a post through the app went out with it,
 * then anyone's tags — added with + Tag, taken off with their ×. A tag is on the video, so its next version keeps it.
 */
function FileTags({ item, fileId, assetId, posted, scheduled, adding, onAdding: setAdding }: { adding: boolean; onAdding: (on: boolean) => void; item: ContentItem; fileId: string; assetId: string; posted: Map<string, unknown>; scheduled: Map<string, { at: string | null }> }) {
  const chips = chipsOf(item, assetId, fileId, posted, scheduled)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (tag: string, on: boolean) => {
    if (!tag.trim()) return
    setBusy(true)
    try {
      const res = await fetch(`/api/production/items/${item.id}/file-tags`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_id: fileId, tag, on }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not save the tag')
      if (on) { setText(''); setAdding(false) }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save the tag') } finally { setBusy(false) }
  }
  const offered = [POSTED_TAG, ...tagsOnCard(item)].filter(t => t.toLowerCase() !== SCHEDULED_TAG.toLowerCase()).filter((t, i, a) => a.findIndex(x => x.toLowerCase() === t.toLowerCase()) === i && !chips.some(c => c.tag.toLowerCase() === t.toLowerCase()))
  if (!adding && !chips.some(c => !c.auto)) return null
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 pb-3">
      {chips.filter(c => !c.auto).map(c => (
        <span key={c.tag} className="inline-flex items-center gap-0.5 rounded-full bg-muted py-0.5 pl-2 pr-1 text-[11px] font-semibold">
          {c.tag}
          <button type="button" disabled={busy} onClick={() => void save(c.tag, false)} aria-label={`Take off ${c.tag}`} className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground">
            <X className="h-2.5 w-2.5" aria-hidden />
          </button>
        </span>
      ))}
      {adding ? (
        <form onSubmit={e => { e.preventDefault(); void save(text, true) }} className="flex items-center gap-1">
          <input autoFocus value={text} onChange={e => setText(e.target.value)} maxLength={30} list={`tags-${item.id}`} placeholder="Tag"
            onKeyDown={e => { if (e.key === 'Escape') { setAdding(false); setText('') } }} onBlur={() => { if (!text.trim()) setAdding(false) }}
            aria-label="New tag" className="h-6 w-24 rounded-full border border-border bg-background px-2 text-[11px] outline-none focus:border-foreground" />
          <datalist id={`tags-${item.id}`}>{offered.map(t => <option key={t} value={t} />)}</datalist>
          <button type="submit" disabled={busy || !text.trim()} className="h-6 rounded-full bg-foreground px-2 text-[11px] font-semibold text-background disabled:opacity-50">{busy ? '…' : 'Add'}</button>
        </form>
      ) : null}
    </div>
  )
}

/** the files in this card's links that are another card's videos — named, not counted as this card's */
function Elsewhere({ list }: { list: Stack[] }) {
  const byCard = new Map<string, { title: string; files: string[]; cut: boolean }>()
  for (const s of list) {
    const k = s.otherCardId ?? s.otherCard ?? ''
    const drive = s.entries.filter(e => e.source === 'drive')
    const names = drive.map(e => e.name.slice(e.name.lastIndexOf('/') + 1))
    byCard.set(k, { title: s.otherCard ?? 'another card', files: [...(byCard.get(k)?.files ?? []), ...names], cut: (byCard.get(k)?.cut ?? false) || drive.some(e => e.kind !== 'copy') })
  }
  return (
    <div className="mt-4 flex flex-col gap-2">
      {[...byCard.entries()].map(([id, c]) => <ElsewhereCard key={id} id={id} title={c.title} files={c.files} cut={c.cut} />)}
    </div>
  )
}

/** one card a file here belongs to: its name, where it is, and the way there */
function ElsewhereCard({ id, title, files, cut }: { id: string; title: string; files: string[]; cut: boolean }) {
  const { row } = useRow<ContentItem>('content_items', /^[0-9a-f-]{36}$/.test(id) ? id : null)
  const stage = row ? STEPS[stepOf(row.status)] ?? null : null
  const body = (
    <>
      <span className="min-w-0 flex-1">
        {cut
          ? <><b>{files.length === 1 ? files[0] : `${files.length} files`}</b> {files.length === 1 ? 'is a newer cut' : 'are newer cuts'} of a video on <b>“{row?.title ?? title}”</b>{stage ? ` — ${stage}` : ''}. It belongs to that card, so it is not added here.</>
          : <><b>{files.length === 1 ? files[0] : `${files.length} files`}</b> {files.length === 1 ? 'is' : 'are'} on <b>“{row?.title ?? title}”</b>{stage ? ` — ${stage}` : ''}. It belongs to that card, so it is not added here.</>}
      </span>
      {row && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-[12px] font-semibold text-background">Open that card <ExternalLink className="h-3 w-3" aria-hidden /></span>}
    </>
  )
  return row
    ? <Link href={`/dashboard/editor/${row.id}`} className="flex flex-wrap items-center gap-2 rounded-inner border border-border bg-background p-3 text-[13px] hover:bg-muted">{body}</Link>
    : <p className="flex flex-wrap items-center gap-2 rounded-inner border border-border bg-background p-3 text-[13px]">{body}</p>
}

/** one frame of a storyboard, by its place in the tiled picture */
/** each storyboard's own size, once per page — so its frames are cropped to fill a tile, never stretched */
const boardSizes = new Map<string, { w: number; h: number }>()
function useBoardSize(url: string): { w: number; h: number } | null {
  const [size, setSize] = useState(() => boardSizes.get(url) ?? null)
  useEffect(() => {
    if (boardSizes.has(url)) { setSize(boardSizes.get(url)!); return }
    const img = new Image()
    img.onload = () => { const s = { w: img.naturalWidth, h: img.naturalHeight }; boardSizes.set(url, s); setSize(s) }
    img.src = url
  }, [url])
  return size
}

/**
 * ONE FRAME OF THE STORYBOARD, COVERING THE TILE (the owner, 25 Oct 2026: "why does it seem cramped when hovered"): the
 * frame keeps its own shape and is cropped to the tile, as the still picture is — it was stretched to the tile's shape.
 */
function BoardFrame({ board, index, className = '' }: { board: Board; index: number; className?: string }) {
  const i = Math.max(0, Math.min(board.count - 1, index))
  const col = i % board.cols, row = Math.floor(i / board.cols)
  const size = useBoardSize(board.url)
  const box = useRef<HTMLSpanElement | null>(null)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setDims({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  let style: React.CSSProperties = { backgroundImage: `url(${board.url})`, backgroundSize: `${board.cols * 100}% ${board.rows * 100}%`, backgroundPosition: `${board.cols > 1 ? (col / (board.cols - 1)) * 100 : 0}% ${board.rows > 1 ? (row / (board.rows - 1)) * 100 : 0}%` }
  if (size && dims && dims.w && dims.h) {
    const cw = size.w / board.cols, ch = size.h / board.rows
    const k = Math.max(dims.w / cw, dims.h / ch)
    style = {
      backgroundImage: `url(${board.url})`,
      backgroundSize: `${size.w * k}px ${size.h * k}px`,
      backgroundPosition: `${-col * cw * k + (dims.w - cw * k) / 2}px ${-row * ch * k + (dims.h - ch * k) / 2}px`,
    }
  }
  return <span ref={box} className={`block overflow-hidden bg-black bg-no-repeat ${className}`} style={style} />
}

/**
 * A TILE'S PICTURE — and, as the cursor moves across it, the picture at THAT point of the video with a line where the
 * cursor is (the owner, 22 Oct 2026: "where is the long vertical line", "it should be wherever we drag it not fixed
 * points"). From the storyboard (a frame a second) once it is made; until then, the nearest of the twelve frames.
 */
function HoverFrames({ frames, thumb, board, src = null, driveId = null }: { frames: { url: string; at_s: number }[]; thumb: string | null; board: Board | null; src?: string | null; driveId?: string | null }) {
  const [at, setAt] = useState<number | null>(null)   // 0–1 across the tile
  // NO PICTURE SAVED (the old scan made them; it is off): the video's own frame a second in (the owner, 23 Oct 2026:
  // "one trendy doesnt have a thumbnail")
  // Drive's own picture of it first, when it came from Drive (live, 23 Oct 2026: Trendy_Letter's frame never loaded — a
  // browser loads only a few videos at once)…
  // NO SAVED FRAMES BUT THE VIDEO IS OURS (the owner, 25 Oct 2026: "the timeline when hover … with the vertical line not
  // there"): the cursor scrubs the video itself — the line follows it and the picture is that moment of the video
  const poster = driveId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w480` : undefined
  if (!thumb && !board && src) return (
    <span className="absolute inset-0 block"
      onMouseMove={e => {
        const r = e.currentTarget.getBoundingClientRect(); const x = Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))
        setAt(x)
        const v = e.currentTarget.querySelector('video')
        if (v && Number.isFinite(v.duration) && v.duration > 0) v.currentTime = x * v.duration
      }}
      onMouseLeave={e => { setAt(null); const v = e.currentTarget.querySelector('video'); if (v) v.currentTime = Math.min(1, v.duration || 1) }}>
      <video src={`${src}#t=1`} poster={poster} preload="metadata" muted playsInline aria-hidden className="h-full w-full object-cover" />
      {at !== null && <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${at * 100}%` }} />}
    </span>
  )
  // eslint-disable-next-line @next/next/no-img-element -- Drive's thumbnail, sized by Drive
  if (!thumb && !board && driveId) return <img src={poster} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
  if (!thumb && !board) return <span className="flex h-full items-center justify-center"><Film className="h-5 w-5 text-muted-foreground" aria-hidden /></span>
  const fallback = at !== null && frames.length ? frames[Math.min(frames.length - 1, Math.floor(at * frames.length))].url : thumb
  return (
    <span className="absolute inset-0 block"
      onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))) }}
      onMouseLeave={() => setAt(null)}>
      {board && at !== null
        ? <BoardFrame board={board} index={Math.floor(at * board.count)} className="h-full w-full" />
        : fallback ? <img src={fallback} alt="" className="h-full w-full object-cover" /> : <BoardFrame board={board!} index={0} className="h-full w-full" />}
      {board && <link rel="preload" as="image" href={board.url} />}
      {at !== null && <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" style={{ left: `${at * 100}%` }} />}
    </span>
  )
}

/** where a version is, in words a person reads at a glance */
function versionWhere(e: Stack['entries'][number], rowById: Map<string, DriveSeen>): string {
  if (e.source === 'card') return ' · on the card'
  if (e.source === 'other') return ` · on “${e.otherCard}”`
  // every state said as it is — a removed file never reads "in Drive" (the owner, 22 Oct 2026: "removed from drive but
  // when clicking it says v1 in drive")
  const st = rowById.get(e.key.slice(2))?.state
  switch (st) {
    case 'gone': return ' · removed from Drive'
    case 'taken': return ' · copying in'
    case 'locked': return ' · in Drive, waiting for the next hand-in'
    case 'failed': return ' · in Drive, not checked yet'
    case 'new': case 'scanning': return ' · in Drive'
    case 'ignored': return ' · set aside'
    default: return ' · in Drive, not added yet'
  }
}

const folderName = (path: string) => { const i = path.lastIndexOf('/'); return i < 0 ? 'Main folder' : path.slice(0, i) }

/**
 * THE PLAYER — the chosen video, big, with its versions as tabs to click between (the owner, 22 Oct 2026: "why cant
 * i click between versions here to see the video at the top"). A version on the card plays from the card's own copy,
 * with its comments a press away; one in Drive plays from Drive; a new one has Confirm / Not this right under it.
 */
function Player({ item, s, entry, info, rowById, beforeGrade, onEntry }: {
  item: ContentItem; s: Stack; entry: Stack['entries'][number]; info: { file: ReturnType<typeof currentFiles>[number] | null | undefined; pending: DriveSeen[]; next: { words: string; tone: NextTone } }
  rowById: Map<string, DriveSeen>; beforeGrade: Set<string>; onEntry: (key: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  // the player plays our encoder's small copy when there is one, never the master beside it (23 Nov 2026)
  const copies = useTable<EncodeJob>('encode_jobs')
  const distinct = [...s.entries].filter(e => !e.sameAsEarlier)
  const row = entry.source === 'drive' ? rowById.get(entry.key.slice(2)) ?? null : null
  // the version chosen plays its own file; the newest is the card's current one
  const cardFile = entry.source === 'card' ? (entry.file ?? info.file) : null
  const offer = row && info.pending.some(p => p.id === row.id) ? row : null
  const answer = async (action: 'confirm' | 'ignore') => {
    setBusy(action)
    try {
      const res = await fetch(`/api/editor-preview/${item.id}/accept`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, seen_ids: action === 'confirm' && offer ? [offer.id] : info.pending.map(p => p.id) }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not do that')
      toast.success(action === 'confirm' ? 'Added — it copies onto the card now' : 'Set aside — it won’t be offered again')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not do that') } finally { setBusy(null) }
  }
  const why = ((row?.scan as { reasons?: string[] } | null)?.reasons ?? []).slice(0, 3)
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_1fr]">
      <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-inner bg-black">
        {cardFile?.url
          ? <video ref={videoRef} key={cardFile.url} src={copies.loading ? undefined : playableUrl(cardFile.url, copies.rows)} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" />
          : row
            ? <iframe key={row.drive_file_id} src={`https://drive.google.com/file/d/${row.drive_file_id}/preview`} title={entry.name} allow="fullscreen" allowFullScreen className="aspect-[9/16] w-full border-0" />
            : <div className="flex aspect-[9/16] items-center justify-center p-6 text-center text-[13px] text-white/70">{entry.source === 'other' ? `This version is on “${entry.otherCard}”` : 'No preview'}</div>}
      </div>
      {/* THE TIMELINE (the owner, 22 Oct 2026: "it should be wherever we drag it not fixed points") — a card video
          seeks; a Drive one shows its pictures */}
      {/* the standard player only — one set of controls, the same on every video (the owner, 22 Oct 2026: "things are
          inconsistent why is there a custom player action"); the picture under the cursor lives on the tiles */}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div>
          <h2 className="text-[20px] font-semibold leading-tight">{s.title}</h2>
          <span className={`mt-1.5 inline-block rounded-full px-2.5 py-1 text-[12px] font-semibold ${TONES[info.next.tone]}`}>{info.next.words}</span>
        </div>
        {/* the versions, to click between */}
        <div role="tablist" aria-label="Versions" className="flex flex-wrap gap-1.5">
          {[...s.entries].reverse().filter(e => !e.sameAsEarlier).map(e => (
            <button key={e.key} type="button" role="tab" aria-selected={e.key === entry.key} onClick={() => onEntry(e.key)}
              className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ${e.key === entry.key ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
              {e.label}{e.graded ? ' · Graded' : ''}{versionWhere(e, rowById)}
            </button>
          ))}
        </div>
        <p className="truncate text-[13px] text-muted-foreground">{entry.name}{row && beforeGrade.has(row.id) ? ' — not a grade (a new cut goes back through editing first)' : ''}</p>
        {/* the same file saved under other names is this version — named, so nothing looks missing (the owner,
            22 Oct 2026: "new menu medley final is not there?") */}
        {(() => {
          const twins = s.entries.filter(e => e.label === entry.label && e.key !== entry.key && !e.graded).map(e => e.name.slice(e.name.lastIndexOf('/') + 1))
          return twins.length ? <p className="text-[12px] text-muted-foreground">Also saved as: {twins.join(', ')} — the same file, byte for byte</p> : null
        })()}
        {/* SIDE BY SIDE = the compare page, every version on the card next to each other with their comments (the owner,
            22 Oct 2026: "its suppose to open a new page to leave comments") */}
        {(() => {
          const onCard = distinct.filter(e => e.source === 'card' && e.file)
          const inDrive = distinct.filter(e => e.source === 'drive')
          if (distinct.length < 2) return null
          return (
            <div className="flex flex-col gap-1">
              {onCard.length >= 2
                ? <Link href={`/dashboard/editor/${item.id}/compare?f=${encodeURIComponent(onCard.map(e => `${e.file!.id}@${e.file!.version}`).join(','))}`}
                    className="inline-flex w-fit items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] font-semibold text-background">
                    Side by side with comments — {onCard.length} versions
                  </Link>
                : <span className="inline-flex w-fit items-center rounded-full border border-dashed border-border px-4 py-2 text-[13px] text-muted-foreground">Side by side with comments</span>}
              {inDrive.length > 0 && (
                <span className="text-[12px] text-muted-foreground">
                  {inDrive.map(e => e.label).join(', ')} {inDrive.length === 1 ? 'is' : 'are'} in the editor’s Drive, not on the card yet.
                </span>
              )}
            </div>
          )
        })()}
        {cardFile && (
          <Link href={reviewPath(item.id, cardFile.id, cardFile.name)} className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border px-4 py-2 text-[13px] font-semibold hover:bg-muted">
            Comments on this video
          </Link>
        )}
        {/* no AI any more (the owner, 22 Oct 2026) — its reasoning is not shown */}
        {false && why.length > 0 && (
          <details className="text-[12px] text-muted-foreground">
            <summary className="cursor-pointer font-semibold">Why the AI put it here</summary>
            <ul className="mt-1 list-disc pl-5">{why.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </details>
        )}
      </div>
      {offer && (
        <div className="flex flex-wrap items-center gap-2 rounded-inner border border-accent-amber bg-tint-amber/40 p-3 md:col-span-2">
          <span className="min-w-0 flex-1 text-[13px]">{(offer.scan as { copy_failed?: boolean } | null)?.copy_failed
            ? <><b>Not on the card yet.</b> The video is fine — Drive wouldn’t let us copy it for a while. Add it again to try once more.</>
            : offer.item_id !== item.id
              ? <><b>New cut found in another card’s Drive.</b> Add it here as {entry.label}?</>
              : <><b>New in Drive.</b> Add it to the card as {entry.label}?</>}</span>
          <Button size="sm" disabled={!!busy} onClick={() => void answer('confirm')} className="h-9 rounded-full px-4 text-[13px] font-semibold">
            <Check className="mr-1 h-3.5 w-3.5" aria-hidden />{busy === 'confirm' ? 'Adding…' : 'Add to the card'}
          </Button>
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void answer('ignore')} className="h-9 rounded-full px-4 text-[13px] font-semibold">Not this</Button>
        </div>
      )}
    </div>
  )
}

/** NEW IN DRIVE — what the minute check found, and what the AI made of it */
function Inbox({ item, rows }: { item: ContentItem; rows: DriveSeen[] }) {
  const open = rows.filter(r => (OPEN_STATES as string[]).includes(r.state)).sort((a, b) => b.first_seen_at.localeCompare(a.first_seen_at))
  const done = rows.filter(r => !(OPEN_STATES as string[]).includes(r.state) && r.state !== 'footage')
  // camera originals and footage are never cuts: one line, not a list (live, 21 Oct 2026: a card full of MXF rows)
  const footage = rows.filter(r => r.state === 'footage')
  const scanning = open.filter(r => r.state === 'new' || r.state === 'scanning').length
  const rule = stageRule(item.status)
  return (
    <section className="rounded-card border border-border bg-surface p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold"><Sparkles className="h-4 w-4 text-accent-blue" aria-hidden /> Every file the AI checked</h2>
        <AiScanning n={scanning} />
      </header>
      <p className="mb-4 text-[13px] text-muted-foreground">
        {rule.who === 'editor' ? 'New or changed files are offered to the editor.' : rule.who === 'colourist' ? 'New files are offered to the colourist as graded versions.' : rule.why}
      </p>
      {open.length === 0 && <p className="text-[14px] text-muted-foreground">Nothing new in this card’s Drive links.</p>}
      <ul className="flex flex-col gap-2">
        {open.map(r => <SeenRow key={r.id} r={r} item={item} />)}
      </ul>
      {footage.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">{footage.length} shoot footage {footage.length === 1 ? 'file' : 'files'} skipped — camera files are never versions</summary>
          <p className="mt-2 text-[12px] text-muted-foreground">{[...new Set(footage.map(r => r.path))].join(' · ')}</p>
        </details>
      )}
      {done.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[13px] font-semibold text-muted-foreground">Already handled ({done.length})</summary>
          <ul className="mt-2 flex flex-col gap-1.5">{done.map(r => <SeenRow key={r.id} r={r} item={item} quiet />)}</ul>
        </details>
      )}
    </section>
  )
}

function SeenRow({ r, item, quiet }: { r: DriveSeen; item: ContentItem; quiet?: boolean }) {
  const scan = (r.scan ?? null) as {
    kind?: CutKind; asset?: string | null; confidence?: number; reasons?: string[]; ask?: boolean; model?: string; error?: string
    steps?: Record<string, string>; frames?: (string | null)[]; duration_ms?: number
    compared?: { asset: string; name: string; sound: number | null; lengthGapMs: number | null; colourShift: number | null }[]
  } | null
  const target = scan?.asset ? currentFiles(item).find(f => assetIdOf(f) === scan.asset) : null
  const busy = r.state === 'new' || r.state === 'scanning'
  const scannable = ['new', 'scanning', 'scanned', 'locked', 'failed'].includes(r.state) && !quiet
  const [again, setAgain] = useState(false)
  const rescan = async () => {
    setAgain(true)
    try {
      const res = await fetch('/api/editor-preview/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seen_id: r.id }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not scan it')
      toast.success('Queued for the AI — watch the steps light up')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not scan it') } finally { setAgain(false) }
  }
  const duration = scan?.duration_ms ?? r.duration_ms
  return (
    <li className={`flex flex-col gap-2 rounded-inner border p-3 ${scan?.ask && !busy ? 'border-accent-amber' : 'border-border'} ${quiet ? 'bg-background/50' : 'bg-background'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[14px] font-semibold" title={r.path}>{r.path}</span>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold ${busy ? 'bg-accent-blue/15 text-accent-blue-deep' : r.state === 'locked' ? 'bg-muted text-muted-foreground' : r.state === 'scanned' ? 'bg-tint-amber' : r.state === 'failed' ? 'bg-tint-red' : 'bg-muted'}`}>
          {busy && <Sparkles className="h-3 w-3 animate-pulse" aria-hidden />}{r.state === 'locked' && <Lock className="h-3 w-3" aria-hidden />}
          {STATE_WORDS[r.state as SeenState] ?? r.state}
        </span>
      </div>
      <span className="text-[12px] text-muted-foreground">
        {[r.size ? formatBytes(r.size) : null, duration ? `${(duration / 1000).toFixed(1)}s` : null, r.width && r.height ? `${r.width}×${r.height}` : null, `found ${new Date(r.first_seen_at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(' · ')}
      </span>
      {scannable && (busy || scan?.steps) && <ScanSteps state={r.state} steps={scan?.steps} />}
      {scan?.frames?.some(Boolean) && (
        <div className="flex gap-1.5 overflow-x-auto" aria-label="Frames the AI looked at">
          {scan.frames.map((u, i) => u ? <img key={i} src={u} alt={`Frame ${i + 1}`} className="h-16 w-auto rounded-md border border-border object-cover" /> : null)}
        </div>
      )}
      {scan?.kind && (
        <div className="flex flex-col gap-1 rounded-md bg-muted/60 p-2.5">
          <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
            <Sparkles className="h-3.5 w-3.5 text-accent-blue" aria-hidden />
            <b>{KIND_WORDS[scan.kind]}</b>{target ? <> of <b>{target.name}</b></> : null}
            {typeof scan.confidence === 'number' && <span className="text-muted-foreground">· {Math.round(scan.confidence * 100)}% sure</span>}
            {scan.ask && <span className="rounded-full bg-tint-amber px-2 py-0.5 text-[11px] font-semibold">Check this one</span>}
          </span>
          {scan.reasons?.length ? <span className="text-[12px] text-muted-foreground">{scan.reasons.join(' · ')}</span> : null}
          {scan.model && <span className="text-[11px] text-muted-foreground">Decided by {scan.model === 'measures only' ? `the measures alone — the AI wasn’t reached${(scan as { ai_error?: string }).ai_error ? ` (${(scan as { ai_error?: string }).ai_error})` : ''}` : `AI (${scan.model}) checked against the measures`}</span>}
        </div>
      )}
      {scan?.compared?.length ? (
        <details className="text-[12px]">
          <summary className="cursor-pointer font-semibold text-muted-foreground">Checked against {(scan as { checked?: number }).checked ?? scan.compared.length} {((scan as { checked?: number }).checked ?? scan.compared.length) === 1 ? 'video' : 'videos'} — the closest {scan.compared.length} (not matches)</summary>
          <ul className="mt-1 flex flex-col gap-0.5">
            {scan.compared.map(c => (
              <li key={c.asset} className="text-muted-foreground">
                <b className="text-foreground">{c.name}</b> — sound {c.sound === null ? '—' : `${Math.round(c.sound * 100)}%`} · length {c.lengthGapMs === null ? '—' : c.lengthGapMs <= 150 ? 'same' : `${(c.lengthGapMs / 1000).toFixed(1)}s off`} {c.lengthGapMs !== null && c.lengthGapMs <= 150 && c.colourShift !== null ? ` · colour ${c.colourShift >= 6 ? 'changed' : 'same'}` : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {scan?.error && <span className="text-[12px] text-accent-red-deep">{scan.error}</span>}
      {r.state === 'locked' && !quiet && <span className="flex items-center gap-1 text-[12px] text-muted-foreground"><Hourglass className="h-3 w-3" aria-hidden />{stageRule(item.status).why}</span>}
      {(r.state === 'failed' || r.state === 'new' || (r.state === 'scanning' && Date.now() - Date.parse(String((scan as { started_at?: string } | null)?.started_at ?? r.updated_at)) > 6 * 60_000)) && !quiet && (
        <Button variant="outline" size="sm" className="self-start" disabled={again} onClick={rescan}>{again ? 'Scanning…' : r.state === 'failed' ? 'Scan again' : 'Scan now'}</Button>
      )}
    </li>
  )
}

/** THE DRIVE LINKS — every link the card was given, and when each was last read */
function Sources({ item, rows, now }: { item: ContentItem; rows: DriveSource[]; now: number }) {
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/editor-preview/${item.id}/sources`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not add that link')
      setLink('')
      toast.success('Link added — it’s read on the next check')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not add that link') } finally { setBusy(false) }
  }
  return (
    <aside className="flex flex-col gap-3 self-start rounded-card bg-tint-blue p-5">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold"><FolderOpen className="h-4 w-4" aria-hidden /> Drive links</h2>
      <p className="text-[13px] text-muted-foreground">Any link — a master folder with subfolders, the colourist’s own, a new one for the next version. Only read, never changed.</p>
      {rows.length === 0 && <p className="text-[14px]">No links yet.</p>}
      <ul className="flex flex-col gap-2">
        {rows.map(s => (
          <li key={s.id} className="flex flex-col gap-0.5 rounded-inner bg-background p-3">
            <a href={s.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 truncate text-[13px] font-semibold hover:underline">
              <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden />{s.kind === 'folder' ? 'Folder' : 'File'} · {s.drive_id.slice(0, 10)}… <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
            </a>
            <span className="text-[12px] text-muted-foreground">{agoWords(s.last_checked_at, now)}{typeof s.file_count === 'number' ? ` · ${s.file_count} files` : ''}</span>
            {s.last_error && <span className="text-[12px] text-accent-red-deep">{s.last_error}</span>}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input value={link} onChange={e => setLink(e.target.value)} placeholder="Paste a Google Drive link" aria-label="Add a Drive link" className="bg-background" />
        <Button onClick={add} disabled={busy || !link.trim()}>Add</Button>
      </div>
    </aside>
  )
}
