'use client'

import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, Lock, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRow, useTable } from '@/lib/db-client'
import type { Batch, ContentItem, DrivePull, EncodeJob, ItemComment, TeamUser, TeamUserClient } from '@/lib/db-types'
import { cardPeople, type CardPerson } from '../../../../lib/card-people-core'
import MentionBox from '../../../MentionBox'
import { driveTargetOf } from '../../../../lib/card-link-core'
import { filesOf, pullId, type PullFile } from '../../../../lib/drive-pull-core'
import { fileRound, roundLabel, versionLabel } from '../../../../lib/edit-round-core'
import { kindOf } from '../../../../lib/files-core'
import { finalFilesAsPulls } from '../../../../lib/final-files-core'
import { usePreviewRows } from '../../../../components/media/usePreviewRows'
import { hlsManifestUrl, useHlsSource } from '../../../../components/media/useHlsSource'
import { streamBaseUrl } from '../../../../lib/stream-core'
import { clipSource, encoderStills, playableUrl, type ClipPick } from '../../../../lib/playable-core'
import PageTitle from '../../../ui/PageTitle'
import { personLabel } from '../../../../lib/identity-core'
import { commentsOnClip, formatStamp, reviewPath } from '../../../../lib/video-review-core'
import { canReadClientComments, visibleComments } from '../../../../lib/comment-access-core'
import { useRole } from '../../../useRole'
import type { Role } from '../../../../lib/identity-core'
import { LinkedText } from '@/app/components/LinkedText'

/**
 * SIDE BY SIDE (the owner, 16 Sep 2026: "a new feature called select view
 * where I can choose videos, as many as I want, taking up the entire page,
 * evenly across both sides — 2, and +2 more would be possible too — where
 * I can see the video and the comments between all the versions").
 *
 * The card page's Select mode picks the files — from the folder to work
 * from and from any version tab — and this page lays them out two across,
 * wrapping onto new rows, videos and pictures alike. Each has its own
 * player, its version, its comments in time order, and a box to add one.
 * The address carries the picks (`?f=<fileId>@<round>,…`), so the view can
 * be sent to somebody.
 */
export function parsePicks(f: string | null): { id: string; round: number | null }[] {
  return String(f ?? '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [id, r] = s.split('@')
    const round = Number(r)
    // 0 is a pick from the folder to work from — shown as that, never as a version (16 Sep 2026)
    return { id, round: r === '0' ? 0 : Number.isFinite(round) && round >= 1 ? round : null }
  })
}

function ClipPanel({ itemId, file, src, streamBase, comments, nameOf, fromClient, one, people, fromFolder = false, labelOf = roundLabel, state = 'play', poster = null }: {
  /** what the player has to play: a copy, or none yet (playable-core clipSource) */
  state?: ClipPick['state']
  /** our encoder's still of the clip, shown until it plays */
  poster?: string | null
  /** the card's client-numbered version (edit-round-core.versionLabel, 30 Sep 2026) */
  labelOf?: (round: number) => string
  itemId: string
  file: PullFile
  /** picked from the folder to work from: the pill says so, not a version */
  fromFolder?: boolean
  src: string | null
  streamBase: string | null
  comments: ItemComment[]
  nameOf: (uid: string | null | undefined) => string
  fromClient: (uid: string | null | undefined) => boolean
  one: boolean
  /** who "@" offers */
  people: CardPerson[]
}) {
  const video = useRef<HTMLVideoElement>(null)
  const isImage = kindOf(file.mime, file.name) === 'image'
  useHlsSource(video as RefObject<HTMLVideoElement | null>, isImage ? null : streamBase ? hlsManifestUrl(streamBase) : src)
  const [now, setNow] = useState(0)
  const [text, setText] = useState('')
  const [stamp, setStamp] = useState(true)
  const [sending, setSending] = useState(false)
  const seek = (at: number) => { const v = video.current; if (!v) return; v.currentTime = at; void v.play().catch(() => undefined) }
  const send = async () => {
    const body = text.trim()
    if (!body) return
    setSending(true)
    try {
      const at = stamp && !isImage ? Math.floor(video.current?.currentTime ?? 0) : null
      const res = await fetch(`/api/production/items/${itemId}/comments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, video_file_id: file.id, video_file_name: file.name, ...(at !== null ? { video_timestamp_sec: at } : {}) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'Could not send')
      setText('')
      toast.success(at !== null ? `Noted at ${formatStamp(at)}` : 'Noted')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send')
    } finally { setSending(false) }
  }
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-card p-4" aria-label={file.name} data-clip-panel>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold" title={file.name}>{file.name}</span>
        <span className="rounded-full bg-foreground px-2.5 py-0.5 text-[12px] font-semibold text-background">{fromFolder ? 'Folder to work from' : labelOf(fileRound(file))}</span>
        <Link href={reviewPath(itemId, file.id, file.name)} className="text-[12px] text-muted-foreground underline-offset-4 hover:underline">Open on its own</Link>
      </div>
      {/* THE VIDEO AND WHAT WAS SAID ON IT, SIDE BY SIDE (the owner, 22 Oct 2026: "please make the ui nice") — one file
          gets the comments beside it; two or more stack them under each video */}
      <div className={`grid gap-4 ${one ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : 'grid-cols-1'}`}>
        <div className="min-w-0">
          {isImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- the file itself
            <img src={src ?? ''} alt={file.name} className={`w-full rounded-tile bg-foreground/[0.06] object-contain ${one ? 'max-h-[72vh]' : 'max-h-[52vh]'}`} />
          ) : (
            // THE STAGE KEEPS ITS SHAPE (the owner, 23 Nov 2026: "something weird happens when we compare it"): each
            // player was handed the camera master, a browser took only the sound from it, and with no picture the
            // player fell to a thin black bar. It plays our encoder's copy now, in a 16:9 stage that holds its size
            // whatever is in it, and says so when the copy is still being made.
            <div className={`relative w-full overflow-hidden rounded-tile bg-black ${one ? 'max-h-[72vh]' : 'max-h-[52vh]'}`} style={{ aspectRatio: '16 / 9' }} data-compare-stage>
              <video ref={video} controls playsInline preload="metadata" poster={poster ?? undefined}
                className="absolute inset-0 h-full w-full object-contain"
                onTimeUpdate={e => setNow(e.currentTarget.currentTime)} />
              {(state === 'making' || state === 'failed') && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-black px-6 text-center text-white" role="status" data-clip-copy={state}>
                  <p className="text-[15px] font-semibold">{state === 'failed' ? 'This file could not be made playable' : 'Making a copy that plays here'}</p>
                  <p className="max-w-md text-[13px] leading-snug text-white/75">
                    {state === 'failed'
                      ? 'It is a very heavy master export. Export it again as H.264 (.mp4) and upload that, and it will play.'
                      : 'This is a very heavy master export, too big to play as it is. A lighter copy is being made and will start here by itself in a few minutes.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
        <div className={`flex min-w-0 flex-col rounded-inner border border-border bg-surface ${one ? 'lg:max-h-[72vh]' : ''}`}>
          <p className="flex items-center justify-between border-b border-border px-3 py-2 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span>Comments · {comments.length}</span>
            {!isImage && <span className="font-mono normal-case tracking-normal">{formatStamp(now)}</span>}
          </p>
          <ul className={`flex flex-1 flex-col gap-2 overflow-y-auto p-3 ${one ? 'min-h-[160px]' : 'max-h-[30vh]'}`}>
            {comments.length === 0 && <li className="py-6 text-center text-[13px] text-muted-foreground">Nothing said on this one yet.</li>}
            {comments.map(c => (
              <li key={c.id} className={`rounded-inner p-2.5 text-[13px] ${fromClient(c.author_id) ? 'bg-tint-blue' : 'bg-card'}`}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {typeof c.video_timestamp_sec === 'number' && !isImage && (
                    <button type="button" onClick={() => seek(c.video_timestamp_sec as number)} title="Play from here"
                      className="rounded-full bg-foreground px-2 py-0.5 font-mono text-[11px] font-semibold text-background">{formatStamp(c.video_timestamp_sec)}</button>
                  )}
                  <span className="font-semibold">{nameOf(c.author_id)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${fromClient(c.author_id) ? 'bg-accent-blue text-white' : 'bg-foreground/[0.08] text-muted-foreground'}`}>
                    {fromClient(c.author_id) ? 'Client' : 'Team'}
                  </span>
                  {c.created_at && <span className="ml-auto text-[11px] text-muted-foreground">{new Date(c.created_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words"><LinkedText text={c.body} /></p>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2 border-t border-border p-3">
            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden /> Team only — the client never sees this</p>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1"><MentionBox value={text} onChange={setText} rows={2} openUp disabled={sending} onSubmit={() => void send()}
                members={people} placeholder="What needs changing here? Type @ to tag someone"
                className="w-full rounded-inner border border-border bg-card px-3 py-2 text-[16px] outline-none focus:border-foreground/40 md:text-[13px]" /></div>
              <Button disabled={sending || !text.trim()} onClick={() => void send()} aria-label="Add the comment"
                className="h-11 w-11 shrink-0 self-end rounded-full bg-foreground p-0 text-background">
                <Send className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            {!isImage && (
              <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-foreground" checked={stamp} onChange={e => setStamp(e.target.checked)} />
                Pin it to {formatStamp(now)} in the video
              </label>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

export default function ComparePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const search = useSearchParams()
  const picks = useMemo(() => parsePicks(search.get('f')), [search])
  const { row: item, loading } = useRow<ContentItem>('content_items', id)
  const { row: shootRow } = useRow<Batch>('batches', item?.batch_id ?? null)
  const { rows: cardPulls } = useTable<DrivePull>('drive_pulls', { by: { scope_id: id } as never })
  const footageId = driveTargetOf(shootRow?.footage_url)?.id ?? null
  const { row: footagePull } = useRow<DrivePull>('drive_pulls', footageId ? pullId(footageId) : null)
  const files = useMemo(() => [...[...cardPulls, footagePull].flatMap(p => filesOf(p).map(f => ({ ...f, _folder: (p as { purpose?: string | null } | null)?.purpose !== 'finished' }))), ...finalFilesAsPulls(item ?? {}).map(f => ({ ...f, _folder: false }))].filter(f => f.status === 'done' && !!f.url), [cardPulls, footagePull, item])
  // each pick: the file at that round; a folder pick takes the folder's copy; else the newest copy of it
  const chosen = useMemo(() => picks.map(p => {
    const same = files.filter(f => f.id === p.id)
    const file = p.round === 0
      ? (same.find(f => f._folder) ?? same[0] ?? null)
      : (p.round !== null ? same.find(f => fileRound(f) === p.round) : null) ?? [...same].sort((a, b) => fileRound(b) - fileRound(a))[0] ?? null
    return file ? { file, fromFolder: p.round === 0 } : null
  }).filter((x): x is { file: PullFile & { _folder: boolean }; fromFolder: boolean } => x !== null), [picks, files])
  const previews = usePreviewRows(chosen.map(c => c.file.url as string))
  // our encoder's copies: what a heavy master plays from here, and the still shown until it does (23 Nov 2026)
  const { rows: encodeRows, loading: encodeLoading } = useTable<EncodeJob>('encode_jobs')
  const byItem = useMemo(() => ({ item_id: id }), [id])
  const { rows: allComments } = useTable<ItemComment>('item_comments', { by: byItem })
  const { rows: team } = useTable<TeamUser>('team_users')
  const { rows: clientLinks } = useTable<TeamUserClient>('team_user_clients')
  const { me } = useRole()
  const nameOf = (uid: string | null | undefined) => { const u = team.find(t => t.id === uid); return u ? personLabel(u.name, u.email) : 'Someone' }
  const fromClient = (uid: string | null | undefined) => team.find(t => t.id === uid)?.role === 'client'
  const visible = useMemo(() => me
    ? visibleComments(me.role as Role, me.id, allComments.map(c => ({ ...c, visibility: String(c.visibility ?? 'internal'), assigned_to: c.assigned_to ?? null, parent_id: c.parent_id ?? null })) as never) as unknown as ItemComment[]
    : [], [allComments, me])
  void canReadClientComments
  const people = useMemo(() => item ? cardPeople(item as never, team as never, clientLinks as never, me?.id) : [], [item, team, clientLinks, me?.id])

  if (loading) return <div className="flex flex-col gap-4"><Skeleton className="h-6 w-40" /><Skeleton className="h-64 w-full" /></div>
  if (!item) return <div className="flex flex-col gap-4"><PageTitle title="Card not found" summary="It may have been deleted, or the link is not quite right." /></div>
  const one = chosen.length === 1
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={() => router.push(`/dashboard/editor/${id}`)}
        className="inline-flex min-h-11 w-fit items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden /> {item.title}
      </button>
      <PageTitle title={`${item.title} — side by side`} summary={chosen.length > 0 ? `${chosen.length} ${chosen.length === 1 ? 'file' : 'files'} from the card, each with its comments. Pick more from the card's Select mode.` : 'Nothing picked yet. Go back to the card, press Select, tick the files and press Open side by side.'} />
      <div className={`grid gap-4 ${one ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`} data-compare-grid>
        {chosen.map(({ file: f, fromFolder }) => {
          const p = previews.get(f.url as string)
          const base = p && p.state === 'ready' ? streamBaseUrl(p) : null
          const master = f.url as string
          const isImage = kindOf(f.mime, f.name) === 'image'
          const copy = playableUrl(master, encodeRows)
          const pick = clipSource({
            master, masterBytes: f.size ?? null, hls: null, encoded: copy !== master ? copy : null,
            jobsLoaded: !encodeLoading, copyFailed: encodeRows.some(r => r.source_url === master && r.status === 'failed'), fallback: master,
          })
          return <ClipPanel people={people} key={`${f.id}@${fromFolder ? 'folder' : fileRound(f)}`} itemId={id} file={f} src={isImage ? master : pick.src} state={isImage || base ? 'play' : pick.state} poster={isImage ? null : encoderStills(master, encodeRows)?.poster ?? null} streamBase={base} comments={commentsOnClip(visible as never, f.id) as ItemComment[]} nameOf={nameOf} fromClient={fromClient} one={one} fromFolder={fromFolder} labelOf={r => versionLabel(item as never, r)} />
        })}
      </div>
    </div>
  )
}
