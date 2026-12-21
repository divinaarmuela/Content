'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Monitor, Send, Smartphone, Sparkles, Eye, Shuffle, PenLine, Save, Pencil, Trash2, Undo2, Redo2, Wand2, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import PageTitle from '../ui/PageTitle'
import Chip from '../ui/Chip'
import TickBox from '../ui/TickBox'
import ConfirmAction from '../ConfirmAction'
import {
  SAMPLE_PERSON, defaultSelection, personalise, previewIndex, previewLabel, searchSends, selectedSends, stepPreview, summaryLine,
  type RecipientClient,
} from '../../lib/client-email-core'
import {
  BUILT_IN_TEMPLATES, docProblem, renderDesignHtml, sanitizeDoc, type Design, type EmailDoc,
} from '../../lib/email-design-core'
import DesignEditor from './DesignEditor'
import StepLog from './StepLog'
import { applyStep, ndjsonReader, type Step } from '../../lib/email-ai-core'
import { record, redo, replace, startHistory, undo, type History } from '../../lib/email-edit-core'

/**
 * CLIENT EMAILS (the owner, 21 Dec 2026). One page, three steps: design it (AI, a template, or by hand), check who it
 * goes to, send.
 * The rules — rendering, the cross-check, dedupe — are client-email-core's; the routes enforce them again server-side.
 */

type Stats = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; failed: number; openRate: number | null }
type Campaign = { id: string; subject: string; sent_at: string; sent_by_name: string | null; total: number; stats: Stats }
type RecipientLine = { clientName: string; email: string; stage: string; error: string | null; sentAt: string | null; deliveredAt: string | null; openedAt: string | null; openCount: number; clickedAt: string | null; bounceReason: string | null }
type Template = { id: string; name: string; design: Design; created_by_name?: string | null }
type Loaded = { recipients: RecipientClient[]; campaigns: Campaign[]; templates: Template[]; me: { email: string; name: string } }

const START: EmailDoc = { subject: '', preheader: '', design: BUILT_IN_TEMPLATES[0].design }
const CHUNK = 50
const EDIT_TITLE = 'Changing it with AI'
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

async function api(body: unknown) {
  const res = await fetch('/api/client-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error ?? `Something went wrong (${res.status})`)
  return j
}

export default function ClientEmailsPage() {
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [brief, setBrief] = useState('')
  /** the email, with undo/redo (10 steps) — every change, by hand or by the AI */
  const [hist, setHist] = useState<History<EmailDoc>>(() => startHistory(START))
  const doc = hist.present
  const lastTyped = useRef(0)
  /** a change; typing in quick succession is one undo step, an AI change or a template is always its own */
  const setDoc = useCallback((f: EmailDoc | ((d: EmailDoc) => EmailDoc), opts: { step?: boolean } = {}) => setHist(h => {
    const next = typeof f === 'function' ? f(h.present) : f
    const now = Date.now()
    const together = !opts.step && h.past.length > 0 && now - lastTyped.current < 1500
    lastTyped.current = opts.step ? 0 : now
    return together ? replace(h, next) : record(h, next)
  }), [])
  const [keepPhotos, setKeepPhotos] = useState(true)
  const [keepWords, setKeepWords] = useState(true)
  /** the brief the current AI design was made from: "Keep my words" only applies while it is unchanged */
  const [designedFrom, setDesignedFrom] = useState('')
  const [instruction, setInstruction] = useState('')
  const [changes, setChanges] = useState<string[] | null>(null)
  const [from, setFrom] = useState<string>(BUILT_IN_TEMPLATES[0].id)
  const [aiDesigned, setAiDesigned] = useState(false)
  const [saveName, setSaveName] = useState<string | null>(null)
  /** what the last AI design looked at online, and anything it could not do */
  const [aiInfo, setAiInfo] = useState<{ sources: string[]; notes: string[] } | null>(null)
  /** the live step log of the last AI job */
  const [log, setLog] = useState<{ title: string; steps: Step[]; startedAt: number; running: boolean } | null>(null)
  const logStep = (st: Step) => setLog(l => (l ? { ...l, steps: applyStep(l.steps, st) } : l))
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<null | 'design' | 'edit' | 'words' | 'test' | 'send' | 'save'>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [viewing, setViewing] = useState<{ subject: string; html: string; recipients: RecipientLine[] } | null>(null)
  /** a send the sending limit stopped: same campaign id, so Continue skips everyone already sent */
  const [paused, setPaused] = useState<{ campaignId: string; list: typeof sends; left: number } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/client-email', { cache: 'no-store' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Could not load')
      setData(j)
      return j as Loaded
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Could not load'); return null }
  }, [])
  useEffect(() => { load().then(j => { if (j) setPicked(new Set(defaultSelection(j.recipients))) }) }, [load])

  const sends = useMemo(() => (data ? selectedSends(data.recipients, picked) : []), [data, picked])
  /** PREVIEW AS: every ticked person, one at a time (the owner, 21 Dec 2026: "where's the preview for each client") */
  const [previewEmail, setPreviewEmail] = useState<string | null>(null)
  const [previewQuery, setPreviewQuery] = useState('')
  const previewAt = previewIndex(sends, previewEmail)
  const previewed = sends[previewAt] ?? null
  const sample = previewed ?? SAMPLE_PERSON
  const stepTo = (delta: number) => { if (sends.length) setPreviewEmail(sends[stepPreview(previewAt, delta, sends.length)].email) }
  const previewChoices = useMemo(() => searchSends(sends, previewQuery).slice(0, 200), [sends, previewQuery])
  const clean = useMemo(() => sanitizeDoc(doc), [doc])
  const preview = useMemo(
    () => renderDesignHtml(clean.design, { firstName: sample.firstName, business: sample.clientName, subject: clean.subject, preheader: clean.preheader, unsubscribeUrl: '#unsubscribe', preview: true }),
    [clean, sample.firstName, sample.clientName],
  )
  const problem = docProblem(clean)
  const setDesign = (design: Design) => setDoc(d => ({ ...d, design }))
  const templates = [...BUILT_IN_TEMPLATES.map(t => ({ ...t, builtIn: true })), ...(data?.templates ?? []).map(t => ({ ...t, builtIn: false }))]

  /** a streamed AI job: its steps go to the log as they come; the final answer comes back */
  async function streamJob<T>(body: Record<string, unknown>, title: string): Promise<T> {
    setLog({ title, steps: [], startedAt: Date.now(), running: true })
    const res = await fetch('/api/client-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, stream: true }) })
    if (!res.ok || !res.body) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? `Something went wrong (${res.status})`) }
    const read = ndjsonReader()
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let result: T | null = null
    for (;;) {
      const { value, done } = await reader.read()
      for (const ev of read(done ? '\n' : dec.decode(value, { stream: true })) as ({ type: string; step?: Step; error?: string } & Record<string, unknown>)[]) {
        if (ev.type === 'step' && ev.step) logStep(ev.step)
        else if (ev.type === 'result') result = ev as unknown as T
        else if (ev.type === 'error') throw new Error(ev.error ?? 'It stopped')
      }
      if (done) break
    }
    if (!result) throw new Error('It stopped before it finished — try again')
    return result
  }

  async function design(different: boolean) {
    setBusy('design'); setChanges(null)
    const sameBrief = brief.trim() === designedFrom.trim()
    try {
      const r = await streamJob<{ doc: EmailDoc; sources?: string[]; notes?: string[] }>({
        action: 'design', brief, different: different ? clean.design : null,
        keepPhotos: different ? keepPhotos : false,
        keepWords: different && keepWords && sameBrief ? { subject: clean.subject, preheader: clean.preheader } : null,
      }, different ? 'Changing the design' : 'Designing with AI')
      setDoc(r.doc, { step: true }); setAiDesigned(true); setFrom(''); setDesignedFrom(brief)
      setAiInfo({ sources: r.sources ?? [], notes: r.notes ?? [] })
      logStep({ id: 'done', label: 'Done — change anything you like', state: 'done' })
    } catch (e) {
      const m = e instanceof Error ? e.message : 'The AI could not design it'
      logStep({ id: 'done', label: 'Stopped', state: 'failed', detail: m })
      toast.error(m)
    } finally { setBusy(null); setLog(l => (l ? { ...l, running: false } : l)) }
  }
  async function edit() {
    setBusy('edit'); setChanges(null)
    try {
      const r = await streamJob<{ doc: EmailDoc; changes: string[]; sources?: string[]; notes?: string[] }>({ action: 'edit', doc: clean, instruction }, EDIT_TITLE)
      setDoc(r.doc, { step: true }); setChanges(r.changes)
      setAiInfo({ sources: r.sources ?? [], notes: r.notes ?? [] })
      logStep({ id: 'done', label: 'Done — Undo puts it back', state: 'done' })
      setInstruction('')
    } catch (e) {
      const m = e instanceof Error ? e.message : 'The AI could not change it'
      logStep({ id: 'done', label: 'Stopped', state: 'failed', detail: m })
      toast.error(m)
    } finally { setBusy(null); setLog(l => (l ? { ...l, running: false } : l)) }
  }
  async function words() {
    setBusy('words')
    setLog({ title: 'Writing the words with AI', steps: [{ id: 'read', label: `Reading your layout — ${clean.design.blocks.length} blocks`, state: 'done' }, { id: 'write', label: 'Writing new words for the brief', state: 'running' }], startedAt: Date.now(), running: true })
    try {
      const j = await api({ action: 'words', brief, design: clean.design })
      setDoc({ subject: j.subject, preheader: j.preheader, design: j.design }, { step: true })
      logStep({ id: 'write', label: 'Writing new words for the brief', state: 'done' })
      logStep({ id: 'done', label: 'Done — same layout, new words', state: 'done' })
    } catch (e) {
      const m = e instanceof Error ? e.message : 'The AI could not write it'
      logStep({ id: 'write', label: 'Writing new words for the brief', state: 'failed', detail: m })
      toast.error(m)
    } finally { setBusy(null); setLog(l => (l ? { ...l, running: false } : l)) }
  }
  function pickTemplate(id: string) {
    const t = templates.find(x => x.id === id)
    if (!t) return
    setFrom(id); setAiDesigned(false)
    setDoc(d => ({ ...d, design: t.design }), { step: true })
  }
  async function templateAction(body: Record<string, unknown>, done: string) {
    setBusy('save')
    try { const j = await api(body); setData(d => (d ? { ...d, templates: j.templates } : d)); toast.success(done); return true }
    catch (e) { toast.error(e instanceof Error ? e.message : 'That did not save'); return false }
    finally { setBusy(null) }
  }

  async function test() {
    setBusy('test')
    try { const j = await api({ action: 'test', doc: clean, sample }); toast.success(`Test sent to ${j.to}`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The test did not send') }
    finally { setBusy(null) }
  }
  async function sendAll(resume?: { campaignId: string; list: typeof sends }) {
    const campaignId = resume?.campaignId ?? crypto.randomUUID()
    const list = resume?.list ?? sends
    let sent = 0, failed = 0, skipped = 0
    setBusy('send'); setNotice(null); setPaused(null)
    try {
      for (let i = 0; i < list.length; i += CHUNK) {
        setProgress(`Sending… ${i} of ${list.length}`)
        const j = await api({ action: 'send', campaignId, doc: clean, totalPlanned: list.length, targets: list.slice(i, i + CHUNK) })
        for (const r of j.results as { status: string }[]) r.status === 'sent' ? sent++ : r.status === 'failed' ? failed++ : skipped++
        if (j.limitHit) {
          const left = list.length - i - (j.results as unknown[]).length
          setPaused({ campaignId, list, left })
          setNotice(`SMTP2GO’s sending limit was hit — ${sent} sent, ${left} still to go. Press Continue later.`)
          return
        }
      }
      toast.success(`Sent to ${sent} ${sent === 1 ? 'person' : 'people'}${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}`)
    } catch (e) {
      setPaused({ campaignId, list, left: list.length - sent - failed - skipped })
      setNotice(`${e instanceof Error ? e.message : 'Sending stopped'} — ${sent} sent before it stopped. Press Continue; nobody gets it twice.`)
    } finally { setBusy(null); setProgress(null); load() }
  }
  async function view(id: string) {
    const res = await fetch(`/api/client-email?campaign=${encodeURIComponent(id)}`)
    const j = await res.json()
    if (res.ok) setViewing({ subject: j.campaign.subject, html: j.campaign.html, recipients: j.campaign.recipients ?? [] }); else toast.error(j.error ?? 'Could not open it')
  }

  return (
    <div className="pb-16">
      <PageTitle title="Client emails" summary="Design one email, check exactly who it goes to, and send it to your clients — one email each, from hello@mdmmarketing.com.au." />

      {/* 1. DESIGN — two panes on a wide screen: the work on the left, the email itself on the right */}
      <div className="flex flex-col gap-5 min-[761px]:grid min-[761px]:grid-cols-[minmax(360px,5fr)_minmax(0,6fr)] min-[761px]:items-start">
        <section className="min-w-0 space-y-5 rounded-card border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-lg font-semibold">1. Design the email</h2>

          <div>
            <p className="mb-2 text-sm font-medium">Start from a template</p>
            <div className="flex flex-wrap gap-2">
              {templates.map(t => (
                <span key={t.id} className={`inline-flex items-center rounded-inner border ${from === t.id ? 'border-[#1838E0] bg-[#1838E0]/10' : 'border-border'}`}>
                  <button type="button" onClick={() => pickTemplate(t.id)} className={`px-3 py-2 text-sm ${from === t.id ? 'font-medium text-[#1838E0]' : 'hover:bg-muted'}`}>{t.name}</button>
                  {!t.builtIn && (
                    <>
                      <button type="button" aria-label={`Rename ${t.name}`} className="px-1 text-muted-foreground hover:text-foreground"
                        onClick={() => { const n = window.prompt('New name for this template', t.name); if (n && n.trim()) templateAction({ action: 'template-rename', id: t.id, name: n }, 'Renamed') }}><Pencil className="h-3.5 w-3.5" /></button>
                      <ConfirmAction title={`Delete the template “${t.name}”?`} body="It is gone for everyone. Emails already sent with it are not affected." confirmLabel="Delete template"
                        onConfirm={() => templateAction({ action: 'template-delete', id: t.id }, 'Template deleted')}>
                        <button type="button" aria-label={`Delete ${t.name}`} className="px-2 text-muted-foreground hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                      </ConfirmAction>
                    </>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">What is it about?</p>
            <Textarea value={brief} onChange={e => setBrief(e.target.value)} rows={3} placeholder="e.g. Christmas closure dates 24 Dec – 5 Jan, thank clients for the year. Paste any picture or page links you want used." />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button onClick={() => design(false)} disabled={!brief.trim() || busy !== null}><Sparkles className="mr-2 h-4 w-4" />{busy === 'design' ? 'Designing…' : 'Design with AI'}</Button>
              {aiDesigned && <Button variant="outline" onClick={() => design(true)} disabled={!brief.trim() || busy !== null}><Shuffle className="mr-2 h-4 w-4" />Change the design</Button>}
              <Button variant="outline" onClick={words} disabled={!brief.trim() || busy !== null} title="Keeps this layout and colours; writes new words for the brief"><PenLine className="mr-2 h-4 w-4" />{busy === 'words' ? 'Writing…' : 'Write the words with AI'}</Button>
            </div>
            {aiDesigned && (
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                <label className="inline-flex items-center gap-2"><TickBox checked={keepPhotos} onChange={setKeepPhotos} label="Keep my photos" />Keep my photos</label>
                <label className="inline-flex items-center gap-2"><TickBox checked={keepWords} onChange={setKeepWords} label="Keep my words" />Keep my words{brief.trim() !== designedFrom.trim() && <span className="text-muted-foreground"> (not while the brief has changed)</span>}</label>
              </div>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground">“Design with AI” makes a whole new layout and can take up to a minute. “Write the words with AI” keeps your layout and only changes the text.</p>
          </div>

          {log && log.title !== EDIT_TITLE && <StepLog title={log.title} steps={log.steps} startedAt={log.startedAt} running={log.running} />}
          {aiInfo && !log?.running && (aiInfo.sources.length > 0 || aiInfo.notes.length > 0) && (
            <div className="space-y-1 text-xs text-muted-foreground">
              {aiInfo.sources.length > 0 && <p>Looked at: {aiInfo.sources.join(', ')}</p>}
              {aiInfo.notes.map(n => <p key={n} className="text-amber-700 dark:text-amber-300">{n}</p>)}
            </div>
          )}

          <div className="space-y-3 border-t border-border pt-5">
            <Field label="Subject"><Input value={doc.subject} onChange={e => setDoc(d => ({ ...d, subject: e.target.value }))} /></Field>
            <Field label="Preview line (shown after the subject in the inbox)"><Input value={doc.preheader} onChange={e => setDoc(d => ({ ...d, preheader: e.target.value }))} /></Field>
            <p className="text-xs text-muted-foreground">Type {'{first_name}'} for the person’s first name and {'{business}'} for their business. The footer with our details and the unsubscribe link is always added.</p>
          </div>
          <DesignEditor design={doc.design} onChange={setDesign} />
          {saveName === null ? (
            <Button variant="outline" size="sm" onClick={() => setSaveName('')}><Save className="mr-2 h-4 w-4" />Save as template</Button>
          ) : (
            <div className="flex gap-2">
              <Input autoFocus placeholder="Template name, e.g. Monthly newsletter" value={saveName} onChange={e => setSaveName(e.target.value)} />
              <Button size="sm" disabled={!saveName.trim() || busy !== null}
                onClick={async () => { if (await templateAction({ action: 'template-save', name: saveName, design: clean.design }, 'Saved as a template')) setSaveName(null) }}>Save</Button>
              <Button size="sm" variant="ghost" onClick={() => setSaveName(null)}>Cancel</Button>
            </div>
          )}
        </section>

        <section className="min-w-0 rounded-card border border-border bg-surface p-3 min-[761px]:sticky min-[761px]:top-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-sm font-medium">Preview</span>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" disabled={!hist.past.length || busy !== null} onClick={() => { setHist(undo); setChanges(null) }} aria-label="Undo" title="Undo"><Undo2 className="h-4 w-4" /></Button>
              <Button size="sm" variant="outline" disabled={!hist.future.length || busy !== null} onClick={() => { setHist(redo); setChanges(null) }} aria-label="Redo" title="Redo"><Redo2 className="h-4 w-4" /></Button>
              <span className="mx-1 w-px self-stretch bg-border" />
              <Button size="sm" variant={width === 'desktop' ? 'default' : 'outline'} onClick={() => setWidth('desktop')} aria-label="Desktop width"><Monitor className="h-4 w-4" /></Button>
              <Button size="sm" variant={width === 'phone' ? 'default' : 'outline'} onClick={() => setWidth('phone')} aria-label="Phone width"><Smartphone className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="mb-2 space-y-1.5 px-1">
            {previewed ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">Preview as</span>
                <Button size="sm" variant="outline" aria-label="Previous person" disabled={sends.length < 2} onClick={() => stepTo(-1)}><ChevronLeft className="h-4 w-4" /></Button>
                <select aria-label="Preview as" value={previewed.email} onChange={e => setPreviewEmail(e.target.value)}
                  className="h-9 min-w-0 flex-1 basis-48 rounded-md border border-border bg-background px-2 text-sm">
                  {!previewChoices.some(x => x.email === previewed.email) && <option value={previewed.email}>{previewLabel(previewed)}</option>}
                  {previewChoices.map(x => <option key={x.email} value={x.email}>{previewLabel(x)}</option>)}
                </select>
                <Button size="sm" variant="outline" aria-label="Next person" disabled={sends.length < 2} onClick={() => stepTo(1)}><ChevronRight className="h-4 w-4" /></Button>
                <span className="text-xs tabular-nums text-muted-foreground">{previewAt + 1} of {sends.length}</span>
              </div>
            ) : null}
            {previewed && sends.length > 8 ? (
              <Input value={previewQuery} onChange={e => setPreviewQuery(e.target.value)} placeholder={`Find one of the ${sends.length} people by name, client or email`} className="h-9" />
            ) : !previewed ? (
              <p className="text-xs text-amber-700 dark:text-amber-300">Tick someone below to preview their email — showing a sample for now.</p>
            ) : null}
            <p className="truncate text-xs"><span className="text-muted-foreground">Subject: </span>{personalise(clean.subject, { firstName: sample.firstName, business: sample.clientName }) || <span className="text-muted-foreground">(none yet)</span>}</p>
          </div>
          <div className="relative flex justify-center overflow-hidden rounded-inner bg-paper">
            <iframe title="Email preview" srcDoc={preview} sandbox="" className="h-[70vh] min-h-[520px] bg-white min-[761px]:h-[calc(100vh-17rem)]" style={{ width: width === 'phone' ? 390 : '100%', maxWidth: '100%' }} />
            {(busy === 'design' || busy === 'edit') && <div className="absolute inset-0 grid place-items-center bg-background/60 text-sm font-medium backdrop-blur-[1px]">{busy === 'edit' ? 'Changing…' : 'Designing…'}</div>}
          </div>
          <div className="mt-3 space-y-2 px-1">
            <p className="text-sm font-medium">Ask AI to change it</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input value={instruction} onChange={e => setInstruction(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && instruction.trim() && busy === null) void edit() }}
                placeholder="e.g. make the heading bigger · add a section about our holiday hours · make the button red" />
              <Button onClick={edit} disabled={!instruction.trim() || busy !== null} className="shrink-0"><Wand2 className="mr-2 h-4 w-4" />{busy === 'edit' ? 'Changing…' : 'Change it'}</Button>
            </div>
            <p className="text-xs text-muted-foreground">Only what you ask changes — your other words, colours and photos stay as they are. Undo puts it back.</p>
            {log && log.title === EDIT_TITLE && <StepLog title={log.title} steps={log.steps} startedAt={log.startedAt} running={log.running} />}
            {changes && (
              <div className="rounded-inner bg-paper p-2.5 text-[13px]">
                <span className="font-medium">What changed: </span>{changes.join(' · ')}
                <button type="button" className="ml-2 text-[#1838E0] underline" onClick={() => { setHist(undo); setChanges(null) }}>Undo</button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 2. WHO */}
      <section className="mt-5 rounded-card border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">2. Check who it goes to</h2>
            <p className="mt-1 text-sm font-medium text-[#1838E0]">{data ? summaryLine(sends) : 'Loading…'}</p>
          </div>
          {data && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setPicked(new Set(defaultSelection(data.recipients)))}>Select all</Button>
              <Button size="sm" variant="outline" onClick={() => setPicked(new Set())}>Select none</Button>
            </div>
          )}
        </div>
        {loadError && <p className="mt-3 text-sm text-red-600">{loadError}</p>}
        {!data && !loadError && <Skeleton className="mt-4 h-40" />}
        {data && (
          <div className="mt-4 divide-y rounded-lg border">
            {data.recipients.map(r => (
              <ClientRow key={r.clientId} row={r} picked={picked} setPicked={setPicked}
                onAdded={j => { setData(d => (d ? { ...d, recipients: j } : d)); setPicked(p => new Set([...p, ...defaultSelection(j).filter(k => k.startsWith(`${r.clientId}|`))])) }} />
            ))}
          </div>
        )}
      </section>

      {/* 3. SEND */}
      <section className="mt-5 rounded-card border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-lg font-semibold">3. Send</h2>
        {problem && <p className="mt-1 text-sm text-amber-700">{problem}</p>}
        {notice && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{notice}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={test} disabled={!!problem || busy !== null}><Eye className="mr-2 h-4 w-4" />{busy === 'test' ? 'Sending test…' : `Send me a test${previewed ? ` (as ${previewed.firstName || previewed.name || previewed.email})` : ''}`}</Button>
          <ConfirmAction destructive={false}
            title={`Send this email to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}?`}
            body={`“${clean.subject}” goes to ${summaryLine(sends).replace(/^This goes to /, '')}, one email each. It cannot be taken back once sent.`}
            confirmLabel={`Send to ${sends.length}`} onConfirm={() => sendAll()}>
            <Button disabled={!!problem || sends.length === 0 || busy !== null}><Send className="mr-2 h-4 w-4" />{progress ?? `Send to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}`}</Button>
          </ConfirmAction>
          {paused && <Button variant="outline" disabled={busy !== null} onClick={() => sendAll(paused)}>Continue sending ({paused.left} to go)</Button>}
          {data?.me.email && <span className="text-xs text-muted-foreground">The test goes only to {data.me.email}.</span>}
        </div>
      </section>

      {/* SENT */}
      <section className="mt-5 rounded-card border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Sent</h2>
        <p className="mt-1 text-xs text-muted-foreground">Opens are approximate: Apple Mail opens every email for privacy (counts too many), and people who block images are never counted (too few). Clicks and bounces are exact.</p>
        {data && data.campaigns.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Nothing sent yet.</p>}
        {data && data.campaigns.length > 0 && (
          <ul className="mt-3 divide-y">
            {data.campaigns.map(c => (
              <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.subject}</p>
                  <p className="text-xs text-muted-foreground">{when(c.sent_at)}{c.sent_by_name ? ` · ${c.sent_by_name}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone="muted">{c.stats.sent} sent</Chip>
                  <Chip tone="blue">{c.stats.delivered} delivered</Chip>
                  <Chip tone="green">{c.stats.opened} opened{c.stats.openRate != null ? ` (${c.stats.openRate}%)` : ''}</Chip>
                  <Chip tone="green">{c.stats.clicked} clicked</Chip>
                  {c.stats.bounced > 0 && <Chip tone="red">{c.stats.bounced} bounced</Chip>}
                  {c.stats.failed > 0 && <Chip tone="red">{c.stats.failed} failed</Chip>}
                  <Button size="sm" variant="outline" onClick={() => view(c.id)}>View email</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={!!viewing} onOpenChange={o => { if (!o) setViewing(null) }}>
        <DialogContent className="max-w-3xl bg-popover">
          <DialogHeader><DialogTitle>{viewing?.subject}</DialogTitle></DialogHeader>
          {viewing && (
            <div className="max-h-[75vh] space-y-4 overflow-y-auto">
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr><th className="p-2">Client</th><th className="p-2">Email</th><th className="p-2">Status</th><th className="p-2">When (Melbourne)</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {viewing.recipients.map(r => (
                      <tr key={r.email}>
                        <td className="p-2">{r.clientName}</td>
                        <td className="p-2">{r.email}</td>
                        <td className="p-2"><Chip tone={STAGE_TONE[r.stage] ?? 'muted'}>{r.stage}{r.openCount > 1 ? ` ×${r.openCount}` : ''}</Chip>{(r.bounceReason || r.error) && <p className="mt-1 text-xs text-muted-foreground">{r.bounceReason || r.error}</p>}</td>
                        <td className="p-2 text-xs text-muted-foreground">
                          {r.sentAt && <div>Sent {when(r.sentAt)}</div>}
                          {r.deliveredAt && <div>Delivered {when(r.deliveredAt)}</div>}
                          {r.openedAt && <div>First opened {when(r.openedAt)}</div>}
                          {r.clickedAt && <div>Clicked {when(r.clickedAt)}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <iframe title="Sent email" srcDoc={viewing.html} sandbox="" className="h-[60vh] w-full rounded bg-white" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-sm font-medium">{label}</span>{children}</label>
}

const STAGE_TONE: Record<string, 'red' | 'amber' | 'muted' | 'blue' | 'green'> = {
  Sent: 'muted', Delivered: 'blue', Opened: 'green', Clicked: 'green', Bounced: 'red', Rejected: 'red',
  'Marked as spam': 'red', 'Soft bounce': 'amber', Failed: 'red', Skipped: 'muted', Sending: 'amber',
}

const FLAG: Record<string, { tone: 'red' | 'amber' | 'muted'; text: string }> = {
  unsubscribed: { tone: 'muted', text: 'Unsubscribed' },
  bounced: { tone: 'red', text: 'Bounced' },
  spam: { tone: 'red', text: 'Marked as spam' },
  duplicate: { tone: 'amber', text: 'Duplicate' },
  invalid: { tone: 'red', text: 'Looks invalid' },
}

function ClientRow({ row, picked, setPicked, onAdded }: {
  row: RecipientClient; picked: Set<string>; setPicked: (f: (p: Set<string>) => Set<string>) => void; onAdded: (r: RecipientClient[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try { const j = await api({ action: 'contact', clientId: row.clientId, name, email }); onAdded(j.recipients); setAdding(false); setName(''); setEmail(''); toast.success('Saved on the client') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }
  return (
    <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
      <p className="w-full shrink-0 font-medium sm:w-56">{row.clientName}</p>
      <div className="min-w-0 flex-1 space-y-1.5">
        {row.noEmail && !adding && <Chip tone="red">No email — add one</Chip>}
        {row.addresses.map(a => (
          <div key={a.key} className="flex flex-wrap items-center gap-2 text-sm">
            <TickBox checked={a.flag === 'ok' && picked.has(a.key)} disabled={a.flag !== 'ok'} label={`Send to ${a.email}`}
              onChange={on => setPicked(p => { const n = new Set(p); if (on) n.add(a.key); else n.delete(a.key); return n })} />
            <span className={a.flag === 'ok' ? '' : 'text-muted-foreground line-through'}>{a.name ? `${a.name} · ` : ''}{a.email}</span>
            {a.flag !== 'ok' && <Chip tone={FLAG[a.flag].tone}>{FLAG[a.flag].text}{a.duplicateOf ? ` — already goes via ${a.duplicateOf}` : ''}</Chip>}
          </div>
        ))}
        {adding ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input placeholder="Their name" value={name} onChange={e => setName(e.target.value)} className="sm:w-40" />
            <Input placeholder="name@business.com.au" type="email" value={email} onChange={e => setEmail(e.target.value)} className="sm:w-64" />
            <Button size="sm" onClick={save} disabled={saving || !email.trim()}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        ) : (
          <button type="button" className="text-xs text-[#1838E0] hover:underline" onClick={() => setAdding(true)}>+ Add an email</button>
        )}
      </div>
    </div>
  )
}
