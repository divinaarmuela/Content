'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FileText } from 'lucide-react'
import { placePopover } from '@/app/lib/docs-core'
import { useDocs } from './store'

/**
 * A small floating panel under its trigger (the element the Popover is rendered inside). Closes on a click outside or
 * Escape. It is PORTALLED to <body> with a fixed position, so no sidebar, scroll box, stacking context or faded
 * ancestor can clip it or show through it; it flips above / slides left to stay inside the window.
 * (`inline` is kept for old call sites; the placement is the same.)
 */
export function Popover({ children, onClose, align = 'left' }: { children: ReactNode; onClose: () => void; align?: 'left' | 'right'; inline?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  const place = useCallback(() => {
    const el = ref.current, host = marker.current?.parentElement
    if (!el || !host) return
    setPos(placePopover(host.getBoundingClientRect(), { w: el.offsetWidth, h: el.offsetHeight }, { w: window.innerWidth, h: window.innerHeight }, align))
  }, [align])
  useLayoutEffect(() => { place() }, [place, mounted])
  useEffect(() => {
    if (!mounted || !ref.current) return
    const ro = new ResizeObserver(place)
    ro.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { ro.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [mounted, place])
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    // next tick, so the click that opened it does not close it
    const t = setTimeout(() => document.addEventListener('mousedown', down))
    document.addEventListener('keydown', key)
    return () => { clearTimeout(t); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [onClose])
  return (
    <>
      <span ref={marker} hidden />
      {mounted && createPortal(
        <div ref={ref} role="menu" className="dbx docs-root docs-popover fixed z-[70] overflow-y-auto overflow-x-hidden rounded-lg border border-neutral-200 bg-white text-neutral-800 opacity-100 shadow-[0_8px_30px_rgba(15,15,15,0.18)]"
          style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, maxHeight: 'calc(100dvh - 16px)', backgroundColor: '#fff' }}>
          {children}
        </div>,
        document.body,
      )}
    </>
  )
}

export function MenuItem({ icon, label, onClick, danger, active }: { icon?: ReactNode; label: string; onClick: () => void; danger?: boolean; active?: boolean }) {
  return (
    <button
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-neutral-100 ${danger ? 'text-red-600' : 'text-neutral-700'} ${active ? 'bg-neutral-100 font-medium' : ''}`}
      onClick={onClick}
    >
      {icon && <span className="text-neutral-500">{icon}</span>}
      <span className="truncate">{label}</span>
    </button>
  )
}

const EMOJI: { label: string; list: string[] }[] = [
  { label: 'Work', list: ['📄', '📝', '📌', '📎', '📁', '🗂️', '📅', '🗓️', '✅', '☑️', '📊', '📈', '📉', '💼', '🧾', '📋', '🔖', '🏷️', '💡', '🔍', '🧠', '🎯', '🚀', '⭐', '🔥', '⚡', '🏆', '🎉'] },
  { label: 'Media', list: ['🎬', '🎥', '📷', '📸', '🎞️', '🎙️', '🎧', '🎵', '📺', '📱', '💻', '🖥️', '🖼️', '🎨', '✏️', '🖌️', '✂️', '📣', '📢', '💬', '💭', '📨', '✉️', '📬'] },
  { label: 'People', list: ['😀', '😎', '🤓', '🙌', '👏', '👍', '👋', '🤝', '💪', '👀', '❤️', '💙', '💚', '💛', '💜', '🖤', '🧑‍💻', '👩‍🎨', '🧑‍🏫', '👥'] },
  { label: 'Places & things', list: ['🏠', '🏢', '🏪', '🏖️', '🌍', '🌱', '🌸', '🌞', '🌙', '☕', '🍕', '🍔', '🍰', '🛍️', '🚗', '✈️', '⏰', '🔔', '🔒', '🔑', '⚙️', '🧩', '🎁', '💰'] },
]

export function EmojiGrid({ onPick, onRemove }: { onPick: (e: string) => void; onRemove?: () => void }) {
  return (
    <div className="w-[300px] p-2">
      <div className="mb-1 flex items-center justify-between px-1">
        <button className="text-[12px] text-neutral-500 hover:text-neutral-800" onClick={() => {
          const all = EMOJI.flatMap(g => g.list)
          onPick(all[Math.floor(Math.random() * all.length)])
        }}>Random</button>
        {onRemove && <button className="text-[12px] text-neutral-500 hover:text-neutral-800" onClick={onRemove}>Remove</button>}
      </div>
      <div className="max-h-64 overflow-y-auto">
        {EMOJI.map(g => (
          <div key={g.label}>
            <p className="px-1 pb-0.5 pt-1.5 text-[11px] font-medium text-neutral-400">{g.label}</p>
            <div className="grid grid-cols-8">
              {g.list.map(e => <button key={e} className="grid h-8 w-8 place-items-center rounded text-[20px] hover:bg-neutral-100" onClick={() => onPick(e)}>{e}</button>)}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** "Move to": pick any page that is not this one or inside it, or the top level. */
export function MovePicker({ id, onPick }: { id: string; onPick: (parent: string | null) => void }) {
  const { byId } = useDocs()
  const [q, setQ] = useState('')
  const blocked = useMemo(() => {
    const out = new Set<string>([id])
    let grew = true
    while (grew) { grew = false; for (const p of byId.values()) if (p.parent_id && out.has(p.parent_id) && !out.has(p.id)) { out.add(p.id); grew = true } }
    return out
  }, [id, byId])
  const list = [...byId.values()]
    .filter(p => !p.archived_at && !blocked.has(p.id) && (p.title || 'Untitled').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.title || '').localeCompare(b.title || ''))
    .slice(0, 50)
  return (
    <div className="w-64 p-1">
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Move this page into…" className="mb-1 w-full rounded border border-neutral-200 px-2 py-1.5 text-[13px] outline-none focus:border-neutral-400" />
      <div className="max-h-64 overflow-y-auto">
        <MenuItem label="Top level (no parent page)" onClick={() => onPick(null)} />
        {list.map(p => <MenuItem key={p.id} icon={p.icon ? <span>{p.icon}</span> : <FileText className="h-4 w-4" />} label={p.title || 'Untitled'} onClick={() => onPick(p.id)} />)}
      </div>
    </div>
  )
}

/** the dashboard's mode: the top bar's moon toggle puts .dark on <html>; follow it live */
export function useDarkMode(): boolean {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const el = document.documentElement
    const read = () => setDark(el.classList.contains('dark'))
    read()
    const mo = new MutationObserver(read)
    mo.observe(el, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return dark
}
