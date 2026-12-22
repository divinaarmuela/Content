'use client'
import { useState } from 'react'
import type { Answers, Question } from '../../lib/forms-core'

/**
 * A FORM BEING ANSWERED (22 Dec 2026): the public link's page, and the builder's preview (`preview` = nothing is sent).
 */
export default function FormFill({ token, title, description, questions, preview = false }: {
  token: string; title: string; description: string | null; questions: Question[]; preview?: boolean
}) {
  const [answers, setAnswers] = useState<Answers>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  const set = (id: string, patch: Partial<Answers[string]>) => {
    setAnswers(a => ({ ...a, [id]: { ...(a[id] ?? { value: null }), ...patch } }))
    setErrors(e => { if (!e[id]) return e; const n = { ...e }; delete n[id]; return n })
  }

  const send = async () => {
    if (preview) return
    setSending(true); setFailed(null)
    try {
      const r = await fetch(`/api/f/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers }) })
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setDone(true); window.scrollTo({ top: 0, behavior: 'smooth' }); return }
      if (j.errors) {
        setErrors(j.errors)
        const first = questions.find(q => j.errors[q.id])
        if (first) document.getElementById(`fq-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setFailed('Some answers need another look.')
      } else setFailed(j.error ?? 'Your answers could not be sent. Try again.')
    } catch { setFailed('Your answers could not be sent. Check your connection and try again.') } finally { setSending(false) }
  }

  if (done) return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-border bg-card px-6 py-16 text-center">
      <p className="text-[24px] font-semibold">Thank you</p>
      <p className="max-w-md text-[15px] text-muted-foreground">Your answers have been sent to MD Media.</p>
    </div>
  )

  const box = 'w-full rounded-inner border border-border bg-background px-3 py-2.5 text-[15px] outline-none focus:border-foreground'
  return (
    <form className="flex flex-col gap-5" onSubmit={e => { e.preventDefault(); void send() }}>
      <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-6">
        <h1 className="text-[26px] font-semibold leading-tight">{title}</h1>
        {description && <p className="whitespace-pre-line text-[15px] text-muted-foreground">{description}</p>}
        {questions.some(q => q.required) && <p className="text-[12px] text-muted-foreground"><span className="text-red-600">*</span> needs an answer</p>}
      </div>
      {questions.map((q, i) => {
        const a = answers[q.id]
        const err = errors[q.id]
        return (
          <fieldset key={q.id} id={`fq-${q.id}`} className={`flex flex-col gap-3 rounded-card border bg-card p-5 ${err ? 'border-red-500' : 'border-border'}`}>
            <legend className="sr-only">{q.title}</legend>
            <p className="text-[16px] font-medium leading-snug">{i + 1}. {q.title}{q.required && <span className="text-red-600"> *</span>}</p>
            {q.type === 'short' && <input className={box} value={typeof a?.value === 'string' ? a.value : ''} onChange={e => set(q.id, { value: e.target.value })} maxLength={500} aria-label={q.title} />}
            {q.type === 'long' && <textarea className={`${box} min-h-28`} value={typeof a?.value === 'string' ? a.value : ''} onChange={e => set(q.id, { value: e.target.value })} maxLength={5000} aria-label={q.title} />}
            {q.type === 'scale' && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.title}>
                  {Array.from({ length: (q.max ?? 5) - (q.min ?? 1) + 1 }, (_, k) => (q.min ?? 1) + k).map(n => (
                    <button key={n} type="button" role="radio" aria-checked={a?.value === n} onClick={() => set(q.id, { value: n })}
                      className={`h-11 min-w-11 rounded-full border px-3 text-[15px] font-semibold ${a?.value === n ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`}>{n}</button>
                  ))}
                </div>
                {(q.minLabel || q.maxLabel) && <div className="flex justify-between text-[12px] text-muted-foreground"><span>{q.minLabel}</span><span>{q.maxLabel}</span></div>}
              </div>
            )}
            {q.type === 'choice' && (
              <div className="flex flex-col gap-1" role="radiogroup" aria-label={q.title}>
                {(q.options ?? []).map(o => (
                  <label key={o} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-inner px-2 hover:bg-muted">
                    <input type="radio" name={q.id} className="h-5 w-5 accent-foreground" checked={a?.value === o} onChange={() => set(q.id, { value: o })} />
                    <span className="text-[15px]">{o}</span>
                  </label>
                ))}
              </div>
            )}
            {q.type === 'checkbox' && (
              <div className="flex flex-col gap-1">
                {q.maxPicks ? <p className="text-[12px] text-muted-foreground">Pick up to {q.maxPicks}</p> : null}
                {(q.options ?? []).map(o => {
                  const picked = Array.isArray(a?.value) ? a!.value as string[] : []
                  const on = picked.includes(o)
                  const full = !!q.maxPicks && picked.length >= q.maxPicks && !on
                  return (
                    <label key={o} className={`flex min-h-11 items-center gap-3 rounded-inner px-2 ${full ? 'opacity-50' : 'cursor-pointer hover:bg-muted'}`}>
                      <input type="checkbox" className="h-5 w-5 accent-foreground" checked={on} disabled={full}
                        onChange={e => set(q.id, { value: e.target.checked ? [...picked, o] : picked.filter(x => x !== o) })} />
                      <span className="text-[15px]">{o}</span>
                    </label>
                  )
                })}
              </div>
            )}
            {q.comment && (
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] text-muted-foreground">{q.comment}</span>
                <textarea className={`${box} min-h-20`} value={a?.comment ?? ''} onChange={e => set(q.id, { comment: e.target.value })} maxLength={5000} />
              </label>
            )}
            {err && <p className="text-[13px] font-medium text-red-600" role="alert">{err}</p>}
          </fieldset>
        )
      })}
      {failed && <p className="text-[14px] font-medium text-red-600" role="alert">{failed}</p>}
      <button type="submit" disabled={sending || preview}
        className="inline-flex min-h-12 w-fit items-center rounded-full bg-foreground px-8 text-[15px] font-semibold text-background hover:bg-foreground/90 disabled:opacity-50">
        {preview ? 'Send (preview only)' : sending ? 'Sending…' : 'Send'}
      </button>
    </form>
  )
}
