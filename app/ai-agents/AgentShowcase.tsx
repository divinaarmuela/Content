'use client'

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { DEMO_AGENTS, DEMO_LIMITS, demoReplyText, type DemoAgent, type DemoAgentId } from '../lib/demo-agents-core'

/**
 * THE FIVE AGENTS: THE PHONES SHOW THEM, THE CORNER RUNS THEM.
 *
 * THE SHOWCASE (the owner, 8 Dec 2026, with four app concepts for reference: "make it beautiful like this"): each
 * agent as three phone screens — a splash with one glowing shape, a home with a card and four things to tap, and the
 * chat — in that business's own colour world (ai-agents.css, one per `data-theme`). The shapes are CSS; the
 * references' 3D renders are their designers' artwork and are not copied.
 *
 * THE AGENT ITSELF (the owner, the same day, of the phones alone: "the design is there, where is the actual thing for
 * me to use like an agent? when I click try on screens it should open bottom right … same with phone taking big
 * screen"). Anything pressed on a phone — Get started, a tile, the message bar — opens THE REAL AGENT as a chat
 * window in the bottom right corner, in that business's colours, the way a visitor to that business's site would
 * meet it. On a phone-width screen it takes the whole screen. A pill in the corner opens it too, so it is there
 * before anything is pressed. The third phone shows the conversation as it happens.
 *
 * Each agent keeps its own conversation while the page is open. Nothing is saved: a reload starts them again.
 */
export default function AgentShowcase({ bookHref }: { bookHref: string }) {
  const [picked, setPicked] = useState<DemoAgentId>(DEMO_AGENTS[0].id)
  /** the corner window: shut, or open on its home or its chat. It always belongs to the business picked. */
  const [dock, setDock] = useState<'shut' | 'home' | 'chat'>('shut')
  const agent = DEMO_AGENTS.find(a => a.id === picked) ?? DEMO_AGENTS[0]

  // Escape shuts it; while it fills a phone-width screen the page behind does not scroll under it
  useEffect(() => {
    if (dock === 'shut') return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDock('shut') }
    window.addEventListener('keydown', onKey)
    const narrow = window.matchMedia('(max-width: 640px)').matches
    const before = document.body.style.overflow
    if (narrow) document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before }
  }, [dock])

  return (
    <div className="aia-show">
      {/* one bar to change business: it fits on a desk and slides sideways under a thumb on a phone, the chosen one
          brought into view (the owner, 8 Dec 2026: "just have scrollbar on phone to allow them to change") */}
      <div className="aia-listwrap">
        <div className="aia-list" role="tablist" aria-label="Choose a business">
          {DEMO_AGENTS.map(a => (
            <button key={a.id} type="button" role="tab" aria-selected={a.id === picked} data-agent={a.id} data-theme={a.id}
              className={`aia-pick${a.id === picked ? ' is-on' : ''}`}
              onClick={e => { setPicked(a.id); e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }) }}>
              <i className="aia-pick-dot" aria-hidden />{a.industry}
            </button>
          ))}
        </div>
      </div>
      <p className="aia-line"><b>{agent.business}</b> · {agent.line}</p>
      {/* one app per agent, kept mounted so each conversation survives a switch */}
      {DEMO_AGENTS.map(a => (
        <App key={a.id} agent={a} shown={a.id === picked} dock={a.id === picked ? dock : 'shut'} setDock={setDock} bookHref={bookHref} />
      ))}
    </div>
  )
}

/* ── the card on each home screen: the business's own numbers, the same FACTS the agent answers from ── */

const HERO: Record<DemoAgentId, { kicker: string; title: string; rows: [string, string][] }> = {
  restaurant: { kicker: 'Tonight', title: 'Wood-fired, from 5:30 pm', rows: [['Pizza', '24 – 32'], ['Handmade pasta', '28 – 36'], ['Bistecca to share', '95']] },
  finance: { kicker: 'How it runs', title: 'Four steps to pre-approval', rows: [['First call', 'Free · 20 min'], ['Documents', 'ID, income, statements'], ['Pre-approval', '3 – 7 business days']] },
  property: { kicker: 'For sale now', title: 'Two homes open Saturday', rows: [['Brunswick · 3 bed', '$1.05m – $1.15m'], ['Northcote · 2 bed', '$620k – $660k']] },
  clinic: { kicker: 'Treatments', title: 'Booked in a message', rows: [['Signature facial', '$149'], ['Skin needling', '$299'], ['Laser, underarms', '$39']] },
  trades: { kicker: 'Ballpark sheet', title: 'Confirmed by a site visit', rows: [['Bathroom', '$25k – $45k'], ['Kitchen', '$35k – $70k'], ['Extension', 'from $4k / m²']] },
}

const Icon = {
  back: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 6-6 6 6 6" /></svg>,
  go: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  up: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>,
  close: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>,
  chat: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>,
  status: (
    <svg viewBox="0 0 64 14" width="56" height="12" fill="currentColor" aria-hidden>
      <rect x="0" y="9" width="3" height="4" rx="0.8" /><rect x="5" y="6.5" width="3" height="6.5" rx="0.8" /><rect x="10" y="4" width="3" height="9" rx="0.8" /><rect x="15" y="1.5" width="3" height="11.5" rx="0.8" />
      <path d="M31 3.2a8 8 0 0 1 6.6 3.1l-1.3 1.2a6.2 6.2 0 0 0-10.6 0l-1.3-1.2A8 8 0 0 1 31 3.2Zm0 3.6a4.6 4.6 0 0 1 3.9 2l-1.3 1.2a2.9 2.9 0 0 0-5.2 0l-1.3-1.2a4.6 4.6 0 0 1 3.9-2Zm0 3.5 1.5 1.9h-3l1.5-1.9Z" />
      <rect x="43" y="2" width="18" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.5" /><rect x="44.6" y="3.6" width="13" height="6.8" rx="1.6" /><rect x="62" y="5" width="1.6" height="4" rx="0.8" opacity="0.5" />
    </svg>
  ),
}

/* ── five home screens, five layouts ─────────────────────────────────────── */

const Nav = {
  home: <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1v-7.5Z" /></svg>,
  list: <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M5 7h14M5 12h14M5 17h9" /></svg>,
  heart: <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19s-7-4.4-7-9.3A3.7 3.7 0 0 1 12 7.6a3.7 3.7 0 0 1 7 2.1C19 14.6 12 19 12 19Z" /></svg>,
  user: <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="12" cy="9" r="3.4" /><path d="M5.5 19a6.5 6.5 0 0 1 13 0" /></svg>,
  star: <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><path d="M12 2.5l1.9 5.6a3 3 0 0 0 1.9 1.9l5.7 2-5.7 1.9a3 3 0 0 0-1.9 1.9L12 21.5l-1.9-5.7a3 3 0 0 0-1.9-1.9l-5.7-1.9 5.7-2a3 3 0 0 0 1.9-1.9L12 2.5z" /></svg>,
}

/** the tag beside each of the broker's questions, and the filters above them (the first is the one that is on) */
const FINANCE_TAGS = ['Home loan', 'Process', 'Business', 'Broker']
const FINANCE_CHIPS = ['All', 'Home loans', 'Business', 'Refinance']

/**
 * WHAT A BUSINESS'S HOME SCREEN HOLDS — a different layout for each (the owner, 8 Dec 2026, of five homes built on one
 * card-and-four-tiles pattern: "why middle UI all look the same?"). The restaurant asks one big question over a row of
 * suggestions; the broker shows a list of questions with filters; the agency a grid of tinted tiles; the clinic three
 * small glass tiles over a treatment list; the builder a spec sheet over numbered jobs. Drawn once and used twice: on
 * the middle phone, and as the home of the real agent in the corner.
 */
function HomeBody({ agent, ask, chat, busy }: { agent: DemoAgent; ask: (q: string) => void; chat: () => void; busy: boolean }) {
  const hero = HERO[agent.id]
  const rows = (
    <dl className="aia-herorows">
      {hero.rows.map(([l, r]) => <div key={l}><dt>{l}</dt><dd>{r}</dd></div>)}
    </dl>
  )
  const bar = (label: string) => (
    <button type="button" className="aia-dockbar" onClick={chat}>
      <span>{label}</span><span className="aia-dock-go">{Icon.up}</span>
    </button>
  )
  const tabbar = (
    <div className="aia-tabbar">
      <div className="aia-tabbar-icons" aria-hidden><span className="is-on">{Nav.home}</span><span>{Nav.list}</span><span>{Nav.heart}</span><span>{Nav.user}</span></div>
      <button type="button" className="aia-tabbar-go" onClick={chat} aria-label={`Ask ${agent.persona} a question`}>{Icon.chat}</button>
    </div>
  )

  if (agent.id === 'restaurant') {
    return (
      <>
        <p className="aia-big">What can we get you tonight?</p>
        <div className="aia-hscroll">
          {agent.tiles.map(t => (
            <button key={t.title} type="button" className="aia-sugg" onClick={() => ask(t.ask)} disabled={busy}>
              <span className="aia-sugg-star" aria-hidden>{Nav.star}</span><b>{t.title}</b><small>{t.sub}</small>
            </button>
          ))}
        </div>
        <button type="button" className="aia-askpanel" onClick={chat}>
          <span className="aia-askpanel-text">Ask {agent.persona} a question, or tell us the night you want</span>
          <span className="aia-askpanel-foot"><span className="aia-pill">{hero.title}</span><span className="aia-dock-go">{Icon.up}</span></span>
        </button>
      </>
    )
  }
  if (agent.id === 'finance') {
    return (
      <>
        <div className="aia-herocard">
          <p className="aia-herotitle">{hero.title}</p>
          <p className="aia-herosub">First call free. Pre-approval typically in 3 to 7 business days.</p>
          <button type="button" className="aia-herobtn" onClick={() => ask(agent.tiles[3].ask)} disabled={busy}>Talk to a broker</button>
        </div>
        <div className="aia-rowhead"><b>Popular questions</b><span aria-hidden>View all</span></div>
        <div className="aia-chips" aria-hidden>{FINANCE_CHIPS.map((c, i) => <span key={c} className={i === 0 ? 'is-on' : ''}>{c}</span>)}</div>
        <div className="aia-qlist">
          {agent.tiles.slice(0, 3).map((t, i) => (
            <button key={t.title} type="button" className="aia-q" onClick={() => ask(t.ask)} disabled={busy}>
              <span><b>{t.title}</b><small>{t.sub}</small></span><em>{FINANCE_TAGS[i]}</em>
            </button>
          ))}
        </div>
        {tabbar}
      </>
    )
  }
  if (agent.id === 'property') {
    return (
      <>
        <div className="aia-herocard">
          <p className="aia-herotitle">{hero.title}</p>
          {rows}
          <button type="button" className="aia-herobtn" onClick={() => ask(agent.tiles[1].ask)} disabled={busy}>See inspection times</button>
        </div>
        <p className="aia-ask">What would you like to do today?</p>
        <div className="aia-tiles">
          {agent.tiles.map((t, i) => (
            <button key={t.title} type="button" className="aia-tile" data-n={i + 1} onClick={() => ask(t.ask)} disabled={busy}><b>{t.title}</b><small>{t.sub}</small></button>
          ))}
        </div>
        {tabbar}
      </>
    )
  }
  if (agent.id === 'clinic') {
    return (
      <>
        <div className="aia-herocard aia-herocard-art">
          <span className="aia-sparkles" aria-hidden><i /><i /><i /></span>
          <p className="aia-herotitle">Your skin,<br />booked in a message</p>
          <p className="aia-herosub">Prices, prep and bookings, answered after hours.</p>
        </div>
        <div className="aia-trio">
          {agent.tiles.slice(0, 3).map(t => (
            <button key={t.title} type="button" className="aia-mini" onClick={() => ask(t.ask)} disabled={busy}><span aria-hidden>{Nav.star}</span><b>{t.title}</b></button>
          ))}
        </div>
        <div className="aia-rowhead"><b>Treatments</b><span aria-hidden>View all</span></div>
        <div className="aia-glasslist">
          {hero.rows.slice(0, 2).map(([l, r]) => (
            <button key={l} type="button" className="aia-glassrow" onClick={() => ask(`Tell me about the ${l.toLowerCase()}`)} disabled={busy}><b>{l}</b><small>From {r} · tap to ask</small></button>
          ))}
        </div>
        {tabbar}
      </>
    )
  }
  // the builder: a spec sheet, then the jobs by number
  return (
    <>
      <div className="aia-sheet">
        <p className="aia-sheet-head"><span>{hero.kicker}</span><span>{hero.title}</span></p>
        {rows}
      </div>
      <div className="aia-jobs">
        {agent.tiles.map((t, i) => (
          <button key={t.title} type="button" className="aia-job" onClick={() => ask(t.ask)} disabled={busy}>
            <span className="aia-job-n">0{i + 1}</span><span><b>{t.title}</b><small>{t.sub}</small></span>{Icon.go}
          </button>
        ))}
      </div>
      {bar(`Tell ${agent.persona} about the job`)}
    </>
  )
}

/** what each business's corner button says: its own offer, not one line for all five (the owner, 8 Dec 2026: "they all
 *  look the same here") */
const LAUNCH: Record<DemoAgent['id'], string> = {
  restaurant: 'Book a table',
  finance: 'Ask a broker',
  property: 'Find a home',
  clinic: 'Book a treatment',
  trades: 'Get a quote',
}

/**
 * THE TIME ON THE PHONES IS THE VISITOR'S OWN (the owner, 8 Dec 2026, of the mock-up's fixed "9:41": "the time in there
 * is wrong"). Read in the browser after the page has loaded, never on the server (whose clock and zone are not the
 * visitor's), and moved on every half minute. Until it is read the bar shows no time at all, not a made-up one.
 */
function useClock(): string {
  const [time, setTime] = useState('')
  useEffect(() => {
    const read = () => setTime(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: false }))
    read()
    const t = setInterval(read, 30_000)
    return () => clearInterval(t)
  }, [])
  return time
}

/** one phone: the frame, the status bar, and a screen inside it */
function Phone({ which, time, children }: { which: 'splash' | 'home' | 'chat'; time: string; children: ReactNode }) {
  return (
    <div className={`aia-phone aia-phone-${which}`} data-phone={which}>
      <div className="aia-screen">
        <div className="aia-status" aria-hidden><span className="aia-clock">{time}</span><span className="aia-island" />{Icon.status}</div>
        {children}
      </div>
    </div>
  )
}

type Dock = 'shut' | 'home' | 'chat'

function App({ agent, shown, dock, setDock, bookHref }: {
  agent: DemoAgent; shown: boolean; dock: Dock; setDock: (d: Dock) => void; bookHref: string
}) {
  const transport = useMemo(() => new DefaultChatTransport({ api: '/api/ai-agents', body: () => ({ agent: agent.id }) }), [agent.id])
  const { messages, sendMessage, setMessages, status, error } = useChat({ id: `demo-${agent.id}`, transport })
  const [text, setText] = useState('')
  const busy = status === 'submitted' || status === 'streaming'
  const full = messages.length >= DEMO_LIMITS.messages
  const previewLog = useRef<HTMLDivElement>(null)
  const dockLog = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // the logs scroll themselves, never the page: a reply must not drag the visitor down the page
  useEffect(() => {
    for (const el of [previewLog.current, dockLog.current]) if (el) el.scrollTop = el.scrollHeight
  }, [messages, status, shown, dock])
  // the corner window opened on its chat: the cursor is in the box
  useEffect(() => { if (dock === 'chat') inputRef.current?.focus({ preventScroll: true }) }, [dock])

  /* THE KEYBOARD ON A PHONE (the owner, 10 Dec 2026: "a black cover is blocking the input once opened"): a phone's
   * keyboard does not shrink the page, it slides the visible part over it, so a full-screen window pinned to the
   * page had its message bar under the keyboard and a black gap in view. The window follows the visible part instead. */
  const dockRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!vv || dock === 'shut') return
    const phone = window.matchMedia('(max-width: 640px)')
    const fit = () => {
      const el = dockRef.current
      if (!el) return
      if (!phone.matches) { el.style.removeProperty('--aia-vh'); el.style.removeProperty('--aia-vt'); return }
      el.style.setProperty('--aia-vh', `${Math.round(vv.height)}px`)
      el.style.setProperty('--aia-vt', `${Math.round(vv.offsetTop)}px`)
      const log = dockLog.current
      if (log) log.scrollTop = log.scrollHeight
    }
    fit()
    vv.addEventListener('resize', fit)
    vv.addEventListener('scroll', fit)
    phone.addEventListener('change', fit)
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); phone.removeEventListener('change', fit) }
  }, [dock, shown])

  const send = (raw: string) => {
    const t = raw.trim()
    if (!t || busy || full) return
    setText('')
    setDock('chat')
    void sendMessage({ text: t.slice(0, DEMO_LIMITS.input) })
  }
  const time = useClock()

  const home = <HomeBody agent={agent} ask={send} chat={() => setDock('chat')} busy={busy} />
  const thread = (
    <>
      <p className="aia-msg aia-bot">{agent.hello}</p>
      {messages.map(m => (
        // THE TOOL, SEEN (10 Dec 2026, "so we know tool calling works"): the parts in the order they came, so the
        // confirmation email the agent sends is its own line between what it said before and after
        <Fragment key={m.id}>
          {m.parts.map((part, i) => {
            if (part.type === 'text') {
              const raw = (part as { text?: string }).text ?? ''
              const t = (m.role === 'user' ? raw : demoReplyText(raw)).trim()
              return t ? <p key={i} className={`aia-msg ${m.role === 'user' ? 'aia-me' : 'aia-bot'}`}>{t}</p> : null
            }
            if (part.type !== 'tool-send_confirmation') return null
            // A CARD, AS THE SITE'S OWN AGENT SHOWS A BOOKING (the owner, 10 Dec 2026: "no tool call ui like our main page")
            const tp = part as unknown as { state: string; output?: { ok?: boolean; sent_to?: string; summary?: string; problem?: string } }
            if (tp.state !== 'output-available' && tp.state !== 'output-error') {
              return <div key={i} className="aia-card aia-card-busy" role="status"><span className="aia-dots" aria-hidden><i /><i /><i /></span><b>Sending your confirmation…</b></div>
            }
            return tp.output?.ok
              ? <div key={i} className="aia-card" role="status" data-emailed><b><span aria-hidden>✓</span> Confirmation emailed</b><span>{tp.output.sent_to}</span>{tp.output.summary && <small>{tp.output.summary}</small>}</div>
              : <div key={i} className="aia-card aia-card-no" role="alert"><b>The email was not sent</b><small>{tp.output?.problem ?? 'Something went wrong. Try again in a moment.'}</small></div>
          })}
        </Fragment>
      ))}
      {status === 'submitted' && <p className="aia-working" role="status">{agent.persona} is typing…</p>}
      {error && <p className="aia-msg aia-bot aia-problem" role="alert">{problemWords(error)}</p>}
      {full && <p className="aia-msg aia-bot">That is the end of this demo chat. <a href={bookHref}>Book a call</a> and we will show you one built for your business.</p>}
    </>
  )

  return (
    // divs, not <section>/<header>: globals.css pads every bare <section> on the marketing site
    <div className="aia-app" data-theme={agent.id} data-chat={agent.id} hidden={!shown}>
      {/* ── the showcase: three screens of the app. Anything pressed on them opens the real agent in the corner ── */}
      <div className="aia-phones" role="group" aria-label={`${agent.business}: the agent's three screens`}>
        <Phone which="splash" time={time}>
          <div className="aia-splash">
            <div className="aia-art" aria-hidden><i /><i /><i /></div>
            <p className="aia-splash-h">{agent.splash[0]}</p>
            <p className="aia-splash-p">{agent.splash[1]}</p>
            <button type="button" className="aia-start" onClick={() => setDock('home')}><span>Get started</span><span className="aia-start-go">{Icon.go}</span></button>
          </div>
        </Phone>

        <Phone which="home" time={time}>
          <div className="aia-homescreen">
            <div className="aia-top">
              <span className="aia-avatar" aria-hidden>{agent.business.slice(0, 1)}</span>
              <p className="aia-hi">{agent.greeting[0]}<small>{agent.business}</small></p>
            </div>
            {home}
          </div>
        </Phone>

        <Phone which="chat" time={time}>
          <div className="aia-chat">
            <div className="aia-head">
              <span className="aia-icon" aria-hidden>{Icon.back}</span>
              <p className="aia-title">{agent.business}</p>
              <span className="aia-new-space" aria-hidden />
            </div>
            <div className="aia-log" ref={previewLog} aria-hidden>{thread}</div>
            {/* the phone's message bar is a way in, not a second input: the agent is typed to in the corner */}
            <button type="button" className="aia-form aia-form-open" onClick={() => setDock('chat')}>
              <span>Type a message</span><span className="aia-send">{Icon.up}</span>
            </button>
          </div>
        </Phone>
      </div>

      <button type="button" className="aia-try" onClick={() => setDock(messages.length ? 'chat' : 'home')}>
        {Icon.chat}<span>Try the {agent.industry.toLowerCase()} agent</span>
      </button>

      {/* ── the agent itself: bottom right, as it would sit on this business's own site; the whole screen on a phone ── */}
      {shown && dock === 'shut' && (
        <button type="button" className="aia-launch" onClick={() => setDock(messages.length ? 'chat' : 'home')} aria-label={`Open the ${agent.business} agent`}>
          <span className="aia-launch-dot" aria-hidden>{Icon.chat}</span>
          <span className="aia-launch-text"><b>{LAUNCH[agent.id]}</b><small>{agent.business}</small></span>
        </button>
      )}
      {shown && dock !== 'shut' && (
        <div className="aia-dock" ref={dockRef} role="dialog" aria-label={`${agent.business}: AI agent, demo`} data-view={dock} data-lenis-prevent>
          <div className="aia-dock-head">
            {dock === 'chat'
              ? <button type="button" className="aia-icon" onClick={() => setDock('home')} aria-label="Back to the home screen">{Icon.back}</button>
              : <span className="aia-avatar" aria-hidden>{agent.business.slice(0, 1)}</span>}
            <p className="aia-dock-name">{agent.business}<small>AI agent · demo, a made-up business</small></p>
            {dock === 'chat' && messages.length > 0 && !busy && <button type="button" className="aia-new" onClick={() => setMessages([])}>New</button>}
            <button type="button" className="aia-icon" onClick={() => setDock('shut')} aria-label="Close">{Icon.close}</button>
          </div>
          {dock === 'home' ? (
            <div className="aia-dock-home">
              <p className="aia-dock-hello">{agent.greeting[0]} {agent.greeting[1]}</p>
              {home}
              <p className="aia-by">Demo agent · built by <b>MD Media</b></p>
            </div>
          ) : (
            <>
              <div className="aia-log" role="log" aria-live="polite" ref={dockLog}>{thread}</div>
              <form className="aia-form" onSubmit={e => { e.preventDefault(); send(text) }}>
                <label className="aia-sr" htmlFor={`aia-in-${agent.id}`}>Message {agent.business}</label>
                <input id={`aia-in-${agent.id}`} ref={inputRef} type="text" autoComplete="off" maxLength={DEMO_LIMITS.input} value={text}
                  onChange={e => setText(e.target.value)} placeholder={full ? 'This demo chat is finished' : 'Type a message'} disabled={full} />
                <button type="submit" className="aia-send" aria-label="Send" disabled={busy || full || !text.trim()}>{Icon.up}</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** the server's own words when it refused (a ceiling was reached), else a plain line */
function problemWords(e: Error): string {
  try { const j = JSON.parse(e.message) as { error?: string }; if (j?.error) return j.error } catch { /* not JSON */ }
  return 'That did not go through. Try again in a moment.'
}
