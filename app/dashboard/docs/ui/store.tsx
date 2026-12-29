'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildTree, planMove, trashList, type DocMeta, type DocNode, type MetaPatch } from '@/app/lib/docs-core'
import { KeyedSaveQueues } from '@/app/lib/docs-autosave-core'
import { afterTrash, UNDO_MS } from '@/app/lib/docs-share-core'
import { HOLD_ALL, hold, mergeLivePages, release, samePages } from '@/app/lib/docs-live-core'
import type { DocsApi, Workspace } from './api'

/**
 * The Docs screen's shared state: the page list (loaded once, then kept in step optimistically), the person's
 * favourites, recent pages and open folders, and a cache of page bodies so opening a page you have seen — or
 * hovered over — is instant.
 */

type Body = { page: DocMeta; content: unknown[] }

type Ctx = {
  api: DocsApi
  ws: Workspace | null
  loadError: string | null
  tree: DocNode[]
  byId: Map<string, DocMeta>
  trash: DocMeta[]
  recent: string[]
  expanded: Set<string>
  toggleExpanded: (id: string, open?: boolean) => void
  touchRecent: (id: string) => void
  navigate: (id: string | null) => void
  currentId: string | null
  getBody: (id: string) => Promise<Body>
  cachedBody: (id: string) => Body | undefined
  prefetch: (id: string) => void
  setCachedContent: (id: string, content: unknown[]) => void
  createPage: (parent_id: string | null, opts?: { after_id?: string | null; open?: boolean; kind?: 'database' }) => Promise<DocMeta | null>
  patchPage: (id: string, patch: MetaPatch) => Promise<void>
  /** change what the screen shows now; the caller saves it */
  patchLocal: (id: string, patch: Partial<DocMeta>) => void
  movePage: (dragId: string, targetId: string, pos: 'before' | 'after' | 'inside') => Promise<void>
  moveTo: (id: string, parent_id: string | null) => Promise<void>
  trashPage: (id: string) => Promise<void>
  restorePage: (id: string) => Promise<void>
  deleteForever: (id: string) => Promise<void>
  duplicatePage: (id: string) => Promise<void>
  toggleFavourite: (id: string) => Promise<void>
  /** a title being typed: shown everywhere at once, saved after a short pause, one save at a time, newest last */
  saveTitle: (id: string, title: string) => void
  /** send a waiting title now (blur, Enter) */
  flushTitle: (id: string) => Promise<void>
  /** true once for the page just made with "New page": its title field takes the keyboard */
  takeTitleFocus: (id: string) => boolean
  notice: string | null
  setNotice: (s: string | null) => void
  /** the bottom toast with an Undo button ("Moved to Trash · Undo"), gone after 6 s */
  undo: { id: number; text: string; run: () => void } | null
  showUndo: (text: string, run: () => void) => void
  dismissUndo: () => void
  /** pages just moved to the trash from this tab: the screen leaves them, it does not show the trash bar */
  leaving: (id: string) => boolean
}

const DocsCtx = createContext<Ctx | null>(null)

export function useDocs(): Ctx {
  const c = useContext(DocsCtx)
  if (!c) throw new Error('useDocs outside DocsProvider')
  return c
}

const LS_EXPANDED = 'docs.expanded'
const LS_RECENT = 'docs.recent'

function readLs(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] }
}

export function DocsProvider({ api, currentId, navigate, children }: {
  api: DocsApi; currentId: string | null; navigate: (id: string | null) => void; children: ReactNode
}) {
  const [ws, setWs] = useState<Workspace | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [recent, setRecent] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ id: number; text: string; run: () => void } | null>(null)
  const undoSeq = useRef(0)
  const showUndo = useCallback((text: string, run: () => void) => { setUndo({ id: ++undoSeq.current, text, run }) }, [])
  const dismissUndo = useCallback(() => setUndo(null), [])
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(u => (u?.id === undo.id ? null : u)), UNDO_MS); return () => clearTimeout(t) }, [undo])
  const leavingIds = useRef(new Set<string>())
  const leaving = useCallback((id: string) => leavingIds.current.has(id), [])
  // once the address has moved on, a page opened again (from Trash, an old link) shows its trash bar as normal
  useEffect(() => { leavingIds.current.clear() }, [currentId])
  const bodies = useRef(new Map<string, Body>())
  const inflight = useRef(new Map<string, Promise<Body>>())

  useEffect(() => {
    setExpanded(new Set(readLs(LS_EXPANDED)))
    setRecent(readLs(LS_RECENT))
    let alive = true
    api.workspace().then(w => { if (alive) setWs(w) }, e => { if (alive) setLoadError(e instanceof Error ? e.message : 'Could not load') })
    return () => { alive = false }
  }, [api])

  // LIVE (29 Dec 2026): the page list follows the database, so a page someone else makes, renames, moves or trashes
  // appears without a refresh. A field with a change of ours in flight keeps our value (docs-live-core). Starts once the
  // first load is in, so the two never race to set the list.
  const held = useRef(new Map<string, Map<string, number>>())
  const loaded = ws !== null
  useEffect(() => {
    if (!loaded || !api.subscribePages) return
    return api.subscribePages(live => {
      const h = new Map(held.current)
      // a title still being typed or saved is ours until its queue is empty
      for (const p of live) if (titles.current?.isDirty(p.id)) { const m = new Map(h.get(p.id)); m.set('title', 1); h.set(p.id, m) }
      setWs(w => {
        if (!w) return w
        const pages = mergeLivePages(w.pages, live, h)
        return samePages(w.pages, pages) ? w : { ...w, pages }
      })
    })
  }, [api, loaded])

  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 4000); return () => clearTimeout(t) }, [notice])

  const fail = useCallback((e: unknown) => setNotice(e instanceof Error ? e.message : 'Something went wrong'), [])

  const pages = ws?.pages
  const byId = useMemo(() => new Map((pages ?? []).map(p => [p.id, p])), [pages])
  const tree = useMemo(() => buildTree(pages ?? []), [pages])
  const trash = useMemo(() => trashList(pages ?? []), [pages])

  const toggleExpanded = useCallback((id: string, open?: boolean) => {
    setExpanded(prev => {
      const next = new Set(prev)
      const want = open ?? !next.has(id)
      if (want) next.add(id); else next.delete(id)
      try { localStorage.setItem(LS_EXPANDED, JSON.stringify([...next])) } catch { /* private mode */ }
      return next
    })
  }, [])

  const touchRecent = useCallback((id: string) => {
    setRecent(prev => {
      const next = [id, ...prev.filter(x => x !== id)].slice(0, 8)
      try { localStorage.setItem(LS_RECENT, JSON.stringify(next)) } catch { /* private mode */ }
      return next
    })
  }, [])

  const setPages = useCallback((fn: (p: DocMeta[]) => DocMeta[]) => setWs(w => (w ? { ...w, pages: fn(w.pages) } : w)), [])
  const upsertLocal = useCallback((row: DocMeta) => setPages(ps => (ps.some(p => p.id === row.id) ? ps.map(p => (p.id === row.id ? row : p)) : [...ps, row])), [setPages])
  const patchLocal = useCallback((id: string, patch: Partial<DocMeta>) => {
    setPages(ps => ps.map(p => (p.id === id ? { ...p, ...patch } : p)))
    const b = bodies.current.get(id)
    if (b) bodies.current.set(id, { ...b, page: { ...b.page, ...patch } })
  }, [setPages])

  const getBody = useCallback((id: string): Promise<Body> => {
    const have = bodies.current.get(id)
    if (have) return Promise.resolve(have)
    const going = inflight.current.get(id)
    if (going) return going
    const p = api.getPage(id).then(b => { bodies.current.set(id, b); inflight.current.delete(id); return b }, e => { inflight.current.delete(id); throw e })
    inflight.current.set(id, p)
    return p
  }, [api])
  const cachedBody = useCallback((id: string) => bodies.current.get(id), [])
  const prefetch = useCallback((id: string) => { void getBody(id).catch(() => {}) }, [getBody])
  const setCachedContent = useCallback((id: string, content: unknown[]) => {
    const b = bodies.current.get(id)
    if (b) bodies.current.set(id, { ...b, content })
  }, [])

  // one page at a time: a double click, or Enter/Space on a still-focused button, must not make a pile of pages
  const creating = useRef(false)
  const focusTitle = useRef<string | null>(null)
  const takeTitleFocus = useCallback((id: string) => { if (focusTitle.current !== id) return false; focusTitle.current = null; return true }, [])
  const createPage = useCallback(async (parent_id: string | null, opts?: { after_id?: string | null; open?: boolean; kind?: 'database' }) => {
    if (creating.current) return null
    creating.current = true
    // let go of the button that was clicked, so a key pressed while the page is being made does not press it again
    if (typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.()
    try {
      const row = await api.create({ parent_id, after_id: opts?.after_id ?? null, ...(opts?.kind ? { kind: opts.kind } : {}) })
      // a live snapshot taken a moment before the page existed must not take it away again
      hold(held.current, row.id, [HOLD_ALL])
      setTimeout(() => release(held.current, row.id, [HOLD_ALL]), 10_000)
      upsertLocal(row)
      bodies.current.set(row.id, { page: row, content: [] })
      if (parent_id) toggleExpanded(parent_id, true)
      if (opts?.open !== false) { focusTitle.current = row.id; navigate(row.id) }
      return row
    } catch (e) { fail(e); return null } finally { creating.current = false }
  }, [api, upsertLocal, toggleExpanded, navigate, fail])

  const patchPage = useCallback(async (id: string, patch: MetaPatch) => {
    const before = byId.get(id)
    const fields = [...Object.keys(patch), 'sort_key', 'parent_id']
    hold(held.current, id, fields)
    patchLocal(id, patch as Partial<DocMeta>)
    try { const row = await api.patch(id, patch); patchLocal(id, { updated_at: row.updated_at, updated_by_name: row.updated_by_name, sort_key: row.sort_key, parent_id: row.parent_id }) }
    catch (e) {
      // put back only what this change touched, never a title typed meanwhile
      if (before) patchLocal(id, Object.fromEntries(Object.keys(patch).map(k => [k, before[k as keyof DocMeta]])) as Partial<DocMeta>)
      fail(e)
    } finally { release(held.current, id, fields) }
  }, [api, byId, patchLocal, fail])

  const movePage = useCallback(async (dragId: string, targetId: string, pos: 'before' | 'after' | 'inside') => {
    const plan = planMove(dragId, targetId, pos, pages ?? [])
    if (!plan) return
    if (pos === 'inside') toggleExpanded(targetId, true)
    await patchPage(dragId, plan)
  }, [pages, patchPage, toggleExpanded])

  const moveTo = useCallback(async (id: string, parent_id: string | null) => {
    const all = pages ?? []
    const sibs = all.filter(p => (p.parent_id ?? null) === parent_id && p.id !== id && !p.archived_at)
    const last = sibs.sort((a, b) => (a.sort_key < b.sort_key ? -1 : 1)).at(-1)
    if (last) await movePage(id, last.id, 'after')
    else if (parent_id) await movePage(id, parent_id, 'inside')
    else await patchPage(id, { parent_id: null })
  }, [pages, movePage, patchPage])

  const trashPage = useCallback(async (id: string) => {
    const t = new Date().toISOString()
    // the page on screen is this one (or under it): go to its parent, or Docs home — never a red "in the trash" bar
    const go = afterTrash(id, currentId, pages ?? [])
    if (go) { leavingIds.current.add(id); if (currentId) leavingIds.current.add(currentId); navigate(go.go) }
    patchLocal(id, { archived_at: t })
    hold(held.current, id, ['archived_at'])
    try {
      await api.action(id, 'trash')
      showUndo('Moved to Trash', () => {
        patchLocal(id, { archived_at: null })
        hold(held.current, id, ['archived_at'])
        void api.action(id, 'restore').then(r => {
          if (r.page) upsertLocal(r.page)
          leavingIds.current.delete(id)
          navigate(id)
        }, e => { patchLocal(id, { archived_at: t }); fail(e) }).finally(() => release(held.current, id, ['archived_at']))
      })
    } catch (e) { patchLocal(id, { archived_at: null }); leavingIds.current.delete(id); fail(e) } finally { release(held.current, id, ['archived_at']) }
  }, [api, patchLocal, upsertLocal, currentId, pages, navigate, fail, showUndo])

  const restorePage = useCallback(async (id: string) => {
    leavingIds.current.delete(id)
    try { const r = await api.action(id, 'restore'); if (r.page) upsertLocal(r.page) } catch (e) { fail(e) }
  }, [api, upsertLocal, fail])

  const deleteForever = useCallback(async (id: string) => {
    try {
      await api.deleteForever(id)
      // the page and everything under it
      setPages(ps => {
        const gone = new Set([id])
        let grew = true
        while (grew) { grew = false; for (const p of ps) if (p.parent_id && gone.has(p.parent_id) && !gone.has(p.id)) { gone.add(p.id); grew = true } }
        return ps.filter(p => !gone.has(p.id))
      })
    } catch (e) { fail(e) }
  }, [api, setPages, fail])

  const duplicatePage = useCallback(async (id: string) => {
    try {
      await api.action(id, 'duplicate')
      // the copy may carry sub-pages: take the fresh list
      const w = await api.workspace()
      setWs(w)
      setNotice('Copy made')
    } catch (e) { fail(e) }
  }, [api, fail])

  const toggleFavourite = useCallback(async (id: string) => {
    const on = !(ws?.favourites ?? []).includes(id)
    setWs(w => (w ? { ...w, favourites: on ? [...w.favourites, id] : w.favourites.filter(f => f !== id) } : w))
    try { await api.action(id, on ? 'favourite' : 'unfavourite') } catch (e) {
      setWs(w => (w ? { ...w, favourites: on ? w.favourites.filter(f => f !== id) : [...w.favourites, id] } : w))
      fail(e)
    }
  }, [api, ws?.favourites, fail])

  // TITLES: their own queue per page (docs-autosave-core KeyedSaveQueues), kept here so it outlives the page view
  const apiRef = useRef(api)
  apiRef.current = api
  const titles = useRef<KeyedSaveQueues<string> | null>(null)
  if (!titles.current) {
    titles.current = new KeyedSaveQueues<string>(id => ({
      delay: 500,
      send: async title => {
        const row = await apiRef.current.patch(id, { title })
        patchLocal(id, { updated_at: row.updated_at, updated_by_name: row.updated_by_name })
      },
      onStatus: (s, err) => { if (s === 'error') setNotice(err ? `The title did not save: ${err}. Trying again…` : 'The title did not save. Trying again…') },
    }))
  }
  const saveTitle = useCallback((id: string, title: string) => { patchLocal(id, { title }); titles.current!.change(id, title) }, [patchLocal])
  const flushTitle = useCallback((id: string) => titles.current!.flush(id), [])
  // leaving a page (the address changes), hiding the tab or closing it: send what is waiting
  useEffect(() => { void titles.current!.flushAll() }, [currentId])
  useEffect(() => {
    const q = titles.current!
    const onHide = () => { if (document.visibilityState === 'hidden') void q.flushAll() }
    const onUnload = (e: BeforeUnloadEvent) => { if (!q.dirty) return; void q.flushAll(); e.preventDefault() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onUnload)
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('beforeunload', onUnload); void q.flushAll() }
  }, [])

  const value: Ctx = {
    api, ws, loadError, tree, byId, trash, recent, expanded, toggleExpanded, touchRecent, navigate, currentId,
    getBody, cachedBody, prefetch, setCachedContent, createPage, patchPage, patchLocal, movePage, moveTo, trashPage,
    restorePage, deleteForever, duplicatePage, toggleFavourite, notice, setNotice, saveTitle, flushTitle, takeTitleFocus,
    undo, showUndo, dismissUndo, leaving,
  }
  return <DocsCtx.Provider value={value}>{children}</DocsCtx.Provider>
}
