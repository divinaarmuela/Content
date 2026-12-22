'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDownRight, ArrowUpRight, Check, CircleHelp, ExternalLink, Eye, FileDown, Loader2, Pencil, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import PageTitle from '../ui/PageTitle'
import TintCard from '../ui/TintCard'
import PostBreakdowns from './PostBreakdowns'
import PostsInReport from './PostsInReport'
import type { ReportEditorHandle } from './ReportEditor'
import { PRINT_CSS, PrintReport, ReportSheet } from './ReportPdf'
import { reportBodyHtml } from '../../lib/report-doc'
import { DRAFT_AFTER_MS, draftDiffers, draftWords, readDraft, type ReportDraft } from '../../lib/report-draft-core'
import { ReportV2Body } from './v2/ReportV2'
import { parseView, viewQuery } from '../../lib/report-v2/filters'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { readPostsExplained } from '../../lib/post-breakdown-core'
import {
  FRESHNESS, REVIEW_CHECKS, allChecked, change, fmt, melbourneDay, monthLabel, monthRange, monthState, readReportData, recentMonths, reportHtml,
  type Breakdown, type MonthKey, type MonthState, type PlatformFigures, type ReportData, type TopPost, readHistory, type ReportVersion, includedIds, type CandidatePost, includedPlatforms, scopeData, platformLabel, writtenFromOldFigures, availableStats } from '../../lib/client-report-core'

/**
 * REPORTS — THE MONTHLY CLIENT REPORT (the owner, 26 Oct 2026: "we need to build a client reporting page … we should view
 * in ui and click generate report … make it nice ui"; the team's Monthly Client Reports Guide). Pick a client and a
 * month: every figure is read from their own accounts, the AI drafts the analysis, the team edits it and ticks the
 * guide's checks, then downloads the PDF. Super admins and account managers (their own clients) only.
 */

type Saved = {
  id: string; month: MonthKey; data: ReportData | null; body: string | null; objective: string | null; notes: string | null
  /** the report as the editor's document, once it has been edited as one (report-doc.ts) */
  body_doc?: string | null
  checks: Record<string, boolean> | null; generated_at: string | null; updated_at: string
  generated_by?: string | null; updated_by?: string | null; explained_by?: string | null; history?: unknown; saved_pdfs?: unknown
  /** unsaved edits kept while somebody edits (report-draft-core) */
  draft?: unknown
  /** the post breakdowns (PostBreakdowns.tsx), as saved */
  posts_explained?: unknown
  /** the posts the team ticked for this report (PostsInReport.tsx) */
  included_post_ids?: unknown
  /** the accounts ticked for this report (5 Nov 2026) */
  included_platforms?: unknown
  /** on the client's portal since (5 Nov 2026) */
  shared_at?: string | null; shared_by?: string | null
  written_v?: number | null
}
/* the editor is fetched when Edit is pressed, so opening Reports stays as quick as it was */
const ReportEditor = dynamic(() => import('./ReportEditor'), { ssr: false, loading: () => <Skeleton className="h-[480px] rounded-inner" /> })
const OBJECTIVES =['Growth', 'Engagement', 'Leads', 'Positioning']
const PREF_KEY = 'reports:last'

export default function ReportsPage() {
  return <Suspense fallback={null}><ReportsInner /></Suspense>
}

/* THE REBUILT FIGURES ARE THE REPORT NOW (the owner, 5 Nov 2026: "replace the current reports page with the new one").
 * Client and month live in the URL with the figures' own filters; the figures, posts and checks are report v2's,
 * read live and read only; Build report, the text, Explain the posts and Share stay here. */
function ReportsInner() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const view = useMemo(() => parseView(params), [params])
  const [clients, setClients] = useState<{ id: string; name: string }[] | null>(null)
  const [mayDelete, setMayDelete] = useState(false)
  const months = useMemo(() => recentMonths(new Date()), [])
  const clientId = view.client ?? ''
  const month = (view.month ?? months[1] ?? months[0]) as MonthKey
  const go = useCallback((patch: { client?: string | null; month?: string }) => {
    const changed = patch.client !== undefined && patch.client !== view.client
    const q = viewQuery({ ...view, client: view.client, month, ...patch, ...(changed ? { account: 'all', type: 'all' } : {}) })
    router.replace(`${pathname}${q ? `?${q}` : ''}`, { scroll: false })
  }, [view, month, router, pathname])
  const setClientId = (v: string) => go({ client: v || null })
  const setMonth = (v: MonthKey) => go({ month: v })
  /** what the rebuilt checks say stops sharing — shown on Share, and the server refuses the same */
  const [blockers, setBlockers] = useState<string[]>([])
  const [report, setReport] = useState<Saved | null>(null)
  /** id → name, for who wrote, edited and explained */
  const [people, setPeople] = useState<Record<string, string>>({})
  /** where the client reads it: their portal's Reports tab (null: the client is not on the one portal) */
  const [portalLink, setPortalLink] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [makingPdf, setMakingPdf] = useState(false)
  const pdfRunning = useRef(false)

  useEffect(() => {
    void fetch('/api/reports/monthly').then(async r => {
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(j.error ?? 'Reports could not be opened'); setClients([]); return }
      setClients(j.clients ?? []); setMayDelete(!!j.mayDelete)
      try { const last = JSON.parse(localStorage.getItem(PREF_KEY) ?? 'null'); if (!new URLSearchParams(window.location.search).get('client') && last?.clientId && (j.clients ?? []).some((c: { id: string }) => c.id === last.clientId)) setClientId(last.clientId) } catch { /* a remembered pick is a convenience */ }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ONE "Read the figures again": it reads the live figures and the saved ones together (the owner, 4 Dec 2026)
  const [refreshKey, setRefreshKey] = useState(0)
  const [figuresReading, setFiguresReading] = useState(false)
  const load = useCallback(async (refresh = false) => {
    if (!clientId) return
    setLoading(true); setError(null)
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ clientId })) } catch { /* convenience only */ }
    try {
      const r = await fetch(`/api/reports/monthly?client_id=${encodeURIComponent(clientId)}&month=${month}${refresh ? '&refresh=1' : '&keep=1'}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Could not read the figures')
      setReport(j.report ?? null)
      if (j.people) setPeople(j.people)
      setPortalLink(typeof j.portalLink === 'string' ? j.portalLink : null)
      if (refresh) toast.success('Figures read again from the accounts')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read the figures'); setReport(null) } finally { setLoading(false) }
  }, [clientId, month])
  useEffect(() => { setReport(null); void load() }, [load])

  // the saved figures with every list put back (the database keeps no empty list)
  const data = useMemo(() => readReportData(report?.data), [report?.data])
  const clientName = clients?.find(c => c.id === clientId)?.name ?? ''
  // where the month stands: still running (nothing compared), settling (Instagram still sending), or final
  const state = useMemo(() => monthState(month, melbourneDay(new Date()), data?.fetchedAt), [month, data?.fetchedAt])

  // DOWNLOAD PDF IS A FILE, NOT THE PRINT WINDOW (the owner, 20 Nov 2026: "why is download pdf still a print … add a
  // loader to tell the user it's being made"). The page's own print sheet goes to the server, which draws it on A4 and
  // sends the file back; the button and a message say it is being made. Only if that fails is the print window offered.
  // SAVED WHEN IT IS GENERATED (22 Dec 2026, the owner: "the pdf is when we generate it … on reports"): a freshly written
  // report gets its PDF made and kept on the report, quietly — no download, nothing to press
  const lastGen = useRef<string | null>(null)
  useEffect(() => {
    const at = report?.generated_at ?? null
    const key = report ? `${report.id}:${at}` : null
    if (lastGen.current === null) { lastGen.current = key; return }   // the first read is the page opening, not a generate
    if (!at || key === lastGen.current) { lastGen.current = key; return }
    lastGen.current = key
    const t = setTimeout(() => void downloadPdf(true), 2500)          // after the print sheet has drawn the new text
    return () => clearTimeout(t)
  }, [report?.id, report?.generated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { lastGen.current = null }, [clientId, month])

  const downloadPdf = async (saveOnly = false) => {
    if (pdfRunning.current) return
    const sheet = document.querySelector('#report-print')?.innerHTML ?? ''
    if (!sheet) { if (!saveOnly) toast.error('The report is not ready to download yet'); return }
    pdfRunning.current = true; setMakingPdf(true)
    const note = toast.loading(saveOnly ? 'Saving a PDF of the new report…' : 'Making your PDF… this takes about 10 seconds')
    try {
      const r = await fetch('/api/reports/pdf', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId, month, sheet, html_class: document.documentElement.className,
          styles: [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(l => l.href),
        }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'The PDF could not be made')
      if (saveOnly) { toast.success('PDF saved on this report', { id: note }); void load(); return }
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${clientName.replace(/[\/:*?"<>|]+/g, ' ').trim() || 'Client'} - ${monthLabel(month)} report.pdf`
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      toast.success('Your PDF is in your downloads, and saved on this report', { id: note })
      void load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The PDF could not be made', { id: note, action: { label: 'Use the print window', onClick: () => window.print() } })
    } finally {
      pdfRunning.current = false; setMakingPdf(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <style>{PRINT_CSS}</style>
      <PageTitle title="Reports" summary="The monthly client report — every figure read from the client’s own accounts, the analysis drafted for you to check and finish." />

      {/* the pick */}
      <div className="no-print flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface p-4">
        <Select value={clientId} onValueChange={v => setClientId(v)}>
          <SelectTrigger className="h-11 w-[260px] rounded-full"><SelectValue placeholder={clients === null ? 'Loading clients…' : 'Pick a client'} /></SelectTrigger>
          <SelectContent>{(clients ?? []).map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={month} onValueChange={v => setMonth(v as MonthKey)}>
          <SelectTrigger className="h-11 w-[200px] rounded-full"><SelectValue /></SelectTrigger>
          <SelectContent>{months.map(m => <SelectItem key={m} value={m}>{monthLabel(m)}{m === months[0] ? ' (so far)' : ''}</SelectItem>)}</SelectContent>
        </Select>
        <HowItWorks />
        {data && (
          <>
            <Button variant="outline" onClick={() => { setRefreshKey(k => k + 1); void load(true) }} disabled={loading || figuresReading} className="h-10 gap-2 rounded-full">
              <RefreshCw className={`h-4 w-4 ${loading || figuresReading ? 'animate-spin' : ''}`} aria-hidden /> Read the figures again
            </Button>
          </>
        )}
      </div>

      {error && <TintCard tone="amber" title="Something stopped the report"><p className="text-[14px]">{error}</p></TintCard>}
      {!clientId && !error && (
        <div className="no-print rounded-card border border-dashed border-border p-10 text-center">
          <p className="text-[17px] font-semibold">Pick a client and a month</p>
          <ol className="mx-auto mt-3 flex max-w-[640px] flex-wrap justify-center gap-x-5 gap-y-1 text-[14px] text-muted-foreground">
            {['Pick the client and month', 'Check the numbers', 'Generate the report', 'Read it, edit, tick the checks', 'Download the PDF'].map((w, i) => (
              <li key={w}><strong className="text-foreground">{i + 1}</strong> {w}</li>
            ))}
          </ol>
        </div>
      )}
      {/* THE FIGURES, POSTS AND CHECKS: report v2, read live (5 Nov 2026) */}
      {clientId && <ReportV2Body clientId={clientId} month={month} onChecks={setBlockers} refreshKey={refreshKey} onReading={setFiguresReading} />}

      {clientId && loading && !report && <LoadingFigures />}
      {clientId && !loading && (
        <>
          {data && !figuresReading && <FreshnessCard state={state} month={data.month} fetchedAt={data.fetchedAt} />}
          {/* WHY THE POSTS WORKED, RIGHT ABOVE THE REPORT — filled by Build report, no button of its own */}
          {data?.platforms.some(p => p.platform === 'instagram') && (
            <PostBreakdowns raw={report?.posts_explained} clientId={clientId} month={month} onChange={r => setReport(r as Saved)} noButton
              explainedBy={report?.explained_by ? people[String(report.explained_by)] ?? null : null} />
          )}
          <Writer report={report ?? ({ id: `${clientId}_${month}`, month, data: null, body: null, objective: null, notes: null, checks: null, generated_at: null, updated_at: '' } as Saved)}
            clientId={clientId} month={month} mayDelete={mayDelete} onChange={setReport} onDeleted={() => void load()}
            settled={state.kind === 'final'} settlesOn={state.settlesOn} people={people} candidates={data?.candidates ?? []} portalLink={portalLink}
            connected={data?.platforms.map(p => p.platform) ?? []} blockers={blockers} figuresRead={!!data} onPreview={() => setPreviewing(true)} onDownload={() => void downloadPdf()} makingPdf={makingPdf}
            sheetData={data ? scopeData(data, includedPlatforms(report?.included_platforms, data.platforms.map(p => p.platform))) : null} />
          {data && <PrintReport data={scopeData(data, includedPlatforms(report?.included_platforms, data.platforms.map(p => p.platform)))} report={report} clientName={clientName} />}
          {/* THE PREVIEW: the same sheet the PDF prints, on the screen, before anything is downloaded (19 Nov 2026) */}
          {data && (
            <Dialog open={previewing} onOpenChange={setPreviewing}>
              <DialogContent className="max-h-[94vh] overflow-y-auto bg-muted p-0 sm:max-w-[920px]">
                <DialogHeader className="sticky top-0 z-10 flex-row flex-wrap items-center gap-3 border-b border-border bg-popover px-5 py-3 text-left">
                  <div className="min-w-0 flex-1">
                    <DialogTitle>How the PDF will look</DialogTitle>
                    <DialogDescription>This is the saved report. To change it, close this and press Edit. Where each page ends depends on the paper.</DialogDescription>
                  </div>
                  <Button onClick={() => void downloadPdf()} disabled={makingPdf} aria-busy={makingPdf} className="mr-8 h-10 gap-2 rounded-full px-4">
                    {makingPdf ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Making your PDF…</> : <><FileDown className="h-4 w-4" aria-hidden /> Download PDF</>}
                  </Button>
                </DialogHeader>
                <div className="p-3 sm:p-6">
                  <ReportSheet className="report-sheet-screen" data={scopeData(data, includedPlatforms(report?.included_platforms, data.platforms.map(p => p.platform)))} report={report} clientName={clientName} />
                </div>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  )
}

/* ── the figures ─────────────────────────────────────────────────────────── */

function LoadingFigures() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[14px] text-muted-foreground">Reading the month from their accounts…</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-card" />)}</div>
      <Skeleton className="h-56 rounded-card" />
    </div>
  )
}

/** HOW UP TO DATE THIS IS: said on the page, not left to be guessed (the owner, 2 Nov 2026) */
function FreshnessCard({ state, month, fetchedAt }: { state: MonthState; month: MonthKey; fetchedAt: string }) {
  const name = monthLabel(month).split(' ')[0]
  const on = new Date(`${state.settlesOn}T00:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })
  const read = new Date(fetchedAt).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const [tone, title, words] =
    state.kind === 'running' ? ['blue', `${name} is still running`, `These are the numbers so far, so nothing is compared with last month yet. The month’s final numbers are in from ${on}.`] as const
    : state.kind === 'settling' ? ['amber', `${name} has just ended. Its numbers are still coming in`, `Instagram sends the last days of a month late. Press “Read the figures again” on or after ${on} for the final numbers.`] as const
    : state.readEarly ? ['amber', 'Read before the month’s numbers were complete', `These figures were read ${read}, before ${on}. Press “Read the figures again” for the final numbers.`] as const
    : ['green', `${name}’s numbers are final`, `Read ${read}, after the month’s numbers were complete.`] as const
  return (
    <TintCard tone={tone} title={title}>
      <p className="text-[14px]">{words}</p>
      <details className="mt-2 text-[13px]">
        <summary className="cursor-pointer font-semibold">How up to date each number is</summary>
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {FRESHNESS.map(f => <li key={f.what}><strong>{f.what}</strong>: {f.how}</li>)}
          <li>All of it is read straight from Instagram and Facebook.</li>
        </ul>
      </details>
    </TintCard>
  )
}

/* ── the written report ──────────────────────────────────────────────────── */

function Writer({ report, clientId, month, mayDelete, onChange, onDeleted, settled, settlesOn, people, candidates: allCandidates, portalLink, connected, blockers = [], figuresRead, onPreview, onDownload, makingPdf, sheetData }: {
  /** the figures the report shows (the accounts ticked into it): what the editor's figure blocks draw from */
  sheetData: ReportData | null
  /** makes the PDF file and downloads it */
  onDownload: () => void
  /** true while the PDF is being made */
  makingPdf: boolean
  /** opens the PDF's own sheet on the screen */
  onPreview: () => void
  /** the month's figures are saved, so its posts are known (none saved: Build report reads them first) */
  figuresRead: boolean
  report: Saved; clientId: string; month: MonthKey; mayDelete: boolean; onChange: (r: Saved) => void; onDeleted: () => void
  /** the month's numbers are complete (2 days after it ends) — building before that is allowed, but said */
  settled: boolean; settlesOn: string
  people: Record<string, string>
  /** the month's posts, for the Build report popup's "these posts are included" */
  candidates: CandidatePost[]
  portalLink: string | null
  /** the accounts connected — the ones that can be ticked */
  connected: string[]
  /** what the rebuilt checks say stops sharing (5 Nov 2026) */
  blockers?: string[]
}) {
  const platformsOn = includedPlatforms(report.included_platforms, connected)
  const candidates = allCandidates.filter(c => platformsOn.has(c.platform))
  const togglePlatform = (pl: string) => {
    const next = new Set(platformsOn)
    if (next.has(pl)) next.delete(pl); else next.add(pl)
    if (next.size === 0) { toast.error('Keep at least one account in the report'); return }
    void patch({ included_platforms: [...next] }).catch(e => toast.error(e instanceof Error ? e.message : 'Could not save'))
  }
  // ONE THING (the owner, 5 Nov 2026: "why are there two things"): Build report opens a popup with the posts that are
  // included, more can be ticked in there, and its button builds the report
  const [picking, setPicking] = useState(false)
  const [savingPicks, setSavingPicks] = useState(false)
  const pickedCount = includedIds(report.included_post_ids, candidates).size
  const [objective, setObjective] = useState(report.objective || 'Growth')
  const [notes, setNotes] = useState(report.notes ?? '')
  // THE REPORT IS EDITED AS A PAGE (19 Nov 2026, ReportEditor.tsx): the editor keeps its own words while typing —
  // nothing here changes on a keystroke — and hands the text over once, on Save
  const editorHandle = useRef<ReportEditorHandle | null>(null)
  // A BUILT REPORT OPENS READY TO EDIT (the owner, 19 Nov 2026: "once report is built, immediately should be directed
  // to the docs section ready to be edited"): the editor opens and the page moves down to it — no hunting for Edit
  const reportTop = useRef<HTMLDivElement | null>(null)
  const openForEditing = () => {
    stopDrafts(); setFromDraft(null); setDraftKept(null)
    setDirty(false); setEditing(true); setEditSession(n => n + 1)
    // after the page has drawn the new report (two frames: the report lands, then the editor's place)
    requestAnimationFrame(() => requestAnimationFrame(() => reportTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })))
  }
  const [dirty, setDirty] = useState(false)
  const [editing, setEditing] = useState(false)
  /**
   * ONE EDITOR PER EDITING SESSION (Renee, 3 Dec 2026). The editor was keyed on the report's `updated_at`, and ticking
   * a check under the report saves the ticks, which moves `updated_at` — so ticking a box WHILE EDITING threw the
   * editor away and opened a new one on the last saved text: everything typed since was gone, silently. The key is
   * now the session: it changes when Edit is pressed or a report is built, and never because something else saved.
   */
  const [editSession, setEditSession] = useState(0)
  /**
   * UNSAVED EDITS ARE KEPT (the owner, 3 Dec 2026: "can you make it autosave"; report-draft-core). A few seconds
   * after each change, what is on the screen goes to the server as the report's DRAFT. It is not the saved report —
   * the client, the PDF and Share still read the saved text — but it is no longer only in this tab: a refresh, a
   * crash or a closed laptop brings it back, and so can somebody else opening the report.
   */
  const waiting = readDraft(report)
  const [fromDraft, setFromDraft] = useState<ReportDraft | null>(null)
  const [draftKept, setDraftKept] = useState<string | null>(null)
  const [draftFailed, setDraftFailed] = useState(false)
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sendDraft = async (draft: { body: string; body_doc: string | null } | null) => {
    const r = await fetch('/api/reports/monthly', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, month, draft }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error ?? 'Could not keep the draft')
    return j.report as Saved
  }
  const keepDraft = async () => {
    const body = editorHandle.current?.markdown(); const body_doc = editorHandle.current?.doc() ?? null
    if (body == null) return
    try { await sendDraft({ body, body_doc }); setDraftKept(new Date().toISOString()); setDraftFailed(false) }
    catch { setDraftFailed(true) }
  }
  const onEdit = () => {
    if (draftTimer.current) clearTimeout(draftTimer.current)
    draftTimer.current = setTimeout(() => { void keepDraft() }, DRAFT_AFTER_MS)
  }
  const stopDrafts = () => { if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null } }
  useEffect(() => stopDrafts, [])
  /** Edit: with a draft waiting, the editor opens ON the draft, already counted as changed so Save is there */
  const startEditing = () => {
    const d = draftDiffers(waiting, report) ? waiting : null
    setFromDraft(d); setDraftKept(d?.at ?? null); setDraftFailed(false)
    setDirty(!!d); setEditing(true); setEditSession(n => n + 1)
  }
  /** Cancel, or "Discard them": the unsaved edits go, here and on the server */
  const discardDraft = async () => {
    stopDrafts(); setFromDraft(null); setDraftKept(null); setEditing(false); setDirty(false)
    try { onChange(await sendDraft(null)) } catch { /* the saved report is untouched either way */ }
  }
  const [writing, setWriting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState<'regen' | 'delete' | null>(null)
  useEffect(() => { setNotes(report.notes ?? ''); setObjective(report.objective || 'Growth') }, [report.id, report.generated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  // A TICK ANSWERS AT ONCE (the owner, 19 Nov 2026: "checkboxes are laggy and slow to get it ticked"). The box used to
  // wait for the server before it showed its tick, a second or so each. It is ticked on the press and saved behind;
  // if the save fails the box goes back and says so. While a save is out, an older answer never un-ticks a newer press.
  const [checks, setChecks] = useState<Record<string, boolean>>(report.checks ?? {})
  const checksNow = useRef(checks)
  const tickSaves = useRef(0)
  useEffect(() => { if (tickSaves.current === 0) { checksNow.current = report.checks ?? {}; setChecks(report.checks ?? {}) } }, [report.checks, report.id])
  // unsaved words are not lost to a closed tab without a warning
  useEffect(() => {
    if (!editing || !dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editing, dirty])

  const patch = async (fields: Record<string, unknown>) => {
    const r = await fetch('/api/reports/monthly', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, month, ...fields }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error([j.error ?? 'Could not save', ...(Array.isArray(j.blockers) ? j.blockers : [])].join(' — '))
    onChange(j.report)
  }
  const [sharing, setSharing] = useState(false)
  const share = async (on: boolean) => {
    setSharing(true)
    try { await patch({ share: on }); toast.success(on ? 'On the client’s portal now' : 'Taken off their portal') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save') }
    finally { setSharing(false) }
  }
  /**
   * WRITING SURVIVES A DROPPED CONNECTION (11 Nov 2026: Karly saw "Failed to fetch" on MGMT's October report while the
   * server finished and saved it at 17:34 — version 11). Writing holds one request open for a minute or more; a laptop
   * sleeping or Wi-Fi blinking cuts it, but the server keeps going. So on a network error (not an answer from the
   * server) the page keeps checking the saved report for up to 6 minutes and shows it the moment it lands.
   */
  const writeReport = async (body: Record<string, unknown>): Promise<{ ok: boolean; j: Record<string, any> }> => {
    const started = Date.now()
    try {
      const r = await fetch('/api/reports/monthly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, month, ...body }) })
      const j = await r.json().catch(() => ({}))
      return { ok: r.ok, j }
    } catch {
      setBuilding('Connection dropped — the report is still being written, checking for it…')
      for (let i = 0; i < 45; i++) {
        await new Promise(res => setTimeout(res, 8000))
        try {
          const r = await fetch(`/api/reports/monthly?client_id=${encodeURIComponent(clientId)}&month=${month}&keep=1`)
          const j = await r.json().catch(() => ({}))
          const at = Date.parse(String(j.report?.generated_at ?? ''))
          if (r.ok && Number.isFinite(at) && at >= started - 5000) return { ok: true, j }
        } catch { /* still offline: keep checking */ }
      }
      return { ok: false, j: { error: 'The connection dropped while writing. The report may still have saved: refresh the page in a minute before pressing Generate again.' } }
    }
  }
  const generate = async () => {
    setAsking(null); setWriting(true)
    try {
      const { ok, j } = await writeReport({ action: 'generate', objective, notes })
      if (!ok) throw new Error(j.error ?? 'Could not write the report')
      onChange(j.report); openForEditing()
      toast.success('Report written — it is open below, ready to edit. Then tick the checks.')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not write the report') } finally { setWriting(false) }
  }
  /**
   * BUILD REPORT, ONE PRESS (the owner, 4 Nov 2026: "how to build a better system" — option 1). The three steps that
   * had to be pressed in the right order, by hand: read the figures fresh, explain the posts, write the report. Each
   * step's answer is kept as it lands; a step that fails is said and the rest still run where they can — the posts
   * not explained (no Instagram, too few posts) still leaves a report written from the figures.
   */
  const [building, setBuilding] = useState<string | null>(null)
  /** THE BUILD, STEP BY STEP (the owner, 5 Nov 2026: "make sure the loading shows nicely the status when generating") */
  const [steps, setSteps] = useState<BuildStep[] | null>(null)
  const mark = (i: number, state: BuildStep['state'], note?: string) =>
    setSteps(cur => cur && cur.map((s, k) => (k === i ? { ...s, state, note: note ?? s.note, ...(state === 'run' ? { from: Date.now() } : { to: Date.now() }) } : s)))
  const build = async () => {
    setSteps(BUILD_STEPS.map(s => ({ ...s, state: 'wait' as const })))
    setAsking(null)
    const call = async (url: string, init?: RequestInit) => {
      const r = await fetch(url, init)
      const j = await r.json().catch(() => ({}))
      return { ok: r.ok, j }
    }
    const notesText = notes
    const problems: string[] = []
    try {
      setBuilding('Reading the figures fresh…'); mark(0, 'run')
      // read a moment ago to show the posts (startBuild): not read twice
      if (Date.now() - readForPicking.current.at < 10 * 60_000 && readForPicking.current.key === `${clientId}_${month}`) {
        mark(0, 'done', 'Read a moment ago, to show you the posts')
      } else {
        const fresh = await call(`/api/reports/monthly?client_id=${encodeURIComponent(clientId)}&month=${month}&refresh=1`)
        if (!fresh.ok) throw new Error(fresh.j.error ?? 'Could not read the figures')
        if (fresh.j.report) onChange(fresh.j.report)
        mark(0, 'done')
      }
      readForPicking.current = { key: '', at: 0 }

      setBuilding('Explaining the posts — reading 90 days of Instagram…'); mark(1, 'run')
      const post = (body: Record<string, unknown>) => call('/api/reports/monthly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: clientId, month, ...body }) })
      const ex = await post({ action: 'explain' })
      if (ex.ok) { if (ex.j.report) onChange(ex.j.report); mark(1, 'done') } else { problems.push(`posts not explained (${ex.j.error ?? 'failed'})`); mark(1, 'skip', ex.j.error ?? 'Could not explain them — the report is still written') }

      setBuilding('Writing the report — a minute or two…'); mark(2, 'run')
      const gen = await writeReport({ action: 'generate', objective, notes: notesText })
      if (!gen.ok) throw new Error(gen.j.error ?? 'Could not write the report')
      mark(2, 'done')
      onChange(gen.j.report); openForEditing()
      setTimeout(() => setSteps(null), 8000)
      toast.success(problems.length ? `Report built — ${problems.join('; ')}. It is open below, ready to edit.` : 'Report built — figures fresh, posts explained, report written. It is open below, ready to edit.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not build the report')
      setSteps(cur => cur && cur.map(s => (s.state === 'run' ? { ...s, state: 'fail' as const, to: Date.now(), note: e instanceof Error ? e.message : 'Failed' } : s)))
    } finally {
      setBuilding(null)
    }
  }
  /**
   * THE POSTS ARE ALWAYS SHOWN FIRST (19 Nov 2026: MGMT's November was built with no chance to pick the posts). A month
   * nobody has built before has no figures saved, so the page had no posts to show and the button built straight away.
   * Now the figures are read first, then the posts are shown. Only a month that truly has no posts builds without them.
   */
  const readForPicking = useRef({ key: '', at: 0 })
  const [opening, setOpening] = useState(false)
  const startBuild = async () => {
    if (candidates.length) { setPicking(true); return }
    if (figuresRead) { if (report.body) setAsking('regen'); else void build(); return }
    setOpening(true)
    try {
      const r = await fetch(`/api/reports/monthly?client_id=${encodeURIComponent(clientId)}&month=${month}&refresh=1`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Could not read the figures')
      if (j.report) onChange(j.report)
      readForPicking.current = { key: `${clientId}_${month}`, at: Date.now() }
      const d = readReportData(j.report?.data)
      const on = includedPlatforms(j.report?.included_platforms, d?.platforms.map(p => p.platform) ?? [])
      if ((d?.candidates ?? []).some(c => on.has(c.platform))) setPicking(true)
      else void build()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not read the figures') } finally { setOpening(false) }
  }
  /** a picture for the report: kept in our storage, its address handed to the editor */
  const uploadImage = async (file: File): Promise<string> => {
    const form = new FormData()
    form.set('client_id', clientId); form.set('file', file)
    const r = await fetch('/api/reports/image', { method: 'POST', body: form })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || typeof j.url !== 'string') throw new Error(j.error ?? 'Could not add the picture')
    return j.url
  }
  const saveBody = async () => {
    const body = editorHandle.current?.markdown()
    const body_doc = editorHandle.current?.doc()
    if (body == null) return
    if (!body.trim() && !/"type":"(image|reportFigure)"/.test(body_doc ?? '')) { toast.error('The report is empty. Press Cancel to keep the saved one.'); return }
    setSaving(true)
    stopDrafts()
    try { await patch({ body, body_doc, notes, objective }); setEditing(false); setDirty(false); setFromDraft(null); setDraftKept(null); toast.success('Saved') } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save') } finally { setSaving(false) }
  }
  const savedChecks = useRef(report.checks ?? {})
  savedChecks.current = report.checks ?? {}
  const tick = (key: string, v: boolean) => {
    const next = { ...checksNow.current, [key]: v }
    checksNow.current = next; setChecks(next)
    tickSaves.current++
    void patch({ checks: next })
      .catch(e => { toast.error(e instanceof Error ? e.message : 'Could not save'); checksNow.current = savedChecks.current; setChecks(savedChecks.current) })
      .finally(() => { tickSaves.current-- })
  }
  const remove = async () => {
    setAsking(null)
    const r = await fetch(`/api/reports/monthly?client_id=${encodeURIComponent(clientId)}&month=${month}`, { method: 'DELETE' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { toast.error(j.error ?? 'Could not delete'); return }
    toast.success('Report deleted'); onDeleted()
  }

  return (
    <section className="no-print flex flex-col gap-4 rounded-card border border-border bg-surface p-5">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-[20px] font-semibold">The report</h2>
        {report.body && <span className="text-[13px] text-muted-foreground">{stampLine(report, people)}</span>}
        {mayDelete && report.body && (
          <Button variant="ghost" onClick={() => setAsking('delete')} className="h-10 gap-1.5 rounded-full text-destructive"><Trash2 className="h-4 w-4" aria-hidden /> Delete</Button>
        )}
      </header>

      <div className="grid gap-3 md:grid-cols-[220px_1fr]">
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">Objective
          <Select value={objective} onValueChange={setObjective}>
            <SelectTrigger className="h-11 rounded-full"><SelectValue /></SelectTrigger>
            <SelectContent>{OBJECTIVES.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
          </Select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold">Your notes for the report (optional)
          <Textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} className="rounded-[18px] font-normal"
            placeholder="What you think worked or didn’t, pillars you want next month, anything about the client the numbers don’t show." />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void startBuild()} disabled={writing || !!building || opening} className="h-11 gap-2 rounded-full px-5">
          <Sparkles className={`h-4 w-4 ${building || opening ? 'animate-pulse' : ''}`} aria-hidden /> {building ? 'Building…' : opening ? 'Reading the month’s posts…' : report.body ? 'Build again' : 'Build report'}
        </Button>
        {!building && !settled && (
          <span className="text-[13px] text-muted-foreground">
            This month’s numbers are not final until {new Date(`${settlesOn}T00:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} — build again then for the final report.
          </span>
        )}
      </div>

      {steps && <BuildProgress steps={steps} />}

      {writtenFromOldFigures(report) && !building && (
        <div className="rounded-inner border border-accent-amber/40 bg-tint-amber p-4" role="alert">
          <p className="text-[15px] font-semibold">Written from figures we have since corrected</p>
          <p className="mt-1 text-[13px]">
            This report was written before the follower counts and the comparisons with last month were fixed (5 Nov 2026), so numbers in the text may be wrong.
            Press <strong>Build again</strong> so the text matches the figures above. Your current text is kept under Earlier versions. It cannot be shared with the client until then.
          </p>
        </div>
      )}

      {report.body ? (
        <>
          <div ref={reportTop} className="flex scroll-mt-24 items-center gap-2">
            {editing ? (
              <>
                {/* NEVER A DEAD END (Renee, 3 Dec 2026: "her save button is greyed"). With nothing changed, Save was
                    grey and so were Preview, Download and Share, because the report was open for editing: nothing on
                    the page could be pressed to get out but Cancel. With nothing to save the button is "Done" and
                    simply closes the editor; with changes it is "Save". */}
                {dirty
                  ? <Button onClick={() => void saveBody()} disabled={saving} className="h-10 rounded-full" data-report-save>{saving ? 'Saving…' : 'Save'}</Button>
                  : <Button onClick={() => { stopDrafts(); setEditing(false); setDirty(false) }} className="h-10 rounded-full" data-report-done>Done</Button>}
                <Button variant="outline" onClick={() => void discardDraft()} className="h-10 rounded-full">{dirty ? 'Cancel and discard my edits' : 'Cancel'}</Button>
                {/* what the autosave is doing, in words */}
                <span className="text-[12px] text-muted-foreground" data-draft-status role="status">
                  {draftFailed ? 'Could not keep your edits just now. Press Save to be safe.'
                    : draftKept ? `Edits kept at ${new Date(draftKept).toLocaleTimeString('en-AU', { timeZone: 'Australia/Melbourne', hour: 'numeric', minute: '2-digit' })}. Press Save to make them the report.`
                    : dirty ? 'Keeping your edits…' : ''}
                </span>
              </>
            ) : (
              <Button variant="outline" onClick={startEditing} className="h-10 gap-1.5 rounded-full"><Pencil className="h-4 w-4" aria-hidden /> Edit</Button>
            )}
          </div>
          {/* A DRAFT IS WAITING: said plainly, with the two things that can be done about it */}
          {!editing && draftDiffers(waiting, report) && waiting && (
            <div className="flex flex-wrap items-center gap-3 rounded-inner border border-accent-amber/40 bg-tint-amber p-3" role="status" data-draft-waiting>
              <p className="min-w-0 flex-1 text-[13px] font-medium">{draftWords(waiting, people, null, Date.now())}. They are not part of the report until they are saved.</p>
              <Button onClick={startEditing} className="h-10 rounded-full">Continue editing</Button>
              <Button variant="outline" onClick={() => void discardDraft()} className="h-10 rounded-full">Discard them</Button>
            </div>
          )}
          {editing && fromDraft && (
            <p className="rounded-inner border border-accent-amber/40 bg-tint-amber px-3 py-2 text-[13px] font-medium" role="status" data-draft-restored>
              {draftWords(fromDraft, people, null, Date.now())}, are back below. Press Save to keep them.
            </p>
          )}
          {editing
            ? <ReportEditor key={`${report.id}:${editSession}`} initial={fromDraft ? fromDraft.body : report.body} initialDoc={fromDraft ? fromDraft.body_doc : report.body_doc ?? null} handle={editorHandle} onDirty={setDirty} onEdit={onEdit} uploadImage={uploadImage} data={sheetData} report={report} />
            : <article className="report-prose rounded-inner border border-border bg-background p-6" dangerouslySetInnerHTML={{ __html: reportBodyHtml(report) }} />}
          <SavedPdfs list={report.saved_pdfs} people={people} />
          <EarlierVersions history={readHistory(report.history)} people={people} />

          <div className="flex flex-col gap-2 rounded-inner bg-muted/40 p-4">
            <p className="text-[14px] font-semibold">Before it goes to the client</p>
            {REVIEW_CHECKS.map(c => (
              <label key={c.key} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px]">
                <input type="checkbox" className="h-4 w-4 accent-foreground" checked={checks[c.key] === true} onChange={e => tick(c.key, e.target.checked)} />
                {c.words}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* SEE IT BEFORE IT IS DOWNLOADED (the owner, 19 Nov 2026: "there is no way to see the actual look of the doc
                before it's downloaded and tweak it"): the very sheet the PDF prints, on the screen */}
            <Button onClick={onPreview} disabled={editing} className="h-11 gap-2 rounded-full px-5"><Eye className="h-4 w-4" aria-hidden /> Preview the PDF</Button>
            <Button variant="outline" onClick={onDownload} disabled={editing || makingPdf} aria-busy={makingPdf} className="h-11 gap-2 rounded-full px-5">
              {makingPdf ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Making your PDF…</> : <><FileDown className="h-4 w-4" aria-hidden /> Download PDF</>}
            </Button>
            {/* WHY THE BUTTONS ARE GREY, ALWAYS SAID (Renee, 3 Dec 2026: every check ticked, Preview, Download and Share
                all grey, and nothing said why — the report was still open for editing and the reason only showed
                while a check was unticked) */}
            {editing
              ? <span className="text-[13px] font-semibold text-accent-red-deep" data-editing-hint>{dirty ? 'You have changes that are not saved. Press Save at the top of the report, then preview, download or share.' : 'The report is open for editing. Press Done at the top of the report, then preview, download or share.'}</span>
              : allChecked(checks)
              ? <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent-green"><Check className="h-4 w-4" aria-hidden /> Every check ticked</span>
              : <span className="text-[13px] text-muted-foreground">{editing ? 'Save or cancel your edits to preview or download.' : 'Tick every check before it goes to the client.'}</span>}
          </div>
          {/* ON THE CLIENT'S PORTAL (Manal, via the owner, 5 Nov 2026): the client reads it, interactive, in their
              portal's Reports tab. Nothing is emailed: the team sends the link themselves. */}
          <div className="flex flex-col gap-2 rounded-inner border border-border p-4">
            <p className="text-[15px] font-semibold">On the client’s portal</p>
            {!portalLink ? (
              <p className="text-[13px] text-muted-foreground">This client is not on the client portal yet, so there is nowhere to share it.</p>
            ) : report.shared_at ? (
              <>
                <p className="text-[13px] text-muted-foreground">
                  Shared{report.shared_by ? ` by ${people[String(report.shared_by)] ?? 'someone'}` : ''} · {new Date(report.shared_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.
                  The client sees it in the Reports tab of their portal. Edits you save show there too.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}${portalLink}`).then(() => toast.success('Link copied — paste it to the client')).catch(() => toast.error('Could not copy')) }} className="h-10 rounded-full">Copy the client’s link</Button>
                  <Button variant="outline" onClick={() => window.open(portalLink, '_blank', 'noopener')} className="h-10 gap-1.5 rounded-full">See what they see <ExternalLink className="h-4 w-4" aria-hidden /></Button>
                  <Button variant="ghost" disabled={sharing} onClick={() => void share(false)} className="h-10 rounded-full text-destructive">Take it off their portal</Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-[13px] text-muted-foreground">When it is ready, share it: it shows in their portal’s Reports tab, with their accounts and posts to click through. Nothing is emailed.</p>
                <div>
                  <Button disabled={sharing || !allChecked(checks) || editing || writtenFromOldFigures(report) || blockers.length > 0} onClick={() => void share(true)} className="h-10 rounded-full">Share with client</Button>
                  {blockers.length > 0 && (
                    <div className="basis-full text-[13px] text-accent-red">
                      Sharing is blocked until the automatic checks pass:
                      <ul className="list-disc pl-5">{blockers.map(b => <li key={b}>{b}</li>)}</ul>
                    </div>
                  )}
                  {writtenFromOldFigures(report)
                    ? <span className="ml-3 text-[13px] text-muted-foreground">Build it again first: it was written from old figures.</span>
                    : !allChecked(checks) && <span className="ml-3 text-[13px] text-muted-foreground">Tick every check first.</span>}
                </div>
              </>
            )}
          </div>
        </>
      ) : !writing && (
        <p className="text-[14px] text-muted-foreground">Press Build report. It shows the posts that are included, you can add more, then it builds the report.</p>
      )}

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent className="max-h-[90vh] overflow-y-auto bg-popover sm:max-w-[960px]">
          <DialogHeader>
            <DialogTitle>{report.body ? 'Build the report again' : 'Build the report'}</DialogTitle>
            <DialogDescription>These posts are included. Click a post to add it or take it out, then press the button at the bottom.</DialogDescription>
          </DialogHeader>
          {/* THE ACCOUNTS (5 Nov 2026): Instagram and Facebook start on; TikTok and LinkedIn when connected and ticked.
              What is on here is what the report, the PDF and the client's portal show. */}
          <div className="flex flex-col gap-2">
            <p className="text-[15px] font-semibold">Accounts in this report</p>
            <div className="flex flex-wrap gap-2">
              {connected.map(pl => {
                const on = platformsOn.has(pl)
                return (
                  <button key={pl} type="button" aria-pressed={on} onClick={() => togglePlatform(pl)}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[14px] font-medium transition ${on ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`}>
                    {on ? <Check className="h-4 w-4" aria-hidden /> : <span className="h-4 w-4 rounded-full border border-current opacity-50" aria-hidden />}
                    {platformLabel(pl)}
                  </button>
                )
              })}
            </div>
            <p className="text-[12px] text-muted-foreground">Only the ticked accounts go in the written report, the PDF and the client’s portal.</p>
          </div>
          <PostsInReport candidates={candidates} saved={report.included_post_ids} clientId={clientId} month={month} onChange={r => onChange(r as Saved)} onSaving={setSavingPicks} />
          <div className="sticky bottom-0 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-popover px-6 py-4">
            {report.body && <span className="mr-auto text-[13px] text-muted-foreground">The current report is kept under Earlier versions.</span>}
            <Button variant="ghost" onClick={() => setPicking(false)} className="h-11 rounded-full">Cancel</Button>
            <Button disabled={pickedCount === 0 || savingPicks} onClick={() => { setPicking(false); void build() }} className="h-11 gap-2 rounded-full px-5">
              <Sparkles className="h-4 w-4" aria-hidden /> Build report with {pickedCount} post{pickedCount === 1 ? '' : 's'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking !== null} onOpenChange={o => { if (!o) setAsking(null) }}>
        <AlertDialogContent className="bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>{asking === 'delete' ? 'Delete this report?' : 'Write the report again?'}</AlertDialogTitle>
            <AlertDialogDescription>{asking === 'delete'
              ? 'The written report and its ticks are removed. The figures can be read again at any time.'
              : 'The current text, with any edits, is replaced by a new draft, and the checks are cleared.'}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void (asking === 'delete' ? remove() : build())}>{asking === 'delete' ? 'Delete' : 'Build again'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}


/** when and who: "Written by Manal · 4 Nov, 6:10 pm · last edited by Karly · 4 Nov, 6:40 pm" */
const when = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
function stampLine(r: Saved, people: Record<string, string>): string {
  const name = (id: unknown) => (id ? people[String(id)] ?? 'someone' : 'someone')
  const written = r.generated_at ? `Written by ${name(r.generated_by)} · ${when(r.generated_at)}` : ''
  const edited = r.updated_at && r.generated_at && r.updated_at > r.generated_at && r.updated_by ? ` · last edited by ${name(r.updated_by)} · ${when(r.updated_at)}` : ''
  return written + edited
}

/** EVERY EARLIER VERSION, kept and readable (the owner, 4 Nov 2026: "please don't overwrite current reports") */
function EarlierVersions({ history, people }: { history: ReportVersion[]; people: Record<string, string> }) {
  if (history.length === 0) return null
  const name = (id: string | null) => (id ? people[id] ?? 'someone' : 'someone')
  return (
    <details className="rounded-inner border border-border bg-surface p-3">
      <summary className="cursor-pointer text-[14px] font-semibold">Earlier versions ({history.length})</summary>
      <ol className="mt-3 flex flex-col gap-2">
        {history.map((v, i) => (
          <li key={`${v.replaced_at}-${i}`}>
            <details className="rounded-inner border border-border p-3">
              <summary className="cursor-pointer text-[13px]">
                Written by {name(v.written_by)} · {when(v.written_at)}
                {v.edited_at && v.edited_by && v.written_at && v.edited_at > v.written_at ? ` · edited by ${name(v.edited_by)} · ${when(v.edited_at)}` : ''}
                <span className="text-muted-foreground"> — replaced by {name(v.replaced_by)} · {when(v.replaced_at)}</span>
              </summary>
              <div className="mt-2 flex justify-end">
                <Button variant="outline" size="sm" className="h-8 rounded-full text-[12px]"
                  onClick={() => { void navigator.clipboard.writeText(v.body).then(() => toast.success('Copied')).catch(() => toast.error('Could not copy')) }}>
                  Copy this version
                </Button>
              </div>
              <article className="report-prose mt-2 max-h-[480px] overflow-y-auto rounded-inner border border-border bg-background p-4" dangerouslySetInnerHTML={{ __html: reportBodyHtml(v) }} />
            </details>
          </li>
        ))}
      </ol>
    </details>
  )
}

/**
 * HOW THIS REPORT WORKS (the owner, 5 Nov 2026: "add an explainer how this is gathering info so the team know how this
 * report works"). Plain words, closed until opened, never printed.
 */
function HowItWorks() {
  const [open, setOpen] = useState(false)
  // brought up to date with the three sources and their tags (4 Dec 2026: "and how the report works is wrong?")
  const steps: { title: string; body: string }[] = [
    { title: '1. Where the figures come from',
      body: 'Three places, and every number carries a tag saying which. Meta: Instagram and Facebook read through the client’s own Meta connection, the same numbers as their Insights screen. Zernio: any account not connected to Meta, plus TikTok and LinkedIn. Our scraper: each post’s live views, likes and comments, and the follower count, read from the account’s public page. Nothing is typed in by hand and nothing is posted or changed. “Read the figures again” fetches them fresh.' },
    { title: 'Followers',
      body: '“Followers now” is the count as last read, with the day. “Followers gained”: on Instagram, and on a Facebook Page connected to Meta, it is follows minus unfollows for the month, as the platform counts them (e.g. 82 follows − 38 unfollows = +44). Everywhere else it is our own daily count, taken every morning: last day of the month minus the first. A count only exists from the day we started counting, so the card says “first day tracked” when that was mid-month.' },
    { title: 'Views, reach and interactions',
      body: 'What happened during the month, on any post, including older posts and stories. “Last month” is the calendar month before. Views count every time something was seen; reach counts different people. Interactions are broken into likes, comments, shares, saves and anything else the platform counted.' },
    { title: 'Every number says what it is',
      body: 'A number, “not tracked yet” (before the account was connected), “not given by this platform” (e.g. Facebook gives no views on images), or “couldn’t read, try again” (the platform didn’t answer). A missing number is never shown as 0, and there is no % change against a month with no figure.' },
    { title: '2. Which posts the report is about',
      body: 'In Build report, the posts MD Media published are ticked to start. Tick any other post from the month to add it, or untick one to leave it out. The explanations and the written report are about the ticked posts; the account totals stay as context. Below the figures, all the month’s posts can be filtered by account, type and who posted them, nine at a time.' },
    { title: '3. The posts are explained',
      body: 'Each ticked post is compared with the account’s own posts from the 90 days around it, not other accounts. For a client connected to Meta, the posts’ numbers are Meta’s. The 5 best and up to 3 that fell behind are explained: the picture, the caption and the numbers, and why it did well or fell behind.' },
    { title: '4. The report is written',
      body: 'The AI writes the report from the numbers shown on this page, the post explanations, and the objective and notes you give it. It uses only these numbers.' },
    { title: '5. Automatic checks',
      body: 'Every report is checked: followers add up, interaction parts add up to the total, last month matches its own report, every account was read. Anything wrong is listed in red, and Share with client stays off until it is fixed.' },
    { title: '6. A person checks it, then shares it',
      body: 'The AI draft is a starting point. Read it, fix anything that sounds wrong, then Share with client to put it on their portal. Sharing sends no email. You can also download the PDF.' },
    { title: 'Nothing is lost',
      body: 'Building again or editing keeps the old version under “Earlier versions”, with who wrote it and when.' },
  ]
  return (
    <>
    <Button variant="ghost" onClick={() => setOpen(true)} className="ml-auto h-10 gap-2 rounded-full">
      <CircleHelp className="h-4 w-4" aria-hidden /> How this report works
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto bg-popover sm:max-w-[760px]">
        <DialogHeader>
          <DialogTitle>How this report works</DialogTitle>
          <DialogDescription>
            One press of <strong className="text-foreground">Build report</strong> does steps 1, 3, 4 and 5 in order. Here is where everything comes from.
          </DialogDescription>
        </DialogHeader>
      <ol className="grid gap-3 sm:grid-cols-2">
        {steps.map(st => (
          <li key={st.title} className="rounded-inner border border-border bg-background p-3">
            <p className="text-[14px] font-semibold">{st.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{st.body}</p>
          </li>
        ))}
      </ol>
      </DialogContent>
    </Dialog>
    </>
  )
}

/* ── BUILD REPORT, STEP BY STEP ─────────────────────────────────────────── */
type BuildStep = { label: string; detail: string; state: 'wait' | 'run' | 'done' | 'skip' | 'fail'; from?: number; to?: number; note?: string }
const BUILD_STEPS: Omit<BuildStep, 'state'>[] = [
  { label: 'Read the figures fresh', detail: 'Followers, views, reach and every post, from the client’s Instagram, Facebook, TikTok and LinkedIn' },
  { label: 'Explain the posts', detail: 'Each ticked post compared with the last 90 days — about a minute' },
  { label: 'Write the report', detail: 'The AI writes it from all of the above — a minute or two' },
]

function BuildProgress({ steps }: { steps: BuildStep[] }) {
  // a clock, so a long step is seen to be moving
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const secs = (s: BuildStep) => (s.from ? Math.max(0, Math.round(((s.to ?? now) - s.from) / 1000)) : null)
  const clock = (n: number | null) => (n == null ? '' : n < 60 ? `${n}s` : `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, '0')}s`)
  const at = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : '')
  const done = steps.filter(s => s.state === 'done' || s.state === 'skip').length
  const failed = steps.some(s => s.state === 'fail')
  const finished = done === steps.length
  return (
    <div className="flex flex-col gap-3 rounded-inner border border-border bg-background p-4" role="status" aria-live="polite">
      <div className="flex items-center gap-3">
        <p className="text-[15px] font-semibold">{failed ? 'The build stopped' : finished ? 'Report built' : 'Building the report…'}</p>
        <span className="ml-auto text-[13px] tabular-nums text-muted-foreground">{done} of {steps.length} done</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full transition-all duration-700 ${failed ? 'bg-accent-red' : 'bg-foreground'}`}
          style={{ width: `${Math.max(4, ((done + (steps.some(s => s.state === 'run') ? 0.5 : 0)) / steps.length) * 100)}%` }} />
      </div>
      <ol className="flex flex-col gap-1">
        {steps.map((s, i) => (
          <li key={s.label} className={`flex items-start gap-3 rounded-inner px-2 py-2 ${s.state === 'run' ? 'bg-muted/60' : ''}`}>
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${
              s.state === 'done' ? 'bg-accent-green text-white'
                : s.state === 'fail' ? 'bg-accent-red text-white'
                : s.state === 'skip' ? 'bg-tint-amber text-foreground'
                : s.state === 'run' ? 'border-2 border-foreground border-t-transparent animate-spin'
                : 'border border-border text-muted-foreground'}`} aria-hidden>
              {s.state === 'done' ? <Check className="h-3.5 w-3.5" /> : s.state === 'fail' ? '!' : s.state === 'skip' ? '–' : s.state === 'run' ? '' : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-[14px] ${s.state === 'wait' ? 'text-muted-foreground' : 'font-semibold'}`}>{s.label}</p>
              <p className="text-[12px] text-muted-foreground">{s.note ?? s.detail}</p>
            </div>
            <span className="shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">
              {s.state === 'run' ? clock(secs(s)) : s.state === 'wait' ? 'waiting' : `${at(s.to)} · ${clock(secs(s))}`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** EVERY PDF MADE OF THIS REPORT (22 Dec 2026): newest first, when and by whom, to open again */
function SavedPdfs({ list, people }: { list: unknown; people: Record<string, string> }) {
  const rows = (Array.isArray(list) ? list : []).filter((x): x is { url: string; name?: string; at: string; by?: string } => !!x && typeof x === 'object' && typeof (x as { url?: unknown }).url === 'string')
  if (rows.length === 0) return null
  return (
    <div className="flex flex-col gap-2 rounded-inner border border-border p-4">
      <p className="text-[14px] font-semibold">Saved PDFs ({rows.length})</p>
      <ul className="flex flex-col divide-y divide-border">
        {rows.map(r => (
          <li key={r.url} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[13px]">
            <a href={r.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline">{r.name ?? 'Report.pdf'}</a>
            <span className="text-muted-foreground">{new Date(r.at).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}{r.by && people[r.by] ? ` · ${people[r.by]}` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
