'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { matchPeople } from '../../lib/person-search-core'

/**
 * THE + THAT SEARCHES (the owner, 2 Dec 2026: "instead of scroll can we have a search as well so its easier to find
 * and tag"). Press + and type: the list narrows as you type, ↑ ↓ move, Enter picks, Esc or a click away closes. Not a
 * Radix menu — those take the keys for their own typeahead and turn the page's pointer events off while open.
 */
export default function PersonSearch({ people, onPick, label = 'Add an assignee', placeholder = 'Search people' }: {
  people: readonly { id: string; name: string }[]
  onPick: (id: string) => void
  label?: string
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement | null>(null)
  const list = useRef<HTMLUListElement | null>(null)
  const shown = useMemo(() => matchPeople(people, q), [people, q])

  useEffect(() => { setAt(0) }, [q, open])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest' }) }, [at])

  const pick = (id: string) => { setOpen(false); setQ(''); onPick(id) }

  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-border hover:bg-muted">
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-50 w-64 rounded-lg border border-border bg-popover p-1.5 shadow-lg" data-person-search>
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(i + 1, shown.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)) }
              else if (e.key === 'Enter') { e.preventDefault(); if (shown[at]) pick(shown[at].id) }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) }
            }}
            className="mb-1 h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[14px] outline-none focus:border-foreground/40" />
          <ul ref={list} role="listbox" aria-label={label} className="max-h-60 overflow-y-auto">
            {shown.length === 0 && <li className="px-2.5 py-2 text-[13px] text-muted-foreground">Nobody by that name</li>}
            {shown.map((p, i) => (
              <li key={p.id} data-i={i} role="option" aria-selected={i === at}
                onMouseEnter={() => setAt(i)} onMouseDown={e => { e.preventDefault(); pick(p.id) }}
                className={`cursor-pointer rounded-md px-2.5 py-2 text-[14px] ${i === at ? 'bg-muted' : ''}`}>
                {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
