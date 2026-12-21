'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, ImagePlus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  BLOCK_TYPES, CORNERS, FONTS, blankBlock,
  type Block, type BlockType, type Design, type Img, type Theme,
} from '../../lib/email-design-core'
import { applyStep, type Step } from '../../lib/email-ai-core'
import StepLog from './StepLog'

/**
 * The email's design as a plain list: the colours and font at the top, then every block with its own fields, moved up
 * or down, deleted, or added from the fixed set.
 */

type Field =
  | { key: string; label: string; kind: 'text' | 'area' | 'url' | 'colour' | 'lines' }
  | { key: string; label: string; kind: 'select'; options: [string, string][] }
  | { key: string; label: string; kind: 'image' }

const ALIGN: [string, string][] = [['left', 'Left'], ['center', 'Centre']]
const FIELDS: Record<BlockType, Field[]> = {
  header: [{ key: 'style', label: 'Bar', kind: 'select', options: [['dark', 'Dark'], ['brand', 'Brand colour']] }],
  hero: [
    { key: 'heading', label: 'Heading', kind: 'text' }, { key: 'subheading', label: 'Line under it', kind: 'area' },
    { key: 'bg', label: 'Background (blank = none)', kind: 'colour' }, { key: 'align', label: 'Line up', kind: 'select', options: ALIGN },
    { key: 'image', label: 'Picture (optional)', kind: 'image' },
  ],
  text: [{ key: 'text', label: 'Text — a blank line starts a new paragraph; **bold** and [link](https://…) work', kind: 'area' }],
  image: [{ key: 'image', label: 'Picture', kind: 'image' }],
  button: [
    { key: 'label', label: 'Button text', kind: 'text' }, { key: 'url', label: 'Link', kind: 'url' },
    { key: 'style', label: 'Style', kind: 'select', options: [['solid', 'Filled'], ['outline', 'Outline']] },
    { key: 'align', label: 'Line up', kind: 'select', options: ALIGN },
  ],
  columns: [
    { key: 'left.heading', label: 'Left heading', kind: 'text' }, { key: 'left.text', label: 'Left text', kind: 'area' }, { key: 'left.image', label: 'Left picture (optional)', kind: 'image' },
    { key: 'right.heading', label: 'Right heading', kind: 'text' }, { key: 'right.text', label: 'Right text', kind: 'area' }, { key: 'right.image', label: 'Right picture (optional)', kind: 'image' },
  ],
  callout: [{ key: 'heading', label: 'Heading', kind: 'text' }, { key: 'text', label: 'Text', kind: 'area' }, { key: 'bg', label: 'Background (blank = tint)', kind: 'colour' }],
  list: [{ key: 'items', label: 'One point per line', kind: 'lines' }],
  quote: [{ key: 'text', label: 'Quote', kind: 'area' }, { key: 'cite', label: 'Who said it', kind: 'text' }],
  divider: [],
  spacer: [{ key: 'size', label: 'Size', kind: 'select', options: [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] }],
  signoff: [{ key: 'text', label: 'Sign-off', kind: 'area' }],
}
const LABEL = Object.fromEntries(BLOCK_TYPES.map(b => [b.type, b.label])) as Record<BlockType, string>

const get = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | null)?.[k], o)
function put<T>(o: T, path: string, v: unknown): T {
  const [k, ...rest] = path.split('.')
  const cur = o as Record<string, unknown>
  return { ...cur, [k]: rest.length ? put(cur[k] ?? {}, rest.join('.'), v) : v } as T
}

export default function DesignEditor({ design, onChange }: { design: Design; onChange: (d: Design) => void }) {
  // kept as typed (a half-typed link or colour must not be wiped mid-word); the preview, the checks and the server
  // all read it through sanitizeDesign
  const commit = (d: Design) => onChange(d)
  const setTheme = (patch: Partial<Theme>) => commit({ ...design, theme: { ...design.theme, ...patch } })
  const setBlock = (i: number, b: Block) => commit({ ...design, blocks: design.blocks.map((x, j) => (j === i ? b : x)) })
  const move = (i: number, by: number) => {
    const blocks = [...design.blocks]
    const j = i + by
    if (j < 0 || j >= blocks.length) return
    ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    commit({ ...design, blocks })
  }
  const [adding, setAdding] = useState<BlockType>('text')

  return (
    <div className="space-y-4">
      <div className="rounded-lg border p-3">
        <p className="mb-2 text-sm font-medium">Colours and font</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Colour label="Accent" value={design.theme.accent} onChange={v => setTheme({ accent: v })} />
          <Colour label="Card" value={design.theme.background} onChange={v => setTheme({ background: v })} />
          <Colour label="Around" value={design.theme.page} onChange={v => setTheme({ page: v })} />
          <Colour label="Text" value={design.theme.text} onChange={v => setTheme({ text: v })} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Select label="Font" value={design.theme.font} options={Object.entries(FONTS).map(([k, f]) => [k, f.label])} onChange={v => setTheme({ font: v as Theme['font'] })} />
          <Select label="Corners" value={design.theme.corners} options={Object.keys(CORNERS).map(k => [k, k[0].toUpperCase() + k.slice(1)])} onChange={v => setTheme({ corners: v as Theme['corners'] })} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Text that would be hard to read on its background is darkened or lightened automatically.</p>
      </div>

      {design.blocks.map((b, i) => (
        <div key={i} className="rounded-lg border p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">{i + 1}. {LABEL[b.type]}</span>
            <div className="flex gap-1">
              <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === design.blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" aria-label="Delete block" onClick={() => commit({ ...design, blocks: design.blocks.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="space-y-2">
            {FIELDS[b.type].map(f => <FieldInput key={f.key} field={f} value={get(b, f.key)} onChange={v => setBlock(i, put(b, f.key, v))} />)}
          </div>
        </div>
      ))}

      <div className="flex gap-2">
        <select value={adding} onChange={e => setAdding(e.target.value as BlockType)} className="h-9 rounded-md border bg-background px-2 text-sm">
          {BLOCK_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}
        </select>
        <Button variant="outline" size="sm" disabled={design.blocks.length >= 20} onClick={() => commit({ ...design, blocks: [...design.blocks, blankBlock(adding)] })}>Add block</Button>
      </div>
    </div>
  )
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="color" value={value || '#ffffff'} onChange={e => onChange(e.target.value)} className="h-8 w-8 shrink-0 cursor-pointer rounded border" />
      <span>{label}</span>
    </label>
  )
}
function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs">
      <span className="mb-1 block text-muted-foreground">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  const wrap = (el: React.ReactNode) => <label className="block"><span className="mb-1 block text-xs text-muted-foreground">{field.label}</span>{el}</label>
  switch (field.kind) {
    case 'text': case 'url': return wrap(<Input value={String(value ?? '')} placeholder={field.kind === 'url' ? 'https://' : undefined} onChange={e => onChange(e.target.value)} />)
    case 'area': return wrap(<Textarea rows={3} value={String(value ?? '')} onChange={e => onChange(e.target.value)} />)
    case 'lines': return wrap(<Textarea rows={3} value={(value as string[] | undefined ?? []).join('\n')} onChange={e => onChange(e.target.value.split('\n'))} />)
    case 'select': return <Select label={field.label} value={String(value ?? '')} options={field.options} onChange={onChange} />
    case 'colour': return wrap(
      <div className="flex items-center gap-2">
        <input type="color" value={String(value || '#ffffff')} onChange={e => onChange(e.target.value)} className="h-8 w-8 cursor-pointer rounded border" />
        <Input value={String(value ?? '')} placeholder="#1838E0 or blank" onChange={e => onChange(e.target.value)} className="w-40" />
      </div>,
    )
    case 'image': return <ImageField label={field.label} value={(value as Img | null | undefined) ?? null} onChange={onChange} optional={field.label.includes('optional')} />
  }
}

function ImageField({ label, value, onChange, optional }: { label: string; value: Img | null; onChange: (v: Img | null) => void; optional: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  async function upload(f: File) {
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', f)
      const res = await fetch('/api/client-email/image', { method: 'POST', body: fd })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'Upload failed')
      onChange({ ...(value ?? { alt: '' }), url: j.url })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed') }
    finally { setUploading(false) }
  }
  if (!value) {
    return optional
      ? <Button variant="outline" size="sm" onClick={() => onChange({ url: '', alt: '' })}><ImagePlus className="mr-1 h-4 w-4" />Add a picture</Button>
      : null
  }
  return (
    <div className={`space-y-2 rounded-md p-2 ${value.url ? 'bg-muted/40' : 'border border-dashed border-amber-500 bg-amber-50 dark:bg-amber-950/30'}`}>
      <span className="block text-xs text-muted-foreground">{label}{!value.url && ' — needed before sending'}</span>
      <div className="flex gap-2">
        <Input value={value.url} placeholder="Paste a picture link (https://…)" onChange={e => onChange({ ...value, url: e.target.value })} />
        <Button variant="outline" size="sm" disabled={uploading} onClick={() => file.current?.click()}>{uploading ? 'Uploading…' : 'Upload'}</Button>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = '' }} />
      </div>
      <Input value={value.alt} placeholder="Describe the picture (for people who cannot see it)" onChange={e => onChange({ ...value, alt: e.target.value })} />
      <PhotoFinder initial={value.query || value.alt} onPick={(url, credit, q) => onChange({ ...value, url, alt: value.alt || credit.alt, query: q, credit: { photographer: credit.photographer, page: credit.page } })} />
      {optional && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => onChange(null)}>Remove picture</button>}
    </div>
  )
}

type Found = { id: number; preview: string; source: string; alt: string; photographer: string; page: string }

/** "Find a photo": free licensed stock photos (Pixabay). Results show Pixabay's preview; the chosen one is copied
 *  into our storage first (their terms), and the slot gets our copy's address. */
function PhotoFinder({ initial, onPick }: { initial: string; onPick: (url: string, p: Found, q: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState(initial)
  const [found, setFound] = useState<Found[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState<number | 'search' | null>(null)
  const [log, setLog] = useState<{ steps: Step[]; startedAt: number; running: boolean } | null>(null)
  const step = (st: Step) => setLog(l => (l ? { ...l, steps: applyStep(l.steps, st) } : l))
  async function search() {
    setBusy('search'); setMsg(null)
    const label = `Searching photos: ${q.trim()}`
    setLog({ steps: [{ id: 's', label, state: 'running' }], startedAt: Date.now(), running: true })
    try {
      const res = await fetch(`/api/client-email/photos?q=${encodeURIComponent(q)}`)
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setFound(null); setMsg(j.error ?? 'Photo search failed'); step({ id: 's', label, state: 'failed', detail: j.error ?? 'photo search failed' }); return }
      setFound(j.photos)
      step({ id: 's', label, state: j.photos.length ? 'done' : 'failed', detail: j.photos.length ? `${j.photos.length} photos` : 'nothing found — try other words' })
    } catch { step({ id: 's', label, state: 'failed', detail: 'no answer — check the connection' }) }
    finally { setBusy(null); setLog(l => (l ? { ...l, running: false } : l)) }
  }
  async function pick(p: Found) {
    setBusy(p.id)
    setLog(l => ({ steps: [...(l?.steps ?? []), { id: 'keep', label: 'Saving the photo to our storage', state: 'running' }], startedAt: Date.now(), running: true }))
    try {
      const res = await fetch('/api/client-email/photos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: p.source }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error ?? 'The photo could not be kept')
      step({ id: 'keep', label: 'Saving the photo to our storage', state: 'done' })
      onPick(j.url, p, q); setOpen(false)
    } catch (e) {
      const m = e instanceof Error ? e.message : 'The photo could not be kept'
      step({ id: 'keep', label: 'Saving the photo to our storage', state: 'failed', detail: m })
      toast.error(m)
    } finally { setBusy(null); setLog(l => (l ? { ...l, running: false } : l)) }
  }
  if (!open) return <Button variant="outline" size="sm" onClick={() => { setOpen(true); if (q.trim()) void search() }}><Search className="mr-1 h-4 w-4" />Find a photo</Button>
  return (
    <div className="space-y-2 rounded-md border bg-background p-2">
      <div className="flex gap-2">
        <Input value={q} placeholder="e.g. christmas table candles" onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void search() }} />
        <Button size="sm" disabled={!q.trim() || busy !== null} onClick={search}>{busy === 'search' ? 'Searching…' : 'Search'}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
      </div>
      {log && <StepLog title="Find a photo" steps={log.steps} startedAt={log.startedAt} running={log.running} />}
      {msg && <p className="text-xs text-amber-700 dark:text-amber-300">{msg}</p>}
      {found && found.length > 0 && (
        <div className="grid max-h-72 grid-cols-3 gap-1 overflow-y-auto">
          {found.map(p => (
            <button key={p.id} type="button" disabled={busy !== null} onClick={() => pick(p)} className="relative overflow-hidden rounded focus:outline-none focus:ring-2 focus:ring-[#1838E0]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.preview} alt={p.alt} className="aspect-[4/3] w-full object-cover" />
              {busy === p.id && <span className="absolute inset-0 grid place-items-center bg-black/50 text-xs text-white">Adding…</span>}
            </button>
          ))}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">Free stock photos from Pixabay, fine to use in our emails.</p>
    </div>
  )
}
