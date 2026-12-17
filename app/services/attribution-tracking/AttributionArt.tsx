'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type PointerEvent } from 'react'

/**
 * The six attribution graphics (the owner, 17 Dec 2026), drawn the way the best product sites draw theirs: Linear
 * shows its real interface instead of illustrations, Stripe builds its graphics in code with soft light and subtle
 * motion. So each graphic is a crafted piece of an attribution dashboard, carrying the owner's own figures, in MD's
 * dark look with MD blue, laid out as a bento grid. Motion tells each story once it scrolls in: the credit moves
 * between channels, the click becomes events, light runs through the stack, two claimed sales merge into one, leads
 * light up by quality, the funnel counts down. Reduced motion shows the finished state.
 * Hover: a cursor spotlight on each card (after React Bits' "Spotlight Card").
 */

const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties

/** adds `in` to the card when it scrolls into view (once); `still` under reduced motion */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [state, setState] = useState<'idle' | 'in' | 'still'>('idle')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setState('still'); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setState('in'); io.disconnect() } }, { threshold: 0.3 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, state] as const
}

/** a number that counts up from 0 once its card is in view */
function Count({ to, on, prefix = '', suffix = '', decimals = 0, delay = 0, dur = 1.1 }: { to: number; on: 'idle' | 'in' | 'still'; prefix?: string; suffix?: string; decimals?: number; delay?: number; dur?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const fmt = (v: number) => `${prefix}${v.toLocaleString('en-AU', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (on === 'still') { el.textContent = fmt(to); return }
    if (on !== 'in') return
    let raf = 0
    const start = performance.now() + delay * 1000
    const step = (now: number) => {
      const k = Math.min(Math.max((now - start) / (dur * 1000), 0), 1)
      el.textContent = fmt(to * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  return <span ref={ref} className="ui-num">{fmt(on === 'idle' ? 0 : to)}</span>
}

function Card({ className = '', title, body, ui }: { className?: string; title: string; body: string; ui: (on: 'idle' | 'in' | 'still') => ReactNode }) {
  const [ref, on] = useReveal<HTMLElement>()
  return (
    <article ref={ref} className={`bx ${className} bx-${on}`} onPointerMove={spot}>
      <div className="bx-ui">{ui(on)}</div>
      <div className="bx-copy">
        <h3>{title}</h3>
        <p>{body}</p>
      </div>
    </article>
  )
}

function spot(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}

/* 01 · One purchase, three ways to assign credit */
const MODELS = [
  { name: 'First touch', split: [100, 0, 0] },
  { name: 'Last touch', split: [0, 0, 100] },
  { name: 'Equal share', split: [33.34, 33.33, 33.33] },
]
function CreditUI({ on }: { on: 'idle' | 'in' | 'still' }) {
  const [m, setM] = useState(0)
  useEffect(() => {
    if (on === 'still') { setM(2); return }
    if (on !== 'in') return
    const id = setInterval(() => setM(v => (v + 1) % 3), 2800)
    return () => clearInterval(id)
  }, [on])
  const chans = [['Meta ad', 'Day 1', 'c-meta'], ['Google search', 'Day 3', 'c-google'], ['Email', 'Day 5', 'c-email']] as const
  return (
    <div className="ui ui-credit">
      <div className="ui-head"><span>$300 order · credit by model</span></div>
      <ol className="ui-path">
        {chans.map(([n, day, c], i) => <li key={n} className={`ui-chip ${c}`} style={d(0.1 + i * 0.15)}><small>{day}</small>{n}</li>)}
        <li className="ui-chip c-buy" style={d(0.55)}><small>Day 5</small>Purchase $300</li>
      </ol>
      <div className="ui-seg" role="tablist" aria-label="Attribution model">
        {MODELS.map((x, i) => <button key={x.name} role="tab" aria-selected={m === i} className={m === i ? 'on' : ''} onClick={() => setM(i)}>{x.name}</button>)}
        <span className="ui-seg-pill" style={{ transform: `translateX(${m * 100}%)` }} />
      </div>
      <div className="ui-rows">
        {chans.map(([n, , c], i) => {
          const pct = MODELS[m].split[i]
          return (
            <div key={n} className="ui-row">
              <span className="ui-row-n">{n.split(' ')[0]}</span>
              <span className="ui-bar"><span className={`ui-fill ${c}`} style={{ width: `${on === 'idle' ? 0 : pct}%` }} /></span>
              <span className="ui-num ui-row-v">${Math.round((pct / 100) * 300)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* 02 · How a click becomes a tracked conversion */
function ClickUI({ on }: { on: 'idle' | 'in' | 'still' }) {
  const events = [['page_view', 'Landing page opened', '0:00'], ['view_item', 'Product explored', '0:42'], ['begin_checkout', 'Basket ready', '3:15'], ['purchase', 'Order confirmed · $300', '4:02']]
  return (
    <div className="ui ui-click">
      <div className="ui-url"><span className="ui-dim">store.example/summer?</span><b style={d(0.2)}>utm_source=meta</b><b style={d(0.4)}>&amp;utm_campaign=summer</b><b style={d(0.6)}>&amp;utm_content=video_a</b></div>
      <ol className="ui-log">
        {events.map(([e, t, ts], i) => (
          <li key={e} className={i === 3 ? 'hot' : ''} style={d(0.9 + i * 0.35)}>
            <code>{e}</code><span>{t}</span><time>{ts}</time>
          </li>
        ))}
      </ol>
      <dl className="ui-record" style={d(2.5)}>
        <div><dt>Source</dt><dd>meta</dd></div>
        <div><dt>Campaign</dt><dd>summer</dd></div>
        <div><dt>Creative</dt><dd>video_a</dd></div>
        <div><dt>Value</dt><dd><Count on={on} to={300} prefix="AUD " delay={2.6} /></dd></div>
      </dl>
    </div>
  )
}

/* 03 · The stack, connected: light runs from the channels to the dashboard */
function StackUI() {
  return (
    <div className="ui ui-stack">
      <div className="ui-nodes ui-n4">{['Paid ads', 'Organic search', 'Email & SMS', 'Referrals'].map((t, i) => <span key={t} className="ui-node" style={d(0.1 + i * 0.1)}>{t}</span>)}</div>
      <svg className="ui-wire" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
        {[50, 150, 250, 350].map(x => <path key={x} d={`M${x},0 C${x},22 200,18 200,40`} />)}
        {[50, 150, 250, 350].map((x, i) => <path key={`l${x}`} className="ui-light" d={`M${x},0 C${x},22 200,18 200,40`} style={d(i * 0.4)} />)}
      </svg>
      <div className="ui-nodes"><span className="ui-node ui-node-strong" style={d(0.6)}>Website or landing page<small>Consent and permitted interactions</small></span></div>
      <svg className="ui-wire" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M200,0 C200,22 100,18 100,40" /><path d="M200,0 C200,22 300,18 300,40" />
        <path className="ui-light" d="M200,0 C200,22 100,18 100,40" style={d(1.6)} /><path className="ui-light" d="M200,0 C200,22 300,18 300,40" style={d(1.8)} />
      </svg>
      <div className="ui-nodes ui-n2">
        <span className="ui-node" style={d(0.8)}>Browser tracking<small>GTM, GA4, Meta Pixel</small></span>
        <span className="ui-node" style={d(0.9)}>Business systems<small>Store, CRM, Meta CAPI</small></span>
      </div>
      <svg className="ui-wire" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
        <path d="M100,0 C100,22 200,18 200,40" /><path d="M300,0 C300,22 200,18 200,40" />
        <path className="ui-light" d="M100,0 C100,22 200,18 200,40" style={d(2.6)} /><path className="ui-light" d="M300,0 C300,22 200,18 200,40" style={d(2.8)} />
      </svg>
      <div className="ui-nodes"><span className="ui-node ui-node-blue" style={d(1.1)}>Custom reporting dashboard<small>Conversions, channels, campaigns, lead quality</small></span></div>
    </div>
  )
}

/* 04 · Two reports, one actual purchase */
function ReportsUI({ on }: { on: 'idle' | 'in' | 'still' }) {
  return (
    <div className="ui ui-reports">
      <div className="ui-claims">
        <div className="ui-claim c-meta" style={d(0.1)}><small>Meta Ads</small><b>1 purchase</b><span>$300 reported</span></div>
        <div className="ui-claim c-google" style={d(0.25)}><small>Google Ads</small><b>1 purchase</b><span>$300 reported</span></div>
      </div>
      <div className="ui-sum" style={d(0.8)}><span>Add the reports</span><s><Count on={on} to={600} prefix="$" delay={0.8} /> · 2 purchases</s></div>
      <div className="ui-truth" style={d(1.6)}><span>Your store, order DEMO-1042</span><b>1 actual purchase · $300</b></div>
      <div className="ui-dedupe" style={d(2.3)}>
        <span><code>Pixel</code> purchase · DEMO-1042</span>
        <span><code>CAPI</code> purchase · DEMO-1042</span>
        <em>Same name and ID: counted once</em>
      </div>
    </div>
  )
}

/* 05 · The cheapest lead is not always the best lead: every dot is a lead, blue ones qualified */
function LeadsUI({ on }: { on: 'idle' | 'in' | 'still' }) {
  const col = (name: string, leads: number, q: number, per: string, cpq: number, win: boolean, base: number) => (
    <div className={`ui-lead${win ? ' win' : ''}`}>
      <div className="ui-lead-h"><b>{name}</b><small>$600 spend</small></div>
      <div className="ui-dots" aria-label={`${leads} leads, ${q} qualified`}>
        {Array.from({ length: leads }, (_, i) => <i key={i} className={i < q ? 'q' : ''} style={d(base + i * 0.03)} />)}
      </div>
      <dl>
        <div><dt>Leads</dt><dd><Count on={on} to={leads} delay={base} /> <small>{per} each</small></dd></div>
        <div><dt>Qualified</dt><dd><Count on={on} to={q} delay={base + 0.4} /></dd></div>
        <div className="big"><dt>Per qualified lead</dt><dd><Count on={on} to={cpq} prefix="$" decimals={2} delay={base + 0.8} /></dd></div>
      </dl>
    </div>
  )
  return (
    <div className="ui ui-leads">
      {col('Meta Ads', 30, 6, '$20', 100, false, 0.2)}
      {col('Google Ads', 15, 9, '$40', 66.67, true, 0.5)}
    </div>
  )
}

/* 06 · Where customers drop off */
function FunnelUI({ on }: { on: 'idle' | 'in' | 'still' }) {
  const steps = [['Website visitors', 1000, null], ['Product or service viewed', 400, '60% left'], ['Enquiry or checkout started', 120, '70% left'], ['Enquiry or checkout completed', 60, '50% left'], ['Paid customer', 30, '50% left']] as const
  return (
    <div className="ui ui-funnel">
      {steps.map(([t, n, lost], i) => (
        <div key={t} className="ui-step" style={d(0.15 + i * 0.25)}>
          {lost && <span className="ui-lost">{lost}</span>}
          <div className={`ui-stepbar${i === 4 ? ' hot' : ''}`} style={{ '--w': `${[100, 78, 60, 48, 38][i]}%` } as CSSProperties}>
            <span>{t}</span><b><Count on={on} to={n} delay={0.15 + i * 0.25} /></b>
          </div>
        </div>
      ))}
      <p className="ui-result" style={d(1.6)}><b><Count on={on} to={3} suffix="%" delay={1.6} /></b> of visitors became paying customers</p>
    </div>
  )
}

export default function AttributionArt() {
  return (
    <div className="bento">
      <Card className="b-credit" title="One purchase. Three ways to assign credit." body="The same $300 order lands on Meta, on email, or a third on each, depending on the model. First touch and equal share are teaching examples, not current GA4 options." ui={on => <CreditUI on={on} />} />
      <Card className="b-click" title="How a click becomes a tracked conversion." body="The campaign link tags the click, the site records each step, and the purchase lands with its source, campaign and creative. Where consent and platform access permit." ui={on => <ClickUI on={on} />} />
      <Card className="b-stack" title="Your marketing and tracking stack, connected." body="Each system captures part of the journey. Search Console and Microsoft Clarity add search and on-site behaviour." ui={() => <StackUI />} />
      <Card className="b-reports" title="Two reports. One actual purchase." body="Platforms can each claim the same sale, and the same event can arrive twice. We reconcile both against what actually happened." ui={on => <ReportsUI on={on} />} />
      <Card className="b-leads" title="The cheapest lead is not always the best lead." body="Same spend. Meta brings twice the leads; Google brings more qualified ones, for less each. Illustrative data; qualified criteria are agreed with you." ui={on => <LeadsUI on={on} />} />
      <Card className="b-funnel" title="Where are your customers dropping off?" body="Track the move from visitor to paying customer, so you know which step to fix first. Illustrative funnel; real paths vary." ui={on => <FunnelUI on={on} />} />
    </div>
  )
}
