'use client'
import { useMemo, useState } from 'react'
import BrandBackdrop from '../BrandBackdrop'
import type { Answers, Question } from '../../lib/forms-core'

/**
 * A FORM BEING ANSWERED (22 Dec 2026), in the DISCOVERY FORM'S LOOK (the owner: "look at the design we had the forms";
 * app/intake/[token] with `discovery`): ink ground, the brand backdrop, the logo in the middle of a docked bar with the
 * count and a progress line, filled fields and chips. `preview` = the builder's preview: nothing is sent.
 */

const FIELD =
  'w-full rounded-lg border border-cream/20 bg-cream/[0.06] px-4 py-3.5 ' +
  'font-lamah text-base leading-relaxed text-cream placeholder:text-cream-dim/50 ' +
  'transition-colors focus:border-cream/60 focus:bg-cream/[0.09] focus:outline-none disabled:opacity-50'
const LABEL = 'block font-lamam text-[10px] uppercase tracking-widest text-cream-dim'
const CHIP = 'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-2 font-lamah text-base transition-colors disabled:opacity-40'
const CHIP_ON = 'border-cream bg-cream text-ink font-medium'
const CHIP_OFF = 'border-cream/20 bg-cream/[0.06] text-cream-dim hover:border-cream/50 hover:bg-cream/10 hover:text-cream'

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
  const answered = useMemo(() => questions.filter(q => { const v = answers[q.id]?.value; return v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0) }).length, [answers, questions])
  const pct = questions.length ? Math.round((answered / questions.length) * 100) : 0

  const send = async () => {
    if (preview) return
    setSending(true); setFailed(null)
    try {
      const r = await fetch(`/api/f/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers }) })
      const j = await r.json().catch(() => ({}))
      if (r.ok) { setDone(true); window.scrollTo({ top: 0 }); return }
      if (j.errors) {
        setErrors(j.errors)
        const first = questions.find(q => j.errors[q.id])
        if (first) document.getElementById(`fq-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setFailed('Some answers need another look.')
      } else setFailed(j.error ?? 'Your answers could not be sent. Try again.')
    } catch { setFailed('Your answers could not be sent. Check your connection and try again.') } finally { setSending(false) }
  }

  const reset = <style>{`:where(.form-disc) :where(*,::before,::after){border-width:0;border-style:solid}:where(.form-disc) :where(ul,ol){list-style:none;margin:0;padding:0}:where(.form-disc) :where(button){padding:0;border-radius:0;appearance:none}`}</style>

  if (done) return (
    <div className="form-disc relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-ink px-6 py-16 text-cream [&>*:not([aria-hidden])]:relative [&>*:not([aria-hidden])]:z-10">
      {reset}
      <BrandBackdrop fixed />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/MDLogo-trim.png" alt="MD Media" className="mb-10 h-6 w-auto" />
      <h1 className="max-w-[18ch] text-center font-lamah text-[34px] font-medium leading-[1.1] tracking-[-0.03em] sm:text-[44px]">Thank you. This is with us now.</h1>
      <p className="mt-6 max-w-[46ch] text-center font-lamah text-[16px] leading-relaxed text-cream-dim">We read every answer. If you want to add anything, email us at hello@mdmmarketing.com.au.</p>
    </div>
  )

  return (
    <div className="form-disc relative min-h-screen bg-ink text-cream antialiased">
      {reset}
      <BrandBackdrop fixed />
      <header className="sticky top-0 z-30 border-b border-cream/15 bg-ink/70 backdrop-blur">
        <div className="relative mx-auto flex h-16 max-w-5xl items-center px-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/MDLogo-trim.png" alt="MD Media" className="absolute left-1/2 top-1/2 h-5 w-auto -translate-x-1/2 -translate-y-1/2" />
          <p className="ml-auto font-lamam text-[10px] uppercase tracking-widest tabular-nums text-cream-dim">{answered} / {questions.length}<span className="hidden sm:inline"> answered</span></p>
        </div>
        <div className="h-px w-full bg-cream/10"><div className="h-px bg-cream transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} /></div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-3xl px-6 py-12 sm:py-16">
        <p className={LABEL}>MD Media</p>
        <h1 className="mt-4 font-lamah text-[34px] font-medium leading-[1.05] tracking-[-0.03em] sm:text-[44px]">{title}</h1>
        {description && <p className="mt-5 max-w-[60ch] whitespace-pre-line font-lamah text-[16px] leading-relaxed text-cream-dim">{description}</p>}

        <form className="mt-12 flex flex-col gap-12" onSubmit={e => { e.preventDefault(); void send() }}>
          {questions.map((q, i) => {
            const a = answers[q.id]
            const err = errors[q.id]
            return (
              <fieldset key={q.id} id={`fq-${q.id}`} className="flex flex-col gap-4 border-t border-cream/15 pt-8">
                <legend className="sr-only">{q.title}</legend>
                <div>
                  <p className={LABEL}>Question {i + 1}{q.required ? ' · needs an answer' : ''}</p>
                  <p className="mt-2 font-lamah text-[20px] font-medium leading-snug tracking-[-0.01em] sm:text-[22px]">{q.title}</p>
                </div>
                {q.type === 'short' && <input className={FIELD} value={typeof a?.value === 'string' ? a.value : ''} onChange={e => set(q.id, { value: e.target.value })} maxLength={500} aria-label={q.title} />}
                {q.type === 'long' && <textarea rows={5} className={`${FIELD} resize-y`} value={typeof a?.value === 'string' ? a.value : ''} onChange={e => set(q.id, { value: e.target.value })} maxLength={5000} aria-label={q.title} />}
                {q.type === 'scale' && (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={q.title}>
                      {Array.from({ length: (q.max ?? 5) - (q.min ?? 1) + 1 }, (_, k) => (q.min ?? 1) + k).map(n => (
                        <button key={n} type="button" role="radio" aria-checked={a?.value === n} onClick={() => set(q.id, { value: n })}
                          className={`${CHIP} min-w-11 justify-center tabular-nums ${a?.value === n ? CHIP_ON : CHIP_OFF}`}>{n}</button>
                      ))}
                    </div>
                    {(q.minLabel || q.maxLabel) && <div className="flex max-w-xl justify-between font-lamam text-[10px] uppercase tracking-widest text-cream-faint"><span>{q.minLabel}</span><span>{q.maxLabel}</span></div>}
                  </div>
                )}
                {q.type === 'choice' && (
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={q.title}>
                    {(q.options ?? []).map(o => (
                      <button key={o} type="button" role="radio" aria-checked={a?.value === o} onClick={() => set(q.id, { value: a?.value === o ? null : o })}
                        className={`${CHIP} ${a?.value === o ? CHIP_ON : CHIP_OFF}`}>{o}</button>
                    ))}
                  </div>
                )}
                {q.type === 'checkbox' && (
                  <div className="flex flex-col gap-2">
                    {q.maxPicks ? <p className={LABEL}>Pick up to {q.maxPicks}</p> : null}
                    <div className="flex flex-wrap gap-2">
                      {(q.options ?? []).map(o => {
                        const picked = Array.isArray(a?.value) ? a!.value as string[] : []
                        const on = picked.includes(o)
                        const full = !!q.maxPicks && picked.length >= q.maxPicks && !on
                        return (
                          <button key={o} type="button" role="checkbox" aria-checked={on} disabled={full}
                            onClick={() => set(q.id, { value: on ? picked.filter(x => x !== o) : [...picked, o] })}
                            className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}>
                            <span className={on ? 'opacity-100' : 'opacity-30'}>{on ? '✓' : '+'}</span>{o}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
                {q.comment && (
                  <label className="mt-1 flex flex-col gap-2">
                    <span className={LABEL}>{q.comment}</span>
                    <textarea rows={3} className={`${FIELD} resize-y`} value={a?.comment ?? ''} onChange={e => set(q.id, { comment: e.target.value })} maxLength={5000} />
                  </label>
                )}
                {err && <p className="font-lamah text-[14px] font-medium text-[#E2725B]" role="alert">{err}</p>}
              </fieldset>
            )
          })}
          <div className="flex flex-col gap-4 border-t border-cream/15 pt-8">
            {failed && <p className="font-lamah text-[15px] font-medium text-[#E2725B]" role="alert">{failed}</p>}
            <button type="submit" disabled={sending || preview}
              // ONE SIZE THROUGH SENDING (22 Dec 2026, on a phone: the label shrinking to "Sending…" made the button jump)
              className="relative inline-flex min-h-12 w-full min-w-[220px] items-center justify-center whitespace-nowrap rounded-full bg-cream px-8 font-lamah text-[16px] font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-60 sm:w-fit">
              <span className={sending ? 'invisible' : ''}>{preview ? 'Send (preview only)' : 'Send my answers'}</span>
              {sending && <span className="absolute inset-0 flex items-center justify-center">Sending…</span>}
            </button>
          </div>
        </form>
      </main>
    </div>
  )
}
