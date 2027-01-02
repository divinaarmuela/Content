'use client'
import { useEffect, useState } from 'react'
import { visitUtm, readFirstVisit } from '@/app/lib/utm-core'
import { Q1_STEPS, openStartMonths, q1LeadFields } from '@/app/lib/q1-apply-core'

/**
 * THE Q1 2027 APPLICATION (the owner's handoff, 28 Dec 2026): four steps, a live summary, and the contact details the
 * handoff left out; without them nobody could be called back. It goes through the site's one public form route,
 * /api/submit, so it lands in Leads like every other enquiry.
 */
const STEPS = Q1_STEPS
type Key = (typeof STEPS)[number]['key']
const LABEL: Record<Key, string> = { category: 'Category', investment: 'Monthly Investment', outcome: 'Primary 2027 Outcome', start: 'Target Start' }

export default function ApplyForm() {
  const [pick, setPick] = useState<Record<Key, string | null>>({ category: null, investment: null, outcome: null, start: null })
  const [f, setF] = useState({ fname: '', lname: '', email: '', phone: '', biz: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  // the page is built ahead of time, so the months are worked out again in the visitor's browser
  const [months, setMonths] = useState<readonly string[]>(() => openStartMonths(new Date('2027-01-15T00:00:00Z')))
  useEffect(() => { setMonths(openStartMonths(new Date())) }, [])
  const n = Object.values(pick).filter(Boolean).length
  const low = pick.investment === 'Under $4.5k'
  const done = n === 4
  const details = Object.values(f).every(v => v.trim())
  const ready = done && f.fname.trim() && f.lname.trim() && f.email.trim() && f.phone.trim() && f.biz.trim()

  async function submit() {
    if (!ready || state === 'sending') return
    setState('sending'); setMsg('')
    try {
      const res = await fetch('/api/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])),
          // ON LEADS: the same columns the website chat fills (q1-apply-core)
          ...q1LeadFields(pick as Record<'category' | 'investment' | 'outcome' | 'start', string>),
          // the ad, first visit and page, as the contact form sends them — a lead from an ad keeps its campaign
          utm: visitUtm(), first_visit: readFirstVisit(), page: window.location.pathname,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'That did not go through. Try again in a moment.')
      setState('sent'); setMsg('Thank you. Our team will be in touch to arrange a strategy call.')
    } catch (e) {
      setState('error'); setMsg(e instanceof Error ? e.message : 'That did not go through. Try again in a moment.')
    }
  }

  const field = (k: keyof typeof f, label: string, auto: string, type = 'text', full = false) => (
    <label className={full ? 'full' : undefined}>{label}
      <input type={type} autoComplete={auto} value={f[k]}
        onChange={e => setF(s => ({ ...s, [k]: e.target.value }))} disabled={state === 'sent'} />
    </label>
  )

  return (
    <div className="wizard" id="apply">
      <div className="wiz-steps">
        <div className="eyebrow">Your enquiry</div>
        <h3>Tell us about your brand.</h3>
        <p className="lead">Four quick taps, then your contact details.</p>
        <div className="wiz-prog" role="progressbar" aria-label="Application progress" aria-valuemin={0} aria-valuemax={5} aria-valuenow={n + (details ? 1 : 0)}>
          {[...STEPS.map(s => !!pick[s.key]), !!details].map((on, i) => <i key={i} className={on ? 'on' : undefined} />)}
          <span>{n + (details ? 1 : 0)} of 5 done</span>
        </div>
        {STEPS.map((s, i) => (
          <div className="step" key={s.key}>
            <div className="q"><b>[ Step 0{i + 1} ]</b>{s.q}{'note' in s && <span style={{ fontWeight: 400, color: 'var(--muted)', fontSize: 13 }}>{s.note}</span>}</div>
            <div className="chips">
              {(s.key === 'start' ? months : s.opts as readonly string[]).map(o => (
                <button type="button" key={o} aria-pressed={pick[s.key] === o} className={`chip${pick[s.key] === o ? ' sel' : ''}`} onClick={() => setPick(p => ({ ...p, [s.key]: o }))}>{o}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <aside className="summary">
        <div className="eyebrow sum-head">Enquiry Preview</div>
        <h3 className="sum-head">Your Q1 2027 summary</h3>
        <div className="sum-list">
          {STEPS.map(s => (
            <div key={s.key}><small>{LABEL[s.key]}</small>
              <span className={pick[s.key] ? undefined : 'empty'}>{pick[s.key] ?? 'Not selected'}</span></div>
          ))}
        </div>
        <div className={`verdict${low ? ' bad' : done ? ' good' : ''}`}>
          {low
            ? <><b>Thank you for your enquiry</b>Our monthly partnerships start at $4,500 ex GST. Leave your details if you&apos;d like us to share our Q1 project availability.</>
            : done
              ? <><b>A strong fit for Q1 2027</b>Leave your details and our team will be in touch to arrange a strategy call.</>
              : <><b>{n === 0 ? 'Complete the four steps' : `${n} of 4 steps complete`}</b>We&apos;ll confirm whether a Q1 2027 partnership is the right next step.</>}
        </div>
        <p className="ff-head">Your contact details</p>
        <div className="form-fields">
          {field('fname', 'First name', 'given-name')}{field('lname', 'Last name', 'family-name')}
          {field('email', 'Email', 'email', 'email', true)}{field('phone', 'Phone', 'tel', 'tel')}{field('biz', 'Business name', 'organization')}
        </div>
        <button type="button" className="btn btn-light" onClick={submit} disabled={!ready || state === 'sending' || state === 'sent'}>
          {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Application sent' : 'Submit Application →'}
        </button>
        {!ready && state === 'idle' && <p className="form-msg">{done ? 'Fill in your contact details to send it.' : details ? 'Choose an option in every step to send it.' : 'Choose an option in every step and add your contact details to send it.'}</p>}
        {msg && <p className={`form-msg${state === 'error' ? ' err' : ''}`}>{msg}</p>}
      </aside>
    </div>
  )
}
