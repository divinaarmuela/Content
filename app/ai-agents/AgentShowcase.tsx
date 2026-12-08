'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { DEMO_AGENTS, DEMO_LIMITS, type DemoAgent, type DemoAgentId } from '../lib/demo-agents-core'

/**
 * THE FIVE AGENTS AS FIVE PHONE APPS (the owner, 8 Dec 2026, with four app concepts for reference: "I need this exact
 * UI … make it beautiful like this … no more AI slop"). Each agent is shown the way those concepts show an assistant:
 * three phone screens side by side — a SPLASH with one glowing shape and one big line, a HOME with a greeting, a card
 * and four things to tap, and the CHAT — in that business's own colour world (ai-agents.css, one per `data-theme`).
 * The shapes are drawn in CSS: the references' 3D renders are their designers' artwork and are not copied.
 *
 * THE CHAT IS REAL: the third phone talks to the agent (demo-agents-core), a tile on the second sends its question,
 * and the first phone's button moves on. On a phone-width screen one phone is shown at a time and those same buttons
 * walk through the three screens, as the app itself would.
 *
 * Each agent keeps its own conversation while the page is open. Nothing is saved: a reload starts them again.
 */
export default function AgentShowcase({ bookHref }: { bookHref: string }) {
  const [picked, setPicked] = useState<DemoAgentId>(DEMO_AGENTS[0].id)
  const agent = DEMO_AGENTS.find(a => a.id === picked) ?? DEMO_AGENTS[0]
  return (
    <div className="aia-show">
      <div className="aia-list" role="tablist" aria-label="Choose a business">
        {DEMO_AGENTS.map(a => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === picked} data-agent={a.id}
            className={`aia-pick${a.id === picked ? ' is-on' : ''}`} onClick={() => setPicked(a.id)}>
            {a.industry}
          </button>
        ))}
      </div>
      <p className="aia-line"><b>{agent.business}</b> · {agent.line}</p>
      {/* one app per agent, kept mounted so each conversation survives a switch */}
      {DEMO_AGENTS.map(a => <App key={a.id} agent={a} shown={a.id === picked} bookHref={bookHref} />)}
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
  status: (
    <svg viewBox="0 0 64 14" width="56" height="12" fill="currentColor" aria-hidden>
      <rect x="0" y="9" width="3" height="4" rx="0.8" /><rect x="5" y="6.5" width="3" height="6.5" rx="0.8" /><rect x="10" y="4" width="3" height="9" rx="0.8" /><rect x="15" y="1.5" width="3" height="11.5" rx="0.8" />
      <path d="M31 3.2a8 8 0 0 1 6.6 3.1l-1.3 1.2a6.2 6.2 0 0 0-10.6 0l-1.3-1.2A8 8 0 0 1 31 3.2Zm0 3.6a4.6 4.6 0 0 1 3.9 2l-1.3 1.2a2.9 2.9 0 0 0-5.2 0l-1.3-1.2a4.6 4.6 0 0 1 3.9-2Zm0 3.5 1.5 1.9h-3l1.5-1.9Z" />
      <rect x="43" y="2" width="18" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.5" /><rect x="44.6" y="3.6" width="13" height="6.8" rx="1.6" /><rect x="62" y="5" width="1.6" height="4" rx="0.8" opacity="0.5" />
    </svg>
  ),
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

function App({ agent, shown, bookHref }: { agent: DemoAgent; shown: boolean; bookHref: string }) {
  const transport = useMemo(() => new DefaultChatTransport({ api: '/api/ai-agents', body: () => ({ agent: agent.id }) }), [agent.id])
  const { messages, sendMessage, setMessages, status, error } = useChat({ id: `demo-${agent.id}`, transport })
  /** the screen a phone-width visitor is on; a wide screen shows all three at once */
  const [screen, setScreen] = useState<'splash' | 'home' | 'chat'>('splash')
  const [text, setText] = useState('')
  const busy = status === 'submitted' || status === 'streaming'
  const full = messages.length >= DEMO_LIMITS.messages
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // the log scrolls itself, never the page: a reply must not drag the visitor down the page
  useEffect(() => { if (shown && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [messages, status, shown, screen])

  const send = (raw: string) => {
    const t = raw.trim()
    if (!t || busy || full) return
    setText('')
    setScreen('chat')
    void sendMessage({ text: t.slice(0, DEMO_LIMITS.input) })
  }
  const toChat = () => { setScreen('chat'); inputRef.current?.focus({ preventScroll: true }) }
  const said = (m: (typeof messages)[number]) => m.parts.filter(p => p.type === 'text').map(p => (p as { text?: string }).text ?? '').join('')
  const hero = HERO[agent.id]
  const time = useClock()

  return (
    // divs, not <section>/<header>: globals.css pads every bare <section> on the marketing site
    <div className="aia-app" data-theme={agent.id} data-chat={agent.id} data-screen={screen} hidden={!shown} role="region" aria-label={`${agent.business}: demo app`}>
      <Phone which="splash" time={time}>
        <div className="aia-splash">
          <div className="aia-art" aria-hidden><i /><i /><i /></div>
          <p className="aia-splash-h">{agent.splash[0]}</p>
          <p className="aia-splash-p">{agent.splash[1]}</p>
          <button type="button" className="aia-start" onClick={() => setScreen('home')}><span>Get started</span><span className="aia-start-go">{Icon.go}</span></button>
        </div>
      </Phone>

      <Phone which="home" time={time}>
        <div className="aia-homescreen">
          <div className="aia-top">
            <span className="aia-avatar" aria-hidden>{agent.business.slice(0, 1)}</span>
            <p className="aia-hi">{agent.greeting[0]}<small>{agent.business}</small></p>
          </div>
          <div className="aia-herocard">
            <p className="aia-kicker">{hero.kicker}</p>
            <p className="aia-herotitle">{hero.title}</p>
            <dl className="aia-herorows">
              {hero.rows.map(([l, r]) => <div key={l}><dt>{l}</dt><dd>{r}</dd></div>)}
            </dl>
          </div>
          <p className="aia-ask">What would you like to do today?</p>
          <div className="aia-tiles">
            {agent.tiles.map((t, i) => (
              <button key={t.title} type="button" className="aia-tile" data-n={i + 1} onClick={() => send(t.ask)} disabled={busy}>
                <b>{t.title}</b><small>{t.sub}</small>
              </button>
            ))}
          </div>
          <button type="button" className="aia-dockbar" onClick={toChat}>
            <span>Ask {agent.persona} a question</span><span className="aia-dock-go">{Icon.up}</span>
          </button>
        </div>
      </Phone>

      <Phone which="chat" time={time}>
        <div className="aia-chat">
          <div className="aia-head">
            <button type="button" className="aia-icon" onClick={() => setScreen('home')} aria-label="Back to the home screen">{Icon.back}</button>
            <p className="aia-title">{agent.business}</p>
            {messages.length > 0 && !busy
              ? <button type="button" className="aia-new" onClick={() => setMessages([])}>New</button>
              : <span className="aia-new-space" aria-hidden />}
          </div>
          <div className="aia-log" role="log" aria-live="polite" ref={logRef}>
            <p className="aia-msg aia-bot">{agent.hello}</p>
            {messages.map(m => {
              const t = said(m)
              return t ? <p key={m.id} className={`aia-msg ${m.role === 'user' ? 'aia-me' : 'aia-bot'}`}>{t}</p> : null
            })}
            {status === 'submitted' && <p className="aia-working" role="status">{agent.persona} is typing…</p>}
            {error && <p className="aia-msg aia-bot aia-problem" role="alert">{problemWords(error)}</p>}
            {full && <p className="aia-msg aia-bot">That is the end of this demo chat. <a href={bookHref}>Book a call</a> and we will show you one built for your business.</p>}
          </div>
          <form className="aia-form" onSubmit={e => { e.preventDefault(); send(text) }}>
            <label className="aia-sr" htmlFor={`aia-in-${agent.id}`}>Message {agent.business}</label>
            <input id={`aia-in-${agent.id}`} ref={inputRef} type="text" autoComplete="off" maxLength={DEMO_LIMITS.input} value={text}
              onChange={e => setText(e.target.value)} placeholder={full ? 'This demo chat is finished' : 'Type a message'} disabled={full} />
            <button type="submit" aria-label="Send" disabled={busy || full || !text.trim()}>{Icon.up}</button>
          </form>
        </div>
      </Phone>
    </div>
  )
}

/** the server's own words when it refused (a ceiling was reached), else a plain line */
function problemWords(e: Error): string {
  try { const j = JSON.parse(e.message) as { error?: string }; if (j?.error) return j.error } catch { /* not JSON */ }
  return 'That did not go through. Try again in a moment.'
}
