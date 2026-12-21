'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildTree, planMove, trashList, type DocMeta, type DocNode, type MetaPatch } from '@/app/lib/docs-core'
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
  notice: string | null
  setNotice: (s: string | null) => void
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
  const bodies = useRef(new Map<string, Body>())
  const inflight = useRef(new Map<string, Promise<Body>>())

  useEffect(() => {
    setExpanded(new Set(readLs(LS_EXPANDED)))
    setRecent(readLs(LS_RECENT))
    let alive = true
    api.workspace().then(w => { if (alive) setWs(w) }, e => { if (alive) setLoadError(e instanceof Error ? e.message : 'Could not load') })
    return () => { alive = false }
  }, [api])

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

  const createPage = useCallback(async (parent_id: string | null, opts?: { after_id?: string | null; open?: boolean; kind?: 'database' }) => {
    try {
      const row = await api.create({ parent_id, after_id: opts?.after_id ?? null, ...(opts?.kind ? { kind: opts.kind } : {}) })
      upsertLocal(row)
      bodies.current.set(row.id, { page: row, content: [] })
      if (parent_id) toggleExpanded(parent_id, true)
      if (opts?.open !== false) navigate(row.id)
      return row
    } catch (e) { fail(e); return null }
  }, [api, upsertLocal, toggleExpanded, navigate, fail])

  const patchPage = useCallback(async (id: string, patch: MetaPatch) => {
    const before = byId.get(id)
    patchLocal(id, patch as Partial<DocMeta>)
    try { const row = await api.patch(id, patch); patchLocal(id, { updated_at: row.updated_at, updated_by_name: row.updated_by_name, sort_key: row.sort_key, parent_id: row.parent_id }) }
    catch (e) { if (before) patchLocal(id, before); fail(e) }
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
    patchLocal(id, { archived_at: t })
    if (currentId === id) {
      const parent = byId.get(id)?.parent_id ?? null
      navigate(parent)
    }
    try { await api.action(id, 'trash'); setNotice('Moved to the trash') } catch (e) { patchLocal(id, { archived_at: null }); fail(e) }
  }, [api, patchLocal, currentId, byId, navigate, fail])

  const restorePage = useCallback(async (id: string) => {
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

  const value: Ctx = {
    api, ws, loadError, tree, byId, trash, recent, expanded, toggleExpanded, touchRecent, navigate, currentId,
    getBody, cachedBody, prefetch, setCachedContent, createPage, patchPage, patchLocal, movePage, moveTo, trashPage,
    restorePage, deleteForever, duplicatePage, toggleFavourite, notice, setNotice,
  }
  return <DocsCtx.Provider value={value}>{children}</DocsCtx.Provider>
}
