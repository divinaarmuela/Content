'use client'

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

/**
 * The six attribution graphics the owner sent (17 Dec 2026, "i need animation for this … six", then "make sure that
 * thing u create is like the image", "not this lines and stuff" and "these are not md colors"). Each panel is its
 * graphic's own layout, words and numbers, built in HTML so it stays sharp and readable, in the site's dark look with
 * MD blue, and animated: it plays through once when it scrolls into view. Reduced motion shows the finished panel.
 */

/** delay in seconds, as a CSS variable the keyframes read */
const d = (s: number) => ({ '--d': `${s}s` }) as CSSProperties
const w = (pct: number) => ({ '--w': `${pct}%` }) as CSSProperties

function Panel({ title, sub, foot, children }: { title: string; sub: string; foot: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.classList.add('at-in', 'at-still'); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add('at-in'); io.disconnect() } }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} className="at-panel">
      <h3 className="at-title">{title}</h3>
      <p className="at-sub">{sub}</p>
      <div className="at-body">{children}</div>
      <p className="at-foot">{foot}</p>
    </div>
  )
}

/* 01 */
function Credit() {
  const days = [
    ['Day 1', 'Meta ad click', 'Discovers the store', 'at-meta'],
    ['Day 3', 'Google search click', 'Compares the options', 'at-google'],
    ['Day 5', 'Email click', 'Returns to the store', 'at-email'],
    ['Day 5', 'Purchase', '$300 order', 'at-buy'],
  ] as const
  return (
    <Panel title="One purchase. Three ways to assign credit." sub="An attribution model determines how credit is allocated across eligible marketing touchpoints." foot="Teaching examples: first touch and equal share are not current GA4 options. The order stays $300.">
      <ol className="at-journey">
        {days.map(([day, t, s, tone], i) => (
          <li key={t} className="at-card at-pop" style={d(0.2 + i * 0.25)}>
            <span className={`at-tag ${tone}`}>{day}</span>
            <b>{t}</b>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <div className="at-models">
        <p className="at-label">Model</p>
        <p className="at-label">Credit allocated to the same $300 order</p>
        <div className="at-model"><b>First touch</b><span>All credit to Meta</span></div>
        <div className="at-bars"><span className="at-bar at-meta at-grow" style={d(1.4)}>$300</span></div>
        <div className="at-model"><b>Last touch</b><span>All credit to email</span></div>
        <div className="at-bars"><span className="at-bar at-email at-grow" style={d(1.8)}>$300</span></div>
        <div className="at-model"><b>Equal share</b><span>One third to each click</span></div>
        <div className="at-bars">
          <span className="at-bar at-meta at-grow" style={d(2.2)}>$100</span>
          <span className="at-bar at-google at-grow" style={d(2.4)}>$100</span>
          <span className="at-bar at-email at-grow" style={d(2.6)}>$100</span>
        </div>
      </div>
      <p className="at-legend at-pop" style={d(2.9)}><i className="at-meta" />Meta<i className="at-google" />Google<i className="at-email" />Email</p>
    </Panel>
  )
}

/* 02 */
function Click() {
  const steps = [['Page view', 'Landing page opened'], ['Product view', 'Product explored'], ['Checkout started', 'Basket ready'], ['Purchase', 'Order confirmed']]
  const record = [['Event', 'purchase'], ['Order ID', 'DEMO-1042'], ['Value', 'AUD 300'], ['Source', 'meta'], ['Campaign', 'summer'], ['Creative', 'video_a']]
  return (
    <Panel title="How does a click become a tracked conversion?" sub="From the first click to the event record, follow the information that connects marketing to an action." foot="Example record only. Attribution data is captured and connected where consent, platform access and matching permit.">
      <div className="at-cols3">
        <div className="at-card at-pop" style={d(0.2)}>
          <p className="at-label">01 · Marketing click</p>
          <div className="at-ad"><b>MD Demo Store</b><strong>Find your next favourite.</strong><span className="at-btn">Shop now</span></div>
          <b className="at-h">Campaign link</b>
          <pre className="at-code">{'utm_source=meta\nutm_medium=paid_social\nutm_campaign=summer\nutm_content=video_a'}</pre>
          <span className="at-small">Example campaign URL parameters</span>
        </div>
        <span className="at-arrow at-pop" style={d(0.7)}>→</span>
        <div className="at-card at-pop" style={d(0.9)}>
          <p className="at-label">02 · Website action</p>
          <p className="at-url">● store.example / checkout</p>
          <ol className="at-steps">
            {steps.map(([t, s], i) => <li key={t} className="at-step" style={d(1.2 + i * 0.35)}><b>{t}</b><span>{s}</span></li>)}
          </ol>
          <p className="at-hi at-pop" style={d(2.7)}>Purchase event · $300</p>
        </div>
        <span className="at-arrow at-pop" style={d(2.9)}>→</span>
        <div className="at-card at-pop" style={d(3.1)}>
          <p className="at-label">03 · Event record</p>
          <b className="at-h at-big">Conversion captured</b>
          <dl className="at-record">
            {record.map(([k, v], i) => <div key={k} className="at-pop" style={d(3.3 + i * 0.15)}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          <p className="at-soft at-pop" style={d(4.3)}>Available in unified reporting</p>
        </div>
      </div>
    </Panel>
  )
}

/* 03 */
function Stack() {
  return (
    <Panel title="Your marketing and tracking stack, connected." sub="The website and business systems capture different pieces of the customer journey." foot="Conceptual setup. Search Console and Microsoft Clarity can add separate search and website-behaviour insights.">
      <div className="at-flow">
        <div className="at-row4">
          {['Paid ads', 'Organic search', 'Email & SMS', 'Referrals'].map((t, i) => <span key={t} className="at-chip at-pop" style={d(0.2 + i * 0.15)}>{t}</span>)}
        </div>
        <span className="at-down at-pop" style={d(0.9)}>↓</span>
        <div className="at-node at-dark at-pop" style={d(1.1)}><b>Website or landing page</b><span>Consent and permitted interactions</span></div>
        <span className="at-down at-pop" style={d(1.5)}>↓ ↓</span>
        <div className="at-row2">
          <div className="at-card at-pop" style={d(1.7)}><b className="at-h">Browser tracking</b><span>Google Tag Manager helps manage tags. GA4 measures site events; Meta Pixel records eligible actions.</span></div>
          <div className="at-card at-pop" style={d(1.9)}><b className="at-h">Business systems &amp; server tracking</b><span>Store / booking system / CRM confirms outcomes. Where supported, server events feed Meta CAPI.</span></div>
        </div>
        <span className="at-down at-pop" style={d(2.3)}>↓</span>
        <div className="at-node at-blue at-pop" style={d(2.5)}><b>Custom reporting dashboard</b><span>Reconcile conversions and review channel, campaign and lead quality.</span></div>
      </div>
    </Panel>
  )
}

/* 04 */
function Reports() {
  return (
    <Panel title="Two reports. One actual purchase." sub="Why platform-reported conversion counts and actual business results need to be reconciled." foot="Illustrative example. Cross-platform attribution overlap is separate from browser/server event deduplication.">
      <div className="at-row2">
        <div className="at-card">
          <p className="at-label">Attribution across platforms</p>
          <b className="at-h">Each platform can claim credit.</b>
          <div className="at-row2 at-tight">
            <div className="at-claim at-meta at-pop" style={d(0.3)}><span>Meta Ads</span><strong>1 purchase</strong><span>$300 reported</span></div>
            <div className="at-claim at-google at-pop" style={d(0.5)}><span>Google Ads</span><strong>1 purchase</strong><span>$300 reported</span></div>
          </div>
          <span className="at-down at-pop" style={d(0.9)}>↓ ↓</span>
          <div className="at-soft at-result at-pop" style={d(1.2)}><b>Store record: order DEMO-1042</b><strong>1 actual purchase | $300</strong></div>
          <b className="at-note at-pop" style={d(1.5)}>Do not add the two platform claims together.</b>
        </div>
        <div className="at-card">
          <p className="at-label">Duplicate event handling</p>
          <b className="at-h">The same event can arrive twice.</b>
          <div className="at-row2 at-tight">
            <div className="at-claim at-plain at-pop" style={d(1.9)}><span>Meta Pixel</span><strong>Purchase</strong><code>ID: DEMO-1042</code></div>
            <div className="at-claim at-plain at-pop" style={d(2.1)}><span>Meta CAPI</span><strong>Purchase</strong><code>ID: DEMO-1042</code></div>
          </div>
          <span className="at-down at-pop" style={d(2.5)}>↓ ↓</span>
          <div className="at-node at-blue at-result at-pop" style={d(2.8)}><b>Matching event name + ID</b><strong>1 recognised event</strong></div>
          <b className="at-note at-pop" style={d(3.1)}>Browser and server copies can be deduplicated when correctly configured.</b>
        </div>
      </div>
    </Panel>
  )
}

/* 05 */
function Leads() {
  const rows = [
    { name: 'Meta Ads', tone: 'at-meta', leads: 30, per: '$20 per lead', leadW: 100, q: 6, qp: '20% qualified', qW: 20, cost: '$100.00', best: false },
    { name: 'Google Ads', tone: 'at-google', leads: 15, per: '$40 per lead', leadW: 50, q: 9, qp: '60% qualified', qW: 60, cost: '$66.67', best: true },
  ]
  return (
    <Panel title="The cheapest lead is not always the best lead." sub="Compare the same spend against enquiry quality, not just the cost of getting someone to fill out a form." foot="Illustrative data only. Qualified lead criteria must be agreed with the business; CRM data is required to assess quality.">
      <div className="at-leads">
        <div className="at-lead-head"><p className="at-label">Channel</p><p className="at-label">Leads</p><p className="at-label">Qualified leads</p><p className="at-label">Cost per qualified lead</p></div>
        {rows.map((r, i) => (
          <div key={r.name} className="at-lead-row at-card at-pop" style={d(0.2 + i * 0.4)}>
            <div className={`at-claim ${r.tone}`}><strong>{r.name}</strong><span>$600 spend</span></div>
            <div className="at-stat"><strong>{r.leads}</strong><span>{r.per}</span><span className="at-track"><span className={`at-fill ${r.tone} at-grow`} style={{ ...w(r.leadW), ...d(0.9 + i * 0.4) }} /></span></div>
            <div className="at-stat"><strong>{r.q}</strong><span>{r.qp}</span><span className="at-track"><span className="at-fill at-email at-grow" style={{ ...w(r.qW), ...d(1.3 + i * 0.4) }} /></span></div>
            <div className="at-stat"><strong className="at-blue-text">{r.cost}</strong>{r.best && <span className="at-hi at-pop" style={d(2.4)}>Lower cost to qualify</span>}</div>
          </div>
        ))}
      </div>
      <div className="at-node at-dark at-callout at-pop" style={d(2.7)}>
        <b>Which channel would you turn off?</b>
        <span>Meta has cheaper raw leads. Google has the lower cost per qualified lead in this example. The next decision depends on sales outcomes, revenue and how much each enquiry is worth.</span>
      </div>
    </Panel>
  )
}

/* 06 */
function Funnel() {
  const steps = [['Website visitors', '1,000', 100, '60% lost'], ['Product or service viewed', '400', 40, '70% lost'], ['Enquiry or checkout started', '120', 12, '50% lost'], ['Enquiry or checkout completed', '60', 6, '50% lost'], ['Paid customer', '30', 3, '']] as const
  return (
    <Panel title="Where are your customers dropping off?" sub="Track the movement from a website visitor to a paying customer, not just the volume of traffic." foot="Illustrative cohort funnel. Track unique visitors and joined business outcomes consistently; real customer paths vary.">
      <div className="at-funnel">
        <div className="at-fun-row at-fun-head"><span /><span /><p className="at-label">People</p><p className="at-label">Next step</p></div>
        {steps.map(([t, n, pct, lost], i) => (
          <div key={t} className="at-fun-row">
            <b>{t}</b>
            <span className="at-track at-tall"><span className="at-fill at-blue-fill at-grow" style={{ ...w(Math.max(pct, 2)), ...d(0.3 + i * 0.4) }} /></span>
            <strong className="at-pop" style={d(0.5 + i * 0.4)}>{n}</strong>
            <span className="at-lost at-pop" style={d(0.6 + i * 0.4)}>{lost}</span>
          </div>
        ))}
      </div>
      <p className="at-hi at-wide at-pop" style={d(2.6)}>30 out of 1,000 visitors became paying customers · Overall conversion rate: 3%</p>
    </Panel>
  )
}

export default function AttributionArt() {
  return (
    <div className="at-grid">
      <Credit />
      <Click />
      <Stack />
      <Reports />
      <Leads />
      <Funnel />
    </div>
  )
}
