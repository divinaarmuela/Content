'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Loader2 } from 'lucide-react'
import Chip from '../../ui/Chip'
import { EXPORT_DAYS, exportQuery, filterForExport, type ClientCommentRow, type ExportChoice } from '../../../lib/client-comments-core'

const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const STAGE_WORD: Record<string, string> = { draft: 'Draft', quality_check: 'Quality check', with_client: 'With client', ready: 'Ready to post', booked: 'Booked in', posted: 'Posted', cancelled: 'Cancelled' }

/**
 * THE COMMENTS VIEW (12 Nov 2026, the owner): what clients have said on their posts lately, newest first — one
 * place for an account manager, a quality checker or a super admin to read it, each row opening its post.
 */
export default function ClientComments({ clientId }: { clientId: string }) {
  const [rows, setRows] = useState<ClientCommentRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/social/client-comments', { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Could not load the comments')
      setRows(json.rows); setError(null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the comments') }
  }, [])
  useEffect(() => { void load(); const t = setInterval(load, 120_000); return () => clearInterval(t) }, [load])

  const shown = (rows ?? []).filter(r => !clientId || r.client_id === clientId)
  // the export panel: it opens on the client the page is on, and counts with the same rule the file is made with
  const [exporting, setExporting] = useState(false)
  const [pick, setPick] = useState<ExportChoice>({ clientId: clientId || null, which: 'all', days: null })
  useEffect(() => { setPick(p => ({ ...p, clientId: clientId || null })) }, [clientId])
  const clientsWithComments = useMemo(() => {
    const m = new Map<string, string>(); for (const r of rows ?? []) m.set(r.client_id, r.client)
    return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [rows])
  const picked = useMemo(() => filterForExport(rows ?? [], pick, Date.now()), [rows, pick])
  const pill = 'inline-flex min-h-11 items-center rounded-full border px-3 text-[13px] font-semibold'
  // IT SAYS IT IS WORKING (the owner, 3 Dec 2026: "the export as PDF doesn't show loading status"). A plain link gave
  // no sign for the seconds the file takes to make (each post's picture is fetched). The file is fetched here, the
  // button says "Making your PDF…" until it lands, and then the browser saves it under the name the server gave it.
  const [making, setMaking] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const download = async () => {
    setMaking(true); setExportError(null)
    try {
      const res = await fetch(`/api/social/client-comments/pdf${exportQuery(pick)}`, { cache: 'no-store' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error ?? 'The PDF could not be made')
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'client-comments.pdf'
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url; a.download = name
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
      setExporting(false)
    } catch (e) { setExportError(e instanceof Error ? e.message : 'The PDF could not be made') } finally { setMaking(false) }
  }
  if (error) return <p role="alert" className="rounded-inner border border-border px-4 py-3 text-[13px] font-medium">{error}</p>
  if (rows === null) return <p className="text-[13px] text-muted-foreground" role="status">Loading the clients&rsquo; comments…</p>
  if (shown.length === 0) return <p className="rounded-inner border border-dashed border-border px-4 py-10 text-center text-[13px] text-muted-foreground">No client comments yet. When a client comments on a post in their portal, it shows here.</p>
  return (
    <div className="flex flex-col gap-3">
      {/* EXPORT AS A PDF (the owner, 3 Dec 2026): exactly the comments listed here — one client's when a client is
          picked above, everyone's otherwise. A plain link, so the browser downloads it. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">{shown.length === 1 ? '1 comment' : `${shown.length} comments`}, newest first</p>
        <button type="button" onClick={() => setExporting(v => !v)} aria-expanded={exporting} data-export-comments
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:border-foreground/40">
          <FileDown className="h-4 w-4" aria-hidden /> Export as PDF
        </button>
      </div>
      {/* THREE CHOICES, THEN ONE BUTTON (the owner, 3 Dec 2026: "make the UI simple so they only export what they want
          for that client"): whose, which, how far back. The button says how many comments will be in the file. */}
      {exporting && (
        <div className="flex flex-col gap-3 rounded-inner border border-accent-blue/50 bg-tint-blue/40 p-3" data-export-panel>
          <label className="flex flex-col gap-1 text-[12px] font-semibold">
            Client
            <select value={pick.clientId ?? ''} onChange={e => setPick(p => ({ ...p, clientId: e.target.value || null }))}
              className="min-h-11 rounded-full border border-border bg-surface px-3 text-[13px] font-normal">
              <option value="">Every client</option>
              {clientsWithComments.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div className="flex flex-col gap-1 text-[12px] font-semibold" role="group" aria-label="Which comments">
            Which comments
            <div className="flex flex-wrap gap-1.5">
              {([['all', 'All comments'], ['not_approved', 'Only “Not approved”']] as const).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={pick.which === v} onClick={() => setPick(p => ({ ...p, which: v }))}
                  className={`${pill} ${pick.which === v ? 'border-foreground bg-foreground text-background' : 'border-border bg-surface text-foreground'}`}>{label}</button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1 text-[12px] font-semibold" role="group" aria-label="How far back">
            From
            <div className="flex flex-wrap gap-1.5">
              {([[null, 'All time'], ...EXPORT_DAYS.map(d => [d, `Last ${d} days`] as const)] as const).map(([v, label]) => (
                <button key={String(v)} type="button" aria-pressed={pick.days === v} onClick={() => setPick(p => ({ ...p, days: v }))}
                  className={`${pill} ${pick.days === v ? 'border-foreground bg-foreground text-background' : 'border-border bg-surface text-foreground'}`}>{label}</button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {picked.length > 0 ? (
              <button type="button" onClick={() => void download()} disabled={making} aria-busy={making} data-export-download
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 text-[13px] font-semibold text-background disabled:opacity-70">
                {making
                  ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Making your PDF…</>
                  : <><FileDown className="h-4 w-4" aria-hidden /> Download {picked.length === 1 ? '1 comment' : `${picked.length} comments`}</>}
              </button>
            ) : <span className="text-[13px] font-medium text-muted-foreground">No comments match those choices.</span>}
            <button type="button" onClick={() => setExporting(false)} disabled={making} className="min-h-11 rounded-full px-3 text-[13px] font-semibold text-muted-foreground">Never mind</button>
            {exportError && <span role="alert" className="text-[13px] font-semibold text-accent-red-deep">{exportError}. Try again.</span>}
          </div>
        </div>
      )}
    <ul className="flex flex-col gap-2.5" data-client-comments>
      {shown.map(r => (
        <li key={r.id}>
          <a href={`/dashboard/scheduler?post=${encodeURIComponent(r.post_id)}`}
            className="flex flex-col gap-1.5 rounded-inner border border-border bg-surface p-3 hover:border-foreground/30">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold text-foreground">{r.client}</span>
              <span className="min-w-0 truncate text-[13px] text-muted-foreground">{r.title}</span>
              {r.answer === 'not_approved' && <Chip tone="red">Not approved</Chip>}
              {r.answer === 'approved' && <Chip tone="green">Approved, with a comment</Chip>}
              {r.stage && <Chip tone="muted">{STAGE_WORD[r.stage] ?? r.stage}</Chip>}
              {r.earlier_version && <Chip tone="muted">On an earlier version</Chip>}
            </span>
            <span className="whitespace-pre-wrap break-words text-[14px] text-foreground">&ldquo;{r.body}&rdquo;</span>
            <span className="text-[12px] text-muted-foreground">
              {r.author} · {when(r.at)}{r.scheduled_for ? ` · post ${r.stage === 'booked' ? 'goes out' : 'was due'} ${when(r.scheduled_for)}` : ''}
            </span>
          </a>
        </li>
      ))}
    </ul>
    </div>
  )
}
