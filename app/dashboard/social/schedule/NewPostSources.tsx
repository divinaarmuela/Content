'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, FolderOpen, History, Search, Upload, X } from 'lucide-react'
import { useTable } from '@/lib/db-client'
import { mediaUsedBefore } from '@/app/lib/schedule-compose-core'
import { cn } from '@/lib/utils'
import { mayApproveWithoutClient, NOT_CLIENT_APPROVED } from '@/app/lib/social-schedule-core'
import {
  UPLOAD_OUTCOME_LINE, firstSource, newPostSources, refusedFilesLine,
  UPLOAD_ACCEPT, inNameOrder, usableUploadFiles,
  type NewPostSourceKey, type UploadedPostSummary,
} from '@/app/lib/schedule-upload-core'
import { friendlyError } from '@/app/lib/support-core'
import { measureFile } from '@/app/lib/measure-media-client'
import { formatInZone } from '@/app/lib/timezone-core'
import { slideTypeFromUrl, type Slide } from '@/app/lib/version-files-core'
import { clearGroup, dismissUpload, uploadFiles } from '../../uploadQueue'
import { UploadRows, useUploadGroup } from '../../UploadRows'
import { Thumb } from './tiles'
import type { RailMedia } from './useSchedulePosts'
import { byPieceTag, fileSummary, fileTag, pieceApproved, pieceTag, type FileUse } from '@/app/lib/rail-file-use-core'
import { USE_TONE } from './MediaRail'

/**
 * NEW POST — THE MEDIA COMES FIRST.
 *
 * This window used to be a list of PIECES. On a workspace with no pieces it
 * showed "Nothing here yet" and stopped, which read as a feature that did not
 * exist: the owner's words were "there should be no approval they should
 * simply be here upload media, upload drive files any media".
 *
 * So the first thing it offers is the file: drag photos or video in, or take
 * one out of the client's Google Drive folder. Approved media — the pieces
 * that already exist — is the third tab, offered only when there is some.
 *
 * The piece a post has to hang off is still made, but the app makes it, and
 * nobody here is asked about it. What that costs a person is stated plainly at
 * the bottom before they press anything: an account manager's post goes out
 * with nothing waiting on anybody; everybody else's waits for the manager's
 * check, exactly as it does today.
 */
export default function NewPostSources({
  clientId, media, at, tz, role, postWithoutApproval, clientSignsOff, driveAvailable, allowUploads = true, forContact = null,
  handedFolders = [],
  onPick, onApprove, onCreated, onOpenExisting, onClose,
}: {
  /** the cards this person was handed with a Drive folder to post from —
   *  the Drive tab offers each folder beside the client's own */
  handedFolders?: readonly { itemId: string; title: string }[]
  clientId: string | null
  /** whom a new upload is for — the Schedule page's own dropdown (15 Sep 2026) */
  forContact?: string | null
  media: RailMedia[]
  /** the time the click meant, carried through to the composer */
  at: string | null
  tz: string
  role: string | null
  /** this person may post with no approval step in the way */
  postWithoutApproval: boolean
  /** …unless this client signs every post off themselves */
  clientSignsOff: boolean
  /** may a file be uploaded / brought from Drive here — false on Schedule,
   *  which is for APPROVED pieces only (8 Sep 2026) */
  allowUploads?: boolean
  /** the client has a Drive folder we can read — no folder, no tab */
  driveAvailable: boolean
  /** start a post from this piece — with only the ticked files, when given */
  onPick: (media: RailMedia, slides?: Slide[]) => void
  onApprove: (media: RailMedia) => void
  /** the upload became a post: open the composer on it */
  onCreated: (made: UploadedPostSummary) => void
  /** the server named a post that already holds these files: open THAT one */
  onOpenExisting?: (itemId: string, postId: string) => void
  onClose: () => void
}) {
  const sources = useMemo(
    () => newPostSources({ driveAvailable, approvedCount: media.length, uploads: allowUploads }),
    [driveAvailable, media.length])
  const [source, setSource] = useState<NewPostSourceKey>(() => firstSource(sources))
  const [q, setQ] = useState('')
  // A PIECE OPENS TO ITS FILES FIRST (the owner, 30 Oct 2026: "should open the files to select which shows the tags,
  // not immediately open to schedule") — each with where it stands, the ones not scheduled ticked, then one press
  const [openPiece, setOpenPiece] = useState<RailMedia | null>(null)
  const [pieceTicks, setPieceTicks] = useState<Set<string>>(() => new Set())
  const openFiles = (m: RailMedia) => {
    const files = m.allSlides.length ? m.allSlides : m.slides
    const uses = m.fileUse ?? {}
    setOpenPiece(m)
    setPieceTicks(new Set(files.filter(sl => !uses[sl.url]).map(sl => sl.url)))
  }
  const [chosen, setChosen] = useState<Slide[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  /** the post the server says already holds these files — one press opens it */
  const [existing, setExisting] = useState<{ postId: string; itemId: string } | null>(null)
  /** making the post — the one thing that blocks the footer */
  const [busy, setBusy] = useState(false)
  /** …and reading the Drive folder, which must not look like the same wait */
  const [loadingDrive, setLoadingDrive] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const group = useMemo(() => `new-post:${clientId ?? 'none'}`, [clientId])
  const uploads = useUploadGroup(group)

  /**
   * THE WINDOW MAY CLOSE; THE UPLOAD MAY NOT BE LOST.
   *
   * The tray says "keep this tab open — you can keep working anywhere in the
   * dashboard", and the queue keeps the bytes moving at module scope. This
   * window used to clear its group on unmount, so closing it threw the
   * finished file away (the owner, 9 Sep 2026: "when I close the modal it
   * does not work" — 7 minutes of a 1.4 GB upload, gone). Now the group
   * outlives the window: a file that landed while it was closed, or is still
   * landing when it reopens, is picked up here the moment its row is done.
   * The group is cleared when the post is MADE, or when a file is removed.
   */
  useEffect(() => {
    const landed = uploads.filter(u => u.status === 'done' && u.url)
    if (landed.length === 0) return
    setChosen(prev => {
      const have = new Set(prev.map(s => s.url))
      const fresh = landed.filter(u => !have.has(u.url!))
      if (fresh.length === 0) return prev
      return [...prev, ...fresh.map(u => ({
        url: u.url!,
        name: u.name,
        type: slideTypeFromUrl(u.url!),
        bytes: u.total,
        source: 'upload' as const,
      }))]
    })
  }, [uploads])

  useEffect(() => {
    box.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  /* ── the files somebody picked ────────────────────────────────────────── */

  const takeFiles = useCallback(async (files: File[]) => {
    const { keep, refused } = usableUploadFiles(files)
    setProblem(refusedFilesLine(refused))
    if (keep.length === 0) return
    try {
      const { done } = uploadFiles(keep as unknown as File[], { group, purpose: 'social' })
      // measured off the local file while it uploads, so the size verdict is
      // ready the moment the upload is — never a second round trip
      const measured = await Promise.all((keep as unknown as File[]).map(f => measureFile(f)))
      const byName = new Map((keep as unknown as File[]).map((f, i) => [f.name + f.size, measured[i]] as const))
      const landed = await done
      // by URL, so a file the queue effect above already picked up is
      // REPLACED with this measured copy rather than listed twice
      // IN THE ORDER THEY WERE PICKED, not the order they finished uploading (the live Story test, 2 Nov 2026: three
      // files picked 1, 2, 3 landed 2, 3, 1 — a small picture finishes before a video — and Stories post in this order)
      setChosen(prev => {
        const mine = new Set(landed.map(l => l.url))
        const before = prev.filter(s => !mine.has(s.url))
        const fresh = landed.map(({ file, url }) => ({
          url,
          name: file.name,
          type: file.type.startsWith('video/') ? 'video' as const : slideTypeFromUrl(url),
          bytes: file.size,
          source: 'upload' as const,
          ...(byName.get(file.name + file.size) ?? {}),
        }))
        return [...before, ...fresh]
      })
    } catch (e) {
      setProblem(friendlyError(e instanceof Error ? e.message : '', 'the upload'))
    }
  }, [group])

  /* ── Google Drive: read only, always ──────────────────────────────────── */

  type DriveRow = { id: string; name: string; type: 'image' | 'video'; bytes: number | null }
  const [drive, setDrive] = useState<DriveRow[] | null>(null)
  /** which folder the Drive tab reads: the client's own, or a handed card's */
  const [folderFrom, setFolderFrom] = useState<string>('client')
  const [driveNote, setDriveNote] = useState<string | null>(null)
  const [bringing, setBringing] = useState<string | null>(null)

  useEffect(() => {
    if (source !== 'drive' || drive !== null || !clientId) return
    let cancelled = false
    setLoadingDrive(true)
    const url = folderFrom === 'client'
      ? `/api/social/schedule/drive?clientId=${encodeURIComponent(clientId)}`
      : `/api/social/schedule/drive?itemId=${encodeURIComponent(folderFrom)}&from=link`
    fetch(url)
      .then(r => r.json())
      .then(json => {
        if (cancelled) return
        if (json?.error) { setDriveNote(String(json.error)); setDrive([]) }
        else { setDrive((json?.files ?? []) as DriveRow[]); setDriveNote(null) }
      })
      .catch(() => {
        if (!cancelled) { setDriveNote(friendlyError('', 'Google Drive')); setDrive([]) }
      })
      .finally(() => { if (!cancelled) setLoadingDrive(false) })
    return () => { cancelled = true }
  }, [source, drive, clientId, folderFrom])

  const bringAcross = async (row: DriveRow) => {
    if (!clientId) return
    setBringing(row.id)
    setProblem(null)
    try {
      const res = await fetch('/api/social/schedule/drive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, file_ids: [row.id] }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(json?.error ?? 'Could not bring that file across'))
      const files = ((json?.files ?? []) as Slide[])
      setChosen(prev => [...prev, ...files])
    } catch (e) {
      setProblem(friendlyError(e instanceof Error ? e.message : '', 'Google Drive'))
    } finally {
      setBringing(null)
    }
  }

  /** take a file out of the pick — and out of the queue, or the effect above
   *  would put a landed upload straight back */
  /* ── USED BEFORE (26 Oct 2026): every file on this client's posts, tapped in the order wanted ── */
  const usedKey = useMemo(() => ({ client_id: clientId ?? '' }), [clientId])
  const otherPosts = useTable<{ id: string; client_id?: string | null; slides?: unknown }>('social_posts', {
    by: usedKey, enabled: source === 'used' && !!clientId,
  })
  const usedBefore = useMemo(
    () => mediaUsedBefore(otherPosts.rows, clientId),
    [otherPosts.rows, clientId])
  const toggleUsed = useCallback((slide: Slide) => {
    setChosen(c => (c.some(x => x.url === slide.url) ? c.filter(x => x.url !== slide.url) : [...c, slide]))
  }, [])

  const removeChosen = useCallback((i: number) => {
    const gone = chosen[i]
    // outside the updater: a state updater must not carry side effects
    if (gone) for (const u of uploads) if (u.url === gone.url) dismissUpload(u.id)
    setChosen(c => c.filter((_, n) => n !== i))
  }, [chosen, uploads])

  /* ── …and the post they came for ──────────────────────────────────────── */

  const makeThePost = async () => {
    if (!clientId || chosen.length === 0) return
    setBusy(true)
    setProblem(null)
    try {
      const res = await fetch('/api/social/schedule/from-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, files: chosen, scheduled_for: at, for_contact_id: forContact ?? null }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        const list = Array.isArray(json?.problems) ? json.problems as string[] : []
        setProblem(list[0] ?? friendlyError(String(json?.error ?? ''), 'Schedule'))
        // "already has a post with these files": the server names it, so the
        // window can open it rather than send the person looking
        setExisting(json?.post_id && json?.item_id
          ? { postId: String(json.post_id), itemId: String(json.item_id) }
          : null)
        return
      }
      // the files are a post now; the queue rows have done their job
      clearGroup(group)
      onCreated({
        itemId: String(json.item_id),
        postId: String(json.post?.id ?? ''),
        title: String(json.item_title ?? 'Post'),
        contentType: String(json.content_type ?? ''),
        slides: (json.post?.slides ?? chosen) as Slide[],
        needsApproval: Boolean(json.needs_approval),
        itemStatus: String(json.item_status ?? ''),
      })
    } catch {
      setProblem(friendlyError('', 'Schedule'))
    } finally {
      setBusy(false)
    }
  }

  /* ── the approved grid: approved only until "All media" is pressed ─────── */

  const [approvedOnly, setApprovedOnly] = useState(true)
  const approvedCount = useMemo(() => media.filter(pieceApproved).length, [media])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const rows = needle ? media.filter(m => m.title.toLowerCase().includes(needle)) : media
    return (approvedOnly ? rows.filter(pieceApproved) : [...rows]).sort(byPieceTag)
  }, [media, q, approvedOnly])

  const when = at ? formatInZone(at, tz, 'full') : null
  const uploading = uploads.some(u => u.status !== 'done' && u.status !== 'failed')

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New post"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-ink/55 p-3 sm:items-center sm:p-6"
    >
      <div
        ref={box}
        tabIndex={-1}
        className="flex max-h-full w-full max-w-[720px] flex-col gap-3.5 rounded-card bg-surface p-4 shadow-xl outline-none sm:p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col">
            <h2 className="text-section-title">New post</h2>
            <p className="text-[13px] text-muted-foreground">
              {when ? `What goes out on ${when}?` : 'Pick the photos or video that go out.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          >
            <X className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
          </button>
        </div>

        {/* the sources, upload first */}
        <div className="flex flex-wrap gap-2">
          {sources.map(s => (
            <button
              key={s.key}
              type="button"
              aria-pressed={source === s.key}
              onClick={() => setSource(s.key)}
              className={cn(
                'flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-[13px] font-semibold transition-colors',
                source === s.key
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-paper hover:bg-muted',
              )}
            >
              {s.key === 'upload' && <Upload className="h-4 w-4" strokeWidth={2} aria-hidden />}
              {s.key === 'drive' && <FolderOpen className="h-4 w-4" strokeWidth={2} aria-hidden />}
              {s.key === 'used' && <History className="h-4 w-4" strokeWidth={2} aria-hidden />}
              {s.key === 'approved' && <Check className="h-4 w-4" strokeWidth={2.2} aria-hidden />}
              {s.label}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-muted-foreground">
          {sources.find(s => s.key === source)?.help}
        </p>

        {problem && (
          <div className="flex flex-wrap items-center gap-2 rounded-inner border border-accent-red/40 bg-tint-red px-3 py-2 text-[12px] font-medium">
            <span>{problem}</span>
            {existing && onOpenExisting && (
              <button type="button"
                onClick={() => onOpenExisting(existing.itemId, existing.postId)}
                className="ml-auto inline-flex min-h-9 items-center rounded-full bg-foreground px-3 text-[12px] font-semibold text-background">
                Open that post
              </button>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {source === 'upload' ? (
            <div className="flex flex-col gap-3">
              <label
                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
                onDrop={e => {
                  e.preventDefault()
                  void takeFiles(inNameOrder(Array.from(e.dataTransfer.files ?? [])))
                }}
                className="flex min-h-[132px] cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-border bg-paper px-4 py-6 text-center hover:bg-muted"
              >
                <Upload className="h-6 w-6 text-muted-foreground" strokeWidth={1.8} aria-hidden />
                <span className="text-[14px] font-semibold">Drop photos or video here</span>
                <span className="text-[12px] text-muted-foreground">or browse your computer</span>
                <span className="mt-1 max-w-[360px] text-[12px] leading-snug text-muted-foreground">
                  One photo or one video is one post. <b className="font-semibold text-foreground">Several files together make a carousel</b> people swipe through: up to 10 on Instagram (photos and videos mixed), 10 photos or one video on Facebook, 20 on LinkedIn, 35 on TikTok (photos only). Drop them all at once, or add more below.
                </span>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={UPLOAD_ACCEPT}
                  className="sr-only"
                  onChange={e => {
                    void takeFiles(inNameOrder(Array.from(e.target.files ?? [])))
                    e.target.value = ''
                  }}
                />
              </label>
              <UploadRows uploads={uploads} onDismiss={dismissUpload} />
              <ChosenStrip files={chosen} onRemove={removeChosen} />
            </div>
          ) : source === 'used' ? (
            <div className="flex flex-col gap-3">
              {otherPosts.loading ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">Looking at this client’s posts…</p>
              ) : usedBefore.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">Nothing on this client’s posts yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {usedBefore.map(slide => {
                    const at = chosen.findIndex(c => c.url === slide.url)
                    return (
                      <button key={slide.url} type="button" onClick={() => toggleUsed(slide)}
                        aria-pressed={at >= 0}
                        aria-label={at >= 0 ? `${slide.name} — number ${at + 1}, tap to take out` : `Use ${slide.name}`}
                        title={slide.name}
                        className={cn('relative aspect-square overflow-hidden rounded-tile border bg-foreground/[0.06]',
                          at >= 0 ? 'border-foreground ring-2 ring-foreground' : 'border-border hover:shadow-md')}>
                        <Thumb slide={slide} label={slide.name} className="pointer-events-none h-full w-full" />
                        {at >= 0 && (
                          <span className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[12px] font-bold text-background">
                            {at + 1}
                          </span>
                        )}
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-ink/70 px-1.5 py-1 text-left text-[11px] font-medium text-cream">
                          {slide.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              <ChosenStrip files={chosen} onRemove={removeChosen} />
            </div>
          ) : source === 'drive' ? (
            <div className="flex flex-col gap-2">
              {handedFolders.length > 0 && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Which folder">
                  {[{ itemId: 'client', title: 'This client’s folder' }, ...handedFolders.map(f => ({ itemId: f.itemId, title: `Folder for ${f.title}` }))].map(f => (
                    <button key={f.itemId} type="button" aria-pressed={folderFrom === f.itemId}
                      onClick={() => { if (folderFrom !== f.itemId) { setFolderFrom(f.itemId); setDrive(null); setDriveNote(null) } }}
                      className={cn('min-h-11 rounded-full border px-3 text-[13px] font-semibold',
                        folderFrom === f.itemId ? 'border-foreground bg-foreground text-background' : 'border-border bg-paper hover:bg-muted')}>
                      {f.title}
                    </button>
                  ))}
                </div>
              )}
              {driveNote && (
                <p className="rounded-inner border border-border bg-paper px-3 py-2 text-[12px]">
                  {driveNote}
                </p>
              )}
              {drive === null || loadingDrive ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">Looking in Drive…</p>
              ) : drive.length === 0 && !driveNote ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">
                  Nothing to post in this client’s Drive folder.
                </p>
              ) : (
                drive.map(row => (
                  <div
                    key={row.id}
                    className="flex items-center gap-3 rounded-inner border border-border bg-paper px-3 py-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{row.name}</span>
                    <span className="shrink-0 text-[11px] font-semibold uppercase text-muted-foreground">
                      {row.type}
                    </span>
                    <button
                      type="button"
                      disabled={bringing === row.id}
                      onClick={() => void bringAcross(row)}
                      className="min-h-11 shrink-0 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted disabled:opacity-60"
                    >
                      {bringing === row.id ? 'Copying…' : 'Use this'}
                    </button>
                  </div>
                ))
              )}
              <ChosenStrip files={chosen} onRemove={removeChosen} />
            </div>
          ) : (
            <>
              <label className="relative mb-3 flex items-center">
                <Search
                  className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted-foreground"
                  strokeWidth={1.8}
                  aria-hidden
                />
                <span className="sr-only">Search the media</span>
                <input
                  value={q}
                  onChange={e => setQ(e.target.value)}
                  placeholder="Search by name"
                  className="min-h-11 w-full rounded-full border border-border bg-paper pl-10 pr-4 text-[14px] outline-none"
                />
              </label>
              {!openPiece && (
                <div role="group" aria-label="Which media" className="mb-3 flex flex-wrap gap-2">
                  {([[true, `Approved · ${approvedCount}`], [false, `All media · ${media.length}`]] as const).map(([only, label]) => (
                    <button key={label} type="button" aria-pressed={approvedOnly === only} onClick={() => setApprovedOnly(only)}
                      className={cn('min-h-11 rounded-full border px-4 text-[13px] font-semibold',
                        approvedOnly === only ? 'border-foreground bg-foreground text-background' : 'border-border bg-paper hover:bg-muted')}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {openPiece ? (
                <PieceFiles m={openPiece} ticks={pieceTicks} setTicks={setPieceTicks}
                  onBack={() => setOpenPiece(null)}
                  onPost={slides => { setOpenPiece(null); onPick(openPiece, slides) }} />
              ) : shown.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">
                  {q.trim() ? (approvedOnly ? 'Nothing approved matches that. Try All media.' : 'Nothing matches that.') : approvedOnly ? 'Nothing approved yet. See All media for what is still being made.' : 'No media yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {shown.map(m => {
                    const tag = pieceTag(m, tz)
                    const fileCount = (m.allSlides.length ? m.allSlides : m.slides).length
                    return (
                    <div
                      key={m.itemId}
                      className={cn(
                        'group relative flex aspect-[4/5] flex-col overflow-hidden rounded-tile border border-border bg-foreground/[0.06] text-left',
                        m.ok ? 'hover:shadow-md' : 'border-dashed',
                      )}
                    >
                      <button
                        type="button"
                        disabled={!m.ok}
                        onClick={() => openFiles(m)}
                        title={m.ok
                          ? (m.needsClientApproval ? `${m.title} — ${NOT_CLIENT_APPROVED}` : m.title)
                          : `${m.title} — ${m.reason}`}
                        aria-label={m.ok ? `Choose ${m.title}` : `${m.title} — ${m.reason}`}
                        className="absolute inset-0 z-0 disabled:cursor-not-allowed"
                      />
                      <Thumb
                        slide={m.cover}
                        label={m.title}
                        className={cn('pointer-events-none h-full w-full', !m.ok && 'opacity-45')}
                      />
                      <span data-piece-tag={tag.tone} className={cn(
                        'pointer-events-none absolute left-1.5 top-1.5 max-w-[calc(100%-12px)] rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold leading-[1.3]',
                        tag.tone === 'waiting' ? 'bg-cream text-ink' : USE_TONE[tag.tone])}>
                        {tag.words}
                      </span>
                      {/* waiting on somebody, and this person could be that
                          somebody: one press signs it off, after one question */}
                      {!m.ok && mayApproveWithoutClient(role, m.status, m.clientSignsOff) && (
                        <button
                          type="button"
                          onClick={() => onApprove(m)}
                          className="absolute inset-x-1.5 bottom-[46px] z-10 flex min-h-11 items-center justify-center rounded-full bg-cream px-2 text-center text-[11px] font-semibold leading-[1.2] text-ink hover:opacity-90"
                        >
                          Approve without client
                        </button>
                      )}
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-ink/70 px-1.5 py-1 text-[11px] font-semibold text-cream">
                        <span className="block truncate">{m.title}</span>
                        {!m.ok && m.reason && (
                          <span className="block truncate font-normal text-cream/80">{m.reason}</span>
                        )}
                        {m.ok && m.needsClientApproval && (
                          <span className="block truncate font-normal text-cream/80">
                            {NOT_CLIENT_APPROVED}
                          </span>
                        )}
                        {/* where its files stand, counted (30 Oct 2026): "2 not scheduled · 3 scheduled" */}
                        {m.ok && fileCount > 1 && (
                          <span data-piece-uses className="block truncate font-normal text-cream/80">
                            {fileSummary((m.allSlides.length ? m.allSlides : m.slides).map(sl => sl.url), new Map(Object.entries(m.fileUse ?? {})))}
                          </span>
                        )}
                      </span>
                    </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <p className="text-[12px] text-muted-foreground">
          {UPLOAD_OUTCOME_LINE}
        </p>

        {source !== 'approved' && (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={chosen.length === 0 || busy || uploading}
              onClick={() => void makeThePost()}
              className="min-h-11 rounded-full bg-foreground px-5 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Setting it up…' : uploading ? 'Uploading…'
                : chosen.length > 1 ? `Use these ${chosen.length} files` : 'Use this file'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** What is going into the post, with a way to take one back out. */
function ChosenStrip({ files, onRemove }: {
  files: Slide[]
  onRemove: (index: number) => void
}) {
  if (files.length === 0) return null
  const images = files.filter(f => f.type === 'image').length
  const videos = files.length - images
  // what these files ADD UP TO, in the words the platforms use — so a person
  // knows they are making a carousel before the composer tells them
  const shape = videos > 0 && images > 0
    ? 'Photos and a video together: Instagram posts them as a carousel; TikTok and YouTube take the video only.'
    : videos > 1
      ? 'Several videos: Instagram takes up to twenty in a carousel; most other channels take one video per post.'
      : videos === 1
        ? 'One video — posts as a Reel on Instagram.'
        : images === 1
          ? 'One photo. Add more to make a carousel (up to twenty).'
          : `${images} photos — this posts as a carousel people swipe through.`
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] font-semibold">
        In this post · {files.length}
      </span>
      <span className="text-[12px] text-muted-foreground">{shape}</span>
      <div className="flex flex-wrap gap-2">
        {files.map((f, i) => (
          <div
            key={`${f.url}-${i}`}
            className="relative h-[72px] w-[72px] overflow-hidden rounded-tile border border-border bg-foreground/[0.06]"
          >
            <Thumb slide={f} label={f.name} className="h-full w-full" />
            {f.width && f.height && (
              <span className="absolute inset-x-0 bottom-0 bg-ink/70 px-1 py-0.5 text-center text-[9px] font-semibold leading-tight text-cream">
                {f.width}×{f.height}{f.seconds ? ` · ${Math.round(f.seconds)}s` : ''}
              </span>
            )}
            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label={`Remove ${f.name}`}
              className="absolute right-0.5 top-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-ink/70 text-cream hover:bg-ink"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** one piece's files, each tagged with where it stands, ticked to post (30 Oct 2026) */
function PieceFiles({ m, ticks, setTicks, onBack, onPost }: {
  m: RailMedia
  ticks: Set<string>
  setTicks: (next: Set<string>) => void
  onBack: () => void
  onPost: (slides: Slide[]) => void
}) {
  const files = m.allSlides.length ? m.allSlides : m.slides
  const uses = new Map<string, FileUse>(Object.entries(m.fileUse ?? {}))
  const free = files.filter(sl => !uses.has(sl.url))
  const chosen = files.filter(sl => ticks.has(sl.url))
  const flip = (url: string) => { const next = new Set(ticks); if (next.has(url)) next.delete(url); else next.add(url); setTicks(next) }
  return (
    <div data-piece-files className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center text-[13px] font-semibold underline-offset-4 hover:underline">← All media</button>
        <p className="min-w-0 flex-1 truncate text-[14px] font-semibold">{m.title}</p>
        <p className="text-[12px] text-muted-foreground">{fileSummary(files.map(sl => sl.url), uses)}</p>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {files.map((sl, i) => {
          const on = ticks.has(sl.url)
          const t = fileTag(uses.get(sl.url))
          return (
            <button key={sl.url} type="button" onClick={() => flip(sl.url)} aria-pressed={on}
              aria-label={`${on ? 'Untick' : 'Tick'} ${sl.name || `file ${i + 1}`}, ${t.words}`}
              className={cn('relative aspect-[4/5] overflow-hidden rounded-tile bg-foreground/[0.06]', on ? 'outline outline-2 outline-offset-1 outline-foreground' : 'opacity-70')}>
              <Thumb slide={sl} label={sl.name} className="pointer-events-none h-full w-full" />
              <span className={cn('absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold', on ? 'bg-foreground text-background' : 'bg-cream/90 text-ink')}>{on ? <Check className="h-3 w-3" aria-hidden /> : i + 1}</span>
              <span data-file-use={t.tone} className={cn('absolute inset-x-0 bottom-0 px-1.5 py-1 text-center text-[11px] font-bold', USE_TONE[t.tone])}>{t.words}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-3">
          {free.length > 0 && free.length < files.length && (
            <button type="button" onClick={() => setTicks(new Set(free.map(sl => sl.url)))} className="inline-flex min-h-11 items-center text-[12px] font-semibold underline-offset-4 hover:underline">Tick the {free.length} not scheduled</button>
          )}
          <button type="button" onClick={() => setTicks(new Set(chosen.length === files.length ? [] : files.map(sl => sl.url)))} className="inline-flex min-h-11 items-center text-[12px] font-semibold underline-offset-4 hover:underline">
            {chosen.length === files.length ? 'Untick all' : 'Tick all'}
          </button>
        </div>
        <button type="button" disabled={chosen.length === 0} onClick={() => onPost(chosen)}
          className="min-h-11 rounded-full bg-foreground px-5 text-[13px] font-semibold text-background disabled:opacity-40">
          Post {chosen.length} {chosen.length === 1 ? 'file' : 'files'}
        </button>
      </div>
    </div>
  )
}
