'use client'

import './docs.css'
import { useEffect, useState } from 'react'
import { FileText, Plus, Menu } from 'lucide-react'
import type { DocsApi } from './api'
import { DocsProvider, useDocs } from './store'
import Sidebar from './Sidebar'
import PageView from './PageView'
import QuickFind from './QuickFind'
import { ActivityView } from './history/History'

/**
 * THE DOCS SCREEN: the page tree on the left (a drawer on a phone), the open page on the right.
 * `api` is the server (httpDocsApi) on the real page; `pageId` and `navigate` come from the URL.
 */
export default function DocsApp({ api, pageId, navigate, fill = 'calc(100dvh - var(--dbx-chrome, 9rem))' }: {
  api: DocsApi; pageId: string | null; navigate: (id: string | null) => void; fill?: string
}) {
  return (
    <DocsProvider api={api} currentId={pageId} navigate={navigate}>
      <Screen pageId={pageId} fill={fill} />
    </DocsProvider>
  )
}

function Screen({ pageId, fill }: { pageId: string | null; fill: string }) {
  const { loadError, notice, undo, dismissUndo } = useDocs()
  const [drawer, setDrawer] = useState(false)
  const [finder, setFinder] = useState(false)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.key === 'p' || e.key === 'P')) {
        e.preventDefault()
        setFinder(f => !f)
      }
    }
    // capture: a database table or an open cell stops its own keys from bubbling, Ctrl+K must still work there
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])

  // a page picked in the drawer closes it
  useEffect(() => { setDrawer(false) }, [pageId])

  return (
    <div className="docs-root relative flex overflow-hidden rounded-xl border border-neutral-200 bg-white text-neutral-800" style={{ height: fill }}>
      <aside className="hidden w-[248px] shrink-0 border-r border-black/5 md:block">
        <Sidebar onSearch={() => setFinder(true)} />
      </aside>
      {/* the phone's drawer */}
      <div className={`fixed inset-0 z-50 md:hidden ${drawer ? '' : 'pointer-events-none'}`} aria-hidden={!drawer}>
        <div className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${drawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setDrawer(false)} />
        <div className={`absolute inset-y-0 left-0 w-[82vw] max-w-[300px] shadow-xl transition-transform duration-200 ${drawer ? 'translate-x-0' : '-translate-x-full'}`}>
          <Sidebar onSearch={() => { setDrawer(false); setFinder(true) }} onPicked={() => setDrawer(false)} />
        </div>
      </div>
      <main className="min-w-0 flex-1">
        {loadError ? (
          <div className="grid h-full place-items-center p-8 text-center text-[14px] text-red-600">{loadError}</div>
        ) : pageId === 'activity' ? (
          <ActivityView onOpenSidebar={() => setDrawer(true)} />
        ) : pageId ? (
          <PageView id={pageId} onOpenSidebar={() => setDrawer(true)} />
        ) : (
          <Home onOpenSidebar={() => setDrawer(true)} />
        )}
      </main>
      {finder && <QuickFind onClose={() => setFinder(false)} />}
      {undo && (
        <div key={undo.id} className="docs-toast absolute bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-lg bg-neutral-900 py-2 pl-3.5 pr-2 text-[13px] text-white shadow-lg" role="status" aria-live="polite">
          {undo.text}
          <span className="text-white/30">·</span>
          <button className="rounded px-1.5 py-0.5 font-semibold text-[#8FA8FF] hover:bg-white/10" onClick={() => { const run = undo.run; dismissUndo(); run() }}>Undo</button>
        </div>
      )}
      {notice && !undo && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-neutral-900 px-3 py-2 text-[13px] text-white shadow-lg" role="status">{notice}</div>
      )}
    </div>
  )
}

function Home({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { ws, createPage, byId, navigate, prefetch } = useDocs()
  // not in the trash, nor under a page that is
  const live = (p: { id: string; parent_id: string | null; archived_at: string | null }) => {
    let cur: typeof p | undefined = p
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) { if (cur.archived_at) return false; seen.add(cur.id); cur = cur.parent_id ? byId.get(cur.parent_id) : undefined }
    return true
  }
  const recent = [...byId.values()].filter(live).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8)
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 items-center px-2 md:hidden">
        <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={onOpenSidebar} aria-label="Show pages"><Menu className="h-4 w-4" /></button>
      </div>
      <div className="mx-auto w-full max-w-[720px] flex-1 overflow-y-auto px-6 py-10 sm:py-16">
        <h1 className="text-[28px] font-bold text-neutral-900">Docs</h1>
        <p className="mt-1 text-[14px] text-neutral-500">The team&apos;s pages: plans, how-tos, meeting notes, anything worth keeping. Everyone on the team can read and edit them.</p>
        <button className="mt-6 inline-flex items-center gap-2 rounded-md bg-[#1838E0] px-3 py-2 text-[14px] font-medium text-white hover:bg-[#1430c4]" onClick={() => void createPage(null)}>
          <Plus className="h-4 w-4" />New page
        </button>
        {ws && recent.length > 0 && (
          <div className="mt-10">
            <p className="mb-2 text-[12px] font-medium text-neutral-400">Recently edited</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {recent.map(p => (
                <button key={p.id} className="flex h-28 flex-col justify-between rounded-lg border border-neutral-200 bg-white p-3 text-left transition-shadow hover:shadow-md" onMouseEnter={() => prefetch(p.id)} onClick={() => navigate(p.id)}>
                  <span className="text-[22px]">{p.icon ?? <FileText className="h-5 w-5 text-neutral-400" />}</span>
                  <span className="line-clamp-2 text-[13px] font-medium text-neutral-800">{p.title || 'Untitled'}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
