'use client'
import { useEffect, useState } from 'react'

/**
 * INSIDE THE CLIENT PORTAL (the owner, 28 Dec 2026: "showcase our capabilities, build those actual template pages and
 * show the briefs with approvals, scheduling, editing"). A working copy of the real portal's look (app.mdmmarketing.com.au:
 * cream page, pill tabs, the active one black) with sample work in it. Nothing here touches the real portal: the
 * buttons change this page only. The tabs walk through on their own until someone clicks one.
 */

type Tab = 'shoot' | 'editing' | 'designing' | 'scheduling' | 'reports'
const TABS: { key: Tab; label: string; blurb: string }[] = [
  { key: 'shoot', label: 'Shoot brief', blurb: 'Every shoot starts as a brief you approve: the date, the location, the shot list and the look.' },
  { key: 'editing', label: 'Editing', blurb: 'Watch each cut, leave a note at the exact second, approve it or ask for a change. Every version is kept.' },
  { key: 'designing', label: 'Designing', blurb: 'Carousels, stories and ads, each with its own approval, so nothing goes out you have not seen.' },
  { key: 'scheduling', label: 'Scheduling', blurb: 'The month on one calendar: what is booked, on which network, and what has already gone live.' },
  { key: 'reports', label: 'Reports', blurb: 'The month in bookings and revenue, not likes: what was spent, what came back, and what we do next.' },
]

const IMG = {
  a: '/2027/raffaele-ciuca-atelier.jpg',
  b: '/2027/longines-wrist.jpg',
  c: '/2027/park-noire-campaign.jpg',
  d: '/2027/clinic-treatment-still.jpg',
  e: '/2027/pmi-event-finalists.jpg',
  f: '/2027/raffaele-ciuca-armadale.jpg',
}

const ALT: Record<string, string> = {
  [IMG.a]: 'Raffaele Ciuca atelier still',
  [IMG.b]: 'Longines watch still',
  [IMG.c]: 'Park Noire menswear campaign',
  [IMG.d]: 'Melbourne Laser & Skin Clinic treatment still',
  [IMG.e]: 'PMI Australia awards finalists',
  [IMG.f]: 'The Raffaele Ciuca Bridal boutique in Armadale',
}

function Chip({ tone, children }: { tone: 'ok' | 'wait' | 'live' | 'note'; children: React.ReactNode }) {
  return <span className={`ps-chip ps-${tone}`}>{children}</span>
}

function ShootBrief() {
  const [ok, setOk] = useState(false)
  return (
    <div className="ps-page">
      <div className="ps-head"><h4>Autumn campaign shoot</h4>{ok ? <Chip tone="ok">Approved by you</Chip> : <Chip tone="wait">Waiting for you</Chip>}</div>
      <div className="ps-brief">
        <div className="ps-facts">
          {[['Date', 'Thu 12 March, 7:30 am call'], ['Location', 'Flagship store, Armadale'], ['Crew', 'Director, DOP, stills, stylist'], ['Deliverables', '1 hero film, 6 reels, 40 stills']].map(([k, v]) => (
            <div key={k}><span>{k}</span><b>{v}</b></div>
          ))}
        </div>
        <div className="ps-shots">
          <span className="ps-lbl">Shot list</span>
          {['Opening: doors, morning light', 'Product on hand, close detail', 'Founder to camera, 20 seconds', 'Team at work, handheld'].map((s, i) => (
            <div key={s} className="ps-shot"><i>{i + 1}</i>{s}</div>
          ))}
        </div>
        <div className="ps-mood">
          <span className="ps-lbl">The look</span>
          <div className="ps-mood-grid">{[IMG.a, IMG.f, IMG.b].map(src => <img key={src} src={src} alt={ALT[src] ?? 'Mood board picture'} loading="lazy" />)}</div>
        </div>
      </div>
      <div className="ps-actions">
        <button type="button" className="ps-btn ps-primary" onClick={() => setOk(true)} disabled={ok}>{ok ? 'Brief approved' : 'Approve brief'}</button>
        <button type="button" className="ps-btn" onClick={() => setOk(false)}>Ask for a change</button>
      </div>
    </div>
  )
}

function Editing() {
  const [state, setState] = useState<'review' | 'ok' | 'change'>('review')
  return (
    <div className="ps-page">
      <div className="ps-head"><h4>Hero film · 60 seconds</h4><span className="ps-vers"><b>V2</b><s>V1</s></span>
        {state === 'ok' ? <Chip tone="ok">Approved</Chip> : state === 'change' ? <Chip tone="note">Change asked</Chip> : <Chip tone="wait">In your review</Chip>}</div>
      <div className="ps-edit">
        <div className="ps-player">
          <img src={IMG.f} alt="Hero film frame: the Raffaele Ciuca Bridal boutique in Armadale" loading="lazy" />
          <span className="ps-play" />
          <div className="ps-scrub"><i style={{ width: '38%' }} /><em style={{ left: '22%' }} /><em style={{ left: '61%' }} /></div>
          <span className="ps-time">0:23 / 1:00</span>
        </div>
        <div className="ps-notes">
          <span className="ps-lbl">Notes on this cut</span>
          <div className="ps-note"><b>0:13</b><p>Love this opening. Can the logo hold a beat longer?</p><small>You · Done in V2</small></div>
          <div className="ps-note"><b>0:37</b><p>Swap this shot for the close-up of the hands.</p><small>You · Done in V2</small></div>
          {state === 'change' && <div className="ps-note ps-new"><b>0:52</b><p>Music a touch quieter under the voice.</p><small>You · just now</small></div>}
        </div>
      </div>
      <div className="ps-actions">
        <button type="button" className="ps-btn ps-primary" onClick={() => setState('ok')}>Approve this cut</button>
        <button type="button" className="ps-btn" onClick={() => setState('change')}>Ask for a change</button>
      </div>
    </div>
  )
}

function Designing() {
  const [ok, setOk] = useState<Record<number, boolean>>({ 0: true })
  const items = [
    { src: IMG.c, t: 'Launch carousel · 5 slides' },
    { src: IMG.b, t: 'Story set · 3 frames' },
    { src: IMG.d, t: 'Meta ad · 4:5' },
    { src: IMG.e, t: 'Event recap · 1:1' },
  ]
  return (
    <div className="ps-page">
      <div className="ps-head"><h4>This month&apos;s graphics</h4><Chip tone="wait">{items.length - Object.values(ok).filter(Boolean).length} waiting for you</Chip></div>
      <div className="ps-design">
        {items.map((it, i) => (
          <div key={it.t} className="ps-tile">
            <img src={it.src} alt={`Graphic for review: ${it.t}`} loading="lazy" />
            <div className="ps-tile-b">
              <b>{it.t}</b>
              {ok[i] ? <Chip tone="ok">Approved</Chip>
                : <button type="button" className="ps-btn ps-primary ps-sm" onClick={() => setOk(o => ({ ...o, [i]: true }))}>Approve</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Scheduling() {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const posts: Record<number, { n: string; t: string; img: string; s: 'live' | 'ok' | 'wait' }[]> = {
    0: [{ n: 'IG', t: '9:00 am', img: IMG.a, s: 'live' }],
    1: [{ n: 'TT', t: '6:30 pm', img: IMG.f, s: 'live' }],
    2: [{ n: 'LI', t: '8:00 am', img: IMG.e, s: 'ok' }, { n: 'IG', t: '7:00 pm', img: IMG.c, s: 'ok' }],
    4: [{ n: 'IG', t: '12:00 pm', img: IMG.b, s: 'wait' }],
    5: [{ n: 'FB', t: '10:00 am', img: IMG.d, s: 'ok' }],
  }
  const word = { live: 'Posted', ok: 'Booked', wait: 'Needs you' }
  return (
    <div className="ps-page">
      <div className="ps-head"><h4>Week of 9 March</h4><span className="ps-legend"><Chip tone="live">Posted</Chip><Chip tone="ok">Booked</Chip><Chip tone="wait">Needs you</Chip></span></div>
      <div className="ps-cal">
        {days.map((d, i) => (
          <div key={d} className="ps-day">
            <span className="ps-dn">{d} <b>{9 + i}</b></span>
            {(posts[i] ?? []).map(p => (
              <div key={p.n + p.t} className={`ps-post ps-p-${p.s}`}>
                <img src={p.img} alt={`Scheduled post: ${p.n}, ${p.t}`} loading="lazy" />
                <div><b>{p.n} · {p.t}</b><small>{word[p.s]}</small></div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function Reports() {
  const bars = [194, 236, 288, 368]
  return (
    <div className="ps-page">
      <div className="ps-head"><h4>November report</h4><Chip tone="ok">Shared with you</Chip></div>
      <div className="ps-report">
        {[['368', 'deposit-paid bookings', '+90% since August'], ['A$18.77', 'per confirmed booking', '−15.8% while scaling'], ['10x', 'first-visit return', 'on the lead treatment']].map(([k, a, b]) => (
          <div key={a} className="ps-kpi"><b>{k}</b><span>{a}</span><small>{b}</small></div>
        ))}
        <div className="ps-chart">
          <span className="ps-lbl">Bookings by month</span>
          <div className="ps-bars">{bars.map((v, i) => (
            <div key={i}><i style={{ height: `${(v / 368) * 100}%` }} /><small>{['Aug', 'Sep', 'Oct', 'Nov'][i]}</small></div>
          ))}</div>
        </div>
      </div>
    </div>
  )
}

export default function PortalShowcase() {
  const [tab, setTab] = useState<Tab>('shoot')
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => setTab(cur => TABS[(TABS.findIndex(x => x.key === cur) + 1) % TABS.length].key), 6000)
    return () => clearInterval(t)
  }, [auto])
  const pick = (k: Tab) => { setAuto(false); setTab(k) }
  const now = TABS.find(t => t.key === tab)!
  return (
    <div className="ps">
      <div className="ps-side">
        {TABS.map((t, i) => (
          <button type="button" key={t.key} className={`ps-step${t.key === tab ? ' on' : ''}`} onClick={() => pick(t.key)}>
            <span className="ps-n">0{i + 1}</span>
            <span><b>{t.label}</b>{t.key === tab && <small>{t.blurb}</small>}</span>
          </button>
        ))}
      </div>
      <div className="ps-window" onPointerDown={() => setAuto(false)}>
        <div className="ps-chrome"><i /><i /><i /><span>app.mdmmarketing.com.au/portal</span></div>
        <div className="ps-app">
          <div className="ps-top"><span className="ps-logo">MD<b>MEDIA</b></span><span className="ps-client">YOUR BRAND</span><span className="ps-tag">Your portal · by MD Media</span></div>
          <div className="ps-tabs">
            {TABS.map(t => <button type="button" key={t.key} className={t.key === tab ? 'on' : ''} onClick={() => pick(t.key)}>{t.label}</button>)}
          </div>
          <div className="ps-body" key={tab}>
            <h3>{now.label}</h3>
            {tab === 'shoot' && <ShootBrief />}
            {tab === 'editing' && <Editing />}
            {tab === 'designing' && <Designing />}
            {tab === 'scheduling' && <Scheduling />}
            {tab === 'reports' && <Reports />}
          </div>
        </div>
      </div>
    </div>
  )
}
