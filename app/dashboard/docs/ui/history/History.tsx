'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { History as HistoryIcon, Loader2, RotateCcw, X, Activity as ActivityIcon } from 'lucide-react'
import { activityText, diffBlocks, sessionLabel, type ActivityLite } from '@/app/lib/docs-history-core'
import { editedAgo } from '@/app/lib/docs-core'
import type { VersionMeta } from '../api'
import { useDocs } from '../store'
import { ReaderCtx } from '@/app/components/portal/docs/readerCtx'
import { useDarkMode } from '../bits'

const Reader = dynamic(() => import('@/app/components/portal/docs/PortalReader'), { ssr: false, loading: () => <div className="h-40 animate-pulse rounded bg-neutral-100" /> })

/** The History panel's list: editing sessions, newest first; and the page's activity. */
export function HistoryPanel({ pageId, picked, onPick, onClose, reloadTick }: {
  pageId: string; picked: string | null; onPick: (v: VersionMeta, latestAt: string | null) => void; onClose: () => void; reloadTick: number
}) {
  const { api } = useDocs()
  const [tab, setTab] = useState<'versions' | 'activity'>('versions')
  const [data, setData] = useState<{ versions: VersionMeta[]; latest_at: string | null } | null>(null)
  const [acts, setActs] = useState<ActivityLite[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setErr(null)
    api.history(pageId).then(d => { if (alive) setData(d) }, e => { if (alive) setErr(e instanceof Error ? e.message : 'Could not load') })
    api.activity({ page: pageId }).then(a => { if (alive) setActs(a) }, () => {})
    return () => { alive = false }
  }, [api, pageId, reloadTick])
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-100 px-2">
        {(['versions', 'activity'] as const).map(k => (
          <button key={k} className={`rounded px-2 py-1 text-[13px] font-medium ${tab === k ? 'bg-neutral-100 text-neutral-900' : 'text-neutral-500 hover:text-neutral-800'}`} onClick={() => setTab(k)}>
            {k === 'versions' ? 'History' : 'Activity'}
          </button>
        ))}
        <button className="ml-auto grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={onClose} aria-label="Close history"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {err && <p className="p-3 text-[13px] text-red-600">{err}</p>}
        {tab === 'versions' ? (
          !data ? <ListSkeleton /> : !data.versions.length ? <p className="p-4 text-center text-[13px] text-neutral-400">No history yet. It starts with the next edit.</p> : (
            <ul className="space-y-0.5">
              {data.versions.map((v, i) => (
                <li key={v.id}>
                  <button className={`w-full rounded-md px-3 py-2 text-left hover:bg-neutral-100 ${picked === v.id ? 'bg-neutral-100' : ''}`} onClick={() => onPick(v, data.latest_at)}>
                    <span className="block text-[13px] font-medium text-neutral-800">{sessionLabel(v)}</span>
                    <span className="block text-[12px] text-neutral-400">{i === 0 ? 'Current version' : editedAgo(v.at)}{v.title ? ` · ${v.title}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          !acts ? <ListSkeleton /> : <ActivityList entries={acts} />
        )}
      </div>
    </div>
  )
}

function ListSkeleton() {
  return <div className="space-y-2 p-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-10 animate-pulse rounded bg-neutral-100" />)}</div>
}

export function ActivityList({ entries, showPage = false }: { entries: ActivityLite[]; showPage?: boolean }) {
  const { navigate, byId } = useDocs()
  if (!entries.length) return <p className="p-4 text-center text-[13px] text-neutral-400">Nothing yet</p>
  return (
    <ul className="divide-y divide-neutral-100">
      {entries.map(a => {
        const live = a.page_id && (byId.has(a.page_id) || a.kind === 'cell' || a.kind.startsWith('row'))
        return (
          <li key={a.id} className="flex items-start gap-2.5 px-2 py-2">
            <span className="docs-avatar mt-0.5 shrink-0">{(a.actor_name || '?').slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-5 text-neutral-700">{activityText(a)}</p>
              <p className="text-[11px] text-neutral-400">
                {new Date(a.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' })}
                {showPage && live && a.kind !== 'deleted' && <> · <button className="underline-offset-2 hover:underline" onClick={() => navigate(a.page_id!)}>Open</button></>}
              </p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** The page as it was, over the page: "As it was" (read only) or "Changes" (vs now), and Restore. */
export function VersionPreview({ pageId, version, currentContent, latestAt, onClose, onRestored }: {
  pageId: string; version: VersionMeta; currentContent: unknown[]; latestAt: string | null; onClose: () => void; onRestored: () => void
}) {
  const { api, byId, navigate, prefetch, setNotice } = useDocs()
  const dark = useDarkMode()
  const [content, setContent] = useState<unknown[] | null>(null)
  const [mode, setMode] = useState<'then' | 'changes'>('changes')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setContent(null); setErr(null)
    api.version(pageId, version.id).then(r => { if (alive) setContent(r.content) }, e => { if (alive) setErr(e instanceof Error ? e.message : 'Could not open') })
    return () => { alive = false }
  }, [api, pageId, version.id])
  const diff = useMemo(() => (content ? diffBlocks(content, currentContent) : []), [content, currentContent])
  const changed = diff.filter(d => d.kind !== 'same').length
  const ctx = useMemo(() => ({
    token: '', open: (id: string) => navigate(id), prefetch, dark,
    visible: new Map([...byId.values()].filter(p => !p.archived_at).map(p => [p.id, { title: p.title || 'Untitled', icon: p.icon }])),
  }), [byId, navigate, prefetch, dark])
  const restore = useCallback(async () => {
    setBusy(true); setErr(null)
    try { await api.restoreVersion(pageId, version.id, latestAt); setNotice('Version restored'); onRestored() }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not restore') } finally { setBusy(false) }
  }, [api, pageId, version.id, latestAt, onRestored, setNotice])
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-white" role="dialog" aria-label="An earlier version">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-neutral-200 px-3 py-1.5">
        <HistoryIcon className="h-4 w-4 text-neutral-500" />
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-neutral-800">{sessionLabel(version)}</p>
        <div className="flex rounded-md bg-neutral-100 p-0.5 text-[12px]">
          {(['changes', 'then'] as const).map(k => (
            <button key={k} className={`rounded px-2 py-1 font-medium ${mode === k ? 'docs-seg-on bg-white text-neutral-900 shadow-sm' : 'text-neutral-500'}`} onClick={() => setMode(k)}>
              {k === 'changes' ? 'Changes since' : 'As it was'}
            </button>
          ))}
        </div>
        <button className="flex items-center gap-1 rounded-md bg-[#1838E0] px-2.5 py-1 text-[13px] font-medium text-white hover:bg-[#1430c4] disabled:opacity-50" disabled={busy || !content} onClick={() => void restore()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}Restore this version
        </button>
        <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={onClose} aria-label="Back to the page"><X className="h-4 w-4" /></button>
      </div>
      {err && <p className="border-b border-neutral-100 px-4 py-2 text-[13px] text-red-600">{err}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[860px] px-4 py-6 sm:px-6">
          {version.title && <h1 className="mb-4 px-6 text-[28px] font-bold text-neutral-900 sm:px-[54px]">{version.icon ? `${version.icon} ` : ''}{version.title}</h1>}
          {!content ? <div className="mx-6 h-40 animate-pulse rounded bg-neutral-100 sm:mx-[54px]" /> : mode === 'then' ? (
            <ReaderCtx.Provider value={ctx}><Reader pageId={`v-${version.id}`} content={content} smallText={false} dark={dark} /></ReaderCtx.Provider>
          ) : (
            <div className="px-6 sm:px-[54px]">
              <p className="mb-3 text-[12px] text-neutral-500">{changed ? <>Between this version and now: <span className="docs-diff-add rounded px-1">added</span> <span className="docs-diff-del rounded px-1">removed</span></> : 'Nothing changed in the text since this version.'}</p>
              <div className="space-y-0.5 font-[450] text-[15px] leading-7">
                {diff.map((d, i) => (
                  <p key={i} className={`whitespace-pre-wrap rounded px-2 ${d.kind === 'added' ? 'docs-diff-add' : d.kind === 'removed' ? 'docs-diff-del line-through' : 'text-neutral-600'}`}>
                    {d.kind === 'added' ? '+ ' : d.kind === 'removed' ? '− ' : '  '}{d.text}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Docs-wide Activity: who did what, when, with a link; filter by person, page and dates. */
export function ActivityView({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { api, ws, byId } = useDocs()
  const [f, setF] = useState<{ person: string; page: string; from: string; to: string }>({ person: '', page: '', from: '', to: '' })
  const [list, setList] = useState<ActivityLite[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setList(null)
    api.activity({ person: f.person || null, page: f.page || null, from: f.from || null, to: f.to || null })
      .then(l => { if (alive) setList(l) }, e => { if (alive) setErr(e instanceof Error ? e.message : 'Could not load') })
    return () => { alive = false }
  }, [api, f])
  const pages = [...byId.values()].filter(p => !p.archived_at).sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  const sel = 'rounded-md border border-neutral-200 bg-white px-2 py-1.5 text-[13px] text-neutral-700 outline-none focus:border-neutral-400'
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 items-center px-2 md:hidden">
        <button className="grid h-8 w-8 place-items-center rounded text-neutral-500 hover:bg-neutral-100" onClick={onOpenSidebar} aria-label="Show pages">☰</button>
      </div>
      <div className="docs-scroll mx-auto w-full max-w-[820px] flex-1 overflow-y-auto px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="flex items-center gap-2 text-[28px] font-bold text-neutral-900"><ActivityIcon className="h-6 w-6 text-neutral-400" />Activity</h1>
        <p className="mt-1 text-[14px] text-neutral-500">Everything done in Docs: who, what and when.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <select className={sel} value={f.person} onChange={e => setF({ ...f, person: e.target.value })} aria-label="Person">
            <option value="">Everyone</option>
            {(ws?.people ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className={`${sel} max-w-[220px]`} value={f.page} onChange={e => setF({ ...f, page: e.target.value })} aria-label="Page">
            <option value="">Every page</option>
            {pages.map(p => <option key={p.id} value={p.id}>{p.title || 'Untitled'}</option>)}
          </select>
          <input type="date" className={sel} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} aria-label="From" />
          <input type="date" className={sel} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} aria-label="To" />
          {(f.person || f.page || f.from || f.to) && <button className="px-2 text-[13px] text-neutral-500 hover:text-neutral-800" onClick={() => setF({ person: '', page: '', from: '', to: '' })}>Clear</button>}
        </div>
        <div className="mt-4 rounded-lg border border-neutral-200">
          {err ? <p className="p-4 text-[13px] text-red-600">{err}</p> : !list ? <ListSkeleton /> : <ActivityList entries={list} showPage />}
        </div>
      </div>
    </div>
  )
}
