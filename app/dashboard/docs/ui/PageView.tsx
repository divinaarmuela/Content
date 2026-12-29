'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, ImagePlus, MoreHorizontal, Smile, Star, Check, Loader2, AlertCircle, Menu, Building2, Copy, Trash2, Link as LinkIcon, MoveRight, History as HistoryIcon } from 'lucide-react'
import { breadcrumbs as crumbsOf, coverStyle, editedAgo, COVER_SWATCHES, type DocMeta } from '@/app/lib/docs-core'
import { SaveQueue, newSessionId, type SaveStatus } from '@/app/lib/docs-autosave-core'
import { useDocs } from './store'
import { useLiveMode } from './live/useLiveMode'
import { personColour } from '@/app/lib/docs-collab-core'
import { EmojiGrid, Popover, MenuItem, MovePicker } from './bits'
import DatabaseView from './db/DatabaseView'
import { RowFullPage } from './db/RowPeek'
import CommentsPanel, { CommentsFrame, useSelectionAnchor, jumpToBlock, type Anchor } from './comments/CommentsPanel'
import { HistoryPanel, VersionPreview } from './history/History'
import type { VersionMeta } from './api'
import { useTeamComments, CommentsButton, SelectionCommentButton, ShareButton } from './comments/TeamComments'

const Editor = dynamic(() => import('./Editor'), { ssr: false, loading: () => <EditorSkeleton /> })

/** one id per open tab: the server refuses an older save from the same tab (docs-autosave-core acceptSave) */
const SESSION = typeof window === 'undefined' ? 'server' : newSessionId()

function EditorSkeleton() {
  return (
    <div className="space-y-3 px-6 sm:px-[54px] py-2" aria-hidden>
      {[92, 76, 84, 40].map((w, i) => <div key={i} className="h-4 animate-pulse rounded bg-neutral-100" style={{ width: `${w}%` }} />)}
    </div>
  )
}

export default function PageView({ id, onOpenSidebar }: { id: string; onOpenSidebar: () => void }) {
  const { byId, ws, getBody, cachedBody, touchRecent, setCachedContent, patchLocal, api, leaving } = useDocs()
  const meta = byId.get(id)
  const [body, setBody] = useState(() => cachedBody(id) ?? null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [saveErr, setSaveErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoadErr(null)
    const have = cachedBody(id)
    setBody(have ?? null)
    if (!have) getBody(id).then(b => { if (alive) setBody(b) }, e => { if (alive) setLoadErr(e instanceof Error ? e.message : 'Could not open') })
    touchRecent(id)
    return () => { alive = false }
  }, [id, cachedBody, getBody, touchRecent])

  // THE AUTOSAVE: one queue per open page; flushed when the page is left, hidden or the tab closes
  const queueRef = useRef<SaveQueue<() => unknown[]> | null>(null)
  // LIVE EDITING (29 Dec 2026): the switch and this page's live generation (live/useLiveMode)
  const liveMode = useLiveMode(id)
  const liveNow = useRef(false)
  const usedLive = useRef(false)
  const unloading = useRef(false)
  const myName = useRef<string | null>(null)
  myName.current = ws?.me.name ?? null
  useEffect(() => {
    const q = new SaveQueue<() => unknown[]>({
      delay: 600,
      send: async (get, seq) => {
        const content = get()
        setCachedContent(id, content)
        const r = await api.save(id, content, SESSION, seq, { keepalive: unloading.current, live: liveNow.current })
        if (!r.stale) patchLocal(id, { updated_at: r.updated_at, updated_by_name: myName.current })
      },
      onStatus: (s, err) => { setStatus(s); setSaveErr(s === 'error' ? err ?? 'Could not save' : null) },
    })
    queueRef.current = q
    const flush = () => { void q.flush() }
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!q.dirty) return
      unloading.current = true
      flush()
      e.preventDefault() // the browser asks "leave the page?" while a save is still out
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', onUnload)
      flush() // moving to another page: send what is waiting
      q.dispose()
    }
  }, [id, api, setCachedContent, patchLocal])

  const onChange = useCallback((get: () => unknown[]) => { queueRef.current?.change(get) }, [])

  // COMMENTS (stage 3): the right-hand panel (a sheet on a phone); ?comments=1 (the client-comment email) opens it
  const tc = useTeamComments(id)
  const [commentsOpen, setCommentsOpen] = useState(false)
  useEffect(() => { if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('comments') === '1') setCommentsOpen(true) }, [id])
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const sel = useSelectionAnchor(scrollRef)

  // HISTORY: the right-hand panel lists editing sessions; one picked shows over the page with Restore
  const [historyOpen, setHistoryOpen] = useState(false)
  const [picked, setPicked] = useState<{ v: VersionMeta; latestAt: string | null } | null>(null)
  const [historyTick, setHistoryTick] = useState(0)
  const [editorKey, setEditorKey] = useState(0)
  useEffect(() => { setHistoryOpen(false); setPicked(null) }, [id])
  const openHistory = useCallback(() => { void queueRef.current?.flush(); setCommentsOpen(false); setHistoryOpen(true); setHistoryTick(t => t + 1) }, [])
  const afterRestore = useCallback(() => {
    setPicked(null)
    void api.getPage(id).then(b => { setCachedContent(id, b.content); setBody(b); setEditorKey(k => k + 1); setHistoryTick(t => t + 1) })
  }, [api, id, setCachedContent])

  // live only on a page that can be edited (not in the trash) and only once we know who is typing
  const me = ws?.me
  const liveOk = liveMode.on && !!me && !!meta && !meta.archived_at && !isUnderTrash(meta, byId) && meta.kind !== 'database'
  liveNow.current = liveOk
  const live = useMemo(() => (liveOk && me ? {
    epoch: liveMode.epoch,
    user: { name: me.name || 'Someone', color: personColour(me.id) },
    fresh: async () => (await api.getPage(id)).content,
  } : null), [liveOk, liveMode.epoch, me, api, id])

  // BACK TO THE ORDINARY EDITOR after live editing (the switch went off): this tab's copy may be older than what
  // others typed live, so the page is read fresh before anyone can save over it
  useEffect(() => {
    if (liveOk) { usedLive.current = true; return }
    if (!liveMode.ready || !usedLive.current) return
    let alive = true
    void api.getPage(id).then(b => { if (alive) { setCachedContent(id, b.content); setBody(b); setEditorKey(k => k + 1) } }, () => {})
    return () => { alive = false }
  }, [liveOk, liveMode.ready, api, id, setCachedContent])

  // not a page: maybe a database row opened as a full page
  if (!meta && ws) return <RowFullPage id={id} onOpenSidebar={onOpenSidebar} />
  if (!meta) {
    return (
      <div className="flex h-full flex-col">
        <TopBar onOpenSidebar={onOpenSidebar} meta={null} status="idle" saveErr={null} />
        <div className="grid flex-1 place-items-center p-8 text-center text-[14px] text-neutral-500">
          {ws ? 'This page is not here any more. It may have been deleted.' : <Loader2 className="h-5 w-5 animate-spin" />}
        </div>
      </div>
    )
  }

  const archived = !!meta.archived_at || isUnderTrash(meta, byId)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar onOpenSidebar={onOpenSidebar} meta={meta} status={status} saveErr={saveErr}
        extras={<CommentsButton count={tc.open} active={commentsOpen} onClick={() => { setHistoryOpen(false); setPicked(null); setCommentsOpen(o => !o) }} />} onHistory={openHistory} />
      <div className="relative flex min-h-0 min-w-0 flex-1">
      <div ref={scrollRef} className="docs-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) void queueRef.current?.flush() }}>
        {archived && !leaving(meta.id) && <TrashBanner id={meta.id} />}
        <Cover meta={meta} />
        <div className={`mx-auto w-full ${meta.full_width || meta.kind === 'database' ? 'max-w-none px-2 sm:px-10' : 'max-w-[860px] px-4 sm:px-6'}`}>
          <Header meta={meta} readOnly={archived} />
          {meta.kind === 'database' ? (
            // a fixed height, so a long table scrolls inside itself and only the rows in sight are drawn
            <div className="flex h-[max(420px,calc(100dvh-var(--dbx-chrome,9rem)-200px))] flex-col px-4 pb-6 sm:px-[54px]"><DatabaseView id={id} /></div>
          ) : loadErr ? (
            <p className="px-6 sm:px-[54px] py-6 text-[14px] text-red-600">{loadErr} <button className="underline" onClick={() => { setLoadErr(null); getBody(id).then(setBody, e => setLoadErr(String(e?.message ?? e))) }}>Try again</button></p>
          ) : body && liveMode.ready ? (
            <div className="pb-[30vh]">
              <Editor key={`${id}:${editorKey}:${live ? `live-${liveMode.epoch}` : 'plain'}`} pageId={id} initialContent={body.content} onChange={onChange} smallText={meta.small_text} live={live} />
            </div>
          ) : <EditorSkeleton />}
        </div>
      </div>
      {picked && (
        <VersionPreview pageId={id} version={picked.v} latestAt={picked.latestAt} currentContent={cachedBody(id)?.content ?? body?.content ?? []}
          onClose={() => { setPicked(null); if (window.innerWidth < 768) setHistoryOpen(true) }} onRestored={afterRestore} />
      )}
      <CommentsFrame open={historyOpen} onClose={() => { setHistoryOpen(false); setPicked(null) }}>
        <HistoryPanel pageId={id} picked={picked?.v.id ?? null} reloadTick={historyTick} onPick={(v, latestAt) => { setPicked({ v, latestAt }); if (window.innerWidth < 768) setHistoryOpen(false) /* a phone: the sheet makes way */ }} onClose={() => { setHistoryOpen(false); setPicked(null) }} />
      </CommentsFrame>
      <CommentsFrame open={commentsOpen} onClose={() => setCommentsOpen(false)}>
        <CommentsPanel pageId={id} comments={tc.list} onServerComment={tc.upsert} adapter={tc.adapter} anchor={anchor}
          clearAnchor={() => setAnchor(null)} onJump={b => jumpToBlock(scrollRef.current, b)} onClose={() => setCommentsOpen(false)} />
      </CommentsFrame>
      </div>
      {sel.anchor && sel.rect && !archived && (
        <SelectionCommentButton rect={sel.rect} onClick={() => { setAnchor(sel.anchor); setCommentsOpen(true); sel.reset() }} />
      )}
    </div>
  )
}

function isUnderTrash(meta: DocMeta, byId: Map<string, DocMeta>): boolean {
  let cur = meta.parent_id ? byId.get(meta.parent_id) : undefined
  const seen = new Set<string>()
  while (cur && !seen.has(cur.id)) { if (cur.archived_at) return true; seen.add(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined }
  return false
}

/** Only for a page opened while it is in the trash (from Trash, an old link): a calm bar, the red is the words. */
function TrashBanner({ id }: { id: string }) {
  const { restorePage, deleteForever, navigate } = useDocs()
  return (
    <div className="docs-trashbar mx-auto mt-3 flex w-[calc(100%-2rem)] max-w-[860px] flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-2.5 text-[13px] text-neutral-600" role="status">
      <span className="flex items-center gap-2 font-medium text-red-600"><Trash2 className="h-4 w-4" />This page is in the Trash</span>
      <span className="ml-auto flex gap-2">
        <button className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 font-medium text-neutral-800 hover:bg-neutral-100" onClick={() => void restorePage(id)}>Restore</button>
        <button className="rounded-md px-2.5 py-1 text-red-600 hover:bg-neutral-100" onClick={() => {
          if (window.confirm('Delete this page and its sub-pages for good? This cannot be undone.')) { navigate(null); void deleteForever(id) }
        }}>Delete for good</button>
      </span>
    </div>
  )
}

function SaveBadge({ status, saveErr }: { status: SaveStatus; saveErr: string | null }) {
  if (status === 'error') return <span className="flex items-center gap-1 text-[12px] text-red-600" title={saveErr ?? ''}><AlertCircle className="h-3.5 w-3.5" />Not saved, retrying…</span>
  if (status === 'saving' || status === 'pending') return <span className="flex items-center gap-1 text-[12px] text-neutral-400"><Loader2 className="h-3 w-3 animate-spin" />Saving…</span>
  if (status === 'saved') return <span className="flex items-center gap-1 text-[12px] text-neutral-400"><Check className="h-3.5 w-3.5" />Saved</span>
  return null
}

function TopBar({ meta, status, saveErr, onOpenSidebar, extras, onHistory }: { meta: DocMeta | null; status: SaveStatus; saveErr: string | null; onOpenSidebar: () => void; extras?: React.ReactNode; onHistory?: () => void }) {
  const { ws, byId, navigate, toggleFavourite, patchPage, duplicatePage, trashPage, prefetch, moveTo, setNotice } = useDocs()
  const [menu, setMenu] = useState(false)
  const [moving, setMoving] = useState(false)
  const [clientOpen, setClientOpen] = useState(false)
  const crumbs = useMemo(() => (meta ? crumbsOf(meta.id, [...byId.values()]) : []), [meta, byId])
  const fav = !!meta && (ws?.favourites ?? []).includes(meta.id)
  const client = meta?.client_id ? ws?.clients.find(c => c.id === meta.client_id) : null
  // long trails fold the middle away, as Notion does
  const shown = crumbs.length > 3 ? [crumbs[0], null, ...crumbs.slice(-2)] : crumbs
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b border-transparent px-2 sm:px-3">
      <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100 md:hidden" onClick={onOpenSidebar} aria-label="Show pages">
        <Menu className="h-4 w-4" />
      </button>
      <nav className="flex min-w-0 flex-1 items-center gap-0.5 text-[13px] text-neutral-600" aria-label="Where this page is">
        {meta && shown.map((c, i) => c ? (
          <span key={c.id} className="flex min-w-0 items-center gap-0.5">
            <button className="max-w-[160px] truncate rounded px-1.5 py-0.5 hover:bg-neutral-100" onMouseEnter={() => prefetch(c.id)} onClick={() => navigate(c.id)}>
              {c.icon ? `${c.icon} ` : ''}{c.title || 'Untitled'}
            </button>
            <ChevronRight className="h-3 w-3 shrink-0 text-neutral-300" />
          </span>
        ) : <span key={`gap${i}`} className="flex items-center gap-0.5 px-1 text-neutral-400">…<ChevronRight className="h-3 w-3 text-neutral-300" /></span>)}
        {meta && <span className="truncate px-1.5 py-0.5 text-neutral-800">{meta.icon ? `${meta.icon} ` : ''}{meta.title || 'Untitled'}</span>}
      </nav>
      <div className="flex shrink-0 items-center gap-1">
        <span className="mr-1 hidden sm:block"><SaveBadge status={status} saveErr={saveErr} /></span>
        {meta && (
          <>
            <div className="relative">
              <button
                className={`flex h-8 items-center gap-1 rounded px-2 text-[13px] hover:bg-neutral-100 ${client ? 'text-neutral-700' : 'text-neutral-400'}`}
                onClick={() => setClientOpen(o => !o)} title="Which client this page is about"
              >
                <Building2 className="h-4 w-4" /><span className="hidden max-w-[140px] truncate sm:inline">{client?.name ?? 'Client'}</span>
              </button>
              {clientOpen && (
                <Popover onClose={() => setClientOpen(false)} align="right">
                  <ClientPicker value={meta.client_id} onPick={cid => { setClientOpen(false); void patchPage(meta.id, { client_id: cid }) }} />
                </Popover>
              )}
            </div>
            {meta.kind !== 'database' && <ShareButton pageId={meta.id} clientId={meta.client_id} onPickClient={() => setClientOpen(true)} />}
            {extras}
            <button className="grid h-8 w-8 place-items-center rounded hover:bg-neutral-100" onClick={() => void toggleFavourite(meta.id)} title={fav ? 'Remove from favourites' : 'Add to favourites'}>
              <Star className={`h-4 w-4 ${fav ? 'fill-amber-400 text-amber-400' : 'text-neutral-500'}`} />
            </button>
            <div className="relative">
              <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={() => setMenu(m => !m)} aria-label="Page options">
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {menu && (
                <Popover onClose={() => { setMenu(false); setMoving(false) }} align="right">
                  {moving ? (
                    <MovePicker id={meta.id} onPick={pid => { setMenu(false); setMoving(false); void moveTo(meta.id, pid) }} />
                  ) : (
                    <div className="w-60 py-1">
                      <Toggle label="Full width" on={meta.full_width} onClick={() => void patchPage(meta.id, { full_width: !meta.full_width })} />
                      <Toggle label="Small text" on={meta.small_text} onClick={() => void patchPage(meta.id, { small_text: !meta.small_text })} />
                      <div className="my-1 border-t border-neutral-100" />
                      <MenuItem icon={<LinkIcon className="h-4 w-4" />} label="Copy link" onClick={() => {
                        void navigator.clipboard?.writeText(`${location.origin}/dashboard/docs/${meta.id}`).then(() => setNotice('Link copied'))
                        setMenu(false)
                      }} />
                      {onHistory && meta.kind !== 'database' && <MenuItem icon={<HistoryIcon className="h-4 w-4" />} label="History" onClick={() => { setMenu(false); onHistory() }} />}
                      <MenuItem icon={<Copy className="h-4 w-4" />} label="Duplicate" onClick={() => { setMenu(false); void duplicatePage(meta.id) }} />
                      <MenuItem icon={<MoveRight className="h-4 w-4" />} label="Move to" onClick={() => setMoving(true)} />
                      <MenuItem icon={<Trash2 className="h-4 w-4" />} label="Move to trash" danger onClick={() => { setMenu(false); void trashPage(meta.id) }} />
                      <div className="mt-1 border-t border-neutral-100 px-3 pt-2 text-[11px] leading-4 text-neutral-400">
                        Made by {meta.created_by_name ?? 'someone'}<br />Last edited by {meta.updated_by_name ?? 'someone'}, {editedAgo(meta.updated_at)}
                      </div>
                    </div>
                  )}
                </Popover>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Toggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[13px] text-neutral-700 hover:bg-neutral-100" onClick={onClick} role="switch" aria-checked={on}>
      {label}
      <span className={`relative h-4 w-7 rounded-full transition-colors ${on ? 'bg-[#1838E0]' : 'bg-neutral-300'}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

function ClientPicker({ value, onPick }: { value: string | null; onPick: (id: string | null) => void }) {
  const { ws } = useDocs()
  const [q, setQ] = useState('')
  const list = (ws?.clients ?? []).filter(c => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 50)
  return (
    <div className="w-64 p-1">
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find a client…" className="mb-1 w-full rounded border border-neutral-200 px-2 py-1.5 text-[13px] outline-none focus:border-neutral-400" />
      <div className="max-h-64 overflow-y-auto">
        {value && <MenuItem label="No client" onClick={() => onPick(null)} />}
        {list.map(c => <MenuItem key={c.id} label={c.name} onClick={() => onPick(c.id)} active={c.id === value} />)}
        {!list.length && <p className="px-3 py-2 text-[12px] text-neutral-400">No client by that name</p>}
      </div>
    </div>
  )
}

function Cover({ meta }: { meta: DocMeta }) {
  const style = coverStyle(meta.cover)
  const [open, setOpen] = useState(false)
  if (!style) return null
  return (
    <div className="group relative h-[22vh] min-h-[120px] w-full sm:h-[30vh]" style={{ ...style, backgroundPosition: meta.cover?.startsWith('https') ? `center ${meta.cover_y ?? 50}%` : undefined }}>
      <div className="absolute bottom-2 right-3 flex gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
        <button className="rounded bg-white/90 px-2 py-1 text-[12px] text-neutral-700 shadow-sm hover:bg-white" onClick={() => setOpen(true)}>Change cover</button>
        {meta.cover?.startsWith('https') && <div className="rounded bg-white/90 px-2 py-1 text-[12px] text-neutral-700 shadow-sm" title="Move the picture up or down">
          <CoverNudge meta={meta} />
        </div>}
      </div>
      {open && <div className="absolute bottom-10 right-3 z-30"><Popover onClose={() => setOpen(false)} align="right" inline><CoverPicker meta={meta} onDone={() => setOpen(false)} /></Popover></div>}
    </div>
  )
}

function CoverNudge({ meta }: { meta: DocMeta }) {
  const { patchPage } = useDocs()
  const y = meta.cover_y ?? 50
  return (
    <span className="flex items-center gap-1">
      <button aria-label="Show more of the top" onClick={() => void patchPage(meta.id, { cover_y: Math.max(0, y - 15) })}>▲</button>
      <button aria-label="Show more of the bottom" onClick={() => void patchPage(meta.id, { cover_y: Math.min(100, y + 15) })}>▼</button>
    </span>
  )
}

function CoverPicker({ meta, onDone }: { meta: DocMeta; onDone: () => void }) {
  const { patchPage, api, setNotice } = useDocs()
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  return (
    <div className="w-72 p-2">
      <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-400">Colours</p>
      <div className="grid grid-cols-6 gap-1.5 pb-2">
        {Object.entries(COVER_SWATCHES).map(([k, bg]) => (
          <button key={k} className={`h-8 rounded ring-offset-1 hover:ring-2 hover:ring-neutral-300 ${meta.cover === k ? 'ring-2 ring-[#1838E0]' : ''}`} style={{ background: bg }} aria-label={k.split(':')[1]}
            onClick={() => { void patchPage(meta.id, { cover: k }); onDone() }} />
        ))}
      </div>
      <div className="flex gap-1.5">
        <button className="flex flex-1 items-center justify-center gap-1 rounded border border-neutral-200 py-1.5 text-[13px] hover:bg-neutral-50 disabled:opacity-50" disabled={busy} onClick={() => file.current?.click()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Upload a picture
        </button>
        {meta.cover && <button className="rounded border border-neutral-200 px-2 py-1.5 text-[13px] text-neutral-600 hover:bg-neutral-50" onClick={() => { void patchPage(meta.id, { cover: null }); onDone() }}>Remove</button>}
      </div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={async e => {
        const f = e.target.files?.[0]
        if (!f) return
        setBusy(true)
        try { const url = await api.upload(f); await patchPage(meta.id, { cover: url, cover_y: 50 }); onDone() } catch (err) { setNotice(err instanceof Error ? err.message : 'Upload failed') } finally { setBusy(false) }
      }} />
    </div>
  )
}

function Header({ meta, readOnly }: { meta: DocMeta; readOnly: boolean }) {
  const { patchPage, saveTitle, flushTitle, takeTitleFocus } = useDocs()
  const [iconOpen, setIconOpen] = useState(false)
  const [coverOpen, setCoverOpen] = useState(false)
  const [title, setTitle] = useState(meta.title)
  const ta = useRef<HTMLTextAreaElement>(null)
  const editing = useRef(false)

  // another page opened, or the title changed elsewhere (sidebar rename) while not typing here
  useEffect(() => { if (!editing.current) setTitle(meta.title) }, [meta.id, meta.title])

  // a page just made with "New page": the keyboard goes to its title, as Notion does
  useEffect(() => {
    if (!readOnly && takeTitleFocus(meta.id)) { const el = ta.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } }
  }, [meta.id, readOnly, takeTitleFocus])

  useLayoutEffect(() => {
    const el = ta.current
    if (el) { el.style.height = '0px'; el.style.height = `${el.scrollHeight}px` }
  }, [title, meta.full_width])

  // leaving this page: send a title still waiting (the store also flushes on navigation, hide and close)
  useEffect(() => () => { void flushTitle(meta.id) }, [meta.id, flushTitle])

  return (
    <div className={`group/header relative px-6 sm:px-[54px] ${meta.cover ? '' : 'pt-12 sm:pt-20'}`}>
      {meta.icon && (
        <div className={`relative ${meta.cover ? '-mt-10' : ''}`}>
          <button className="rounded-md text-[64px] leading-none transition-colors hover:bg-neutral-100 sm:text-[72px]" onClick={() => !readOnly && setIconOpen(true)} aria-label="Change the icon">{meta.icon}</button>
          {iconOpen && <Popover onClose={() => setIconOpen(false)}><EmojiGrid onPick={e => { setIconOpen(false); void patchPage(meta.id, { icon: e }) }} onRemove={() => { setIconOpen(false); void patchPage(meta.id, { icon: null }) }} /></Popover>}
        </div>
      )}
      {!readOnly && (
        <div className={`flex h-8 items-center gap-1 text-[13px] text-neutral-400 transition-opacity sm:opacity-0 sm:group-hover/header:opacity-100 ${meta.cover && !meta.icon ? 'mt-3' : 'mt-2'}`}>
          {!meta.icon && (
            <span className="relative">
              <button className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-100" onClick={() => setIconOpen(true)}><Smile className="h-4 w-4" />Add icon</button>
              {iconOpen && <Popover onClose={() => setIconOpen(false)}><EmojiGrid onPick={e => { setIconOpen(false); void patchPage(meta.id, { icon: e }) }} /></Popover>}
            </span>
          )}
          {!meta.cover && (
            <span className="relative">
              <button className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-100" onClick={() => setCoverOpen(true)}><ImagePlus className="h-4 w-4" />Add cover</button>
              {coverOpen && <Popover onClose={() => setCoverOpen(false)}><CoverPicker meta={meta} onDone={() => setCoverOpen(false)} /></Popover>}
            </span>
          )}
        </div>
      )}
      <textarea
        ref={ta}
        value={title}
        readOnly={readOnly}
        rows={1}
        placeholder="Untitled"
        aria-label="Page title"
        className="docs-title block w-full resize-none overflow-hidden bg-transparent text-[32px] font-bold leading-tight text-neutral-900 outline-none placeholder:text-neutral-300 sm:text-[40px]"
        onFocus={() => { editing.current = true }}
        onBlur={() => { editing.current = false; void flushTitle(meta.id) }}
        onChange={e => {
          const v = e.target.value.replace(/[\r\n]+/g, ' ')
          setTitle(v)
          saveTitle(meta.id, v) // the sidebar and the breadcrumbs follow every key; the save is queued, newest last
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void flushTitle(meta.id)
            // into the first block, as Notion does
            const first = document.querySelector<HTMLElement>('.docs-editor [contenteditable="true"]')
            first?.focus()
          }
        }}
      />
      <p className="mb-2 mt-1 text-[12px] text-neutral-400">
        {meta.updated_by_name ? `Last edited by ${meta.updated_by_name}, ${editedAgo(meta.updated_at)}` : `Edited ${editedAgo(meta.updated_at)}`}
      </p>
    </div>
  )
}
