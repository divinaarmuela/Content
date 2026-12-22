'use client'
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Download, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { publicUrl } from '../../../lib/public-url'
import FormFill from '../../../components/forms/FormFill'
import { QUESTION_TYPES, answerText, newQuestionId, responsesCsv, tally, type Answers, type Question, type QuestionType } from '../../../lib/forms-core'

type Form = { id: string; title: string; description: string | null; questions: Question[] | null; token: string; status: string; notify_ids?: string[] }
type Resp = { id: string; answers: Answers | null; submitted_at: string }
type Tab = 'build' | 'preview' | 'answers'

/**
 * ONE FORM (22 Dec 2026): Build (questions, saved as you go), Preview (exactly what someone with the link sees), and
 * Answers (a summary per question, every response, and a spreadsheet download).
 */
export default function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('build')
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'answers') setTab('answers') }, [])
  const [form, setForm] = useState<Form | null>(null)
  const [responses, setResponses] = useState<Resp[]>([])
  const [team, setTeam] = useState<{ id: string; name: string }[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<Partial<Form> | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(`/api/forms/${id}`, { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) { setErr(j.error ?? 'Could not load the form'); return }
    setForm({ ...j.form, questions: j.form.questions ?? [], notify_ids: j.notify ?? [] }); setResponses(j.responses ?? []); setTeam(j.team ?? [])
  }, [id])
  useEffect(() => { void load() }, [load])

  const flush = useCallback(async () => {
    const patch = pending.current; pending.current = null
    if (!patch) return
    setSaving('saving')
    try {
      const r = await fetch(`/api/forms/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      if (!r.ok) throw new Error()
      setSaving('saved')
    } catch { setSaving('error') }
  }, [id])
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush() } }, [flush])

  // AUTOSAVE: every change is kept a moment after the typing stops
  const change = (patch: Partial<Form>) => {
    setForm(f => (f ? { ...f, ...patch } : f))
    pending.current = { ...(pending.current ?? {}), ...patch }
    setSaving('saving')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { timer.current = null; void flush() }, 700)
  }
  const qs = form?.questions ?? []
  const setQs = (next: Question[]) => change({ questions: next })
  const setQ = (qid: string, patch: Partial<Question>) => setQs(qs.map(q => (q.id === qid ? { ...q, ...patch } : q)))
  const move = (i: number, by: -1 | 1) => { const j = i + by; if (j < 0 || j >= qs.length) return; const n = [...qs]; [n[i], n[j]] = [n[j], n[i]]; setQs(n) }
  const add = (type: QuestionType) => setQs([...qs, {
    id: newQuestionId(), type, title: '', required: false,
    ...(type === 'choice' || type === 'checkbox' ? { options: ['Option 1', 'Option 2'] } : {}),
    ...(type === 'scale' ? { min: 1, max: 5 } : {}),
  }])

  const link = form ? publicUrl(`/f/${form.token}`) : ''
  const copy = () => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied — anyone with it can answer'))
  const remove = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return }
    const r = await fetch(`/api/forms/${id}`, { method: 'DELETE' })
    if (r.ok) { toast.success('Form deleted'); router.push('/dashboard/forms') } else toast.error('Could not delete the form')
  }
  const [confirmDelete, setConfirmDelete] = useState(false)

  const csv = () => {
    if (!form) return
    const blob = new Blob([responsesCsv(qs, [...responses].reverse())], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${form.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Form'} - answers.csv`
    document.body.appendChild(a); a.click(); a.remove()
  }

  if (err) return <p className="rounded-inner border border-border p-6 text-[15px] text-muted-foreground">{err} <Link href="/dashboard/forms" className="underline">All forms</Link></p>
  if (!form) return <div className="h-64 animate-pulse rounded-card bg-muted" />

  const pill = (on: boolean) => `inline-flex min-h-10 items-center rounded-full border px-4 text-[13px] font-semibold ${on ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`
  const input = 'w-full rounded-inner border border-border bg-background px-3 py-2 text-[14px] outline-none focus:border-foreground'

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/dashboard/forms" className="inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />All forms</Link>
        <span className="ml-auto text-[12px] text-muted-foreground" role="status">{saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : saving === 'error' ? 'Not saved — check your connection' : ''}</span>
      </div>

      <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-5">
        <input className="w-full bg-transparent text-[24px] font-semibold outline-none" value={form.title} onChange={e => change({ title: e.target.value })} placeholder="Form title" aria-label="Form title" />
        <textarea className={`${input} min-h-16`} value={form.description ?? ''} onChange={e => change({ description: e.target.value })} placeholder="A line for the people answering (optional)" aria-label="Description" />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={copy} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background hover:bg-foreground/90"><Copy className="h-3.5 w-3.5" />Copy link</button>
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted"><ExternalLink className="h-3.5 w-3.5" />Open the form</a>
          <label className="inline-flex min-h-10 items-center gap-2 px-2 text-[13px]">
            <input type="checkbox" className="h-5 w-5 accent-foreground" checked={form.status === 'open'} onChange={e => change({ status: e.target.checked ? 'open' : 'closed' })} />
            Taking answers
          </label>
          <button type="button" onClick={() => void remove()} onBlur={() => setConfirmDelete(false)}
            className={`ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${confirmDelete ? 'bg-red-600 text-white' : 'text-muted-foreground hover:text-foreground'}`}>
            <Trash2 className="h-3.5 w-3.5" />{confirmDelete ? 'Delete the form and all its answers?' : 'Delete'}
          </button>
        </div>
      </div>

      <details className="rounded-card border border-border bg-card p-4">
        <summary className="cursor-pointer text-[14px] font-semibold">
          Who gets notified of a new answer · {(form.notify_ids ?? []).length === 0 ? 'nobody yet' : team.filter(t => (form.notify_ids ?? []).includes(t.id)).map(t => t.name.split(' ')[0]).join(', ')}
        </summary>
        <p className="mt-2 text-[13px] text-muted-foreground">They get a bell and an email for each new answer. The person who answers is never sent anything.</p>
        <div className="mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {team.map(t => {
            const on = (form.notify_ids ?? []).includes(t.id)
            return (
              <label key={t.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-inner px-2 text-[14px] hover:bg-muted">
                <input type="checkbox" className="h-5 w-5 accent-foreground" checked={on}
                  onChange={e => change({ notify_ids: e.target.checked ? [...(form.notify_ids ?? []), t.id] : (form.notify_ids ?? []).filter(x => x !== t.id) })} />
                {t.name}
              </label>
            )
          })}
        </div>
      </details>

      <nav className="flex gap-1.5" aria-label="Form">
        <button type="button" className={pill(tab === 'build')} onClick={() => setTab('build')}>Build</button>
        <button type="button" className={pill(tab === 'preview')} onClick={() => setTab('preview')}>Preview</button>
        <button type="button" className={pill(tab === 'answers')} onClick={() => { setTab('answers'); void load() }}>Answers ({responses.length})</button>
      </nav>

      {tab === 'build' && (
        <div className="flex flex-col gap-3">
          {qs.map((q, i) => (
            <div key={q.id} className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
              <div className="flex flex-wrap items-start gap-2">
                <span className="mt-2 w-7 shrink-0 text-[13px] font-semibold text-muted-foreground">{i + 1}.</span>
                <input className={`${input} min-w-0 flex-1`} value={q.title} onChange={e => setQ(q.id, { title: e.target.value })} placeholder="The question" aria-label={`Question ${i + 1}`} />
                <select className={`${input} w-auto`} value={q.type} aria-label="Answer type"
                  onChange={e => { const t = e.target.value as QuestionType; setQ(q.id, { type: t, ...((t === 'choice' || t === 'checkbox') && !q.options?.length ? { options: ['Option 1', 'Option 2'] } : {}), ...(t === 'scale' && q.max === undefined ? { min: 1, max: 5 } : {}) }) }}>
                  {QUESTION_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}
                </select>
              </div>
              {(q.type === 'choice' || q.type === 'checkbox') && (
                <div className="flex flex-col gap-1.5 pl-9">
                  {(q.options ?? []).map((o, k) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className={`h-4 w-4 shrink-0 border border-muted-foreground ${q.type === 'choice' ? 'rounded-full' : 'rounded-[3px]'}`} />
                      <input className={input} value={o} aria-label={`Option ${k + 1}`} onChange={e => setQ(q.id, { options: (q.options ?? []).map((x, n) => (n === k ? e.target.value : x)) })} />
                      <button type="button" aria-label="Remove option" className="h-9 w-9 shrink-0 rounded-full text-muted-foreground hover:bg-muted" onClick={() => setQ(q.id, { options: (q.options ?? []).filter((_, n) => n !== k) })}>×</button>
                    </div>
                  ))}
                  <button type="button" className="w-fit text-[13px] font-semibold underline underline-offset-4" onClick={() => setQ(q.id, { options: [...(q.options ?? []), `Option ${(q.options?.length ?? 0) + 1}`] })}>+ Add option</button>
                  {q.type === 'checkbox' && (
                    <label className="flex items-center gap-2 text-[13px] text-muted-foreground">Most they can pick
                      <input type="number" min={0} max={q.options?.length ?? 0} className={`${input} w-20`} value={q.maxPicks ?? 0} onChange={e => setQ(q.id, { maxPicks: Number(e.target.value) || undefined })} />
                      <span>(0 = any)</span>
                    </label>
                  )}
                </div>
              )}
              {q.type === 'scale' && (
                <div className="flex flex-wrap items-center gap-2 pl-9 text-[13px]">
                  From <select className={`${input} w-auto`} value={q.min ?? 1} onChange={e => setQ(q.id, { min: Number(e.target.value) })}><option value={0}>0</option><option value={1}>1</option></select>
                  to <select className={`${input} w-auto`} value={q.max ?? 5} onChange={e => setQ(q.id, { max: Number(e.target.value) })}>{[2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <option key={n} value={n}>{n}</option>)}</select>
                  <input className={`${input} w-44`} value={q.minLabel ?? ''} placeholder="Low end label" onChange={e => setQ(q.id, { minLabel: e.target.value })} />
                  <input className={`${input} w-44`} value={q.maxLabel ?? ''} placeholder="High end label" onChange={e => setQ(q.id, { maxLabel: e.target.value })} />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3 pl-9 text-[13px]">
                <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-foreground" checked={q.required} onChange={e => setQ(q.id, { required: e.target.checked })} />Needs an answer</label>
                {q.type !== 'short' && q.type !== 'long' && (
                  <label className="flex min-w-0 flex-1 items-center gap-2">
                    <input type="checkbox" className="h-5 w-5 accent-foreground" checked={q.comment !== undefined} onChange={e => setQ(q.id, { comment: e.target.checked ? 'Anything to add?' : undefined })} />
                    Comment box
                    {q.comment !== undefined && <input className={`${input} min-w-0 flex-1`} value={q.comment} onChange={e => setQ(q.id, { comment: e.target.value })} aria-label="Comment box label" />}
                  </label>
                )}
                <span className="ml-auto flex items-center">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="h-9 w-9 rounded-full hover:bg-muted disabled:opacity-30"><ArrowUp className="mx-auto h-4 w-4" /></button>
                  <button type="button" aria-label="Move down" disabled={i === qs.length - 1} onClick={() => move(i, 1)} className="h-9 w-9 rounded-full hover:bg-muted disabled:opacity-30"><ArrowDown className="mx-auto h-4 w-4" /></button>
                  <button type="button" aria-label="Delete question" onClick={() => setQs(qs.filter(x => x.id !== q.id))} className="h-9 w-9 rounded-full text-muted-foreground hover:bg-muted"><Trash2 className="mx-auto h-4 w-4" /></button>
                </span>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 rounded-card border border-dashed border-border p-4">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold"><Plus className="h-4 w-4" />Add a question:</span>
            {QUESTION_TYPES.map(t => <button key={t.type} type="button" onClick={() => add(t.type)} className="inline-flex min-h-10 items-center rounded-full border border-border px-3.5 text-[13px] font-semibold hover:bg-muted">{t.label}</button>)}
          </div>
        </div>
      )}

      {tab === 'preview' && <div className="overflow-hidden rounded-card border border-border"><FormFill preview token={form.token} title={form.title} description={form.description} questions={qs} /></div>}

      {tab === 'answers' && <Answers qs={qs} responses={responses} onCsv={csv} onDelete={async rid => {
        const r = await fetch(`/api/forms/${id}?response=${encodeURIComponent(rid)}`, { method: 'DELETE' })
        if (r.ok) { setResponses(x => x.filter(y => y.id !== rid)); toast.success('Answer removed') } else toast.error('Could not remove it')
      }} />}
    </div>
  )
}

function Answers({ qs, responses, onCsv, onDelete }: { qs: Question[]; responses: Resp[]; onCsv: () => void; onDelete: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useState<'summary' | 'each'>('summary')
  const total = responses.length
  const when = (s: string) => new Date(s).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  const summaries = useMemo(() => qs.map(q => ({ q, counts: tally(q, responses) })), [qs, responses])
  if (total === 0) return <p className="rounded-card border border-border p-6 text-[15px] text-muted-foreground">No answers yet. Copy the link and share it — answers land here as they come in.</p>
  const pill = (on: boolean) => `inline-flex min-h-10 items-center rounded-full border px-4 text-[13px] font-semibold ${on ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={pill(view === 'summary')} onClick={() => setView('summary')}>Summary</button>
        <button type="button" className={pill(view === 'each')} onClick={() => setView('each')}>Each answer</button>
        <button type="button" onClick={onCsv} className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted"><Download className="h-3.5 w-3.5" />Download spreadsheet</button>
      </div>
      {view === 'summary' && summaries.map(({ q, counts }, i) => {
        const texts = responses.map(r => ({ v: answerText(r.answers?.[q.id]), c: r.answers?.[q.id]?.comment ?? '' })).filter(x => x.v || x.c)
        const avg = q.type === 'scale' ? (() => { const ns = responses.map(r => r.answers?.[q.id]?.value).filter((v): v is number => typeof v === 'number'); return ns.length ? (ns.reduce((a, b) => a + b, 0) / ns.length).toFixed(1) : null })() : null
        return (
          <div key={q.id} className="flex flex-col gap-2 rounded-card border border-border bg-card p-4">
            <p className="text-[15px] font-semibold">{i + 1}. {q.title}</p>
            <p className="text-[12px] text-muted-foreground">{texts.length} of {total} answered{avg ? ` · average ${avg}` : ''}</p>
            {counts && (
              <ul className="flex flex-col gap-1">
                {counts.map(c => (
                  <li key={c.label} className="flex items-center gap-2 text-[13px]">
                    <span className="w-48 shrink-0 truncate" title={c.label}>{c.label}</span>
                    <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-foreground" style={{ width: `${total ? (c.count / total) * 100 : 0}%` }} /></span>
                    <span className="w-8 shrink-0 text-right tabular-nums">{c.count}</span>
                  </li>
                ))}
              </ul>
            )}
            {(!counts || q.comment) && texts.length > 0 && (
              <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
                {texts.map((t, k) => {
                  const words = counts ? t.c : [t.v, t.c].filter(Boolean).join(' — ')
                  return words ? <li key={k} className="rounded-inner bg-muted/50 px-3 py-2 text-[13px]">{words}</li> : null
                })}
              </ul>
            )}
          </div>
        )
      })}
      {view === 'each' && (
        <ul className="flex flex-col gap-2">
          {responses.map(r => {
            const first = qs[0] ? answerText(r.answers?.[qs[0].id]) : ''
            return (
              <li key={r.id} className="rounded-card border border-border bg-card">
                <button type="button" className="flex min-h-12 w-full items-center gap-3 px-4 text-left" onClick={() => setOpen(o => (o === r.id ? null : r.id))}>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{first || 'Answer'}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">{when(r.submitted_at)}</span>
                </button>
                {open === r.id && (
                  <div className="flex flex-col gap-3 border-t border-border p-4">
                    {qs.map((q, i) => (
                      <div key={q.id} className="flex flex-col gap-0.5">
                        <p className="text-[12px] font-semibold text-muted-foreground">{i + 1}. {q.title}</p>
                        <p className="text-[14px]">{answerText(r.answers?.[q.id]) || <span className="text-muted-foreground">—</span>}</p>
                        {r.answers?.[q.id]?.comment && <p className="text-[13px] text-muted-foreground">{q.comment}: {r.answers[q.id].comment}</p>}
                      </div>
                    ))}
                    <button type="button" onClick={() => onDelete(r.id)} className="w-fit text-[12px] text-muted-foreground underline underline-offset-4">Remove this answer</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
