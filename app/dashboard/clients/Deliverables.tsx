'use client'

import Link from 'next/link'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import {
  PACKAGE_MAX, PACKAGES_PER_CLIENT, TEXT_MAX, cleanPackages, countFrom, matchesDeliverable, packageName, packageOptions, packageTone,
  type Deliverables as Sheet, type DeliverableRow, type PackageName, type PackageTone,
} from '@/app/lib/deliverables-core'

/**
 * THE DELIVERABLES SHEET — the Clients page's second tab (the owner, 17 Dec 2026: "everyone can see everything …
 * super admin or related AM can change … easy table format, make sure no laggy and quick").
 *
 * QUICK ON PURPOSE: one request brings the whole sheet, nothing listens live, and each row is its own memoised
 * piece, so typing in one box redraws that one row. A box saves itself when you leave it; the page shows the new
 * value at once and puts the old one back, with the reason, if the server says no.
 */

const API = '/api/website/clients/deliverables'

const TONE_STYLE: Record<PackageTone, string> = {
  green: 'bg-tint-green border-accent-green/30',
  red: 'bg-tint-red border-accent-red/30',
  amber: 'bg-tint-amber border-accent-amber/35',
  blue: 'bg-tint-blue border-accent-blue/25',
  grey: 'bg-foreground/[0.06] border-border',
}

const BOX = 'h-10 rounded-md border border-transparent bg-transparent px-2 text-[13px] hover:border-border focus:border-accent-blue focus:bg-surface focus:outline-none'

type Save = (clientId: string, patch: Partial<Sheet>) => void

export default function Deliverables() {
  const [rows, setRows] = useState<DeliverableRow[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(0)
  const [savedOnce, setSavedOnce] = useState(false)
  const latest = useRef<DeliverableRow[]>([])
  latest.current = rows ?? []

  useEffect(() => {
    let gone = false
    fetch(API, { cache: 'no-store' })
      .then(async res => {
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error ?? 'The sheet did not load')
        if (!gone) setRows(Array.isArray(json.rows) ? json.rows : [])
      })
      .catch(e => { if (!gone) { setProblem(e instanceof Error ? e.message : 'The sheet did not load'); setRows([]) } })
    return () => { gone = true }
  }, [])

  const save = useCallback<Save>((clientId, patch) => {
    const before = latest.current.find(r => r.client_id === clientId)
    if (!before) return
    const put = (values: Partial<Sheet>) => setRows(rs => (rs ?? []).map(r => (r.client_id === clientId ? { ...r, ...values } : r)))
    put(patch)
    setSaving(n => n + 1)
    fetch(API, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, patch }) })
      .then(async res => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'That did not save')
        setSavedOnce(true)
      })
      .catch(e => {
        // the old value goes back in the box, and the person is told why
        const back: Partial<Sheet> = {}
        for (const k of Object.keys(patch) as (keyof Sheet)[]) (back as Record<string, unknown>)[k] = before[k]
        put(back)
        toast.error(`${before.name}: ${e instanceof Error ? e.message : 'that did not save'}`)
      })
      .finally(() => setSaving(n => n - 1))
  }, [])

  const shown = useMemo(() => (rows ?? []).filter(r => matchesDeliverable(r, search)), [rows, search])
  const mine = useMemo(() => (rows ?? []).filter(r => r.can_edit).length, [rows])
  // every package there is to choose: the starting four and any that a row carries. Kept as ONE string so the rows
  // are redrawn only when the list really changes, not on every keystroke elsewhere.
  const optionKey = useMemo(() => packageOptions(rows ?? []).join('\n'), [rows])
  const options = useMemo(() => optionKey.split('\n').filter(Boolean), [optionKey])

  if (rows === null) {
    return (
      <Card><CardContent className="flex flex-col gap-3 p-6">
        {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
      </CardContent></Card>
    )
  }

  return (
    <div className="flex flex-col gap-3" data-deliverables>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search the sheet"
            placeholder="Search by client, person, package or note" className="h-10 rounded-full bg-surface pl-9 text-[14px]" />
        </div>
        <p className="text-secondary-13 text-muted-foreground" role="status">
          {mine === 0
            ? 'You can read every row. A super admin or the client’s account manager changes them.'
            : saving > 0 ? 'Saving…'
              : savedOnce ? 'Saved.'
                : mine === rows.length ? 'Click a box to change it. It saves when you leave the box.'
                  : `You can change ${mine} of ${rows.length} rows — your own clients. It saves when you leave the box.`}
        </p>
      </div>

      {problem && <p role="alert" className="text-[13px] font-medium text-accent-red-deep">{problem}</p>}

      <Card className="py-0">
        <div className="overflow-x-auto rounded-card">
          <table className="w-full min-w-[1180px] border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground [&>th]:bg-foreground/[0.04] [&>th]:px-2 [&>th]:py-2.5">
                <th className="sticky left-0 z-10 min-w-[170px] !bg-muted pl-4">Client</th>
                <th>Ads</th>
                <th className="text-right">Reels</th>
                <th className="text-right">Graphics</th>
                <th className="text-right">Stories</th>
                <th className="text-right">Blog</th>
                <th>LinkedIn</th>
                <th>Assigned to</th>
                <th>Scheduler</th>
                <th>Notes</th>
                <th className="pr-4">Package</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => <Row key={r.client_id} row={r} options={options} onSave={save} />)}
              {shown.length === 0 && (
                <tr><td colSpan={11} className="px-4 py-8 text-center text-muted-foreground">
                  {rows.length === 0 ? 'No clients yet.' : 'No row matches that search.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

const Row = memo(function Row({ row, options, onSave }: { row: DeliverableRow; options: string[]; onSave: Save }) {
  const edit = row.can_edit
  const set = (patch: Partial<Sheet>) => onSave(row.client_id, patch)
  return (
    <tr className="border-t border-border align-top hover:bg-foreground/[0.02]" data-deliverable-row={row.client_id}>
      <td className="sticky left-0 z-10 bg-surface py-1 pl-4 pr-2">
        <Link href={`/dashboard/clients/${row.client_id}`} className="font-semibold hover:underline">{row.name}</Link>
        {row.status !== 'active' && <span className="ml-1.5 text-[11px] capitalize text-muted-foreground">{row.status}</span>}
      </td>
      <td className="px-2 py-1"><AdsCell value={row.ads} edit={edit} name={row.name} onSave={ads => set({ ads })} /></td>
      <td className="px-1 py-1 text-right"><CountCell value={row.reels} edit={edit} label={`${row.name} reels`} onSave={reels => set({ reels })} /></td>
      <td className="px-1 py-1 text-right"><CountCell value={row.graphics} edit={edit} label={`${row.name} graphics`} onSave={graphics => set({ graphics })} /></td>
      <td className="px-1 py-1 text-right"><CountCell value={row.stories} edit={edit} label={`${row.name} stories`} onSave={stories => set({ stories })} /></td>
      <td className="px-1 py-1 text-right"><CountCell value={row.blog} edit={edit} label={`${row.name} blog posts`} onSave={blog => set({ blog })} /></td>
      <td className="px-1 py-1"><TextCell value={row.linkedin} edit={edit} label={`${row.name} LinkedIn`} max={TEXT_MAX.linkedin} width="w-[110px]" onSave={linkedin => set({ linkedin })} /></td>
      <td className="px-2 py-1">
        {/* the client's account managers, from the client's own page — changed there, not here */}
        {(row.managers?.length ?? 0) > 0
          ? <Link href={`/dashboard/clients/${row.client_id}`} className="block w-[170px] py-2 leading-snug hover:underline" title="Change on the client's page">{row.managers!.join(', ')}</Link>
          : <Link href={`/dashboard/clients/${row.client_id}`} className="block w-[170px] py-2 text-[12px] text-accent-amber hover:underline">No account manager — set one</Link>}
        {row.assigned_to && <span className="block w-[170px] pb-1 text-[11px] leading-snug text-muted-foreground">{row.assigned_to}</span>}
      </td>
      <td className="px-1 py-1"><TextCell value={row.scheduler} edit={edit} label={`${row.name} scheduler`} max={TEXT_MAX.scheduler} width="w-[130px]" onSave={scheduler => set({ scheduler })} /></td>
      <td className="px-1 py-1"><TextCell value={row.notes} edit={edit} label={`${row.name} notes`} max={TEXT_MAX.notes} width="w-[340px]" onSave={notes => set({ notes })} /></td>
      <td className="py-1 pl-2 pr-4"><PackageCell value={row.packages} options={options} edit={edit} name={row.name} onSave={packages => set({ packages })} /></td>
    </tr>
  )
})

/** Enter saves (by leaving the box), Escape puts back what was there */
function keys(e: React.KeyboardEvent<HTMLInputElement>, was: string) {
  if (e.key === 'Enter') e.currentTarget.blur()
  if (e.key === 'Escape') { e.currentTarget.value = was; e.currentTarget.blur() }
}

function CountCell({ value, edit, label, onSave }: { value: number | null; edit: boolean; label: string; onSave: (v: number | null) => void }) {
  const was = value === null ? '' : String(value)
  if (!edit) return <span className="inline-block min-w-8 px-2 tabular-nums">{was}</span>
  return (
    <input key={was} defaultValue={was} inputMode="numeric" aria-label={label} onKeyDown={e => keys(e, was)}
      onBlur={e => {
        const n = countFrom(e.target.value)
        if (n === undefined) { e.target.value = was; toast.error('A count is a whole number, or leave it empty'); return }
        if (n !== value) onSave(n)
      }}
      className={cn(BOX, 'w-16 text-right tabular-nums')} />
  )
}

function TextCell({ value, edit, label, max, width, onSave }: {
  value: string | null; edit: boolean; label: string; max: number; width: string; onSave: (v: string | null) => void
}) {
  const was = value ?? ''
  // THE WHOLE TEXT, WRAPPED (the owner, 17 Dec 2026: "words cut off"): the box grows to fit what is in it
  if (!edit) return <span className={cn('block whitespace-pre-wrap break-words px-2 py-2 leading-snug', width)}>{was}</span>
  const fit = (el: HTMLTextAreaElement | null) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` } }
  return (
    <textarea key={was} ref={fit} defaultValue={was} maxLength={max} aria-label={label} rows={1}
      onInput={e => fit(e.currentTarget)}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur() }
        if (e.key === 'Escape') { e.currentTarget.value = was; e.currentTarget.blur() }
      }}
      onBlur={e => { const next = e.target.value.trim(); if (next !== was) onSave(next || null) }}
      className={cn(BOX, 'block h-auto min-h-10 resize-none overflow-hidden py-2 leading-snug', width)} />
  )
}

function AdsCell({ value, edit, name, onSave }: { value: boolean | null; edit: boolean; name: string; onSave: (v: boolean | null) => void }) {
  const words = value === true ? 'YES' : value === false ? 'NO' : '—'
  const look = cn('inline-flex h-7 min-w-11 items-center justify-center rounded-md border px-2 text-[11px] font-bold',
    value === true ? 'border-accent-green/30 bg-tint-green' : value === false ? 'border-accent-red/30 bg-tint-red' : 'border-dashed border-border text-muted-foreground')
  if (!edit) return <span className={look}>{words}</span>
  // empty → Yes → No → empty
  return (
    <button type="button" aria-label={`${name} ads: ${value === true ? 'yes' : value === false ? 'no' : 'not set'}. Press to change.`}
      onClick={() => onSave(value === true ? false : value === false ? null : true)} className={cn(look, 'hover:opacity-80')}>
      {words}
    </button>
  )
}

function PackageCell({ value, options, edit, name, onSave }: {
  value: PackageName[]; options: string[]; edit: boolean; name: string; onSave: (v: PackageName[]) => void
}) {
  const [typed, setTyped] = useState('')
  const has = (p: string) => value.some(v => v.toLowerCase() === p.toLowerCase())
  // A NEW PACKAGE: typed here, it goes on this row in its own colour and is offered on every row after
  const addTyped = () => {
    const name = packageName(typed)
    if (!name) { if (typed.trim()) toast.error(`A package name is 1 to ${PACKAGE_MAX} characters`); return }
    if (!has(name)) {
      if (value.length >= PACKAGES_PER_CLIENT) { toast.error(`${PACKAGES_PER_CLIENT} packages a client at most`); return }
      onSave(cleanPackages([...value, name]))
    }
    setTyped('')
  }
  return (
    <div className="flex min-w-[200px] flex-wrap items-center gap-1">
      {value.map(p => <span key={p} className={cn('whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', TONE_STYLE[packageTone(p)])}>{p}</span>)}
      {edit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Change ${name}’s packages`}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground hover:bg-muted">
              <Plus className="h-3.5 w-3.5" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {options.map(p => (
              <DropdownMenuCheckboxItem key={p} checked={has(p)} onSelect={e => e.preventDefault()}
                onCheckedChange={on => onSave(cleanPackages(on ? [...value, p] : value.filter(v => v.toLowerCase() !== p.toLowerCase())))}>
                <span className={cn('rounded-md border px-1.5 py-0.5 text-[11px] font-semibold', TONE_STYLE[packageTone(p)])}>{p}</span>
              </DropdownMenuCheckboxItem>
            ))}
            <div className="mt-1 flex items-center gap-1 border-t border-border p-1.5">
              {/* the menu must not treat typing as "jump to an item" */}
              <input value={typed} maxLength={PACKAGE_MAX} placeholder="New package" aria-label="New package name"
                onChange={e => setTyped(e.target.value)}
                onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); addTyped() } }}
                className="h-9 w-36 rounded-md border border-border bg-surface px-2 text-[13px] focus:border-accent-blue focus:outline-none" />
              <button type="button" onClick={addTyped} disabled={!typed.trim()}
                className="h-9 rounded-md bg-foreground px-3 text-[12px] font-semibold text-background disabled:opacity-40">Add</button>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
