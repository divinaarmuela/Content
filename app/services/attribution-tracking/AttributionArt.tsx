'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Split, MousePointerClick, Layers, Copy, Users, Filter, Check } from 'lucide-react'

/**
 * The six attribution graphics as Raycast-style cards (the owner, 17 Dec 2026, raycast.com as the reference), each
 * one acting out its own point step by step, like a short film (the owner: "this animation doesnt say anything",
 * "be more hardworking"):
 *   01 a customer walks Meta → Google → Email → purchase; the $300 flies back to whoever the model credits
 *   02 an ad link opens the site, the steps tick off, a conversion record slides out and fills in
 *   03 pulses run from four channels through the site and both kinds of tracking into the dashboard
 *   04 two platforms each claim the sale, the naive total says $600, both match one order, the total becomes $300
 *   05 leads drop into two buckets, a scan marks the qualified ones, the cost per qualified lead decides
 *   06 a hundred dots (10 people each) drain step by step until three, thirty customers, remain
 * Every figure is the owner's own graphics'. The film plays while its card is on screen; reduced motion shows the
 * final frame.
 */

type On = 'idle' | 'in' | 'still'
const px = (n: number) => `${n}px`

function useOn<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [on, setOn] = useState<On>('idle')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setOn('still'); return }
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting ? 'in' : 'idle'), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, on] as const
}

/** a looping film: steps through `ms` (one duration per phase); `loop` counts the runs. Still → the final frame. */
function useFilm(on: On, ms: number[], stillLoop = 0) {
  const [p, setP] = useState(0)
  const [loop, setLoop] = useState(0)
  useEffect(() => {
    if (on === 'still') { setP(ms.length - 1); setLoop(stillLoop); return }
    if (on !== 'in') { setP(0); return }
    let i = 0
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(() => {
        i += 1
        if (i >= ms.length) { i = 0; setLoop(l => l + 1) }
        setP(i)
        next()
      }, ms[i])
    }
    setP(0)
    next()
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  return { p, loop }
}

function Card({ tint, icon, name, lead, rest, art }: { tint: string; icon: ReactNode; name: string; lead: string; rest: string; art: (on: On) => ReactNode }) {
  const [ref, on] = useOn<HTMLElement>()
  return (
    <article ref={ref} className={`rc rc-${tint} rc-${on}`}>
      <header className="rc-top">
        <span className="rc-icon" aria-hidden="true">{icon}</span>
        <h3>{name}</h3>
      </header>
      <p className="rc-line"><b>{lead}</b> {rest}</p>
      <div className="rc-art">{art(on)}</div>
    </article>
  )
}

/* ───────── 01 · credit ───────── */
const MODELS = [
  { name: 'First touch', to: [300, 0, 0], why: 'The first click gets all of it.' },
  { name: 'Last touch', to: [0, 0, 300], why: 'The last click before buying gets all of it.' },
  { name: 'Equal share', to: [100, 100, 100], why: 'Every click gets a third.' },
]
const STOPS = [['Day 1', 'Meta ad', 'meta'], ['Day 3', 'Google search', 'google'], ['Day 5', 'Email', 'gmail'], ['Day 5', 'Purchase', 'shopify']] as const
function CreditFilm({ on }: { on: On }) {
  // 0 start · 1 Meta · 2 Google · 3 Email · 4 purchase, coin appears · 5 coin flies to the credited rows · 6 hold
  const { p, loop } = useFilm(on, [500, 700, 700, 700, 900, 900, 2600], 2)
  const m = MODELS[loop % 3]
  const ROW = 52
  return (
    <div className="f-credit">
      <div className="f-tabs" aria-hidden="true">{MODELS.map(x => <span key={x.name} className={x === m ? 'on' : ''}>{x.name}</span>)}</div>
      <div className="f-journey">
        <span className="f-rail" />
        <span className="f-rail-fill" style={{ height: px(Math.min(p - 1 < 0 ? 0 : p - 1, 3) * ROW) }} />
        {STOPS.map(([day, n, logo], i) => {
          const credited = i < 3 && p >= 5 && m.to[i] > 0
          return (
            <div key={n} className={`f-stop${p >= i + 1 ? ' hit' : ''}${i === 3 ? ' buy' : ''}${credited ? ' credited' : ''}`} style={{ top: px(i * ROW) }}>
              <span className="f-node" />
              <span className="f-stop-t"><small>{day}</small><img className="f-logo" src={`/brand-icons/${logo}.svg`} alt={logoAlt(logo)} width={14} height={14} />{n}</span>
              {i < 3 && <b className="f-amt">{p >= 5 ? `$${m.to[i]}` : '$0'}</b>}
              {i === 3 && <b className={`f-amt f-buyamt${p >= 4 ? ' show' : ''}`}>$300</b>}
            </div>
          )
        })}
        <span className="f-walker" style={{ top: px(Math.min(Math.max(p - 1, 0), 3) * ROW), opacity: p >= 1 && p <= 4 ? 1 : 0 }} />
        {[0, 1, 2].map(i => {
          const flying = p >= 5 && m.to[i] > 0
          return <span key={i} className={`f-coin${flying ? ' fly' : ''}${p >= 4 && p < 5 ? ' ready' : ''}`} style={{ top: px(flying ? i * ROW : 3 * ROW) }}>${flying ? m.to[i] : 300}</span>
        })}
      </div>
      <p className="f-why" key={`${m.name}${p >= 5}`}>{p >= 5 ? m.why : 'One customer, three clicks, one $300 order.'}</p>
    </div>
  )
}

/* ───────── 02 · click → record ───────── */
function ClickFilm({ on }: { on: On }) {
  // 0 blank · 1 url types in · 2-5 steps tick · 6 record slides out · 7 fields fill · 8 hold
  const { p } = useFilm(on, [500, 1100, 550, 550, 550, 650, 700, 1000, 2400])
  const steps = ['Landing page opened', 'Product viewed', 'Checkout started', 'Order confirmed']
  const fields = [['Source', 'meta'], ['Campaign', 'summer'], ['Creative', 'video_a'], ['Value', 'AUD 300']]
  return (
    <div className="f-click">
      <div className="f-browser">
        <div className="f-bar"><i /><i /><i /><span className={`f-url${p >= 1 ? ' typed' : ''}`}>store.example/?<b>utm_source=meta</b>&amp;<b>utm_campaign=summer</b></span></div>
        <ol className="f-steps">
          {steps.map((s, i) => (
            <li key={s} className={p >= i + 2 ? 'done' : ''}><span className="f-tick"><Check size={12} strokeWidth={3} /></span>{s}</li>
          ))}
        </ol>
      </div>
      <div className={`f-record${p >= 6 ? ' out' : ''}`}>
        <p className="f-record-h"><span>Conversion recorded</span><b>purchase</b></p>
        <dl>{fields.map(([k, v], i) => <div key={k} className={p >= 7 ? 'fill' : ''} style={{ transitionDelay: `${i * 0.12}s` }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    </div>
  )
}

/* ───────── 03 · the stack ───────── */
function StackFilm({ on }: { on: On }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (on === 'still') { setN(12); return }
    if (on !== 'in') return
    setN(0)
    const id = setInterval(() => setN(v => (v >= 24 ? 0 : v + 1)), 700)
    return () => clearInterval(id)
  }, [on])
  const bars = [0.35, 0.55, 0.45, 0.7, 0.6, 0.85, 1]
  const routes = ['M40,40 V78 H150 V100', 'M113,40 V78 H150 V100', 'M187,40 V78 H150 V100', 'M260,40 V78 H150 V100']
  const split = ['M150,128 V146 H85 V160', 'M150,128 V146 H215 V160']
  const join = ['M85,204 V215 H150 V226', 'M215,204 V215 H150 V226']
  return (
    <div className="f-stack">
      <svg viewBox="0 0 300 330" role="img" aria-label="Paid, organic, email and referral traffic runs through the website, into browser and server tracking, and into one dashboard.">
        {[...routes, ...split, ...join].map(dd => <path key={dd} d={dd} className="f-wire" />)}
        {on === 'in' && routes.map((dd, i) => (
          <circle key={`p${i}`} r="3.5" className="f-pulse">
            <animateMotion dur="2.8s" begin={`${i * 0.7}s`} repeatCount="indefinite" path={`${dd} V146 H${i < 2 ? 85 : 215} V215 H150 V226`} />
          </circle>
        ))}
        {[['Paid', 40], ['Organic', 113], ['Email', 187], ['Referral', 260]].map(([t, x]) => (
          <g key={t as string}><rect x={(x as number) - 34} y="14" width="68" height="26" rx="8" className="f-chip" /><text x={x as number} y="31">{t}</text></g>
        ))}
        <rect x="40" y="100" width="220" height="28" rx="9" className="f-chip strong" /><text x="150" y="118">Website</text>
        <rect x="26" y="160" width="118" height="44" rx="10" className="f-chip" /><text x="85" y="179">Browser</text><text x="85" y="195" className="f-sub">GA4 · Meta Pixel</text>
        <rect x="156" y="160" width="118" height="44" rx="10" className="f-chip" /><text x="215" y="179">Server</text><text x="215" y="195" className="f-sub">CRM · Meta CAPI</text>
        <rect x="40" y="226" width="220" height="96" rx="12" className="f-dash" />
        <text x="56" y="248" className="f-dash-t" textAnchor="start">Your dashboard</text>
        <text x="244" y="248" className="f-dash-n" textAnchor="end">{n} conversions</text>
        {bars.map((h, i) => <rect key={i} x={58 + i * 28} y={310 - 44 * h * Math.min(1, (n + 3) / 12)} width="16" height={44 * h * Math.min(1, (n + 3) / 12)} rx="3" className="f-col" />)}
      </svg>
    </div>
  )
}

/* ───────── 04 · reconciliation ───────── */
function ReportsFilm({ on }: { on: On }) {
  // 0 claims appear · 1 naive total · 2 both match the order · 3 merge, corrected · 4 hold
  const { p } = useFilm(on, [1100, 1300, 1300, 1000, 2600])
  return (
    <div className={`f-rec p${p}`}>
      <div className="f-claims">
        <div className="f-claim meta"><small><img src="/brand-icons/meta.svg" alt="Meta logo" width={13} height={13} />Meta Ads says</small><b>1 purchase</b><span>$300 · order DEMO-1042</span></div>
        <div className="f-claim google"><small><img src="/brand-icons/googleads.svg" alt="Google Ads logo" width={13} height={13} />Google Ads says</small><b>1 purchase</b><span>$300 · order DEMO-1042</span></div>
      </div>
      <div className="f-match"><span>Same order ID</span></div>
      <div className="f-total">
        <span>Add up the reports</span>
        <b className="f-wrong">2 sales · $600</b>
        <b className="f-right"><Check size={14} strokeWidth={3} /> 1 sale · $300</b>
      </div>
    </div>
  )
}

/** the tool each little logo stands for, for screen readers and image search */
const LOGO_NAMES: Record<string, string> = {
  meta: 'Meta', google: 'Google', googleads: 'Google Ads', gmail: 'Gmail', tiktok: 'TikTok', shopify: 'Shopify', linkedin: 'LinkedIn',
  reddit: 'Reddit', googleanalytics: 'Google Analytics', googletagmanager: 'Google Tag Manager', microsoftclarity: 'Microsoft Clarity',
}
function logoAlt(slug: string): string { return `${LOGO_NAMES[slug] ?? slug} logo` }

/* ───────── 05 · lead quality ───────── */
function LeadsFilm({ on }: { on: On }) {
  // 0 empty · 1 leads pour in, Meta looks cheaper · 2 the ones that don't qualify fall away · 3 the sum: $600 ÷ qualified · 4 the verdict
  const { p } = useFilm(on, [400, 1800, 1700, 1500, 3000])
  const side = (name: string, logo: string, n: number, q: number, per: string, cost: string, win: boolean) => (
    <div className={`f-side${p >= 4 ? (win ? ' win' : ' lose') : ''}`}>
      <p className="f-side-h"><img src={`/brand-icons/${logo}.svg`} alt={logoAlt(logo)} width={15} height={15} /><b>{name}</b></p>
      <div className="f-pile">
        {Array.from({ length: n }, (_, i) => {
          const qual = i < q
          return <i key={i} className={`${p >= 1 ? 'in' : ''}${p >= 2 && !qual ? ' out' : ''}${p >= 2 && qual ? ' q' : ''}`} style={{ transitionDelay: p === 1 ? `${i * 0.035}s` : p === 2 ? `${(i % 10) * 0.05}s` : '0s' }} />
        })}
      </div>
      <p className="f-big">{p >= 2 ? <><b>{q}</b> qualified</> : <><b>{p >= 1 ? n : 0}</b> leads</>}</p>
      <p className={`f-tag${p >= 1 ? ' show' : ''}${!win && p >= 4 ? ' struck' : ''}`}>{per} a lead{!win ? ' · cheaper' : ''}</p>
      <p className={`f-sum${p >= 3 ? ' show' : ''}`}>$600 ÷ {q} = <b>{cost}</b></p>
      <p className="f-sum-l">{p >= 3 ? 'per qualified lead' : '\u00a0'}</p>
    </div>
  )
  return (
    <div className="f-leads2">
      <div className="f-sides">
        {side('Meta Ads', 'meta', 30, 6, '$20', '$100', false)}
        {side('Google Ads', 'googleads', 15, 9, '$40', '$66.67', true)}
      </div>
      <p className={`f-verdict${p >= 4 ? ' show' : ''}`}><Check size={14} strokeWidth={3} /> Google is the better buy: each good lead costs a third less.</p>
    </div>
  )
}

/* ───────── 06 · drop-off ───────── */
const STAGES = [['1,000', 'visitors', 100, ''], ['400', 'viewed the offer', 40, '60% dropped off'], ['120', 'started checkout', 12, '70% dropped off'], ['60', 'completed', 6, '50% dropped off'], ['30', 'paid', 3, '50% dropped off']] as const
function FunnelFilm({ on }: { on: On }) {
  const { p } = useFilm(on, [1300, 1300, 1300, 1300, 3000])
  const [count, label, keep, lost] = STAGES[p]
  return (
    <div className="f-funnel">
      <div className="f-stage" key={p}>
        <b>{count}</b><span>{label}</span>{lost && <em>{lost}</em>}
      </div>
      <div className={`f-grid${p === 4 ? ' end' : ''}`} aria-hidden="true">
        {Array.from({ length: 100 }, (_, i) => <i key={i} className={i < keep ? 'stay' : 'gone'} style={{ transitionDelay: `${(i % 10) * 0.025 + Math.floor(i / 10) * 0.015}s` }} />)}
      </div>
      <ol className="f-ladder">
        {STAGES.map(([c, l], i) => <li key={l} className={i === p ? 'now' : i < p ? 'past' : ''}><span>{c}</span>{l}</li>)}
      </ol>
      <p className={`f-rate${p === 4 ? ' show' : ''}`}>3% of visitors became paying customers</p>
    </div>
  )
}

const CARDS = [
  { tint: 'blue', icon: <Split size={18} />, name: 'Credit models', lead: 'One purchase, three answers.', rest: 'The model you pick decides which click gets the $300.', art: (on: On) => <CreditFilm on={on} /> },
  { tint: 'indigo', icon: <MousePointerClick size={18} />, name: 'Tracked conversions', lead: 'From click to record.', rest: 'The link tags the visit, every step is counted, the sale lands with its source.', art: (on: On) => <ClickFilm on={on} /> },
  { tint: 'sky', icon: <Layers size={18} />, name: 'Connected stack', lead: 'Every channel, one view.', rest: 'Browser and server tracking both feed your dashboard.', art: (on: On) => <StackFilm on={on} /> },
  { tint: 'violet', icon: <Copy size={18} />, name: 'Reconciliation', lead: 'Two reports, one sale.', rest: 'Both platforms claim it. The order ID proves it happened once.', art: (on: On) => <ReportsFilm on={on} /> },
  { tint: 'teal', icon: <Users size={18} />, name: 'Lead quality', lead: 'Cheap is not the same as good.', rest: 'Same $600, judged by the leads that qualify.', art: (on: On) => <LeadsFilm on={on} /> },
  { tint: 'deep', icon: <Filter size={18} />, name: 'Drop-off', lead: 'Where customers leave.', rest: 'Watch 1,000 visitors become 30 customers, and see the step that loses the most.', art: (on: On) => <FunnelFilm on={on} /> },
]

export default function AttributionArt() {
  return (
    <div className="rc-wrap">
      <div className="rc-head">
        <p><b>Attribution, made visible.</b><span>Six questions your tracking should answer.</span></p>
      </div>
      <div className="rc-track">
        {CARDS.map(c => <Card key={c.name} {...c} />)}
      </div>
      <p className="rc-note">Illustrative figures. First touch and equal share are teaching examples, not current GA4 options. Tracking works where consent and platform access permit.</p>
    </div>
  )
}

