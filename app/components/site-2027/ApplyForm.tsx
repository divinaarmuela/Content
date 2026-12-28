'use client'
import { useState } from 'react'
import { visitUtm, readFirstVisit } from '@/app/lib/utm-core'

/**
 * THE Q1 2027 APPLICATION (the owner's handoff, 28 Dec 2026): four steps, a live summary, and the contact details the
 * handoff left out; without them nobody could be called back. It goes through the site's one public form route,
 * /api/submit, so it lands in Leads like every other enquiry.
 */
const STEPS = [
  { key: 'category', q: 'Category', opts: ['Hospitality & Events', 'Health & Clinics', 'Luxury & Lifestyle', 'Retail & Ecommerce', 'Professional Services'] },
  { key: 'investment', q: 'Monthly Investment', note: '(ex GST)', opts: ['$4.5k to $6k', '$6k to $10k', '$10k+', 'Under $4.5k'] },
  { key: 'outcome', q: 'Primary 2027 Outcome', opts: ['More bookings & enquiries', 'Brand authority & positioning', 'Launch a product or location', 'Scale paid media returns'] },
  { key: 'start', q: 'Target Start Month', opts: ['January 2027', 'February 2027', 'March 2027', 'Q2 2027 or later'] },
] as const
type Key = (typeof STEPS)[number]['key']
const LABEL: Record<Key, string> = { category: 'Category', investment: 'Monthly Investment', outcome: 'Primary 2027 Outcome', start: 'Target Start' }

export default function ApplyForm() {
  const [pick, setPick] = useState<Record<Key, string | null>>({ category: null, investment: null, outcome: null, start: null })
  const [f, setF] = useState({ fname: '', lname: '', email: '', phone: '', biz: '' })
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const n = Object.values(pick).filter(Boolean).length
  const low = pick.investment === 'Under $4.5k'
  const done = n === 4
  const ready = done && f.fname.trim() && f.lname.trim() && f.email.trim() && f.phone.trim() && f.biz.trim()

  async function submit() {
    if (!ready || state === 'sending') return
    setState('sending'); setMsg('')
    try {
      const res = await fetch('/api/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])),
          // ON LEADS (checked 28 Dec 2026): `model` reads as "Service" there, so the category rides with the goal in
          // Needs ("More bookings & enquiries · Health & Clinics"); Budget and Timeline are their own columns
          model: null,
          need: [pick.outcome, pick.category].filter(Boolean).join(' · '),
          budget: `${pick.investment} ex GST / month`,
          timeline: pick.start,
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

  const field = (k: keyof typeof f, ph: string, type = 'text', full = false) => (
    <input className={full ? 'full' : undefined} type={type} placeholder={ph} aria-label={ph} value={f[k]}
      onChange={e => setF(s => ({ ...s, [k]: e.target.value }))} disabled={state === 'sent'} />
  )

  return (
    <div className="wizard">
      <div className="wiz-steps">
        <div className="eyebrow">Your enquiry</div>
        <h3>Tell us about your brand.</h3>
        <p className="lead">Select one option in each step. Your summary updates as you go.</p>
        {STEPS.map((s, i) => (
          <div className="step" key={s.key}>
            <div className="q"><b>[ Step 0{i + 1} ]</b>{s.q}{'note' in s && <span style={{ fontWeight: 400, color: 'var(--muted)', fontSize: 13 }}>{s.note}</span>}</div>
            <div className="chips">
              {s.opts.map(o => (
                <button type="button" key={o} className={`chip${pick[s.key] === o ? ' sel' : ''}`} onClick={() => setPick(p => ({ ...p, [s.key]: o }))}>{o}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <aside className="summary">
        <div className="eyebrow">Enquiry Preview</div>
        <h3>Your Q1 2027 summary</h3>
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
        {done && (
          <div className="form-fields">
            {field('fname', 'First name')}{field('lname', 'Last name')}
            {field('email', 'Email', 'email', true)}{field('phone', 'Phone', 'tel')}{field('biz', 'Business name')}
          </div>
        )}
        <button type="button" className="btn btn-light" onClick={submit} disabled={!ready || state === 'sending' || state === 'sent'}>
          {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Application sent' : 'Submit Application ↗'}
        </button>
        {msg && <p className={`form-msg${state === 'error' ? ' err' : ''}`}>{msg}</p>}
      </aside>
    </div>
  )
}
