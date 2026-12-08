'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { DEMO_AGENTS, DEMO_LIMITS, type DemoAgent, type DemoAgentId } from '../lib/demo-agents-core'

/**
 * THE FIVE AGENTS, EACH ITS OWN WIDGET (the owner, 8 Dec 2026: first "all the designs … look the same", then of the
 * site's own agent: "it's so nice, when clicked there's something different"). Each agent is drawn as the messenger
 * widget it would be on that business's site: a WELCOME screen in the business's own colours, type and shape — its
 * greeting, one bright card that opens the chat, the things people ask, and the thing that business shows people (a
 * menu card, the loan steps, two listings, a treatment menu, a quote sheet) — and the CHAT behind it. The numbers on
 * every panel are the same FACTS the agent answers from (demo-agents-core), so the two never disagree.
 *
 * Each agent keeps its own conversation while the page is open. Nothing is saved: a reload starts them again.
 */
export default function AgentShowcase({ bookHref }: { bookHref: string }) {
  const [picked, setPicked] = useState<DemoAgentId>(DEMO_AGENTS[0].id)
  return (
    <div className="aia-show">
      <div className="aia-list" role="tablist" aria-label="Choose a business">
        {DEMO_AGENTS.map((a, i) => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === picked} data-agent={a.id}
            className={`aia-pick${a.id === picked ? ' is-on' : ''}`} onClick={() => setPicked(a.id)}>
            <span className="aia-pick-n">( 0{i + 1} )</span>
            <span className="aia-pick-kind">{a.industry}</span>
            <span className="aia-pick-line">{a.line}</span>
          </button>
        ))}
      </div>
      <div className="aia-dock">
        {/* one widget per agent, kept mounted so each conversation survives a switch */}
        {DEMO_AGENTS.map(a => <Widget key={a.id} agent={a} shown={a.id === picked} bookHref={bookHref} />)}
      </div>
    </div>
  )
}

/* ── what each business shows on its welcome screen ──────────────────────── */

const PANELS: Record<DemoAgentId, ReactNode> = {
  restaurant: (
    <div className="aia-menu">
      <p className="aia-menu-est">Carlton · wood-fired Italian</p>
      <dl className="aia-menu-list">
        <div><dt>Wood-fired pizza</dt><dd>24 – 32</dd></div>
        <div><dt>Handmade pasta</dt><dd>28 – 36</dd></div>
        <div><dt>Bistecca, 600 g to share</dt><dd>95</dd></div>
        <div><dt>Tiramisu</dt><dd>16</dd></div>
      </dl>
      <p className="aia-menu-foot">Dinner Tue – Sun from 5:30 pm · Lunch Fri – Sun</p>
    </div>
  ),
  finance: (
    <ol className="aia-track">
      <li><span>1</span><div><strong>First call</strong><em>Free · about 20 minutes</em></div></li>
      <li><span>2</span><div><strong>Documents</strong><em>ID, payslips or tax returns, statements</em></div></li>
      <li><span>3</span><div><strong>Lender comparison</strong><em>A panel of more than 30 lenders</em></div></li>
      <li><span>4</span><div><strong>Pre-approval</strong><em>Typically 3 to 7 business days</em></div></li>
    </ol>
  ),
  property: (
    <div className="aia-listings">
      <div className="aia-listing">
        <div className="aia-listing-pic" data-pic="a"><span>Auction</span></div>
        <p className="aia-listing-price">$1.05m – $1.15m</p>
        <p className="aia-listing-addr">14/22 Albion St, Brunswick</p>
        <p className="aia-listing-spec">3 bed · 2 bath · 1 car</p>
      </div>
      <div className="aia-listing">
        <div className="aia-listing-pic" data-pic="b"><span>Private sale</span></div>
        <p className="aia-listing-price">$620k – $660k</p>
        <p className="aia-listing-addr">305/8 Separation St, Northcote</p>
        <p className="aia-listing-spec">2 bed · 1 bath · 1 car</p>
      </div>
    </div>
  ),
  clinic: (
    <ul className="aia-treat-list">
      <li><span>Signature facial</span><em>60 min</em><b>$149</b></li>
      <li><span>LED light therapy</span><em>30 min</em><b>$69</b></li>
      <li><span>Skin needling</span><em>60 min</em><b>$299</b></li>
      <li><span>Light chemical peel</span><em>45 min</em><b>$159</b></li>
    </ul>
  ),
  trades: (
    <div className="aia-quote">
      <table className="aia-quote-table">
        <thead><tr><th scope="col">Job</th><th scope="col">Range</th><th scope="col">On site</th></tr></thead>
        <tbody>
          <tr><th scope="row">Bathroom</th><td>$25k – $45k</td><td>3 – 4 wks</td></tr>
          <tr><th scope="row">Kitchen</th><td>$35k – $70k</td><td>4 – 6 wks</td></tr>
          <tr><th scope="row">Extension</th><td>from $4k / m²</td><td>4 – 6 mths</td></tr>
        </tbody>
      </table>
      <p className="aia-quote-foot">Ballpark only · a site visit confirms</p>
    </div>
  ),
}
const PANEL_TITLE: Record<DemoAgentId, string> = {
  restaurant: 'On the menu', finance: 'How a loan runs', property: 'For sale now', clinic: 'Treatments', trades: 'Ballpark sheet',
}

const Go = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
const Back = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 6-6 6 6 6" /></svg>
const Up = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>

function Widget({ agent, shown, bookHref }: { agent: DemoAgent; shown: boolean; bookHref: string }) {
  const transport = useMemo(() => new DefaultChatTransport({ api: '/api/ai-agents', body: () => ({ agent: agent.id }) }), [agent.id])
  const { messages, sendMessage, setMessages, status, error } = useChat({ id: `demo-${agent.id}`, transport })
  const [view, setView] = useState<'home' | 'chat'>('home')
  const [text, setText] = useState('')
  const busy = status === 'submitted' || status === 'streaming'
  const full = messages.length >= DEMO_LIMITS.messages
  const logRef = useRef<HTMLDivElement>(null)
  // the log scrolls itself, never the page: a reply must not drag the visitor down the page
  useEffect(() => { if (shown && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [messages, status, shown, view])

  const send = (raw: string) => {
    const t = raw.trim()
    if (!t || busy || full) return
    setText('')
    setView('chat')
    void sendMessage({ text: t.slice(0, DEMO_LIMITS.input) })
  }
  const said = (m: (typeof messages)[number]) => m.parts.filter(p => p.type === 'text').map(p => (p as { text?: string }).text ?? '').join('')
  const hasChat = messages.length > 0

  return (
    // divs, not <section>/<header>: globals.css pads every bare <section> on the marketing site
    <div className="aia-w" data-theme={agent.id} data-chat={agent.id} data-view={view} hidden={!shown} role="region" aria-label={`${agent.business}: demo agent`}>
      {view === 'home' ? (
        <div className="aia-home">
          <div className="aia-hero-card">
            <p className="aia-mark">{agent.business}</p>
            <p className="aia-hello">{agent.greeting[0]}<br />{agent.greeting[1]}</p>
          </div>
          <div className="aia-cards">
            <button type="button" className="aia-main" onClick={() => setView('chat')}>
              <span><b>{hasChat ? 'Continue the chat' : 'Chat with us'}</b><small>{hasChat ? 'Pick up where you left off' : 'Our assistant replies straight away'}</small></span>
              <span className="aia-main-go"><Go /></span>
            </button>
            <p className="aia-group">People ask</p>
            <div className="aia-rows">
              {agent.starters.map(s => <button key={s} type="button" className="aia-row" onClick={() => send(s)} disabled={busy}><span>{s}</span><Go /></button>)}
            </div>
            <p className="aia-group">{PANEL_TITLE[agent.id]}</p>
            <div className="aia-panel">{PANELS[agent.id]}</div>
            <p className="aia-by">Demo agent for a made-up business · built by <b>MD Media</b></p>
          </div>
        </div>
      ) : (
        <div className="aia-chat">
          <div className="aia-head">
            <button type="button" className="aia-icon" onClick={() => setView('home')} aria-label="Back to the welcome screen"><Back /></button>
            <span className="aia-avatar" aria-hidden>{agent.business.slice(0, 1)}</span>
            <p className="aia-title">{agent.business}<small>AI agent · demo</small></p>
            {hasChat && !busy && <button type="button" className="aia-new" onClick={() => setMessages([])}>New chat</button>}
          </div>
          <div className="aia-log" role="log" aria-live="polite" ref={logRef}>
            <p className="aia-msg aia-bot">{agent.hello}</p>
            {messages.map(m => {
              const t = said(m)
              return t ? <p key={m.id} className={`aia-msg ${m.role === 'user' ? 'aia-me' : 'aia-bot'}`}>{t}</p> : null
            })}
            {status === 'submitted' && <p className="aia-msg aia-bot aia-typing" role="status">Typing…</p>}
            {error && <p className="aia-msg aia-bot aia-problem" role="alert">{problemWords(error)}</p>}
            {full && <p className="aia-msg aia-bot">That is the end of this demo chat. <a href={bookHref}>Book a call</a> and we will show you one built for your business.</p>}
          </div>
          <form className="aia-form" onSubmit={e => { e.preventDefault(); send(text) }}>
            <label className="aia-sr" htmlFor={`aia-in-${agent.id}`}>Message {agent.business}</label>
            <input id={`aia-in-${agent.id}`} type="text" autoComplete="off" maxLength={DEMO_LIMITS.input} value={text}
              onChange={e => setText(e.target.value)} placeholder={full ? 'This demo chat is finished' : 'Type a message'} disabled={full} />
            <button type="submit" aria-label="Send" disabled={busy || full || !text.trim()}><Up /></button>
          </form>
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
