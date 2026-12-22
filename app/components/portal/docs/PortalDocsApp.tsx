'use client'

import '@/app/dashboard/docs/ui/docs.css'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, FileText, MessageSquare } from 'lucide-react'
import { Toaster } from 'sonner'
import PortalShell from '../PortalShell'
import { archivo, sometype } from '../../lama/fonts'
import { coverStyle, editedAgo } from '@/app/lib/docs-core'
import { openCount, type CommentRow } from '@/app/lib/docs-share-core'
import type { PortalDoc, PortalDocMeta } from '@/app/lib/docs-share'
import CommentsPanel, { CommentsFrame, jumpToBlock, useSelectionAnchor, type Anchor, type CommentsAdapter } from '@/app/dashboard/docs/ui/comments/CommentsPanel'
import { SelectionCommentButton } from './SelectionButton'
import { ReaderCtx } from './readerCtx'
import { useDarkMode } from '@/app/dashboard/docs/ui/bits'

const PortalReader = dynamic(() => import('./PortalReader'), { ssr: false, loading: () => <ReaderSkeleton /> })

function ReaderSkeleton() {
  return <div className="space-y-3 px-6 py-2 sm:px-[54px]" aria-hidden>{[92, 76, 84, 60, 40].map((w, i) => <div key={i} className="h-4 animate-pulse rounded bg-neutral-100" style={{ width: `${w}%` }} />)}</div>
}

/**
 * THE CLIENT'S DOCUMENTS — one screen that stays mounted while they move between pages: the list and every page
 * opened (or hovered) are cached, the address changes with history.pushState, so the next page is instant.
 */
export default function PortalDocsApp({ token, clientName, personName, initialList, initialDoc, initialId, embedded = false }: {
  token: string; clientName: string; personName: string | null
  /** inside the one portal's Documents tab (22 Dec 2026): no page of its own, addresses are the tab's */
  embedded?: boolean
  initialList: { roots: PortalDocMeta[]; all: PortalDocMeta[] }
  initialDoc: PortalDoc | null; initialId: string | null
}) {
  const [list, setList] = useState(initialList)
  const cache = useRef(new Map<string, PortalDoc>(initialDoc && initialId ? [[initialId, initialDoc]] : []))
  const inflight = useRef(new Map<string, Promise<PortalDoc | null>>())
  const [id, setId] = useState<string | null>(initialId)
  const [doc, setDoc] = useState<PortalDoc | null>(initialDoc)
  const [err, setErr] = useState<string | null>(null)
  const base = `/portal/${encodeURIComponent(token)}`

  const load = useCallback((pid: string, fresh = false): Promise<PortalDoc | null> => {
    if (!fresh && cache.current.has(pid)) return Promise.resolve(cache.current.get(pid)!)
    const going = inflight.current.get(pid)
    if (going && !fresh) return going
    const p = fetch(`/api/portal/docs?token=${encodeURIComponent(token)}&id=${encodeURIComponent(pid)}`, { cache: 'no-store' })
      .then(async r => { if (r.status === 404) { cache.current.delete(pid); return null } if (!r.ok) throw new Error('Could not open'); return r.json() as Promise<PortalDoc> })
      .then(d => { inflight.current.delete(pid); if (d) cache.current.set(pid, d); return d }, e => { inflight.current.delete(pid); throw e })
    inflight.current.set(pid, p)
    return p
  }, [token])
  // hovering a page fetches it AND the reader's code, so the click only has to draw
  const prefetch = useCallback((pid: string) => { void load(pid).catch(() => {}); void import('./PortalReader') }, [load])

  const show = useCallback((pid: string | null) => {
    setId(pid); setErr(null)
    if (!pid) { setDoc(null); return }
    const have = cache.current.get(pid)
    setDoc(have ?? null)
    // a cached page shows at once and is refreshed behind (unsharing, a new comment, an edit)
    load(pid, !!have).then(d => { setId(cur => { if (cur === pid) { if (d) setDoc(d); else setErr('This page is not shared with you any more.') } return cur }) },
      () => { if (!have) setErr('Could not open this page. Check your connection and try again.') })
  }, [load])

  const open = useCallback((pid: string | null) => {
    const href = embedded ? `${base}/home?tab=documents${pid ? `&id=${encodeURIComponent(pid)}` : ''}` : pid ? `${base}/docs/${pid}` : `${base}/docs`
    window.history.pushState({ pid }, '', href)
    show(pid)
    window.scrollTo({ top: 0 })
  }, [base, show, embedded])

  useEffect(() => {
    const onPop = () => {
      if (embedded) { show(new URLSearchParams(location.search).get('id')); return }
      const m = location.pathname.match(/\/docs\/([^/?#]+)/); show(m ? decodeURIComponent(m[1]) : null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [show, embedded])

  // the list is refreshed when they come back to it (a page shared or unshared meanwhile)
  useEffect(() => {
    if (id) return
    fetch(`/api/portal/docs?token=${encodeURIComponent(token)}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(l => { if (l) setList(l) }, () => {})
  }, [id, token])

  const body = id ? (
    <DocScreen key={id} token={token} id={id} doc={doc} err={err} clientName={clientName} personName={personName} open={open} prefetch={prefetch}
      onComment={c => { const d = cache.current.get(id); if (d) { const next = { ...d, comments: d.comments.some(x => x.id === c.id) ? d.comments.map(x => (x.id === c.id ? c : x)) : [...d.comments, c] }; cache.current.set(id, next); setDoc(next) } }} />
  ) : <DocList list={list} open={open} prefetch={prefetch} embedded={embedded} />
  if (embedded) return <div className="-mx-5 sm:-mx-10">{body}</div>

  return (
    <PortalShell className={`dbx ${archivo.variable} ${sometype.variable}`}>
      <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: 'var(--font-archivo), Helvetica, Arial, sans-serif' }}>
        <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
          <div className="mx-auto flex min-h-14 w-full max-w-[1240px] items-center gap-3 px-5 py-2 pr-14 sm:px-10">
            <a href={`${base}/home`} className="flex shrink-0 items-center rounded-md bg-gradient-to-b from-zinc-800 to-zinc-950 px-2 py-1.5" aria-label="Back to your portal">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/MDLogo-trim.png" alt="MD Media" className="h-2.5 w-auto" />
            </a>
            <p className="truncate text-sm font-medium uppercase tracking-tight">{clientName}</p>
            <span aria-hidden className="text-muted-foreground">·</span>
            <button className="text-[14px] text-muted-foreground hover:text-foreground" onClick={() => open(null)}>Documents</button>
            <p className="ml-auto hidden shrink-0 text-[9px] uppercase tracking-[0.2em] opacity-50 sm:block" style={{ fontFamily: 'var(--font-sometype), monospace' }}>Shared by MD Media</p>
          </div>
        </header>
        {id ? (
            <DocScreen key={id} token={token} id={id} doc={doc} err={err} clientName={clientName} personName={personName} open={open} prefetch={prefetch}
              onComment={c => { const d = cache.current.get(id); if (d) { const next = { ...d, comments: d.comments.some(x => x.id === c.id) ? d.comments.map(x => (x.id === c.id ? c : x)) : [...d.comments, c] }; cache.current.set(id, next); setDoc(next) } }} />
        ) : (
          <DocList list={list} open={open} prefetch={prefetch} />
        )}
        <Toaster position="top-center" />
      </div>
    </PortalShell>
  )
}

function DocList({ list, open, prefetch, embedded = false }: { list: { roots: PortalDocMeta[] }; open: (id: string) => void; prefetch: (id: string) => void; embedded?: boolean }) {
  return (
    <main className={embedded ? 'flex w-full flex-col gap-6 px-5 sm:px-10' : 'portal-legible mx-auto flex w-full max-w-[1000px] flex-col gap-6 px-5 py-8 sm:px-10 sm:py-12'}>
      <div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Documents</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">Plans, guides and notes the MD Media team shared with you.</p>
      </div>
      {list.roots.length === 0 ? (
        <p className="rounded-card border border-border bg-card p-6 text-[15px] text-muted-foreground">Nothing shared yet. When the team shares a document with you, it shows here.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.roots.map(p => (
            <li key={p.id}>
              <a href={embedded ? `?tab=documents&id=${encodeURIComponent(p.id)}` : `docs/${p.id}`} onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); open(p.id) }}
                onMouseEnter={() => prefetch(p.id)} onFocus={() => prefetch(p.id)} onTouchStart={() => prefetch(p.id)}
                className="flex h-full min-h-[112px] flex-col gap-3 overflow-hidden rounded-card border border-border bg-card p-4 transition-colors hover:border-foreground focus-visible:border-foreground focus-visible:outline-none">
                <span className="text-[26px] leading-none">{p.icon ?? <FileText className="h-6 w-6 text-muted-foreground" />}</span>
                <span className="line-clamp-2 text-[16px] font-semibold leading-snug">{p.title}</span>
                <span className="mt-auto text-[12px] text-muted-foreground">Updated {editedAgo(p.updated_at)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

function DocScreen({ token, id, doc, err, clientName, personName, open, prefetch, onComment }: {
  token: string; id: string; doc: PortalDoc | null; err: string | null; clientName: string; personName: string | null
  open: (id: string | null) => void; prefetch: (id: string) => void; onComment: (c: CommentRow) => void
}) {
  const dark = useDarkMode()
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const sel = useSelectionAnchor(bodyRef)
  const canComment = doc?.access === 'comment'
  const me = useMemo(() => ({ name: personName ? `${personName} · ${clientName}` : clientName, kind: 'client' as const }), [personName, clientName])
  const adapter: CommentsAdapter = useMemo(() => ({
    me, canComment, canResolve: false, canInternal: false,
    post: async input => {
      const r = await fetch('/api/portal/docs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, token, id, author_name: personName }) })
      const b = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(b?.error || 'Not sent')
      return b.comment as CommentRow
    },
  }), [me, canComment, token, id, personName])
  const ctx = useMemo(() => ({ token, visible: new Map((doc?.visible ?? []).map(v => [v.id, { title: v.title, icon: v.icon }])), open: (pid: string) => open(pid), prefetch, dark }), [token, doc?.visible, open, prefetch, dark])
  const count = doc ? openCount(doc.comments) : 0
  const showComments = commentsOpen && !!doc && (canComment || doc.comments.length > 0)

  if (err) return <main className="mx-auto max-w-[720px] px-6 py-16 text-center text-[15px] text-muted-foreground">{err}<div className="mt-4"><button className="underline" onClick={() => open(null)}>All documents</button></div></main>

  return (
    <ReaderCtx.Provider value={ctx}>
      <div className="docs-root docs-portal flex min-h-[calc(100dvh-3.5rem)] bg-white text-neutral-800">
        <div className="min-w-0 flex-1">
          <div className="mx-auto flex h-11 w-full max-w-[900px] items-center gap-1 px-3 text-[13px] text-neutral-600 sm:px-6">
            <button className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-neutral-100" onClick={() => open(null)}><ArrowLeft className="h-3.5 w-3.5" />Documents</button>
            {doc?.crumbs.map(c => (
              <span key={c.id} className="flex min-w-0 items-center gap-1"><ChevronRight className="h-3 w-3 text-neutral-300" />
                <button className="max-w-[160px] truncate rounded px-1.5 py-1 hover:bg-neutral-100" onMouseEnter={() => prefetch(c.id)} onClick={() => open(c.id)}>{c.icon ? `${c.icon} ` : ''}{c.title}</button></span>
            ))}
            <span className="flex-1" />
            {doc && (canComment || doc.comments.length > 0) && (
              <button aria-label={`Comments${count ? ` (${count} open)` : ''}`} className={`relative flex h-8 items-center gap-1.5 rounded px-2 hover:bg-neutral-100 ${commentsOpen ? 'bg-neutral-100' : ''}`} onClick={() => setCommentsOpen(o => !o)}>
                <MessageSquare className="h-4 w-4" /><span className="hidden sm:inline">Comments</span>
                {count > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#1838E0] px-1 text-[10px] font-semibold text-white">{count}</span>}
              </button>
            )}
          </div>
          {doc && coverStyle(doc.page.cover) && <div className="h-[22vh] min-h-[120px] w-full sm:h-[28vh]" style={{ ...coverStyle(doc.page.cover)!, backgroundPosition: doc.page.cover?.startsWith('https') ? `center ${doc.page.cover_y ?? 50}%` : undefined }} />}
          <article ref={bodyRef} className={`mx-auto w-full pb-[20vh] ${doc?.page.full_width ? 'max-w-none px-2 sm:px-10' : 'max-w-[860px] px-4 sm:px-6'}`}>
            <div className={`px-6 sm:px-[54px] ${doc?.page.cover ? 'pt-6' : 'pt-10 sm:pt-16'}`}>
              {doc ? (
                <>
                  {doc.page.icon && <div className="text-[56px] leading-none sm:text-[64px]">{doc.page.icon}</div>}
                  <h1 className="docs-title mt-2 text-[32px] font-bold leading-tight text-neutral-900 sm:text-[40px]">{doc.page.title}</h1>
                  <p className="mb-3 mt-1 text-[12px] text-neutral-400">Shared by MD Media · updated {editedAgo(doc.page.updated_at)}</p>
                </>
              ) : (
                <div className="space-y-3 pb-4"><div className="h-10 w-2/3 animate-pulse rounded bg-neutral-100" /><div className="h-3 w-40 animate-pulse rounded bg-neutral-100" /></div>
              )}
            </div>
            {doc ? (
              doc.page.kind === 'database' ? <div className="px-6 sm:px-[54px]"><DbOnly id={doc.page.id} /></div>
                : <PortalReader pageId={doc.page.id} content={doc.content} smallText={doc.page.small_text} dark={dark} />
            ) : <ReaderSkeleton />}
            {doc && doc.children.length > 0 && (
              <div className="mt-8 px-6 sm:px-[54px]">
                <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-neutral-400">Pages inside</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {doc.children.map(c => (
                    <button key={c.id} className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2.5 text-left text-[14px] hover:bg-neutral-50" onMouseEnter={() => prefetch(c.id)} onClick={() => open(c.id)}>
                      <span>{c.icon ?? '📄'}</span><span className="truncate font-medium">{c.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </article>
        </div>
        {doc && (
          <CommentsFrame open={showComments} onClose={() => setCommentsOpen(false)}>
            <CommentsPanel pageId={id} comments={doc.comments} onServerComment={onComment} adapter={adapter} anchor={anchor}
              clearAnchor={() => setAnchor(null)} onJump={b => jumpToBlock(bodyRef.current, b)} onClose={() => setCommentsOpen(false)} />
          </CommentsFrame>
        )}
        {canComment && sel.anchor && sel.rect && (
          <SelectionCommentButton rect={sel.rect} onClick={() => { setAnchor(sel.anchor); setCommentsOpen(true); sel.reset() }} />
        )}
      </div>
    </ReaderCtx.Provider>
  )
}

function DbOnly({ id }: { id: string }) {
  const T = useMemo(() => dynamic(() => import('./PortalReader').then(m => m.ReadOnlyTable), { ssr: false }), [])
  return <T id={id} />
}
