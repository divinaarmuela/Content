'use client'

import { driveHandInsOf, submitWaitsWords, lastCutPerVersion, pendingHandIn } from '../../lib/drive-handin-core'
import { useEffect, useMemo, useRef, useState } from 'react'
import CardDriveUpload, { type CardUploadHandle } from '../editor/[id]/CardDriveUpload'
import { createPortal } from 'react-dom'
import { deleteRefusal } from '../../lib/card-upload-core'
import { ManagerActions } from './CardAnswers'
import { toast } from 'sonner'
import { isMarkedDone, mayMarkDone } from '@/app/lib/done-core'
import { AlertTriangle, Check, ExternalLink, FolderDown, Pencil, Upload, X } from 'lucide-react'
import { DriveHandInDialog, DriveHandInStatus } from './DriveHandIn'
import { seesClientWords, visibleComments } from '../../lib/comment-access-core'
import JobComments from './JobComments'
import { managesClients, personLabel, type Role } from '../../lib/identity-core'
import { Button } from '@/components/ui/button'
import { useRow, useTable } from '@/lib/db-client'
import type { Batch, Client, ClientContact, ContentItem, ItemComment, TeamUser, TeamUserClient, WorkKind, WorkflowActivity } from '@/lib/db-types'
import Chip from '../ui/Chip'
import { PRIORITIES, PRIORITY_LABELS, priorityChip, priorityOf, type Priority } from '../../lib/priority-core'
import { useRole } from '../useRole'
import BrandCard from '../production/BrandCard'
import BrandPanel from '../clients/[id]/BrandPanel'
import CardTabs, { tabPanel, useCardTab } from './CardTabs'
import FilesToWorkFrom from './FilesToWorkFrom'
import DriveFolderFiles from './DriveFolderFiles'
import Link from 'next/link'
import { readRawAssets } from '../../lib/raw-assets-core'
import { reviewPath } from '../../lib/video-review-core'
import { driveTargetOf, finishedEditOf, linkKindOf } from '../../lib/card-link-core'
import { assetHistory, assetIdOf, currentFiles, finalFilesForRound, finalFilesOf, handsInFiles, hasFinishedWork, mayReplaceAsset, needsAdoption, stillToReplace, withFinalFiles, withReplacement, withRetired, withoutFinalFile, withAssetMoved } from '../../lib/final-files-core'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { clipApprovalsOf } from '../../lib/clip-approvals-core'
import { withoutRepeatedNotes } from '../../lib/card-comment-core'
import { shownRound, handInRound, nextRoundWords, roundOf, versionLabel } from '../../lib/edit-round-core'
import { earlierLinkVersions } from '../../lib/card-link-core'
import { uploadFiles } from '../uploadQueue'
import { kindOf } from '../../lib/files-core'
import { pullId, pullInFlight, pullProgress } from '../../lib/drive-pull-core'
import type { DrivePull } from '@/lib/db-types'
import { shootCardId } from '../../lib/deliverable-group-core'
import { cardUsesPlan } from '../../lib/editor-sop-core'
import { cardPeople } from '../../lib/card-people-core'
import { channelSpecs, PLATFORM_MEDIA } from '../../lib/media-fit-core'
import type { Platform } from '../../lib/publish-core'
import { historyLines, type HistoryJob, HISTORY_PREVIEW, NO_HISTORY } from '../../lib/card-history-core'
import { DEFAULT_TZ, formatInZone } from '../../lib/timezone-core'
import { flagsOf } from '../../lib/card-flag-core'
import {
  EDITOR_LANES, NOT_GIVEN, QC_CHECKLIST, DESIGN_QC_CHECKLIST,
  briefRowsFor, handoverState, planMissingWords, planReadState, qcComplete, qcDoneFor, reviewWords, reviewerNameOf, showsHandover, workFrom,
} from '../../lib/editor-sop-core'
import { columnOf } from '../../lib/board-core'
import { handedToScheduler } from '../../lib/workflow-core'
import { handedToWords } from '../../lib/board-view-core'
import { needsColourGrade } from '../../lib/colour-grade-core'
import Explained from './Explained'
import { JOB_HELP } from '../../lib/job-help-core'
import { usesMakerDrawer } from '../../lib/card-sheet-core'

/**
 * THE EDITOR'S CARD, IN THE ORDER THE VIDEO EDITORS SOP READS (11 Sep 2026,
 * the owner: "do what's from that doc" — nothing else):
 *
 *   1. Before you start   §2  confirm the brief: objective, deliverables,
 *                             platform specs, deadline; shot list, notes,
 *                             brand guidelines, previous edits
 *   2. Work from          §1  the Dropbox folder in; finals to Drive
 *   3. Your finished edit §1  the Drive or Dropbox link to the final —
 *                             nothing else (the owner, 14 Sep 2026)
 *   4. Quality check      §4  the seven checks, then submit
 *   5. Handover           §5  three ticks once approved
 *   7. What happened          the card's own history
 *
 * Every section is drawn always; an empty one says so in a line rather than
 * vanishing (the render lesson of 11 Sep 2026). Nothing the SOP does not
 * give an editor is here: handing on, the kind of work, the client's own
 * settings and links are the manager's.
 */

/** the only folder URL form Drive publishes (gdrive-core.folderUrl, kept out
 *  of the browser bundle) */
const folderUrl = (folderId: string) => `https://drive.google.com/drive/folders/${folderId}`

const H2 = 'text-[12px] font-semibold uppercase tracking-wide text-muted-foreground'
const primaryBtn = 'h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90 disabled:opacity-50'
const outlineBtn = 'inline-flex h-11 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted disabled:opacity-50'
const ghostBtn = 'h-11 rounded-full px-4 text-[14px] font-semibold'
const field = 'min-h-11 rounded-inner border border-border bg-surface px-3 text-[14px] font-normal'

const ED_TABS = ['comments', 'brief', 'work', 'brand', 'history'] as const
export type EditorPanel = (typeof ED_TABS)[number]

export default function EditorCardDrawer({ id, onClose, hideFolderFiles = false, simple = false, panel, onPanel, actionsSlot = null }: {
  id: string
  onClose: () => void
  /** the card's own page draws the folder's files itself, wide (15 Sep 2026) */
  hideFolderFiles?: boolean
  /** THE JOB'S OWN PAGE, AS THE APPROVED MOCKUP (24 Dec 2026): this draws the comments card; Details and Brand open over
   *  the page when `panel` says so, and the maker's own buttons go up into the page's one row (`actionsSlot`) */
  simple?: boolean
  panel?: EditorPanel
  onPanel?: (k: EditorPanel) => void
  actionsSlot?: HTMLElement | null
}) {
  const { me } = useRole()
  const { row: item } = useRow<ContentItem>('content_items', id)
  // THE VERSION NUMBER IS THE CLIENT'S (30 Sep 2026, edit-round-core.versionLabel): every label on this screen reads a
  // round as the client's version — "Version 1 · draft 2" for re-work before the client has it
  const roundLabel = (r: number) => versionLabel(item as never, r)
  // the card's kind of work — the raw row carries only the id, and the
  // Designer's upload hangs off the graphics kind (17 Sep 2026)
  const { row: kind, loading: kindLoading } = useRow<WorkKind>('work_kinds', item?.work_kind_id ?? null)
  const byItem = useMemo(() => ({ item_id: id }), [id])
  const byEntity = useMemo(() => ({ entity_id: id }), [id])
  const { rows: activity } = useTable<WorkflowActivity>('workflow_activity', { by: byEntity })
  const { rows: team } = useTable<TeamUser>('team_users')
  // the card's comments, and who runs the client — the one box below writes
  // to the account manager (the owner, 13 Sep 2026: "currently there is no
  // same tab chat for editor")
  const { rows: comments } = useTable<ItemComment>('item_comments', { by: byItem })
  const byClient = useMemo(() => ({ client_id: item?.client_id ?? '' }), [item?.client_id])
  const { rows: clientLinks } = useTable<TeamUserClient>('team_user_clients', { by: byClient })
  // whom the work is for — one of the client's people, or the business (15 Sep 2026)
  const { rows: clientPeople } = useTable<ClientContact>('client_contacts', { by: byClient })
  const managers = useMemo(() => {
    const ids = new Set(clientLinks.map(l => l.team_user_id))
    return team.filter(u => ids.has(u.id) && managesClients(u.role) && u.active_status !== false)
  }, [clientLinks, team])
  const thread = useMemo(() => {
    if (!me) return [] as ItemComment[]
    return visibleComments(me.role as Role, me.id, comments.map(c => ({
      ...c, visibility: String(c.visibility ?? 'internal'), assigned_to: c.assigned_to ?? null, parent_id: c.parent_id ?? null,
    })) as unknown as (ItemComment & { visibility: string; assigned_to: string | null; parent_id: string | null })[])
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  }, [comments, me])
  // EVERY COMMENT IN ONE LIST, EACH SAYING ITS VIDEO AND VERSION (the owner, 24 Dec 2026: "i thought we would know the
  // comments too which video its comment and which version right"). From 16 Sep the clips' comments were only a count
  // and a link here. A note that only repeats a clip's comment is still drawn once, on the clip (22 Sep 2026).
  const said = useMemo(() => withoutRepeatedNotes(thread as { body?: string | null; video_file_id?: string | null }[]) as typeof thread, [thread])
  const [note, setNote] = useState('')
  // THE CARD IN TABS (21 Sep 2026) — CardTabs.tsx says why; the sections below are where they were
  const [ownTab, setOwnTab] = useCardTab('job', ED_TABS, 'comments')
  const tab = simple ? panel ?? 'comments' : ownTab
  const setTab = (k: EditorPanel) => (simple ? onPanel?.(k) : setOwnTab(k))
  const setTabNow = useRef(setTab); setTabNow.current = setTab
  // Details holds the brief, the work and the history together; the brand is its own
  const on = (k: EditorPanel) => (simple && !['comments', 'brand'].includes(k) ? !['comments', 'brand'].includes(tab) : tab === k)
  useEffect(() => {
    if (!simple || tab === 'comments') return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setTabNow.current('comments') }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [simple, tab])
  const [sendingNote, setSendingNote] = useState(false)
  const [toClient, setToClient] = useState(false)
  const isManager = me?.role === 'account_manager' || me?.role === 'super_admin'
  const sendNote = async () => {
    const text = note.trim()
    if (!text || !item) return
    setSendingNote(true)
    try {
      // tagged to the first account manager; the rest are named in the text
      // so the same tag rule reaches them
      // a manager writes a note for the team, or a reply the client sees;
      // the maker's note is tagged to the first account manager and names
      // the rest (the owner, 13 Sep 2026: "I'm the account manager, why am
      // I seeing write to me")
      const [first, ...rest] = isManager ? [] : managers
      const mentions = rest.map(m => `@${m.name || m.email}`).join(' ')
      const res = await fetch(`/api/production/items/${item.id}/comments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: mentions ? `${text} ${mentions}` : text,
          visibility: isManager && toClient ? 'client' : 'internal',
          ...(first ? { assigned_to: first.id } : {}),
        }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'Could not send')
      setNote('')
      toast.success(isManager
        ? (toClient ? `Replied — ${client?.name ?? 'the client'} sees it on their portal` : 'Note added')
        : managers.length > 0 ? `Sent — ${managers.map(m => m.name || m.email).join(', ')} will be told` : 'Sent to the team')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send')
    } finally {
      setSendingNote(false)
    }
  }
  const { row: shoot } = useRow<Batch>('batches', item?.batch_id ?? null)
  const { row: client } = useRow<Client>('clients', item?.client_id ?? null)
  const zone = client?.timezone || DEFAULT_TZ
  const nameOf = (uid: string | null | undefined) => team.find(u => u.id === uid)?.name ?? null
  const when = (iso: string) => formatInZone(iso, zone, 'full') ?? iso

  const [working, setWorking] = useState<string | null>(null)

  // no "N of M finals in" (the owner, 14 Sep 2026): editors hand in a Drive or
  // Dropbox link, not a count of files

  /* ── flags off the history ── */
  const flags = useMemo(() => flagsOf(activity as never, me?.id ?? ''), [activity, me?.id])
  const ackRow = useMemo(() => activity.find(a => a.action === 'acknowledged' && a.actor_id === item?.owner_id) ?? null, [activity, item?.owner_id])

  const post = async (path: string, body: Record<string, unknown>, said: string, what = said, method: 'POST' | 'PATCH' = 'POST') => {
    setWorking(what)
    try {
      const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(json?.error ?? json?.problems?.[0] ?? 'That did not work'))
      toast.success(said)
      return json
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not work')
      return null
    } finally {
      setWorking(null)
    }
  }
  const flag = (body: Record<string, unknown>, said: string) => post(`/api/production/items/${id}/flag`, body, said)
  // EDIT THE CARD (the owner, 16 Sep 2026: "my editor just added his cards and
  // he wants to change the info on the card"): the title, the due date and
  // what needs doing, for whoever holds the card or a manager — the PATCH
  // route already lets exactly those people in
  const [editing, setEditing] = useState(false)
  const [eTitle, setETitle] = useState('')
  const [eDue, setEDue] = useState('')
  const [eBrief, setEBrief] = useState('')
  const [ePriority, setEPriority] = useState<Priority>('normal')
  const openEdit = () => {
    if (!item) return
    setEPriority(priorityOf(item))
    setETitle(String(item.title ?? ''))
    setEDue(item.due_date ? String(item.due_date).slice(0, 10) : '')
    setEBrief(String((item as { brief?: string | null }).brief ?? ''))
    setEditing(true)
  }
  const saveEdit = async () => {
    const title = eTitle.trim()
    if (!title) { toast.error('Give the card a name'); return }
    const ok = await post(`/api/production/items/${id}`, { title, due_date: eDue || null, brief: eBrief.trim() || null, priority: ePriority }, 'Card updated', 'Saving the card', 'PATCH')
    if (ok) setEditing(false)
  }

  /* ── NO FILES ON THE EDITOR'S CARD (the owner, 14 Sep 2026: "the editor
     card should not have the files — only a Drive or Dropbox link"): the
     work is the link; files a card carries from before are not drawn here ── */

  // NO DRIVE PICKER (the owner, 14 Sep 2026: "they have to upload their own
  // Drive from review, not pick from the existing Drive"): the editor hands
  // in a file, or their own Dropbox / Drive link — the Source files box below

  /* ── source files ── */
  // the box holds the finished edit only — never the folder to work from, which
  // would read as version 1 the moment somebody pressed Save (16 Sep 2026)
  const finishedUrl = item ? (finishedEditOf(item as never)?.url ?? '') : ''
  // FINISHED FILES (the Designer page, 17 Sep 2026): a graphics card hands in
  // files, not a link — uploaded onto the card, stamped with the round
  const filesCard = item ? handsInFiles({ ...item, work_kinds: (item as { work_kinds?: { slug?: string } | null }).work_kinds ?? kind } as never) : false
  // A DESIGNER UPLOADS (the owner, 17 Sep 2026: "for designers it's files, not Drive links"; 1 Oct 2026: "why is it
  // Google Drive on the designer page for submission"). The Drive hand-in is the editors'; a graphics card uploads
  const designCard = ((item as { work_kinds?: { slug?: string } | null } | null)?.work_kinds?.slug ?? (kind as { slug?: string } | null)?.slug ?? '') === 'graphics'
  const uploadInput = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState<string | null>(null)
  // THE CARD'S OWN DRIVE FOLDER (card-upload-core.ts): on a client whose cards upload into Drive, the uploader below
  // takes the place of the Drive-link hand-in and the plain upload, and every file can be replaced at any stage
  const cardUpload = useRef<CardUploadHandle | null>(null)
  const [filedAt, setFiledAt] = useState<string | null>(null)
  // A VIDEO CARD UPLOADS INTO ITS DRIVE FOLDER FROM THE START — never the old upload while the uploader is still asking
  // (live, 25 Oct 2026: Justin's October Video went on through "Upload instead", into our storage only, no Drive folder)
  const [filingAnswer, setDriveFiling] = useState<boolean | null>(null)
  // A DESIGN CARD TOO (the owner, 27 Nov 2026: "on designer why does version 1 get uploaded in drive only when the
  // version 1 gets replaced"). It used to start on the old upload — our storage only — while Replace went through the
  // Drive uploader, so a graphics card's Version 1 reached Drive only as somebody's replacement (checked on a real
  // card: three V1 files in storage only, their one replacement in Drive). Every card now starts on the uploader;
  // the old upload is what is left when the server says this client's cards do not file into Drive.
  const driveFiling = filingAnswer ?? true
  // Replace pressed on a video's picture on the card page: the new cut comes here, to the uploader
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ assetId: string; name: string; file: File }>).detail
      if (!d || !cardUpload.current) return
      // the job's own page shows the upload over the comments, so nothing has to open
      if (!simple) setTab('work')
      cardUpload.current.replace(d.assetId, d.name, d.file)
      setTimeout(() => document.getElementById('card-upload')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    }
    window.addEventListener('card-replace', on)
    return () => window.removeEventListener('card-replace', on)
  })
  // DELETE A FILE (the owner, 25 Oct 2026: "we can delete the files there and reflect in drive too") — asked once, here
  // in the list; Delete on a video's picture on the card page opens the same question
  const [deleting, setDeleting] = useState<string | null>(null)
  // POST THESE (the owner, 26 Oct 2026: "I just want the videos/images to be post not the card"): files picked on the card,
  // approved or not, go to Post approval as posts — for me, or handed to someone who schedules
  const [postPick, setPostPick] = useState<string[] | null>(null)
  const [postTo, setPostTo] = useState<string>('')
  // on the job's own page the videos are the cards beside this, so the plain list opens only when asked for
  const [filesOpen, setFilesOpen] = useState(false)
  const showFiles = !simple || filesOpen || postPick !== null || deleting !== null
  const [postTogether, setPostTogether] = useState(false)
  // "Post the approved ones…" on the card page: the picker opens here with them ticked
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ fileIds: string[] }>).detail
      if (!d) return
      setTab('work'); setPostPick(d.fileIds ?? []); setPostTo(me?.id ?? '')
      setTimeout(() => document.querySelector('[data-post-pick]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    }
    window.addEventListener('card-post-pick', on)
    return () => window.removeEventListener('card-post-pick', on)
  })
  const posters = team.filter(u => u.active_status !== false && ['scheduler', 'super_admin', 'account_manager'].includes(String(u.role)))
  const makePosts = async () => {
    if (!item || !postPick?.length) return
    setWorking('Sending to Post approval')
    try {
      const res = await fetch(`/api/production/items/${item.id}/make-posts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_ids: postPick, to: postTo || me?.id, together: postTogether }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not make the posts')
      const who = postTo && postTo !== me?.id ? (team.find(t => t.id === postTo)?.name ?? 'them') : 'you'
      toast.success(j.made === 0 ? 'Those posts are already in Post approval' : `${j.made} ${j.made === 1 ? 'post' : 'posts'} in Post approval for ${who}`)
      setPostPick(null)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not make the posts') } finally { setWorking(null) }
  }
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ fileId: string }>).detail
      if (!d?.fileId) return
      setTab('work'); setDeleting(d.fileId)
      setTimeout(() => document.querySelector(`[data-file="${d.fileId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    }
    window.addEventListener('card-delete', on)
    return () => window.removeEventListener('card-delete', on)
  })
  const deleteFile = async (fid: string) => {
    if (!item) return
    setWorking('Deleting the file')
    try {
      const res = await fetch(`/api/production/items/${item.id}/drive-upload`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', file_id: fid }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Could not delete it')
      toast.success(j.drive === 'binned' ? `${j.name} deleted — and moved to Drive’s bin` : j.drive === 'failed' ? `${j.name} is off the card — Drive would not bin its copy` : `${j.name} deleted`)
      setDeleting(null)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete it') } finally { setWorking(null) }
  }
  const addFinalFiles = async (picked: File[]) => {
    if (!item || picked.length === 0) return
    setUploading(`Uploading ${picked.length} ${picked.length === 1 ? 'file' : 'files'}`)
    try {
      const landed = await uploadFiles(picked, { purpose: 'social' }).done
      const next = withFinalFiles(finalFilesOf(item as never), landed.map(({ file, url }) => ({ name: file.name, url, mime: file.type, size: file.size })), handInRound(item as never), me?.id ?? null, new Date().toISOString())
      const ok = await post(`/api/production/items/${id}`, { final_files: next }, `${landed.length} ${landed.length === 1 ? 'file' : 'files'} added as ${roundLabel(handInRound(item as never))}`, 'Saving the files', 'PATCH')
      if (!ok) throw new Error('Could not save the files')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setUploading(null)
      if (uploadInput.current) uploadInput.current.value = ''
    }
  }
  // THE UPLOAD POPUP (the owner, 22 Sep 2026: "when uploading version 1, a popup — upload the file instead of
  // a Drive link"): pick, see what was picked, upload. The files land on the card, each one its own asset.
  const [uploadOpen, setUploadOpen] = useState(false)
  // HAND IN FROM GOOGLE DRIVE (the owner, 30 Sep 2026: "make sure the card supports Drive link submission from now
  // on, instead of files"): the way a version is handed in; the upload stays as the fallback (drive-handin-core.ts)
  const [driveOpen, setDriveOpen] = useState(false)
  // A LINK CARD SENT BACK: its copied clips become its files, once, so one can be replaced (final-files-core.ts)
  const adoptTried = useRef<string | null>(null)
  useEffect(() => {
    if (!item || !(me?.id === item.owner_id || me?.role === 'super_admin' || me?.role === 'account_manager') || adoptTried.current === item.id) return
    // every Drive hand-in becomes files, not only a card's first (24 Sep 2026) — the server takes in whatever copy it has not yet
    adoptTried.current = item.id
    void fetch(`/api/production/items/${item.id}/adopt-clips`, { method: 'POST' }).catch(() => {})
  }, [item, me?.id, me?.role])
  const [queued, setQueued] = useState<File[]>([])
  const [linkMode, setLinkMode] = useState(false)
  /** a link card handing in files this time — the Drive box is still there, one press away */
  const [fileMode, setFileMode] = useState(false)
  // ONE ASSET REPLACED IN PLACE: the new file takes the asset's slot as the next version; the rest are untouched
  const replaceInput = useRef<HTMLInputElement | null>(null)
  const [replacing, setReplacing] = useState<string | null>(null)
  const replaceAsset = async (assetId: string, file: File | undefined) => {
    if (!item || !file) return
    setUploading(`Uploading the new ${file.name}`)
    try {
      const [landed] = await uploadFiles([file], { purpose: 'social' }).done
      if (!landed) throw new Error('The upload did not finish')
      const next = withReplacement(finalFilesOf(item as never), assetId, { name: file.name, url: landed.url, mime: file.type, size: file.size }, handInRound(item as never), me?.id ?? null, new Date().toISOString())
      const ok = await post(`/api/production/items/${id}`, { final_files: next }, `Replaced — ${roundLabel(handInRound(item as never))} of ${file.name}`, 'Saving the new version', 'PATCH')
      if (!ok) throw new Error('Could not save the new version')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setUploading(null); setReplacing(null)
      if (replaceInput.current) replaceInput.current.value = ''
    }
  }
  // DROPPED FROM THIS VERSION ON (final-files-core.ts): out of the card from the next hand-in; the earlier
  // file and its comments stay; reversible until it is handed in
  const dropAsset = async (assetId: string, back: boolean) => {
    if (!item) return
    await post(`/api/production/items/${id}`, { final_files: withRetired(finalFilesOf(item as never), assetId, back ? null : handInRound(item as never)) }, back ? 'Brought back' : `Dropped from ${roundLabel(handInRound(item as never))} on`, back ? 'Bringing it back' : 'Dropping it', 'PATCH')
  }
  // A CLIP APPROVED ON THE CLIENT'S BEHALF, or taken back — a manager's press (clip-approval route)
  const teamApprove = async (fileId: string, undo: boolean) => {
    if (!item) return
    await post(`/api/production/items/${id}/clip-approval`, { file_id: fileId, decision: undo ? 'undo' : 'approve' }, undo ? 'Approval taken back' : 'Marked approved for the client', undo ? 'Taking it back' : 'Marking it approved')
  }
  // THE ORDER (22 Dec 2026): ↑ ↓ move a piece; the order is the carousel's
  const moveAsset = async (assetId: string, by: -1 | 1) => {
    if (!item) return
    await post(`/api/production/items/${id}`, { final_files: withAssetMoved(finalFilesOf(item as never), assetId, by) }, 'Order saved', 'Moving it', 'PATCH')
  }
  const removeFinalFile = async (fid: string) => {
    if (!item) return
    await post(`/api/production/items/${id}`, { final_files: withoutFinalFile(finalFilesOf(item as never), fid) }, 'Taken off', 'Removing the file', 'PATCH')
  }
  // STILL COPYING IN AT SUBMIT TIME (the owner, 16 Sep 2026: "what happens if
  // you submit for quality check before it finished uploading?"): the submit
  // goes through — the link is the hand-in — and the line under the button
  // says the reviewer sees the files as they land
  const finishedFolderId = driveTargetOf(finishedUrl)?.id ?? null
  const { row: finishedPull } = useRow<DrivePull>('drive_pulls', finishedFolderId && item ? pullId(finishedFolderId, item.id) : null)
  const copyingWords = finishedPull && pullInFlight(finishedPull as never) ? pullProgress(finishedPull as never, Date.now())?.words ?? null : null
  const [source, setSource] = useState(finishedUrl)
  useEffect(() => { setSource(finishedUrl) }, [finishedUrl])
  const sourceCheck = linkKindOf(source)
  /* START THE NEXT VERSION (the owner, 24 Sep 2026: "they just wanna upload version 2 with the new files").
     Without this an editor who re-exported had nowhere to put the new cut: every upload landed on the round
     already handed in, and the screen kept saying Version 1 while they uploaded what they thought was 2. */
  const handedIn = item ? (!!finishedUrl || currentFiles(item as never).length > 0) : false
  const nextRound = item ? nextRoundWords({ item: item as never, handedIn }) : null
  const startNextRound = async () => {
    setWorking('Starting the next version')
    try {
      const res = await fetch(`/api/production/items/${id}/next-version`, { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json?.error ?? 'Could not start the next version')
      toast.success(`${roundLabel(json.round)} started — upload the new files`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not start the next version')
    } finally {
      setWorking(null)
    }
  }
  // FILES TO WORK FROM → VERSION 1 (22 Dec 2026, the owner: "use folder to work from to be submitted as version one",
  // designers and editors): when the files handed over ARE the finished work, one press hands them in
  const useWorkFiles = async () => {
    if (!item) return
    const raw = readRawAssets((item as { raw_assets?: unknown }).raw_assets)
    const folder = (item as { raw_assets_url?: string | null }).raw_assets_url ?? null
    const mimeOf = (n: string) => {
      const e = n.split('.').pop()?.toLowerCase() ?? ''
      return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4' } as Record<string, string>)[e] ?? 'application/octet-stream'
    }
    if (raw.length > 0) {
      const files = withFinalFiles(finalFilesOf(item as never), raw.map(r => ({ name: r.name || r.url.split('/').pop() || 'File', url: r.url, mime: mimeOf(r.name || r.url), size: null })), handInRound(item as never), me?.id ?? null, new Date().toISOString())
      await post(`/api/production/items/${id}`, { final_files: files }, `Handed in as ${roundLabel(handInRound(item as never))}`, 'Handing them in', 'PATCH')
      return
    }
    if (folder) {
      setWorking('Handing it in')
      try {
        const res = await fetch(`/api/production/items/${id}/link`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: folder, final: true }) })
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'Could not hand it in')
        toast.success(`Handed in as ${roundLabel(handInRound(item as never))}`)
      } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not hand it in') } finally { setWorking(null) }
    }
  }
  const saveSource = async () => {
    const url = source.trim()
    setWorking('Saving the link')
    try {
      const res = url
        ? await fetch(`/api/production/items/${id}/link`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, final: true }) })
        : await fetch(`/api/production/items/${id}/link`, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'Could not save the link')
      toast.success(url ? `Saved as ${roundLabel(handInRound(item as never))}` : 'Finished edit link removed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the link')
    } finally {
      setWorking(null)
    }
  }

  /* ── quality check and submit ── */
  const [ticks, setTicks] = useState<string[]>([])
  const [riskOpen, setRiskOpen] = useState(false)
  const [riskNote, setRiskNote] = useState('')
  /** WHERE JOY SHOULD LOOK (Abby, 11 Sep 2026: "the task must have the link
   *  … Canva link and page number for her to go through") — optional when
   *  the final is on the card itself */
  // ABBY'S RULE: the maker's submit goes straight to the quality reviewer
  const submitting = item?.status === 'draft_uploaded' || item?.status === 'revision_required'
  // handed in from Drive and still copying counts as handed in (the folder link's rule, 30 Sep 2026)
  const driveCopying = !!(item && pendingHandIn(item as never))
  const workIn = !!item && (hasFinishedWork(item as never) || driveCopying)
  const submit = async () => {
    if (!submitting) return
    // a designer hands in files, an editor a link — either counts as finished work
    if (!item || !workIn) { toast.error(designCard || driveFiling ? 'Upload the finished files first.' : filesCard ? submitWaitsWords(item) : 'Add the link to your finished edit first'); return }
    const ok = await flag({ kind: 'qc_done', ticks }, 'Quality check recorded')
    if (!ok) return
    const moved = await post(`/api/production/items/${id}/transition`, { to: 'quality_check' }, item?.status === 'revision_required' ? 'Revisions done — the quality reviewer has it' : 'Sent for the quality check', 'Sending')
    if (moved) setTicks([])
  }
  // SKIP THE QUALITY CHECK (the owner, 2 Oct 2026: "make super admin an option skip quality check or go through quality
  // check for the card"). The same two moves a super admin could always make — into the check, then passed — in one
  // press, so everything a pass does still happens: the client's round is frozen, the flagged reviewers are told
  // what went past them, and the history says it was skipped and by whom. Not while Drive files are still copying —
  // a pass never sends the client a card with no files.
  const isSuper = me?.role === 'super_admin'
  const gradeNext = needsColourGrade(((item as { work_kinds?: { slug?: string } | null } | null)?.work_kinds?.slug ?? (kind as { slug?: string } | null)?.slug) ?? null)
  // a SUPER ADMIN chooses where a video edit goes (the owner, 2 Oct 2026: "when they upload they can straight go either to
  // color grade or go with client which puts it in the portal"); everyone else's video edit always goes to colour grade
  const skipCheck = async (straightToClient = false) => {
    if (!submitting || !item || !workIn) return
    if (driveCopying) { toast.error('The files are still copying in from Google Drive — skip the check once they have landed.'); return }
    const into = await post(`/api/production/items/${id}/transition`, { to: 'quality_check' }, 'Skipping the quality check…', 'Sending')
    if (!into) return
    // a video edit skips to colour grade, never past it (docs/COLOUR_GRADE_SPLIT_SPEC.md C1)
    const to = gradeNext && !straightToClient ? 'colour_grade' : item.client_approval_required === false ? 'approved_for_scheduling' : 'client_review'
    const passed = await post(`/api/production/items/${id}/transition`, { to, skip_check: true, note: `Quality check skipped by ${me?.name ?? 'the team'}.` },
      to === 'colour_grade' ? 'Quality check skipped — it is with the colourist now' : to === 'client_review' ? 'Quality check skipped — it is with the client now' : 'Quality check skipped — ready to schedule', 'Sending')
    if (!passed) toast.error('It is in the quality check — pass it from there, or the reviewer will.')
    else setTicks([])
  }
  // …AND A CARD ALREADY WAITING ON THE CHECK (the owner, 8 Dec 2026: "a card was in designer, why can't Manal skip
  // quality check" — Cubiic's December graphics were submitted at 1:16 am and sat there until a super admin passed
  // them at 1:07 pm). The skip only stood beside "Submit for quality check", so once a card was in the check it was
  // gone. It is the second of the two moves above, on its own: the server lends the reviewer's hat for it, and the
  // history says who skipped. The reviewer and a super admin pass it instead; a video edit still goes to colour grade.
  const isReviewer = me?.role === 'super_admin' || me?.role === 'quality_checker' || (me as { quality_reviewer?: boolean | null } | null)?.quality_reviewer === true
  const skipFromCheck = async () => {
    if (!item || item.status !== 'quality_check') return
    if (driveCopying) { toast.error('The files are still copying in from Google Drive — skip the check once they have landed.'); return }
    const to = gradeNext ? 'colour_grade' : item.client_approval_required === false ? 'approved_for_scheduling' : 'client_review'
    await post(`/api/production/items/${id}/transition`, { to, skip_check: true, note: `Quality check skipped by ${me?.name ?? 'the team'}.` },
      to === 'colour_grade' ? 'Quality check skipped — it is with the colourist now' : to === 'client_review' ? 'Quality check skipped — it is with the client now' : 'Quality check skipped — ready to schedule', 'Sending')
  }


  // NOT UNTIL THE CARD'S KIND IS KNOWN (1 Oct 2026, the designer walk): a graphics card drew as a video card for a
  // second or two — "Hand in from Google Drive" and "Audio levels and sync" — before its work kind loaded
  if (!item || (kindLoading && item.work_kind_id && !(item as { work_kinds?: unknown }).work_kinds)) {
    return (
      <div role="status" aria-busy="true" className="flex h-full min-h-[320px] items-center justify-center p-5 text-[14px] text-muted-foreground">Loading…</div>
    )
  }

  const status = String(item.status)
  const column = columnOf(item.status as never)
  const lane = EDITOR_LANES.find(l => l.columns.includes(column)) ?? EDITOR_LANES[0]
  const holder = me?.id === item.owner_id
  // WHO MAY PUT FILES ON THE CARD (the owner, 22 Sep 2026: "can super admins just replace it when it's in
  // progress — I wanna do it"): the holder, or a manager. The server has always allowed a manager
  // (item-edit-core canEditItemFields); only the buttons were the holder's.
  const mayFile = holder || me?.role === 'super_admin' || me?.role === 'account_manager'
  const frozen = ['scheduled', 'published'].includes(status)
  const review = reviewWords(status, reviewerNameOf(team as never))
  // HANDED TO A SCHEDULER (the owner, 1 Oct 2026): the card is Draft again for the posting job, but the
  // edit is finished — the chip says who has it, never "In Progress"
  const handedTo = handedToScheduler(item as never)
    ? handedToWords(item as never, new Map(team.map(u => [u.id, personLabel(u.name, u.email)])))
    : null
  const platforms = (Array.isArray(item.platform_targets) ? item.platform_targets.map(String) : []).filter((p): p is Platform => p in PLATFORM_MEDIA)
  const specs = channelSpecs({ platforms, types: ['video'] })
    .map(s => ({ platform: s.label, lines: s.groups.flatMap(g => g.lines) }))
  // the plan's rows on the card the shoot made — and on a hand-made card whose
  // maker asked for them (editor-sop-core.cardUsesPlan, 16 Sep 2026); the
  // shoot's own presses (Got the footage, I've read the plan) only on the former
  const shootsOwn = !!item.batch_id && item.id === shootCardId(String(item.batch_id))
  const fromPlan = cardUsesPlan(item as never, shootCardId)
  const brief = briefRowsFor({
    card: item as never, shoot: shoot as never, specs,
    driveFolderUrl: client?.drive_folder_id ? folderUrl(String(client.drive_folder_id)) : null,
  }, fromPlan)
  // the plan was asked for and the shoot has none: say so, once the shoot row is here
  const planMissing = fromPlan && shoot ? planMissingWords(shoot as never) : null
  const from = workFrom({ card: item as never, shoot: shoot as never, driveFolderUrl: client?.drive_folder_id ? folderUrl(String(client.drive_folder_id)) : null }, fromPlan)
  const handover = handoverState(item as never)
  const planRead = planReadState(shoot, me?.id)
  const qcDone = qcDoneFor(item as never)
  const history = historyLines({
    activity: activity.map(r => ({ ...r, actor_name: nameOf(r.actor_id) })),
    jobs: [] as HistoryJob[],
    postedSlides: (item as { posted_slides?: unknown }).posted_slides,
    // a clip's tick names the version and links to the clip (22 Sep 2026)
    itemId: id, files: finalFilesOf(item as never), approvals: clipApprovalsOf(item as never),
    fmt: when,
  })
  const busy = working !== null
  const dueWords = item.due_date ? `Due ${formatInZone(String(item.due_date), zone, 'short') ?? String(item.due_date).slice(0, 10)}` : 'No due date'

  const nextStep = (
    <>
          {/* THE NEXT STEP, at the top where it is seen (17 Sep 2026): the hand-in
              sits low in the card, so the one thing to do next is also here */}
          {/* on a video job's own page the Drive link box beside this IS the first step, so no button repeats it */}
          {holder && submitting && !frozen && !kindLoading && !(simple && !designCard && !hasFinishedWork(item as never)) && (
            <div className={simple ? undefined : 'mt-3'} data-next-step>
              {!hasFinishedWork(item as never) ? (
                <Button className={primaryBtn} disabled={busy}
                  onClick={() => {
                    // the hand-in is a Drive link now (the owner, 30 Sep 2026) — the upload is the fallback lower down
                    // a design card goes to the same uploader as a video card; the old dialog only where Drive filing is off
                    if (designCard && !driveFiling) { setUploadOpen(true); return }
                    // no more Drive hand-in (the owner, 22 Oct 2026: "no more hand in drive"): to the card's uploader
                    if (driveFiling) { setTab('work'); setTimeout(() => document.getElementById('card-upload')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); return }
                    if (filesCard) { setDriveOpen(true); return }
                    const box = document.getElementById('ed-source')
                    box?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    box?.focus()
                  }}>
                  {designCard || driveFiling
                    ? <><Upload className="h-4 w-4" aria-hidden /> Upload the finished files — {roundLabel(handInRound(item as never))}</>
                    : filesCard
                    ? <><FolderDown className="h-4 w-4" aria-hidden /> Hand in from Google Drive — {roundLabel(handInRound(item as never))}</>
                    : <><Upload className="h-4 w-4" aria-hidden /> Add the {roundLabel(handInRound(item as never))} link</>}
                </Button>
              ) : (
                <Button className={primaryBtn} disabled={busy}
                  onClick={() => { setTab('work'); setTimeout(() => document.getElementById('ed-qc')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }}>
                  <Check className="h-4 w-4" aria-hidden /> {`${roundLabel(handInRound(item as never))} is on the card — tick the checks and submit`}
                </Button>
              )}
            </div>
          )}
    </>
  )
  // ONE REVIEW, THEN THE CLIENT (the owner, 24 Dec 2026: "this should be reviewed from team internal and move to client
  // that's it"): on the job's own page the maker sends it for review, and whoever reviews sends it to the client. No
  // checklist and no skips. Account managers review too; the server lends the hat (transition route, skip_check).
  const reviews = isReviewer || me?.role === 'account_manager'
  const noClient = item.client_approval_required === false
  const sendToClient = async () => {
    if (driveCopying) { toast.error('The files are still copying in from Google Drive. Send it once they have landed.'); return }
    if (item.status !== 'quality_check' && !await post(`/api/production/items/${id}/transition`, { to: 'quality_check' }, 'Reviewed', 'Sending')) return
    await post(`/api/production/items/${id}/transition`, { to: noClient ? 'approved_for_scheduling' : 'client_review', skip_check: true, note: `Reviewed by ${me?.name ?? 'the team'}.` },
      noClient ? 'Approved, ready to schedule' : 'It is with the client now', 'Sending')
  }
  const sendForReview = () => post(`/api/production/items/${id}/transition`, { to: 'quality_check' }, 'Sent to the team for review', 'Sending')
  const canSend = submitting && workIn && mayFile && !frozen
  // at the review itself the manager's own row has the button, except for the people it is not drawn for
  const canPass = item.status === 'quality_check' && reviews && (!isReviewer || usesMakerDrawer(me as never, item as never))
  const reviewStep = (
    <>
      {(canPass || (canSend && reviews)) && (
        <Explained words={noClient ? JOB_HELP.approve_no_client : JOB_HELP.send_to_client}><Button className={primaryBtn} disabled={busy || driveCopying} onClick={() => void sendToClient()} data-send-to-client
          title={driveCopying ? 'The files are still copying in from Google Drive' : undefined}>{noClient ? 'Approve, no client needed' : 'Send to client'}</Button></Explained>
      )}
      {canSend && (
        <Explained words={JOB_HELP.send_for_review}><Button variant={reviews ? 'outline' : 'default'} className={reviews ? ghostBtn : primaryBtn} disabled={busy} onClick={() => void sendForReview()} data-send-for-review>Send for review</Button></Explained>
      )}
    </>
  )
  const footageStep = (
    <>
          {/* GOT THE FOOTAGE (the owner, 14 Sep 2026): once the footage is
              handed over, the editor says they have it — one press, one line */}
          {/* …only on the card the shoot made (16 Sep 2026: a card made by hand
              that names a shoot is not the shoot's editor's card — no footage
              or plan press on it; the plan link stays) */}
          {shootsOwn && shoot?.footage_handed_at && holder && (
            <div className={simple ? 'contents' : 'mt-2 flex flex-wrap items-center gap-2'}>
              {shoot.footage_received_at
                ? <p className="text-[13px] text-muted-foreground">Footage received {formatInZone(String(shoot.footage_received_at), zone, 'short') ?? ''}</p>
                : (
                  <Button className={primaryBtn} disabled={busy}
                    onClick={() => void post(`/api/production/batches/${shoot.id}/footage-received`, {}, 'Thanks — the team knows you have the footage', 'Confirming the footage')}>
                    <Check className="h-4 w-4" aria-hidden /> Got the footage
                  </Button>
                )}
            </div>
          )}
          <div className={simple ? 'contents' : 'mt-2 flex flex-wrap items-center gap-2'}>
            {/* ONE BUTTON (the owner, 13 Sep 2026: "why are there two buttons?").
                On a shoot's card, "I've read the plan" is the acknowledgement
                — of the plan AND of the card. A card with no shoot behind it
                keeps the plain "I am on it". */}
            {shootsOwn && planRead.on && shoot ? (planRead.read
              ? <p className="text-[13px] text-muted-foreground">You read the plan {formatInZone(planRead.at, zone, 'short') ?? ''}</p>
              : (
                <Button className={primaryBtn} disabled={busy}
                  onClick={async () => {
                    await post(`/api/production/batches/${shoot.id}/acknowledge`, {}, 'Thanks — you have read the plan', 'Reading the plan')
                    if (!ackRow && holder) await flag({ kind: 'acknowledged' }, 'Acknowledged — the team knows you are on it')
                  }}>
                  <Check className="h-4 w-4" aria-hidden /> I’ve read the plan
                </Button>
              ))
            : !ackRow && holder && !(simple && workIn) && (
              <Explained words={simple ? JOB_HELP.on_it : null}><Button variant="outline" className={outlineBtn} disabled={busy} onClick={() => void flag({ kind: 'acknowledged' }, 'Acknowledged — the team knows you are on it')}>
                <Check className="h-4 w-4" aria-hidden /> I am on it
              </Button></Explained>
            )}
            {/* the plan and its board, read only for the editor — no comments,
                nothing to move (the owner, 14 Sep 2026: "the editor card gets
                the read-only view of the canvas board — they can click it") */}
            {/* …and the plan's board when the card carries the plan (16 Sep 2026) */}
            {fromPlan && shoot && (
              <Link href={`/dashboard/production/shoots/${shoot.id}`} data-plan-link
                className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold underline underline-offset-4">
                Open the plan and board <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </Link>
            )}
          </div>
    </>
  )
  const commentsPanel = (
      <div role="tabpanel" className={tabPanel(on('comments'))}>
      {/* ── 7. what was said, on the whole job and on every video ── */}
      <section aria-label="Comments">
        <JobComments
          rows={said as never} item={item as never}
          nameOf={nameOf} roleOf={uid => team.find(u => u.id === uid)?.role ?? null} meId={me?.id}
          when={iso => formatInZone(iso, zone, 'short') ?? ''}
          isManager={isManager} clientName={client?.name} readsClient={seesClientWords(me?.role ?? null)}
          draft={note} setDraft={setNote} sending={sendingNote} onSend={() => void sendNote()}
          toClient={toClient} setToClient={setToClient}
          mentionable={cardPeople(item, team as never, clientLinks as never, me?.id)}
          placeholder={isManager ? 'Write a comment. Type @ to tag someone' : 'Write to the account manager. Type @ to tag someone else'}
        />
      </section>

      </div>
  )
  const uploader = item ? <div id="card-upload" className="empty:hidden"><CardDriveUpload ref={cardUpload} itemId={item.id} onAllowed={setDriveFiling} quiet={simple && !designCard} onFolder={setFiledAt} /></div> : null

  const body = (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* ── the header: what, for whom, where it is ── */}
      <div className={simple && tab === 'brand' ? 'hidden' : 'flex items-start justify-between gap-3 border-b border-border px-5 pb-4 pt-5'}>
        <div className="min-w-0">
          {!simple && <p className={H2}>{client?.name ?? ''}{(() => { const who = (item as { for_contact_id?: string | null }).for_contact_id; const p = who ? clientPeople.find(c => c.id === who) : null; return p ? ` · for ${p.name}` : '' })()}{shoot ? ` · From the shoot: ${shoot.title}` : ''}</p>}
          {!simple && <h2 className="text-section-title">{item.title}</h2>}
          <div className={`flex flex-wrap items-center gap-2 ${simple ? '' : 'mt-2'}`}>
            {handedTo
              ? <Chip tone="green">{handedTo}</Chip>
              : !simple && <Chip tone="surface">{lane.label}{review ? ` · ${review}` : ''}</Chip>}
            <Chip tone="muted">{dueWords}</Chip>
            {priorityChip(item) && <Chip tone={priorityChip(item)!.tone}>{priorityChip(item)!.label}</Chip>}
            {flags.risk && <Chip tone="red">At risk: {flags.risk}</Chip>}
            {(holder || isManager) && !frozen && !editing && (
              <button type="button" onClick={openEdit} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border px-3 text-[12px] font-semibold hover:bg-muted">
                <Pencil className="h-3.5 w-3.5" aria-hidden /> {simple ? 'Edit details' : 'Edit the card'}
              </button>
            )}
            {/* MARK DONE lives only in the ⋯ menu on the board card (the owner, 4 Nov 2026: remove it from inside the card) */}
          </div>
          {!simple && nextStep}
          {editing && (
            <div className="mt-3 flex flex-col gap-2 rounded-inner border border-border bg-surface p-3" data-edit-card>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">Name
                <input value={eTitle} onChange={e => setETitle(e.target.value)} className={field} aria-label="The card’s name" />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">Due
                <input type="date" value={eDue} onChange={e => setEDue(e.target.value)} className={`${field} max-w-[200px]`} aria-label="Due date" />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">Priority
                <select value={ePriority} onChange={e => setEPriority(e.target.value as Priority)} className={`${field} max-w-[200px]`} aria-label="Priority">
                  {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-semibold">What needs doing
                {/* tall, and the person can drag it taller: a brief is often pages of copy notes (5 Oct 2026) */}
                <textarea rows={12} value={eBrief} onChange={e => setEBrief(e.target.value)} className={`${field} h-auto min-h-[12rem] resize-y p-2.5`} aria-label="What needs doing" />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button className={primaryBtn} disabled={busy} onClick={() => void saveEdit()}>Save</Button>
                <Button variant="outline" className={outlineBtn} disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </div>
          )}
          {!simple && <p className="mt-2 text-[13px] text-muted-foreground">
            {ackRow
              ? `Acknowledged ${formatInZone(String(ackRow.created_at), zone, 'short') ?? ''}`
              : item.owner_id ? 'Not acknowledged yet.' : isManager ? 'Nobody is on this card yet — press Assign an editor.' : 'Nobody is on this card yet.'}
          </p>}
          {!simple && footageStep}
        </div>
        {!simple && <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted">
          <X className="h-[18px] w-[18px]" aria-hidden />
        </button>}
      </div>

      {!simple && <CardTabs label="The card" value={tab} onChange={setTab} tabs={[
        { key: 'comments', label: 'Comments', count: said.length },
        { key: 'brief', label: 'Brief' },
        { key: 'work', label: 'Your work' },
        { key: 'brand', label: 'Brand' },
        { key: 'history', label: 'What happened', count: history.length },
      ]} />}
      {simple && isManager && me && (
        <div className={tab === 'brand' ? 'hidden' : 'border-b border-border px-5 py-3 empty:hidden'}>
          <ManagerActions item={item as never} client={client ?? null} kindSlug={(kind as { slug?: string } | null)?.slug ?? null} portalLink={null} editorAbove only="settings" viewer={{ id: me.id, role: me.role }} />
        </div>
      )}

      <div role="tabpanel" className={tabPanel(on('brief'))}>
      {/* ── 1. before you start (§2) ── */}
      <section className="flex flex-col gap-2 border-b border-border px-5 py-4" aria-labelledby="ed-before">
        <p id="ed-before" className={H2}>{simple ? 'The brief' : 'Before you start'}</p>
        {planMissing && <p role="status" className="text-[13px] font-semibold text-accent-red-deep">{planMissing}</p>}
        <dl className="flex flex-col gap-2">
          {brief.map(row => (
            <div key={row.key} className="flex flex-col gap-0.5">
              <dt className="text-[12px] font-semibold">{row.label}</dt>
              <dd className={`whitespace-pre-line text-[14px] ${row.value ? '' : 'text-muted-foreground'}`}>
                {row.href && row.value
                  ? <a href={row.href} className="inline-flex min-h-11 items-center underline underline-offset-4">{row.value}</a>
                  : (row.value ?? NOT_GIVEN)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      </div>

      {/* the brand has its own tab, open and whole — it was a folded box at the foot of the brief. Drawn when
          opened, so a card that never looks at it never fetches it */}
      {tab === 'brand' && (
        <div role="tabpanel" className="flex flex-col gap-2 px-5 py-4">
          {!simple && <p className={H2}>Brand guidelines</p>}
          {/* the job's own page draws the very panel the Brand page does: files, colours, and the words when there is nothing */}
          {item.client_id
            ? simple ? <BrandPanel clientId={item.client_id} /> : <BrandCard clientId={item.client_id} />
            : <p className="text-[13px] text-muted-foreground">This card has no client, so there is no brand to show.</p>}
        </div>
      )}

      <div role="tabpanel" className={tabPanel(on('work'))}>
      {/* ── 2. work from (§1) ── */}
      {!simple && <section className="flex flex-col gap-2 border-b border-border px-5 py-4" aria-labelledby="ed-from">
        <p id="ed-from" className={H2}>Work from</p>
        {/* on the card's page the files box stands on the left, said once (15 Sep 2026) */}
        {hideFolderFiles ? (
          <p className="text-[13px] text-muted-foreground">{designCard ? 'The files to work from are on the left.' : 'The footage folder and its files are on the left.'}</p>
        ) : (
        <p className="text-[13px]">
          <span className="font-semibold">Footage folder: </span>
          {from.footage
            ? <a href={from.footage} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4">Open the Dropbox or Drive folder <ExternalLink className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">, opens in a new tab</span></a>
            : <span className="text-muted-foreground">Not given yet — ask Production.</span>}
        </p>
        )}
        {/* THE FILES BEHIND THE LINK (the owner, 15 Sep 2026: "display files as
            their thumbnail and play it from there — the Drive link"): Drive's
            thumbnails, and Drive's player on a press. Read only. */}
        {!hideFolderFiles && <DriveFolderFiles url={from.footage} />}
        {/* a manager holding their own card may add the FOLDER LINK here — not
            files (the owner, 15 Sep 2026: "why can't I add the folder link then?
            I assigned it to myself"; "not files"); an editor sees, opens and plays */}
        {!hideFolderFiles && <FilesToWorkFrom item={item as never} isManager={isManager} holder={holder} frozen={frozen} linkOnly showFolderFiles={false} />}
        {/* "Finals go to: this month's Drive folder" stood here until 22 Sep 2026 — the finals are uploaded onto the card now, so it said nothing (the owner: "it's redundant") */}
      </section>}

      {/* ── 3. YOUR FINISHED EDIT (the owner, 14 Sep 2026: "make it simple —
          a Drive link and comments, that's it for the editor"; "only a Drive
          or Dropbox link"): one box for the link, nothing else ── */}
      <section className="flex flex-col gap-3 border-b border-border px-5 py-4" aria-labelledby="ed-versions">
        <div className="flex items-center justify-between">
          <p id="ed-versions" className={H2}>{holder ? 'Your finished' : 'The finished'} {designCard ? 'files' : 'edit'} — {roundLabel(shownRound(item as never))}</p>
          {working && <p role="status" className="text-[12px] text-muted-foreground">{working}…</p>}
        </div>
        {/* ("Start next version" is gone, 30 Sep 2026: the editor never raises the version — only a client send-back does;
            handing the Drive link in again makes the new cut) */}
        {/* files only (the owner, 25 Sep 2026): the finished edit is never a Drive link */}
        {!linkMode ? (
          <div className="flex flex-col gap-2" data-final-files>
            {/* the client asked for changes: an account manager decides first — a hand-in now would not count
                (30 Sep 2026, the walk) */}
            {!simple && uploader}
            {simple && filedAt && (
              <a href={filedAt} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-fit items-center gap-1.5 text-[14px] font-semibold underline underline-offset-4">Open the Drive folder <ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>
            )}
            {!driveFiling && mayFile && !frozen && item?.status !== 'client_changes_requested' && (
              <div className="flex flex-wrap items-center gap-2">
                {/* the hand-in is a Drive link, copied onto the card as files (30 Sep 2026) — not a second copy of the button
                    already at the top of the card for its holder */}
                {!designCard && !(holder && submitting && !hasFinishedWork(item as never)) && (
                  <Button variant="outline" className={outlineBtn} disabled={busy} onClick={() => setDriveOpen(true)} data-drive-handin>
                    <FolderDown className="h-4 w-4" aria-hidden /> {/* "again" only after a Drive hand-in (1 Oct 2026: it said again on a card whose files were uploaded) */}
                    {driveHandInsOf(item as never).length === 0 ? `Hand in from Google Drive — ${roundLabel(handInRound(item as never))}` : 'Hand in again from Google Drive'}
                  </Button>
                )}
                {/* THE UPLOAD, KEPT AS THE FALLBACK (no Drive access, or a file only on this computer) */}
                <button type="button" disabled={busy || uploading !== null} onClick={() => setUploadOpen(true)} className="inline-flex min-h-11 items-center gap-1 text-[12px] text-muted-foreground underline underline-offset-4 disabled:opacity-50">
                  <Upload className="h-3.5 w-3.5" aria-hidden /> {uploading ?? (designCard
                    ? (currentFiles(item as never).length === 0 ? `Upload the finished files — ${roundLabel(handInRound(item as never))}` : 'Upload more files')
                    : currentFiles(item as never).length === 0 ? `Upload instead — ${roundLabel(handInRound(item as never))}` : 'Upload another file instead')}
                </button>
              </div>
            )}
            {/* said once: on a video job's own page it stands over the videos */}
            {!(simple && !designCard) && <DriveHandInStatus item={item as never} />}
            {stillToReplace(item as never).length > 0 && (
              <p role="status" className="rounded-inner bg-tint-amber p-2.5 text-[13px] font-semibold">
                {stillToReplace(item as never).length} {stillToReplace(item as never).length === 1 ? 'file needs' : 'files need'} a new version before this can go back. The others stay as they are.
              </p>
            )}
            {currentFiles(item as never).length === 0
              ? (driveCopying ? null : (
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] text-muted-foreground">{frozen ? 'Booked in or posted — the files are the channel’s now.' : `Nothing on the card for ${roundLabel(handInRound(item as never))} yet.`}</p>
                  {!frozen && mayFile && (readRawAssets((item as { raw_assets?: unknown }).raw_assets).length > 0 || !!(item as { raw_assets_url?: string | null }).raw_assets_url) && !(item as { link_url?: string | null }).link_url && (
                    <button type="button" disabled={busy || uploading !== null} onClick={() => void useWorkFiles()}
                      className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted disabled:opacity-50">
                      Use the files to work from as {roundLabel(handInRound(item as never))}
                    </button>
                  )}
                </div>
              ))
              : (
                <>
                {simple && !showFiles && (
                  <button type="button" onClick={() => setFilesOpen(true)}
                    className="inline-flex min-h-11 w-fit items-center text-[14px] font-semibold underline underline-offset-4">Every file and when it was added</button>
                )}
                {postPick === null ? (
                  <button type="button" onClick={() => { setPostPick([]); setPostTo(me?.id ?? '') }}
                    className="inline-flex min-h-11 w-fit items-center text-[13px] font-semibold underline underline-offset-4">Post some of these…</button>
                ) : (
                  <div className="flex flex-col gap-2 rounded-inner border border-border bg-muted/40 p-3 text-[13px]" data-post-pick>
                    <p className="font-semibold">Tick the videos and pictures to post — approved or not. {postPick.length > 0 && <span className="font-normal text-muted-foreground">{postPick.length} picked</span>}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5">Posted by
                        <select value={postTo} onChange={e => setPostTo(e.target.value)} className="rounded-inner border border-border bg-background px-2 py-1.5">
                          {me && <option value={me.id}>Me</option>}
                          {posters.filter(u => u.id !== me?.id).map(u => <option key={u.id} value={u.id}>{personLabel(u.name, u.email)} — {String(u.role).replace('_', ' ')}</option>)}
                        </select>
                      </label>
                      <label className="flex items-center gap-1.5"><input type="checkbox" checked={postTogether} onChange={e => setPostTogether(e.target.checked)} className="h-4 w-4 accent-foreground" /> All in one post (in the order ticked)</label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={busy || postPick.length === 0} onClick={() => void makePosts()} className="h-9 rounded-full px-4">
                        {postTogether || postPick.length <= 1 ? 'Send 1 post to Post approval' : `Send ${postPick.length} posts to Post approval`}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setPostPick(null)} className="h-9 rounded-full px-4">Cancel</Button>
                    </div>
                  </div>
                )}
                <ul className={`flex-col divide-y divide-border ${showFiles ? 'flex' : 'hidden'}`} aria-label="The finished files">
                  {currentFiles(item as never).map((f, pos, all) => {
                    const a = assetIdOf(f)
                    const waiting = stillToReplace(item as never).includes(a)
                    const tick = clipApprovalsOf(item as never).find(x => x.file_id === f.id) ?? null
                    const okByClient = !!tick
                    const isManager = me?.role === 'super_admin' || me?.role === 'account_manager'
                    const dropped = typeof f.retired_round === 'number'
                    const earlier = lastCutPerVersion(assetHistory(item as never, a).filter(x => x.id !== f.id && x.version < f.version))
                    return (
                      <li key={a} className="flex flex-col gap-1 py-2 text-[13px]" data-asset={a} data-file={f.id}>
                        <div className="flex min-h-11 flex-wrap items-center gap-2">
                          {postPick !== null && (
                            <input type="checkbox" aria-label={`Post ${f.name}`} className="h-5 w-5 accent-foreground" checked={postPick.includes(f.id)}
                              onChange={e => setPostPick(p => (e.target.checked ? [...(p ?? []), f.id] : (p ?? []).filter(x => x !== f.id)))} />
                          )}
                          {postPick !== null && postPick.includes(f.id) && <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background">{postPick.indexOf(f.id) + 1}</span>}
                          {all.length > 1 && postPick === null && (
                            <span className="inline-flex items-center gap-0.5">
                              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-foreground/[0.08] px-1.5 text-[11px] font-bold" title="Position in the carousel">{pos + 1}</span>
                              {!frozen && (
                                <>
                                  <button type="button" aria-label={`Move ${f.name} earlier`} disabled={busy || pos === 0} onClick={() => void moveAsset(a, -1)}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[15px] hover:bg-muted disabled:opacity-30">↑</button>
                                  <button type="button" aria-label={`Move ${f.name} later`} disabled={busy || pos === all.length - 1} onClick={() => void moveAsset(a, 1)}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[15px] hover:bg-muted disabled:opacity-30">↓</button>
                                </>
                              )}
                            </span>
                          )}
                          <span className="inline-flex h-6 items-center rounded-full bg-foreground/[0.06] px-2 text-[11px] font-semibold uppercase">{kindOf(f.mime, f.name)}</span>
                          <a href={f.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate underline-offset-4 hover:underline" title={f.name}>{f.name}</a>
                          <span className="shrink-0 text-[12px] text-muted-foreground">{roundLabel(f.version)}</span>
                          {dropped && <span className="rounded-full bg-foreground/[0.08] px-2 py-0.5 text-[11px] font-semibold">Dropped from {roundLabel(f.retired_round as number)} on</span>}
                          {waiting && !dropped && <span className="rounded-full bg-tint-amber px-2 py-0.5 text-[11px] font-semibold">Needs changing</span>}
                          {tick && <span className="rounded-full bg-tint-green px-2 py-0.5 text-[11px] font-semibold" title={`${tick.by}, ${new Date(tick.at).toLocaleString('en-AU')}`}>{/\(MD Media\)$/.test(tick.by) ? `Approved by ${tick.by.replace(/ \(MD Media\)$/, '')} for the client` : 'Approved by the client'}</span>}
                          {/* no per-file Replace / Drop / Approve here (30 Sep 2026): the editor hands the whole Drive folder
                              in again, and approving is the client's — or the quality check's — step, not the editor card's */}
                          {/* …BUT A DESIGNER HAS NO FOLDER TO HAND IN AGAIN (1 Oct 2026, the designer walk: a new design A
                              landed BESIDE the old one, and Version 2 offered the client both). On a graphics card each
                              file can be replaced by its new version, dropped from this version on, or — uploaded this
                              round by mistake — taken off. */}
                          {/* ANYONE ON THE CARD, ANY STAGE (the owner, 22 Oct 2026: "to replace a version we pick the file and
                              put the new version with it") — into the card's Drive folder, as this piece's next version */}
                          {driveFiling && !dropped && (
                            <button type="button" onClick={() => { setReplacing(a); replaceInput.current?.click() }}
                              className="inline-flex min-h-11 items-center px-1 text-[12px] font-semibold underline underline-offset-4">+ New version</button>
                          )}
                          {driveFiling && me && deleteRefusal(item as never, f.id, { id: me.id, role: me.role }) === null && deleting !== f.id && (
                            <button type="button" disabled={busy} onClick={() => setDeleting(f.id)}
                              className="inline-flex min-h-11 items-center px-1 text-[12px] text-muted-foreground underline underline-offset-4 disabled:opacity-50">Delete</button>
                          )}
                          {!driveFiling && designCard && (holder || isManager) && !frozen && (
                            dropped ? (
                              f.retired_round === handInRound(item as never) && (
                                <button type="button" disabled={busy || uploading !== null} onClick={() => void dropAsset(a, true)}
                                  className="inline-flex min-h-11 items-center px-1 text-[12px] font-semibold underline underline-offset-4 disabled:opacity-50">Bring back</button>
                              )
                            ) : (
                              <>
                                {mayReplaceAsset(item as never, a, isManager) && (
                                  <button type="button" disabled={busy || uploading !== null} onClick={() => { setReplacing(a); replaceInput.current?.click() }}
                                    className="inline-flex min-h-11 items-center px-1 text-[12px] font-semibold underline underline-offset-4 disabled:opacity-50">Replace</button>
                                )}
                                {f.version < handInRound(item as never) ? (
                                  <button type="button" disabled={busy || uploading !== null} onClick={() => void dropAsset(a, false)}
                                    className="inline-flex min-h-11 items-center px-1 text-[12px] text-muted-foreground underline underline-offset-4 disabled:opacity-50">Drop from {roundLabel(handInRound(item as never))}</button>
                                ) : !f.replaces && (
                                  <button type="button" disabled={busy || uploading !== null} onClick={() => void removeFinalFile(f.id)}
                                    className="inline-flex min-h-11 items-center px-1 text-[12px] text-muted-foreground underline underline-offset-4 disabled:opacity-50">Take off</button>
                                )}
                              </>
                            )
                          )}
                        </div>
                        {deleting === f.id && driveFiling && (
                          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-inner bg-tint-red/60 px-3 py-2 text-[13px]">
                            <span className="mr-auto">{earlier.length > 0 || assetHistory(item as never, a).length > 1 ? `Delete this cut of ${f.name}? The cut before it is back on the card.` : `Delete ${f.name}? It comes off the card and its copy goes to Drive’s bin (kept there 30 days).`}</span>
                            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void deleteFile(f.id)} className="h-9 rounded-full px-4">Delete</Button>
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => setDeleting(null)} className="h-9 rounded-full px-4">Keep it</Button>
                          </div>
                        )}
                        {/* THE FILE'S TIMELINE (the owner, 22 Oct 2026: "make sure we have timeline of when the files added"):
                            every cut of this piece, oldest first — when it went on, who put it on, and the cut itself */}
                        {driveFiling ? (
                          <ol className="ml-1 flex flex-col gap-0.5 border-l border-border pl-3 text-[12px] text-muted-foreground" aria-label={`When ${f.name} was added`}>
                            {assetHistory(item as never, a).map(x => (
                              <li key={x.id} className={x.id === f.id ? 'text-foreground' : undefined}>
                                {formatInZone(x.uploaded_at, DEFAULT_TZ, 'short')}
                                {' · '}{roundLabel(x.version)}{x.replaces ? ' · new version' : ' · added'}
                                {x.by ? ` · ${(() => { const u = team.find(t => t.id === x.by); return personLabel(u?.name, u?.email) || 'someone' })()}` : ''}
                                {' — '}<a href={x.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">{x.name}</a>
                              </li>
                            ))}
                          </ol>
                        ) : earlier.length > 0 && (
                          <p className="pl-1 text-[12px] text-muted-foreground">Earlier: {earlier.map(x => <a key={x.id} href={x.url} target="_blank" rel="noreferrer noopener" className="mr-2 underline underline-offset-4">{roundLabel(x.version)} — {x.name}</a>)}</p>
                        )}
                      </li>
                    )
                  })}
                </ul>
                </>
              )}
            <input ref={replaceInput} type="file" accept="image/*,video/*,application/pdf" className="hidden" aria-label="The new version of this file"
              onChange={e => {
                const file = e.target.files?.[0]
                if (!replacing || !file) return
                if (driveFiling && cardUpload.current) {
                  const was = currentFiles(item as never).find(x => assetIdOf(x) === replacing)
                  cardUpload.current.replace(replacing, was?.name ?? 'this file', file)
                  setReplacing(null); e.target.value = ''
                } else void replaceAsset(replacing, file)
              }} />
          </div>
        ) : holder && !frozen ? (
          <div className="flex flex-wrap items-center gap-2">
            <input id="ed-source" value={source} onChange={e => setSource(e.target.value)} placeholder="https://drive.google.com/… or https://www.dropbox.com/…" aria-label="Drive or Dropbox link to the finished edit" className={`${field} min-w-0 flex-1`} />
            <Button variant="outline" className={outlineBtn} disabled={busy || (source.trim() !== '' && !sourceCheck.ok) || source.trim() === (item.link_url ?? '')} onClick={() => void saveSource()}>Save</Button>
          </div>
        ) : item.link_url ? (
          <a href={item.link_url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-[14px] underline underline-offset-4">Open the finished edit<span className="sr-only">, opens in a new tab</span></a>
        ) : (
          <p className="text-[13px] text-muted-foreground">{frozen ? 'Booked in or posted — the files are the channel’s now.' : 'Nothing on the card yet.'}</p>
        )}
        {!filesCard && holder && !frozen && item.link_url && (
          <a href={item.link_url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-[13px] text-muted-foreground underline underline-offset-4">Open the finished edit<span className="sr-only">, opens in a new tab</span></a>
        )}
        {source.trim() !== '' && !sourceCheck.ok && <p role="alert" className="text-[12px] font-medium text-accent-red-deep">{sourceCheck.reason}</p>}
        {/* EVERY CUT STAYS OPENABLE (the owner, 24 Sep 2026: "where is the version 1 and version 2"). The card
            held one link, so each hand-in wrote over the last; these are the ones it still has. */}
        {item && earlierLinkVersions(item as never).length > 0 && (
          <div className="flex flex-col gap-1" data-link-versions>
            <p className="text-[12px] uppercase tracking-wider text-muted-foreground">Earlier versions</p>
            {earlierLinkVersions(item as never).slice().reverse().map(v => (
              <a key={`${v.version}-${v.at}`} href={v.url} target="_blank" rel="noreferrer noopener"
                className="min-h-11 text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
                {roundLabel(v.version)}{v.label ? ` · ${v.label}` : ''} — {new Date(v.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}
              </a>
            ))}
          </div>
        )}
        {/* UPLOAD INSTEAD OF A LINK (the owner, 24 Sep 2026): a card handed in by link offered nothing but the
            Drive box, so an editor asked to redo the cut had no way to put the new files anywhere. */}
        {!filesCard && !driveFiling && mayFile && !frozen && (
          <button type="button" onClick={() => { setFileMode(true); setUploadOpen(true) }} className="min-h-11 w-fit text-[12px] text-muted-foreground underline underline-offset-4">
            Upload the files here instead
          </button>
        )}
      </section>

      {/* ── 4. quality check, then submit (§4) ── */}
      {!simple && <section className="flex flex-col gap-2 border-b border-border px-5 py-4" aria-labelledby="ed-qc">
        {/* the editor's OWN list from the SOP — not Joy's quality check, which is the next column (the owner, 13 Sep 2026: "how come editor can see the quality check checkbox") */}
        <p id="ed-qc" className={H2}>{holder ? 'Your checks before you submit' : 'Checks before submitting'}</p>
        {/* the holder submits; so does a manager who put the files on (22 Sep 2026: a super admin replaced two clips and had no submit) */}
        {submitting && mayFile ? (
          <>
            <p className="text-[12px] text-muted-foreground">Tick each one, then submit.</p>
            <ul className="flex flex-col gap-1">
              {(designCard ? DESIGN_QC_CHECKLIST : QC_CHECKLIST).map(c => (
                <li key={c.key}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px]">
                    <input type="checkbox" className="h-5 w-5" checked={ticks.includes(c.key)}
                      onChange={e => setTicks(t => e.target.checked ? [...t, c.key] : t.filter(k => k !== c.key))} />
                    {c.label}
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <Button className={primaryBtn} disabled={busy || !qcComplete(ticks, designCard) || !workIn} onClick={() => void submit()}
                title={!workIn ? (designCard || driveFiling ? 'Upload the finished files first.' : filesCard ? submitWaitsWords(item) : 'Add the link to your finished edit first') : !qcComplete(ticks, designCard) ? 'Tick every check first' : undefined}>
                {status === 'revision_required' ? 'Revisions done — submit for quality check' : 'Submit for quality check'}
              </Button>
              {/* everyone on the team (the owner, 4 Dec 2026: "everyone roles should be able to do this"), not a client */}
              {me && me.role !== 'client' && (
                <Button variant="outline" className={ghostBtn} disabled={busy || !workIn || driveCopying} onClick={() => void skipCheck()} data-skip-check
                  title={driveCopying ? 'The files are still copying in from Google Drive' : !workIn ? 'Put the finished work on the card first' : 'No quality check: it goes straight on, and the history says who skipped it'}>
                  Skip quality check — send {gradeNext ? 'to colour grade' : item.client_approval_required === false ? 'to schedule' : 'to client'}
                </Button>
              )}
              {isSuper && gradeNext && (
                <Button variant="outline" className={ghostBtn} disabled={busy || !workIn || driveCopying} onClick={() => void skipCheck(true)} data-skip-to-client
                  title="Super admins only: no quality check and no colour grade — straight onto the client's portal">
                  Skip quality check — send {item.client_approval_required === false ? 'to schedule' : 'to client'}
                </Button>
              )}
              {!riskOpen && (
                <Button variant="ghost" className={ghostBtn} disabled={busy} onClick={() => setRiskOpen(true)}>
                  <AlertTriangle className="h-4 w-4" aria-hidden /> Something looks wrong — flag it
                </Button>
              )}
              {driveCopying && !copyingWords && (
                <p className="basis-full text-[12px] text-muted-foreground" role="status">Your Drive files are still copying in. You can submit now — the reviewer sees the files as they land.</p>
              )}
              {copyingWords && (
                <p className="basis-full text-[12px] text-muted-foreground" role="status">Your finished edit is still copying in ({copyingWords}). You can submit now — the reviewer sees the files as they land.</p>
              )}
            </div>
            {!workIn && <p className="text-[12px] text-muted-foreground">{designCard || driveFiling ? 'Upload the finished files first.' : filesCard ? submitWaitsWords(item) : 'Add the link to your finished edit first.'}</p>}
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {qcDone ? 'Quality check done on this version.' : submitting ? 'The person holding this card does the quality check.' : 'Done for this stage.'}
          </p>
        )}
        {/* already waiting on the quality check: the holder or an account manager may still skip it (8 Dec 2026) */}
        {item.status === 'quality_check' && mayFile && !isReviewer && (
          <div className="flex flex-col gap-1.5">
            <p className="text-[13px]">It is waiting on the quality check.</p>
            <Button variant="outline" className={`${ghostBtn} w-fit`} disabled={busy || driveCopying} onClick={() => void skipFromCheck()} data-skip-from-check
              title={driveCopying ? 'The files are still copying in from Google Drive' : 'No quality check: it goes straight on, and the history says who skipped it'}>
              Skip quality check — send {gradeNext ? 'to colour grade' : item.client_approval_required === false ? 'to schedule' : 'to client'}
            </Button>
          </div>
        )}
        {riskOpen && (
          <div className="flex flex-col gap-2 rounded-inner border border-border p-3">
            <label htmlFor="ed-risk" className="text-[13px] font-semibold">What looks wrong? One line.</label>
            <textarea id="ed-risk" rows={2} autoFocus value={riskNote} onChange={e => setRiskNote(e.target.value)} className={`${field} resize-none p-2.5`} />
            <div className="flex items-center gap-2">
              <Button className={primaryBtn} disabled={busy || !riskNote.trim()} onClick={async () => { const ok = await flag({ kind: 'deadline_risk', note: riskNote }, 'Flagged — the account managers have been told'); if (ok) { setRiskOpen(false); setRiskNote('') } }}>Flag it</Button>
              <Button variant="ghost" className={ghostBtn} onClick={() => { setRiskOpen(false); setRiskNote('') }}>Cancel</Button>
            </div>
          </div>
        )}
        {/* while the client's request waits on the account manager, the note here is the one before it — it goes
            (30 Sep 2026); the manager's send-back writes the new one, in the client's words */}
        {(item as { change_note?: string | null }).change_note && item?.status !== 'client_changes_requested' && (
          <div className="rounded-inner border border-border bg-tint-amber p-3 text-[13px]">
            <p className="font-semibold">What to change</p>
            <p className="whitespace-pre-line">{(item as { change_note?: string | null }).change_note}</p>
          </div>
        )}
      </section>}

      {/* ── 5. handover (§5) — drawn only once there is one (the owner, 13
          Sep 2026: "your UI has so many texts in the card") ── */}
      {showsHandover(status) && (
      <section className="flex flex-col gap-2 border-b border-border px-5 py-4" aria-labelledby="ed-hand">
        <p id="ed-hand" className={H2}>Handover</p>
        {(
          <ul className="flex flex-col gap-1">
            {handover.map(h => (
              <li key={h.key} className="flex min-h-11 items-center gap-3 text-[14px]">
                {h.done
                  ? <Chip tone="green">Done</Chip>
                  : h.auto
                    ? <Chip tone="muted">Not yet</Chip>
                    : holder
                      ? <Button variant="outline" className="h-11 rounded-full px-3 text-[13px] font-semibold" disabled={busy || (h.key === 'source' && !item.link_url)}
                          title={h.key === 'source' && !item.link_url ? 'Save the source files link first' : undefined}
                          onClick={() => void flag({ kind: h.key === 'drive' ? 'handover_drive' : 'handover_source' }, 'Ticked')}>Tick</Button>
                      : <Chip tone="muted">Not yet</Chip>}
                <span>{h.label}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      </div>

      {!simple && commentsPanel}

      <div role="tabpanel" className={tabPanel(on('history'))}>
      {/* ── 8. what happened ── */}
      <section className="flex flex-col gap-2 px-5 py-4" aria-labelledby="ed-history">
        <p id="ed-history" className={H2}>What happened</p>
        {history.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">{NO_HISTORY}</p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {history.slice(0, HISTORY_PREVIEW).map(l => (
              <li key={l.key} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                <span>{l.text}</span>
                <span className="text-[12px] text-muted-foreground">{when(l.at)}</span>
                {l.href && (
                  <a href={l.href} className="inline-flex min-h-11 items-center text-[12px] underline underline-offset-4">{l.hrefWord ?? 'Live post'}</a>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>

      {item && <DriveHandInDialog open={driveOpen} onOpenChange={setDriveOpen} item={item as never} round={handInRound(item as never)} label={roundLabel(handInRound(item as never))} />}
      <Dialog open={uploadOpen} onOpenChange={o => { if (!o && uploading === null) { setUploadOpen(false); setQueued([]) } }}>
        <DialogContent className="bg-popover sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload the finished files — {item ? roundLabel(handInRound(item as never)) : ''}</DialogTitle>
            <DialogDescription>
              {designCard
                ? 'The finished pictures or PDFs. They join this version with the designs already on the card — to change one, use Replace beside it instead. Up to 5GB a file.'
                : 'The clips, pictures or PDFs themselves, if they are not in Google Drive. They join this version with the files already on the card. Up to 5GB a file.'}
            </DialogDescription>
          </DialogHeader>
          <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-inner border border-dashed border-border bg-surface p-4 text-center text-[14px] hover:bg-muted"
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); setQueued(q => [...q, ...Array.from(e.dataTransfer.files ?? [])]) }}>
            <Upload className="h-5 w-5" aria-hidden />
            <span className="font-semibold">Choose files, or drop them here</span>
            <input ref={uploadInput} type="file" multiple accept="image/*,video/*,application/pdf" className="sr-only" aria-label="The finished files"
              onChange={e => { const picked = Array.from(e.target.files ?? []); setQueued(q => [...q, ...picked]) }} />
          </label>
          {queued.length > 0 && (
            <ul className="flex max-h-48 flex-col divide-y divide-border overflow-y-auto text-[13px]" aria-label="Files to upload">
              {queued.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex min-h-11 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">{(f.size / 1_048_576).toFixed(f.size > 104_857_600 ? 0 : 1)} MB</span>
                  <button type="button" disabled={uploading !== null} onClick={() => setQueued(q => q.filter((_, k) => k !== i))} aria-label={`Take ${f.name} out`} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><X className="h-4 w-4" aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={uploading !== null} onClick={() => { setUploadOpen(false); setQueued([]) }} className={outlineBtn}>Cancel</Button>
            <Button disabled={queued.length === 0 || uploading !== null} className={primaryBtn}
              onClick={async () => { await addFinalFiles(queued); setQueued([]); setUploadOpen(false) }}>
              {uploading ?? `Upload ${queued.length || ''} ${queued.length === 1 ? 'file' : 'files'}`.replace('  ', ' ')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
  if (!simple) return body
  const open = tab !== 'comments'
  return (
    <>
      {actionsSlot && createPortal(<>{hasFinishedWork(item as never) || driveCopying ? reviewStep : nextStep}{footageStep}</>, actionsSlot)}
      <div className="flex flex-col gap-4">
        {uploader}
        {(item as { change_note?: string | null }).change_note && status === 'revision_required' && (
          <div className="rounded-card border border-border bg-tint-amber p-5 text-[15px]" data-change-note>
            <p className="font-semibold">What to change</p>
            <p className="mt-1 whitespace-pre-line break-words">{(item as { change_note?: string | null }).change_note}</p>
          </div>
        )}
        <div className="rounded-card border border-border bg-card">{commentsPanel}</div>
      </div>
      {/* kept mounted while closed, so ticks and half-typed words are still there when it opens again */}
      <div className={open ? 'fixed inset-0 z-50 flex justify-end bg-black/40' : 'hidden'} onClick={e => { if (e.target === e.currentTarget) setTab('comments') }}>
        <div role="dialog" aria-modal="true" aria-label={tab === 'brand' ? 'Brand' : 'Details'} className="flex h-full w-full flex-col bg-card shadow-xl sm:max-w-[600px]" data-job-panel>
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
            <h2 className="text-[20px] font-semibold">{tab === 'brand' ? 'Brand' : 'Details'}</h2>
            <button type="button" onClick={() => setTab('comments')} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"><X className="h-[18px] w-[18px]" aria-hidden /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-6">{body}</div>
        </div>
      </div>
    </>
  )
}
