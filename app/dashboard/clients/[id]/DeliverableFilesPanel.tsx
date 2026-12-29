'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Download, FileText, RefreshCw, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { ClientDeliverableFile } from '@/lib/db-types'
import { ACCEPT, fileProblem, sizeLabel } from '@/app/lib/deliverable-files-core'

/**
 * THE CLIENT'S DELIVERABLE FILES (the owner, 29 Dec 2026: "allow them to add deliverables in clients page as a file").
 * A campaign's Final Deliverables PDF, a scope, a spreadsheet of what went out. Everyone on the team can open them;
 * any super admin or account manager adds and removes (checked on the server).
 *
 * The bytes go straight from the browser to storage, so a large PDF never meets the server's request limit.
 */

type Uploading = { key: string; name: string; pct: number }

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Melbourne' })

export default function DeliverableFilesPanel({ clientId }: { clientId: string }) {
  const API = `/api/website/clients/${clientId}/deliverable-files`
  const [files, setFiles] = useState<ClientDeliverableFile[] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [uploading, setUploading] = useState<Uploading[]>([])
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  // REPLACE: the new file goes up first; the old one is removed only once the new one is saved, so a failed upload
  // never leaves the client with neither
  const replacer = useRef<HTMLInputElement>(null)
  const replacing = useRef<ClientDeliverableFile | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'The files did not load')
      setFiles(json.files ?? [])
      setCanEdit(Boolean(json.can_edit))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The files did not load')
      setFiles([])
    }
  }, [API])
  useEffect(() => { load() }, [load])

  const send = useCallback(async (file: File, old?: ClientDeliverableFile) => {
    const key = `${Date.now()}-${Math.random()}`
    const why = fileProblem(file.name, file.size)
    if (why) { toast.error(`${file.name}: ${why}`); return }
    setUploading(u => [...u, { key, name: file.name, pct: 0 }])
    const set = (pct: number) => setUploading(u => u.map(x => (x.key === key ? { ...x, pct } : x)))
    try {
      const meta = { name: file.name, size: file.size, type: file.type || 'application/octet-stream' }
      const sign = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: 'sign', ...meta }) })
      const signed = await sign.json().catch(() => ({}))
      if (!sign.ok) throw new Error(signed.error ?? 'The upload could not start')
      // XHR, not fetch, for the progress bar
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', signed.signedUrl)
        xhr.setRequestHeader('Content-Type', signed.contentType)
        xhr.upload.onprogress = e => { if (e.lengthComputable) set(Math.round((e.loaded / e.total) * 100)) }
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('The upload failed')))
        xhr.onerror = () => reject(new Error('The upload failed. Check the connection'))
        xhr.send(file)
      })
      const save = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: 'save', ...meta, url: signed.publicUrl }) })
      const saved = await save.json().catch(() => ({}))
      if (!save.ok) throw new Error(saved.error ?? 'The file did not save')
      setFiles(f => [saved.file, ...(f ?? []).filter(x => x.id !== old?.id)])
      if (old) {
        const gone = await fetch(`${API}?file=${encodeURIComponent(old.id)}`, { method: 'DELETE' })
        if (!gone.ok) { setFiles(f => [...(f ?? []), old]); toast.error(`${file.name} added, but ${old.name} could not be removed`); return }
      }
      toast.success(old ? `${old.name} replaced with ${file.name}` : `${file.name} added`)
    } catch (e) {
      toast.error(`${file.name}: ${e instanceof Error ? e.message : 'did not upload'}`)
    } finally {
      setUploading(u => u.filter(x => x.key !== key))
    }
  }, [API])

  const add = (list: FileList | null) => { for (const f of Array.from(list ?? [])) send(f) }

  const remove = async (f: ClientDeliverableFile) => {
    if (!window.confirm(`Remove ${f.name}? It is deleted for everyone.`)) return
    const before = files
    setFiles(fs => (fs ?? []).filter(x => x.id !== f.id))
    const res = await fetch(`${API}?file=${encodeURIComponent(f.id)}`, { method: 'DELETE' })
    if (!res.ok) {
      setFiles(before)
      toast.error((await res.json().catch(() => ({}))).error ?? 'That did not remove')
    }
  }

  if (files === null) {
    return <Card><CardContent className="flex flex-col gap-3 p-6">{[0, 1, 2].map(i => <Skeleton key={i} className="h-12 w-full" />)}</CardContent></Card>
  }

  return (
    <div className="flex flex-col gap-4" data-deliverable-files>
      {canEdit && (
        <div
          onDragOver={e => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
          className={`flex flex-col items-center gap-2 rounded-card border-2 border-dashed px-6 py-8 text-center transition-colors ${over ? 'border-accent-blue bg-tint-blue' : 'border-border'}`}>
          <Upload className="h-5 w-5 text-muted-foreground" aria-hidden />
          <p className="text-[14px]">Drop deliverable files here</p>
          <p className="text-secondary-13 text-muted-foreground">PDFs, documents, spreadsheets, slides, pictures, videos or zips. Up to 200 MB each.</p>
          <Button size="sm" variant="outline" onClick={() => picker.current?.click()}>Choose files</Button>
          <input ref={picker} type="file" multiple accept={ACCEPT} className="hidden" aria-label="Choose deliverable files"
            onChange={e => { add(e.target.files); e.target.value = '' }} />
          <input ref={replacer} type="file" accept={ACCEPT} className="hidden" aria-label="Choose the replacement file"
            onChange={e => { const f = e.target.files?.[0]; const old = replacing.current; e.target.value = ''; replacing.current = null; if (f && old) send(f, old) }} />
        </div>
      )}

      {uploading.map(u => (
        <div key={u.key} className="flex items-center gap-3 rounded-md border border-border px-4 py-3 text-[13px]">
          <span className="min-w-0 flex-1 truncate">{u.name}</span>
          <div className="h-1.5 w-32 overflow-hidden rounded-full bg-muted"><div className="h-full bg-accent-blue transition-all" style={{ width: `${u.pct}%` }} /></div>
          <span className="w-10 text-right tabular-nums text-muted-foreground">{u.pct}%</span>
        </div>
      ))}

      {files.length === 0 && uploading.length === 0 ? (
        <Card className="border-dashed shadow-none">
          <CardContent className="py-10 text-center text-body-15 text-muted-foreground">
            {canEdit ? 'No deliverable files yet.' : 'No deliverable files yet. A super admin or an account manager adds them.'}
          </CardContent>
        </Card>
      ) : files.length > 0 && (
        <Card className="py-0">
          <ul className="divide-y divide-border">
            {files.map(f => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <a href={f.url} target="_blank" rel="noreferrer" className="block truncate text-[14px] font-medium hover:underline">{f.name}</a>
                  <p className="text-[12px] text-muted-foreground">
                    {[sizeLabel(f.size), when(f.uploaded_at), f.uploaded_by_name].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <Button size="icon" variant="ghost" asChild aria-label={`Download ${f.name}`}>
                  <a href={f.url} download={f.name} target="_blank" rel="noreferrer"><Download className="h-4 w-4" /></a>
                </Button>
                {canEdit && (
                  <Button size="icon" variant="ghost" aria-label={`Replace ${f.name}`} title="Replace"
                    onClick={() => { replacing.current = f; replacer.current?.click() }}>
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                )}
                {canEdit && (
                  <Button size="icon" variant="ghost" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => remove(f)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
