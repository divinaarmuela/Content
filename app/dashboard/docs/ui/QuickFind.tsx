'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Search, Loader2, Table2 } from 'lucide-react'
import { searchPages, type SearchHit } from '@/app/lib/docs-core'
import { useDocs } from './store'

/**
 * THE QUICK FINDER (Ctrl/Cmd+K). Titles answer at once from the page list already in memory; the words inside
 * pages come from the server a moment later and join in.
 */
export default function QuickFind({ onClose }: { onClose: () => void }) {
  const { byId, recent, api, navigate } = useDocs()
  const [q, setQ] = useState('')
  const [remote, setRemote] = useState<SearchHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  const live = useMemo(() => [...byId.values()].filter(p => !p.archived_at), [byId])
  const local = useMemo(() => searchPages(q, live, new Map()), [q, live])

  useEffect(() => {
    setRemote(null)
    if (!q.trim()) return
    let alive = true
    const t = setTimeout(() => {
      setBusy(true)
      api.search(q).then(h => { if (alive) setRemote(h) }, () => {}).finally(() => { if (alive) setBusy(false) })
    }, 180)
    return () => { alive = false; clearTimeout(t) }
  }, [q, api])

  const hits: SearchHit[] = useMemo(() => {
    if (!q.trim()) {
      const rec = recent.map(id => byId.get(id)).filter(p => p && !p.archived_at)
      const list = rec.length ? rec : live.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8)
      return list.map(p => ({ id: p!.id, title: p!.title, icon: p!.icon, snippet: null, score: 0 }))
    }
    const seen = new Set<string>()
    const out: SearchHit[] = []
    for (const h of [...(remote ?? []), ...local]) if (!seen.has(h.id) && (byId.has(h.id) || h.row)) { seen.add(h.id); out.push(h) }
    return out.slice(0, 20)
  }, [q, remote, local, recent, byId, live])

  useEffect(() => { setSel(0) }, [q])
  useEffect(() => { input.current?.focus() }, [])

  const open = (id: string) => { navigate(id); onClose() }

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 px-3 pt-[12vh]" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-[620px] overflow-hidden rounded-xl bg-white text-neutral-800 shadow-2xl" role="dialog" aria-label="Search pages">
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4">
          <Search className="h-4 w-4 text-neutral-400" />
          <input
            ref={input}
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search pages…"
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-neutral-400"
            onKeyDown={e => {
              if (e.key === 'Escape') onClose()
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, hits.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)) }
              if (e.key === 'Enter' && hits[sel]) open(hits[sel].id)
            }}
          />
          {busy && <Loader2 className="h-4 w-4 animate-spin text-neutral-400" />}
        </div>
        <div className="max-h-[50vh] overflow-y-auto py-1">
          <p className="px-4 pb-1 pt-2 text-[11px] font-medium text-neutral-400">{q.trim() ? 'Best matches' : 'Recent'}</p>
          {hits.map((h, i) => (
            <button key={h.id} className={`flex w-full items-start gap-3 px-4 py-2 text-left ${i === sel ? 'bg-neutral-100' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => open(h.id)}>
              <span className="mt-0.5 w-5 text-center">{h.icon ?? (h.row || byId.get(h.id)?.kind !== 'database' ? <FileText className="h-4 w-4 text-neutral-400" /> : <Table2 className="h-4 w-4 text-neutral-400" />)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">{h.title || 'Untitled'}</span>
                {h.snippet && <span className="block truncate text-[12px] text-neutral-500">{h.snippet}</span>}
              </span>
            </button>
          ))}
          {!hits.length && <p className="px-4 py-6 text-center text-[13px] text-neutral-400">{q.trim() ? (busy ? 'Searching…' : 'No pages match') : 'No pages yet'}</p>}
        </div>
      </div>
    </div>
  )
}
