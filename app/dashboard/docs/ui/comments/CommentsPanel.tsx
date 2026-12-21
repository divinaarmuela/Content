'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Loader2, Lock, MessageSquare, RotateCcw, X, AlertCircle } from 'lucide-react'
import {
  draftKey, mergePending, retryDelay, settlePending, threadsOf, type CommentRow, type NewComment, type Pending,
} from '@/app/lib/docs-share-core'

/**
 * COMMENTS ON A DOCS PAGE — the same panel for the team (Docs) and the client (portal). The side it is on decides
 * what it may do (`adapter`). Notion-like: page comments and comments on selected words, threads with replies,
 * Resolve / Reopen (team only), internal notes (team only).
 *
 * Never loses text: what is typed is kept as a draft per page + thread (survives a reload), a comment shows at once
 * and is sent in the background; a failed send says "Not sent, retrying…" and keeps trying with the same key, so
 * the server never stores it twice.
 */

export type CommentsAdapter = {
  me: { name: string; kind: 'team' | 'client' }
  canComment: boolean
  canResolve: boolean
  canInternal: boolean
  post: (input: NewComment & { client_key: string }) => Promise<CommentRow>
  resolve?: (id: string, resolved: boolean) => Promise<CommentRow>
}

export type Anchor = { block_id: string; quote: string }

const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

function when(iso: string): string {
  if (iso.startsWith('9999')) return 'now'
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
}

/** A draft kept in this browser, debounced, per page + thread. */
function useDraft(pageId: string, thread: string | null) {
  const key = draftKey(pageId, thread)
  const [text, setText] = useState('')
  useEffect(() => { try { setText(localStorage.getItem(key) ?? '') } catch { setText('') } }, [key])
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const change = useCallback((v: string) => {
    setText(v)
    if (t.current) clearTimeout(t.current)
    t.current = setTimeout(() => { try { if (v) localStorage.setItem(key, v); else localStorage.removeItem(key) } catch { /* private mode */ } }, 300)
  }, [key])
  const clear = useCallback(() => { if (t.current) clearTimeout(t.current); setText(''); try { localStorage.removeItem(key) } catch { /* */ } }, [key])
  // leaving mid-word: write it now
  useEffect(() => () => { if (t.current) { clearTimeout(t.current) } }, [])
  return { text, change, clear, key }
}

export default function CommentsPanel({ pageId, comments, onServerComment, adapter, anchor, clearAnchor, onJump, onClose }: {
  pageId: string
  comments: CommentRow[]
  onServerComment: (c: CommentRow) => void
  adapter: CommentsAdapter
  anchor: Anchor | null
  clearAnchor: () => void
  onJump?: (blockId: string) => void
  onClose: () => void
}) {
  const [pending, setPending] = useState<Pending[]>([])
  const [showResolved, setShowResolved] = useState(false)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(() => () => { for (const t of timers.current.values()) clearTimeout(t) }, [])
  useEffect(() => { setPending(p => settlePending(comments, p)) }, [comments])

  const send = useCallback((p: Pending) => {
    adapter.post({ ...p.input, client_key: p.key }).then(row => {
      onServerComment(row)
      setPending(list => list.filter(x => x.key !== p.key))
    }, (e: unknown) => {
      const msg = e instanceof Error ? e.message : 'Not sent'
      // a refusal (not shared any more, read only) will not get better by trying again
      const final = /not found|read only|not allowed|too long|write a comment/i.test(msg)
      const next: Pending = { ...p, state: 'failed', tries: p.tries + 1, error: msg }
      setPending(list => list.map(x => (x.key === p.key ? next : x)))
      if (!final) timers.current.set(p.key, setTimeout(() => { setPending(list => list.map(x => (x.key === p.key ? { ...x, state: 'sending' } : x))); send(next) }, retryDelay(next.tries)))
    })
  }, [adapter, onServerComment])

  const submit = useCallback((input: NewComment) => {
    const p: Pending = { key: newKey(), input, state: 'sending', tries: 0 }
    setPending(list => [...list, p])
    send(p)
  }, [send])

  const shown = useMemo(() => mergePending(comments, pending, adapter.me, pageId), [comments, pending, adapter.me, pageId])
  const threads = useMemo(() => threadsOf(shown), [shown])
  const open = threads.filter(t => !t.root.resolved)
  const resolved = threads.filter(t => t.root.resolved)

  return (
    <div className="docs-comments flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-neutral-100 px-4">
        <MessageSquare className="h-4 w-4 text-neutral-500" />
        <p className="text-[14px] font-semibold text-neutral-800">Comments</p>
        {open.length > 0 && <span className="rounded-full bg-neutral-100 px-1.5 text-[11px] font-medium text-neutral-600">{open.length}</span>}
        <button className="ml-auto grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={onClose} aria-label="Close comments"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {adapter.canComment && (
          <Composer pageId={pageId} thread={anchor ? `q-${anchor.block_id}` : null} adapter={adapter} anchor={anchor} clearAnchor={clearAnchor}
            placeholder={anchor ? 'Comment on the selected words…' : 'Add a comment…'} onSubmit={submit} autoFocus={!!anchor} />
        )}
        {!adapter.canComment && adapter.me.kind === 'client' && <p className="mb-3 rounded-md bg-neutral-50 px-3 py-2 text-[12px] text-neutral-500">This page is shared for reading.</p>}
        <div className="mt-3 space-y-3">
          {open.map(t => <ThreadView key={t.root.id} t={t} pageId={pageId} adapter={adapter} onSubmit={submit} onJump={onJump} onServerComment={onServerComment} retry={p => { const x = pending.find(y => y.key === p); if (x) send(x) }} />)}
          {!open.length && <p className="px-1 py-6 text-center text-[13px] text-neutral-400">No open comments</p>}
        </div>
        {resolved.length > 0 && (
          <div className="mt-4">
            <button className="px-1 text-[12px] font-medium text-neutral-500 hover:text-neutral-800" onClick={() => setShowResolved(s => !s)}>
              {showResolved ? 'Hide' : 'Show'} {resolved.length} resolved
            </button>
            {showResolved && <div className="mt-2 space-y-3 opacity-80">{resolved.map(t => <ThreadView key={t.root.id} t={t} pageId={pageId} adapter={adapter} onSubmit={submit} onJump={onJump} onServerComment={onServerComment} retry={() => {}} />)}</div>}
          </div>
        )}
      </div>
    </div>
  )
}

function Composer({ pageId, thread, adapter, anchor, clearAnchor, placeholder, onSubmit, autoFocus, parentId, compact }: {
  pageId: string; thread: string | null; adapter: CommentsAdapter; anchor?: Anchor | null; clearAnchor?: () => void
  placeholder: string; onSubmit: (i: NewComment) => void; autoFocus?: boolean; parentId?: string; compact?: boolean
}) {
  const { text, change, clear } = useDraft(pageId, thread)
  const [internal, setInternal] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) ta.current?.focus() }, [autoFocus, anchor?.block_id, anchor?.quote])
  useEffect(() => { const el = ta.current; if (el) { el.style.height = '0px'; el.style.height = `${Math.min(200, el.scrollHeight)}px` } }, [text])
  const go = () => {
    const body = text.trim()
    if (!body) return
    onSubmit({ body, parent_id: parentId ?? null, block_id: anchor?.block_id ?? null, quote: anchor?.quote ?? null, internal: !parentId && internal })
    clear()
    clearAnchor?.()
    setInternal(false)
  }
  return (
    <div className={`rounded-lg border border-neutral-200 bg-white ${compact ? '' : 'shadow-sm'} focus-within:border-neutral-400`}>
      {anchor && (
        <div className="flex items-start gap-2 border-b border-neutral-100 px-3 py-2">
          <span className="line-clamp-2 flex-1 border-l-2 border-amber-400 pl-2 text-[12px] italic text-neutral-500">{anchor.quote}</span>
          <button className="text-neutral-400 hover:text-neutral-700" onClick={clearAnchor} aria-label="Comment on the page instead"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      <textarea ref={ta} value={text} rows={1} placeholder={placeholder} aria-label={placeholder}
        className="block w-full resize-none bg-transparent px-3 py-2 text-[14px] leading-5 text-neutral-800 outline-none placeholder:text-neutral-400"
        onChange={e => change(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) { e.preventDefault(); go() } }} />
      {(text.trim() || !compact) && (
        <div className="flex items-center gap-2 px-2 pb-2">
          {adapter.canInternal && !parentId && (
            <button className={`flex items-center gap-1 rounded px-1.5 py-1 text-[12px] ${internal ? 'bg-amber-100 text-amber-800' : 'text-neutral-500 hover:bg-neutral-100'}`}
              onClick={() => setInternal(v => !v)} title="Only the team sees an internal note" aria-pressed={internal}>
              <Lock className="h-3 w-3" />Internal note
            </button>
          )}
          <button className="ml-auto rounded-md bg-[#1838E0] px-3 py-1 text-[13px] font-medium text-white hover:bg-[#1430c4] disabled:opacity-40" disabled={!text.trim()} onClick={go}>
            {parentId ? 'Reply' : 'Comment'}
          </button>
        </div>
      )}
    </div>
  )
}

function ThreadView({ t, pageId, adapter, onSubmit, onJump, onServerComment, retry }: {
  t: ReturnType<typeof threadsOf>[number]; pageId: string; adapter: CommentsAdapter; onSubmit: (i: NewComment) => void
  onJump?: (blockId: string) => void; onServerComment: (c: CommentRow) => void; retry: (key: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const r = t.root
  const pendingRoot = r.id.startsWith('pending:')
  return (
    <div className={`rounded-lg border p-3 ${r.internal ? 'border-amber-200 bg-amber-50/60' : 'border-neutral-200 bg-white'}`} data-thread={r.id}>
      {r.internal && <p className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-amber-700"><Lock className="h-3 w-3" />Internal note: the client does not see this</p>}
      {r.quote && (
        <button className="mb-2 line-clamp-2 w-full border-l-2 border-amber-400 pl-2 text-left text-[12px] italic text-neutral-500 hover:text-neutral-800" onClick={() => r.block_id && onJump?.(r.block_id)}>
          {r.quote}
        </button>
      )}
      {[r, ...t.replies].map(c => <One key={c.id} c={c} retry={retry} />)}
      {!pendingRoot && (
        <div className="mt-2 flex items-center gap-2">
          {adapter.canComment && !r.resolved && <div className="flex-1"><Composer pageId={pageId} thread={r.id} adapter={adapter} placeholder="Reply…" onSubmit={onSubmit} parentId={r.id} compact /></div>}
          {adapter.canResolve && adapter.resolve && (
            <button className="flex shrink-0 items-center gap-1 self-start rounded px-1.5 py-1.5 text-[12px] text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-50" disabled={busy}
              onClick={async () => { setBusy(true); try { onServerComment(await adapter.resolve!(r.id, !r.resolved)) } finally { setBusy(false) } }}
              title={r.resolved ? 'Open the thread again' : 'Mark it dealt with'}>
              {r.resolved ? <><RotateCcw className="h-3.5 w-3.5" />Reopen</> : <><Check className="h-3.5 w-3.5" />Resolve</>}
            </button>
          )}
        </div>
      )}
      {r.resolved && <p className="mt-1 text-[11px] text-neutral-400">Resolved{r.resolved_by_name ? ` by ${r.resolved_by_name}` : ''}</p>}
    </div>
  )
}

function One({ c, retry }: { c: CommentRow & { pending?: 'sending' | 'failed' }; retry: (key: string) => void }) {
  const initial = (c.author_name || '?').slice(0, 1).toUpperCase()
  return (
    <div className="flex gap-2 py-1">
      <span className={`docs-avatar mt-0.5 shrink-0 ${c.author_kind === 'client' ? 'docs-avatar-client' : ''}`}>{initial}</span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="font-semibold text-neutral-800">{c.author_name}</span>
          <span className="text-[11px] text-neutral-400">{c.pending === 'sending' ? 'Sending…' : when(c.created_at)}</span>
        </p>
        <p className={`whitespace-pre-wrap break-words text-[14px] leading-5 text-neutral-700 ${c.pending === 'sending' ? 'opacity-60' : ''}`}>{c.body}</p>
        {c.pending === 'failed' && (
          <p className="mt-1 flex items-center gap-1 text-[12px] text-red-600"><AlertCircle className="h-3.5 w-3.5" />Not sent, retrying…
            <button className="underline" onClick={() => c.client_key && retry(c.client_key)}>Try now</button></p>
        )}
        {c.pending === 'sending' && <Loader2 className="mt-0.5 h-3 w-3 animate-spin text-neutral-400" />}
      </div>
    </div>
  )
}

/**
 * The frame around the panel: a column on the right on a wide screen, a sheet from the bottom on a phone.
 */
export function CommentsFrame({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  // ONE panel at a time (two would mean two composers on the same draft)
  const [wide, setWide] = useState<boolean | null>(null)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const read = () => setWide(mq.matches)
    read()
    mq.addEventListener('change', read)
    return () => mq.removeEventListener('change', read)
  }, [])
  if (!open || wide === null) return null
  if (wide) return <aside className="docs-commentcol w-[340px] shrink-0 border-l border-neutral-200 bg-white">{children}</aside>
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-label="Comments">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="docs-root docs-sheet absolute inset-x-0 bottom-0 flex h-[75dvh] flex-col overflow-hidden rounded-t-2xl bg-white text-neutral-800 shadow-2xl">
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-neutral-300" />
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  )
}

/** "Comment" on selected words: watches the selection inside `root`, returns the words and the block they are in. */
export function useSelectionAnchor(root: React.RefObject<HTMLElement | null>): { anchor: Anchor | null; rect: DOMRect | null; reset: () => void } {
  const [state, setState] = useState<{ anchor: Anchor; rect: DOMRect } | null>(null)
  useEffect(() => {
    const read = () => {
      const sel = window.getSelection()
      const el = root.current
      if (!sel || sel.isCollapsed || !el || !sel.rangeCount) { setState(null); return }
      const range = sel.getRangeAt(0)
      if (!el.contains(range.commonAncestorContainer)) { setState(null); return }
      const quote = sel.toString().trim().replace(/\s+/g, ' ')
      const node = range.startContainer.nodeType === 1 ? (range.startContainer as Element) : range.startContainer.parentElement
      const block = node?.closest('[data-node-type="blockContainer"][data-id], [data-id]')
      const id = block?.getAttribute('data-id')
      if (!quote || !id) { setState(null); return }
      setState({ anchor: { block_id: id, quote: quote.slice(0, 300) }, rect: range.getBoundingClientRect() })
    }
    let t: ReturnType<typeof setTimeout> | null = null
    const onSel = () => { if (t) clearTimeout(t); t = setTimeout(read, 120) }
    document.addEventListener('selectionchange', onSel)
    return () => { document.removeEventListener('selectionchange', onSel); if (t) clearTimeout(t) }
  }, [root])
  return { anchor: state?.anchor ?? null, rect: state?.rect ?? null, reset: () => setState(null) }
}

/** Scroll to a block and flash it (a quoted comment was clicked). */
export function jumpToBlock(root: HTMLElement | null, blockId: string) {
  const el = root?.querySelector(`[data-id="${CSS.escape(blockId)}"]`) as HTMLElement | null
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.classList.add('docs-flash')
  setTimeout(() => el.classList.remove('docs-flash'), 1600)
}
