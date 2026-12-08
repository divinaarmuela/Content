'use client'

import { useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SEARCH_MIN, longEnough, type SearchHit } from '@/app/lib/schedule-search-core'
import { networkName } from '@/app/lib/publish-core'
import PlatformIcon from '../PlatformIcon'

/**
 * THE SCHEDULE'S CAPTION SEARCH (the owner, 8 Dec 2026; schedule-search-core has the reasons). The box sits on the
 * date bar; once two letters are typed the week gives way to what was found, across every client, stage and date,
 * with each result saying whose post it is. Clearing the box brings the week back exactly as it was: no filter on
 * the page is touched.
 */
export function useCaptionSearch(clientId: string | null) {
  const [typed, setTyped] = useState('')
  const [state, setState] = useState<{ q: string; hits: SearchHit[]; more: number; problem: string | null } | null>(null)
  const active = longEnough(typed)
  useEffect(() => {
    if (!active) { setState(null); return }
    let live = true
    // a moment's pause, so a word is asked for once and not once per letter
    const t = setTimeout(() => {
      fetch(`/api/social/schedule/search?q=${encodeURIComponent(typed.trim())}${clientId ? `&client=${encodeURIComponent(clientId)}` : ''}`, { cache: 'no-store' })
        .then(async r => {
          const j = await r.json().catch(() => ({}))
          if (!live) return
          setState(r.ok
            ? { q: typed, hits: Array.isArray(j.hits) ? j.hits : [], more: Number(j.more ?? 0), problem: null }
            : { q: typed, hits: [], more: 0, problem: j.error ?? 'The search could not be run. Try again in a moment.' })
        })
        .catch(() => { if (live) setState({ q: typed, hits: [], more: 0, problem: 'The search could not be run. Try again in a moment.' }) })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [typed, active, clientId])
  return { typed, setTyped, active, state, searching: active && state?.q !== typed }
}

export function CaptionSearchBox({ typed, onType }: { typed: string; onType: (v: string) => void }) {
  return (
    <label className="inline-flex h-11 w-full min-w-0 items-center gap-2 rounded-full border border-border bg-surface px-4 sm:w-[260px]" data-caption-search>
      <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <input type="search" aria-label="Search every caption" placeholder="Search every caption" value={typed} onChange={e => onType(e.target.value)}
        className="h-9 w-full min-w-0 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground" />
      {typed && (
        <button type="button" aria-label="Clear the search" onClick={() => onType('')} className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
    </label>
  )
}

const when = (iso: string | null, tz: string) => {
  if (!iso) return 'No time yet'
  try { return new Date(iso).toLocaleString('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) } catch { return iso }
}

export function CaptionSearchResults({ typed, state, searching, tz, onClear }: {
  typed: string
  state: { hits: SearchHit[]; more: number; problem: string | null } | null
  searching: boolean
  tz: string
  onClear: () => void
}) {
  const hits = state?.hits ?? []
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-6" data-caption-results>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] text-muted-foreground" role="status">
          {searching ? 'Searching every caption…'
            : state?.problem ? state.problem
            : hits.length === 0 ? `Nothing found for “${typed.trim()}”. Every client, stage and date was searched.`
            : `${hits.length}${state?.more ? ` of ${hits.length + state.more}` : ''} found for “${typed.trim()}”, across every client, stage and date. Filters are ignored.`}
        </p>
        <button type="button" onClick={onClear} className="min-h-11 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted">Back to the schedule</button>
      </div>
      {typed.trim().length < SEARCH_MIN ? null : (
        <ul className="flex flex-col gap-2">
          {hits.map(h => {
            const inner = (
              <>
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[6px] bg-foreground/[0.08]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {h.thumb && <img src={h.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span data-search-tag={h.by ?? 'stage'}
                      className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold leading-tight',
                        h.by === 'md' ? 'bg-ink/85 text-cream' : h.by === 'other' ? 'bg-amber-400 text-black' : 'bg-foreground/[0.08] text-foreground')}>
                      {h.tag}
                    </span>
                    <span className="truncate text-[14px] font-semibold text-foreground">{h.title}</span>
                  </span>
                  <span className="line-clamp-2 text-[13px] text-foreground/80">{h.snippet}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
                    {h.client && <span className="font-semibold">{h.client}</span>}
                    <span>{when(h.at, tz)}</span>
                    <span className="flex items-center gap-1">
                      {h.platforms.map(p => <PlatformIcon key={p} platform={p} size={12} className="rounded-full" />)}
                      <span className="sr-only">{h.platforms.map(networkName).join(', ')}</span>
                    </span>
                    {h.external && <span>Opens on the platform</span>}
                  </span>
                </span>
              </>
            )
            const cls = 'flex w-full items-start gap-3 rounded-inner border border-border bg-surface p-3 text-left'
            return (
              <li key={`${h.kind}-${h.id}`} data-search-hit={h.kind}>
                {h.href
                  ? <a href={h.href} {...(h.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={cn(cls, 'hover:border-foreground/30')}>{inner}</a>
                  : <div className={cls}>{inner}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
