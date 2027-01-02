'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, type UIMessage } from 'ai'
import { readFirstVisit, visitUtm } from '../lib/utm-core'
import { SAVED_CHAT_KEY, SITE_AGENT_LIMITS, SITE_AGENT_LINKS, SITE_AGENT_SERVICES, linkParts, newChatId, raisesSiteAgent, readSavedChat, savedChatText, showsSiteAgent, workingWords } from '../lib/site-agent-core'
import './site-agent.css'

/**
 * THE WEBSITE'S AGENT, AS A BADGE (the owner, 3 Dec 2026: "an agent badge sitting bottom right"). Bottom right on the
 * public marketing pages only (site-agent-core `showsSiteAgent`). It talks first, and when the visitor wants a call it
 * asks /book-call's questions one at a time, saves the lead, asks when they are free, and books that time in the
 * conversation. No calendar opens here (the owner, 3 Dec 2026: "calendar should never open here but conversation
 * only"). /book-call stays as it is and is one tap away.
 *
 * THE LOOK (the owner, 3 Dec 2026, with a support messenger for reference: "clean UI … ours looks like AI slop"):
 * a round launcher; a HOME card first (a dark top with one greeting, then a few plain rows); the CHAT behind "Chat
 * with us" with a quiet header, soft grey bubbles with no outlines, the visitor in blue, and one round send button.
 * Nothing shouts. Its own stylesheet, every rule under `.sa`, because globals.css styles the site by bare element.
 */
// no pitch in the hello (the owner, 3 Dec 2026): it asks about them; the call comes up when they are interested
// …and no question either (the owner, 3 Dec 2026: "remove this from the first message"): the visitor speaks first
const GREETING = 'Hi, I’m the assistant by MD Media. Ask us anything about what we do.'

type Part = { type: string; text?: string; state?: string; toolCallId?: string; output?: unknown }
type ToolOut = {
  ok?: boolean; mode?: 'times' | 'team' | 'ask_when'
  slots?: { start: string; label: string }[]
  booked?: { label: string; timezone?: string; reschedule_url?: string | null }
}

const Icon = {
  chat: <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>,
  down: <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>,
  close: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>,
  back: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 6-6 6 6 6" /></svg>,
  send: <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>,
  spark: <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden><path d="M12 2.5l1.9 5.6a3 3 0 0 0 1.9 1.9l5.7 2-5.7 1.9a3 3 0 0 0-1.9 1.9L12 21.5l-1.9-5.7a3 3 0 0 0-1.9-1.9l-5.7-1.9 5.7-2a3 3 0 0 0 1.9-1.9L12 2.5z" /></svg>,
  go: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>,
}

export default function SiteAgent() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'home' | 'chat'>('home')
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // the nudge: shown once per visit, a few seconds in, never after it was closed or the chat was opened
  const [nudge, setNudge] = useState(false)
  useEffect(() => {
    let seen = false
    try { seen = sessionStorage.getItem('sa-nudged') === '1' } catch { /* no storage: show it once per page */ }
    if (seen) return
    // never on a phone: there is no empty corner for it, and it covered the hero buttons (mobile audit, 2 Jan 2027)
    if (window.matchMedia('(max-width: 760px)').matches) return
    const t = setTimeout(() => setNudge(true), 7000)
    return () => clearTimeout(t)
  }, [])
  const dismissNudge = () => { setNudge(false); try { sessionStorage.setItem('sa-nudged', '1') } catch { /* nothing to remember it in */ } }

  // IT SLIDES AWAY WHILE READING DOWN AND BACK WHEN SCROLLING UP (the owner, 17 Dec 2026), so it never sits
  // on the text. A few pixels either way are ignored (a resting thumb).
  const [away, setAway] = useState(false)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight))
      if (y < 80) { setAway(false); last = y; return }
      if (Math.abs(y - last) < 8) return
      setAway(y > last); last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // OUT OF THE WAY OF WHAT MATTERS (mobile audit, 2 Jan 2027): gone while the application form is on screen; on a
  // phone also while the hero, an enquiry row, a full-width button or the footer's links would be under it
  const [covering, setCovering] = useState(false)
  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = 0
      const h = window.innerHeight
      const inBand = (sel: string, from: number) => [...document.querySelectorAll(sel)].some(el => {
        const r = el.getBoundingClientRect()
        return r.height > 0 && r.bottom > from && r.top < h
      })
      const phone = window.matchMedia('(max-width: 760px)').matches
      setCovering(inBand('.h27 .wizard', h * 0.25) || (phone && inBand('.h27 .hero, .h27 .cta-strip, .h27 .selected .top .btn, .h27 .press-card button, .h27 .ps-app, .h27 footer, main form', h - 96)))
    }
    const ask = () => { if (!frame) frame = requestAnimationFrame(look) }
    look()
    window.addEventListener('scroll', ask, { passive: true }); window.addEventListener('resize', ask)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', ask); window.removeEventListener('resize', ask) }
  }, [pathname])

  const transport = useMemo(() => new DefaultChatTransport({
    api: '/api/site-agent',
    // the ad that brought them and the page they are on ride along, so the lead carries them as a form lead does
    body: () => ({ tracking: { utm: visitUtm(), first_visit: readFirstVisit(), page: window.location.pathname } }),
  }), [])
  // THE CHAT STAYS WITH THE VISITOR FROM PAGE TO PAGE (site-agent-core `readSavedChat`): read back from their own
  // browser when a page loads, written after every finished reply, cleared by "New chat".
  const [chat, setChat] = useState<{ id: string; messages: UIMessage[] }>(() => {
    try {
      const saved = typeof window === 'undefined' ? null : readSavedChat(window.localStorage.getItem(SAVED_CHAT_KEY), Date.now())
      if (saved) return { id: saved.id, messages: saved.messages as UIMessage[] }
    } catch { /* no storage: a fresh chat */ }
    return { id: newChatId(), messages: [] }
  })
  const { messages, sendMessage, status, error } = useChat({ id: chat.id, messages: chat.messages, transport })
  const busy = status === 'submitted' || status === 'streaming'
  useEffect(() => {
    if (busy) return
    try {
      const text = savedChatText(chat.id, messages, Date.now())
      if (text) window.localStorage.setItem(SAVED_CHAT_KEY, text)
    } catch { /* storage full or switched off: the chat still works, it just is not kept */ }
  }, [messages, busy, chat.id])
  const startNewChat = () => {
    try { window.localStorage.removeItem(SAVED_CHAT_KEY) } catch { /* nothing kept */ }
    setChat({ id: newChatId(), messages: [] }); setText('')
  }
  // a visitor with a chat under way goes straight back into it, not to the home card
  const hasChat = messages.length > 0
  const full = messages.length >= SITE_AGENT_LIMITS.messages

  /**
   * A PHONE'S KEYBOARD MUST NEVER COVER THE MESSAGE BOX (the owner, 3 Dec 2026: "a couple of times on mobile when I
   * type, the input bar doesn't go up but the keyboard shows up"). The open chat is the whole screen, sized in "dvh" —
   * and on an iPhone the keyboard does not shrink that; it slides over the bottom of the page, the message box with
   * it, and whether Safari then scrolls the box back into view is luck. So while the chat is open on a phone the panel
   * is sized to the part of the screen that is actually VISIBLE (visualViewport: the screen minus the keyboard), and
   * re-sized every time that changes. The box then sits on top of the keyboard every time, and the newest message is
   * brought back into view above it.
   */
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = rootRef.current; const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!open || !root || !vv) return
    if (!window.matchMedia('(max-width: 520px)').matches) return
    const fit = () => {
      root.style.setProperty('--sa-vh', `${Math.round(vv.height)}px`)
      root.style.setProperty('--sa-top', `${Math.round(vv.offsetTop)}px`)
      endRef.current?.scrollIntoView({ block: 'end' })
    }
    fit()
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit)
    // the page behind must not scroll while the chat is the screen (it is what drags the box under the keyboard)
    const before = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit)
      root.style.removeProperty('--sa-vh'); root.style.removeProperty('--sa-top')
      document.documentElement.style.overflow = before
    }
  }, [open])

  // newest words stay in view
  useEffect(() => {
    if (!open || view !== 'chat') return
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, status, open, view])
  // The text box takes the cursor when the chat opens, but NOT on a phone (the owner, 3 Dec 2026: "on phone when we
  // first open the chat it goes keyboard straight away without seeing the MD Media text"): there the keyboard would
  // cover half the screen before the greeting was read. A phone visitor taps the box when they are ready to type.
  useEffect(() => {
    if (!open || view !== 'chat') return
    const phone = window.matchMedia('(pointer: coarse), (max-width: 520px)').matches
    if (!phone) inputRef.current?.focus()
  }, [open, view])

  if (!showsSiteAgent(pathname)) return null

  const send = (words: string) => {
    const t = words.trim()
    if (!t || busy || full) return
    setText('')
    void sendMessage({ text: t.slice(0, SITE_AGENT_LIMITS.input) })
  }
  const lastId = messages[messages.length - 1]?.id
  // the dots, and a line when it is saving, checking or booking (site-agent-core `workingWords`)
  const working = workingWords(status, messages as never)
  const lastBotId = [...messages].reverse().find(m => m.role === 'assistant')?.id

  return (
    <div ref={rootRef} className={`sa${open ? ' sa-open' : ''}${raisesSiteAgent(pathname) ? ' sa-raised' : ''}${(away || covering) && !open ? ' sa-away' : ''}`}>
      {open && (
        // divs, not <section>/<header>: globals.css pads every bare <section> on the marketing site by 100px
        <div className="sa-panel" role="dialog" aria-label="Chat with MD Media" data-lenis-prevent>
          {view === 'home' ? (
            <div className="sa-home">
              <div className="sa-hero">
                <div className="sa-hero-top">
                  {/* the site's own logo, as the navbar draws it — never redrawn, never recoloured */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/MDLogo-trim.png" alt="MD Media Marketing" className="sa-logo" />
                  <button type="button" className="sa-icon sa-icon-light" onClick={() => setOpen(false)} aria-label="Close">{Icon.close}</button>
                </div>
                <p className="sa-hello">Hi there.<br />How can we help?</p>
                <p className="sa-hello-note"><span className="sa-live" aria-hidden />Q1 2027 intake now open</p>
              </div>
              <div className="sa-cards">
                <button type="button" className="sa-row sa-row-main" onClick={() => setView('chat')}>
                  <span><b>{hasChat ? 'Continue your chat' : 'Chat with us'}</b><small>{hasChat ? 'Pick up where you left off' : 'Our assistant replies straight away'}</small></span>
                  <span className="sa-row-go">{Icon.go}</span>
                </button>
                {/* THE Q1 2027 INTAKE, SECOND ONLY TO THE CHAT (the owner, 28 Dec 2026: "the Ask us anything banner should
                    mention applying for Q1"): it opens the chat and asks to apply, and the agent takes it from there */}
                <button type="button" className="sa-row sa-row-q1" disabled={busy || full} onClick={() => { setView('chat'); send('I would like to apply for a Q1 2027 spot') }} data-apply-q1>
                  <span><b>Apply for Q1 2027</b><small>Limited spots · apply right here in the chat</small></span>
                  <span className="sa-row-go">{Icon.go}</span>
                </button>
                {/* THE NAVBAR'S OWN LINKS, IN ITS WORDS AND ITS ORDER (the owner, 3 Dec 2026: "look at this navbar"):
                    the six under Services ▾ first, then Work, Journal, Events, About, Contact and Book a call */}
                <p className="sa-group">Services</p>
                <div className="sa-list">
                  {SITE_AGENT_SERVICES.map(l => (
                    <a key={l.href} className="sa-row" href={l.href}><span>{l.label}</span><span className="sa-row-go">{Icon.go}</span></a>
                  ))}
                </div>
                <div className="sa-list">
                  {SITE_AGENT_LINKS.map(l => (
                    <a key={l.href} className="sa-row" href={l.href}><span>{l.label}</span><span className="sa-row-go">{Icon.go}</span></a>
                  ))}
                </div>
              </div>
              <p className="sa-by sa-by-home">Assistant by <b>MD Media</b></p>
            </div>
          ) : (
            <>
              <div className="sa-head">
                <button type="button" className="sa-icon" onClick={() => setView('home')} aria-label="Back">{Icon.back}</button>
                <span className="sa-avatar" aria-hidden>MD</span>
                <p className="sa-title">MD Media<small>Assistant by MD Media</small></p>
                {hasChat && !busy && <button type="button" className="sa-new" onClick={startNewChat} data-new-chat>New chat</button>}
                <button type="button" className="sa-icon" onClick={() => setOpen(false)} aria-label="Close the chat">{Icon.close}</button>
              </div>

              <div className="sa-log" aria-live="polite">
                <div className="sa-msg sa-bot"><p>{GREETING}</p></div>
                {messages.map(m => (
                  <div key={m.id} className="sa-turn">
                    {(m.parts as Part[]).map((p, i) => {
                      if (p.type === 'text' && p.text?.trim()) {
                        // a page the agent names ("/work") is a link the visitor can press
                        return (
                          <div key={i} className={`sa-msg ${m.role === 'user' ? 'sa-me' : 'sa-bot'}`}>
                            <p>{m.role === 'user' ? p.text : linkParts(p.text).map((x, k) => (x.href ? <a key={k} href={x.href}>{x.text}</a> : x.text))}</p>
                          </div>
                        )
                      }
                      // the tappable answers — only under the newest message, and only until one is tapped
                      if (p.type === 'tool-show_options' && p.state === 'output-available' && m.id === lastId && !busy) {
                        const options = (p.output as { options?: string[] })?.options ?? []
                        return (
                          <div key={i} className="sa-options">
                            {options.map(o => <button key={o} type="button" className="sa-option" onClick={() => send(o)}>{o}</button>)}
                          </div>
                        )
                      }
                      // THE CALL IS BOOKED IN THE CONVERSATION (3 Dec 2026): the open times as buttons, then a line
                      // that says it is booked. No calendar: when none suit, the visitor says when and it is checked.
                      if ((p.type === 'tool-book_call' || p.type === 'tool-find_times' || p.type === 'tool-confirm_time') && p.state === 'output-available') {
                        const out = p.output as ToolOut
                        if (out?.booked) {
                          return (
                            <div key={p.toolCallId ?? i} className="sa-booked" data-booked>
                              <b>You’re booked in</b>
                              <span>{out.booked.label} · {out.booked.timezone ?? 'Melbourne time'}</span>
                              {/* no link out of the chat (the owner, 3 Dec 2026: "why does it have 'Need to change it' taking
                                  to a different page"): the invite in their inbox is where a time is changed */}
                              <small>Need to change it? Use the link in the invite we’ve emailed you.</small>
                            </div>
                          )
                        }
                        if (out?.mode === 'times' && out.slots?.length && m.id === lastId && !busy) {
                          return (
                            <div key={p.toolCallId ?? i} className="sa-options" data-slots>
                              {out.slots.map(s => <button key={s.start} type="button" className="sa-option" onClick={() => send(s.label)}>{s.label}</button>)}
                              <button type="button" className="sa-option sa-option-quiet" onClick={() => send('None of those suit me, can we do another time?')}>Another time</button>
                            </div>
                          )
                        }
                      }
                      return null
                    })}
                    {m.id === lastBotId && !busy && <p className="sa-meta">Assistant by MD Media</p>}
                  </div>
                ))}
                {working !== null && (
                  <div className="sa-msg sa-bot sa-working" role="status" data-working>
                    <span className="sa-typing" aria-label={working || 'Typing'}><span /><span /><span /></span>
                    {working && <em>{working}</em>}
                  </div>
                )}
                {error && (
                  <div className="sa-msg sa-bot">
                    <p>Sorry, the chat isn’t working right now. You can still <a href="/book-call">book a call here</a>.</p>
                  </div>
                )}
                {full && !error && <div className="sa-msg sa-bot"><p>This chat has reached its limit. You can <a href="/book-call">book a call here</a>.</p></div>}
                <div ref={endRef} />
              </div>

              <form className="sa-form" onSubmit={e => { e.preventDefault(); send(text) }}>
                <label className="sa-hide" htmlFor="sa-input">Your message</label>
                <textarea id="sa-input" ref={inputRef} rows={1} value={text} maxLength={SITE_AGENT_LIMITS.input} disabled={full}
                  onChange={e => setText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text) } }}
                  placeholder="Message…" />
                <button type="submit" className="sa-send" disabled={busy || full || !text.trim()} aria-label="Send">{Icon.send}</button>
              </form>
              <p className="sa-foot">Anything you share goes to the MD Media team. <a href="/privacy">Privacy</a> · <a href="/book-call">Use the form instead</a></p>
              {/* the maker's tag (the owner, 3 Dec 2026: "add a tag in the AI bot as by MD Media") */}
              <p className="sa-by">Assistant by <b>MD Media</b></p>
            </>
          )}
        </div>
      )}

      {/* A NUDGE, ONCE (the owner, 3 Dec 2026: "something unique so users nudge to use it"). What the reading said:
          not the moment they land, easy to close, specific words, and not again and again. So: after a few seconds,
          one small line above the launcher, with a cross; closed or used, it does not come back this visit. */}
      {nudge && !open && (
        <div className="sa-nudge" role="status">
          {/* THE Q1 2027 INTAKE ON THE WHITE LINE ABOVE THE CHARACTERS (the owner, 28 Dec 2026): pressed, the chat opens
              and asks to apply, and the agent takes the application */}
          <button type="button" className="sa-nudge-text" data-nudge-q1 onClick={() => { dismissNudge(); setOpen(true); setView('chat'); send('I would like to apply for a Q1 2027 spot') }}>
            <span className="sa-live" aria-hidden /><b>Q1 2027 intake open.</b> Apply right here in the chat.
          </button>
          <button type="button" className="sa-nudge-x" onClick={dismissNudge} aria-label="Dismiss">{Icon.close}</button>
        </div>
      )}

      {/* THE LAUNCHER: THE FOUNDERS PEEK OVER THE BUTTON (the owner, 3 Dec 2026: "the badge now instead of a star", then
          "why can't it seem natural and fit in nicely", then of the pair squeezed into the pill: "it looks weird").
          A cartoon Divina and Martin, no frame and no background, stand BEHIND the button and wave over its top edge;
          the button hides where the picture ends. A see-through animated picture so it plays on every phone, a still
          for anyone who asks for less motion. Pressing them opens the chat, as the button does. */}
      <div className={`sa-launch${open ? ' sa-launch-open' : ''}`}>
        {!open && (
          <span className="sa-duo" aria-hidden onClick={() => { dismissNudge(); setOpen(true); if (hasChat) setView('chat') }}>
            <picture>
              {/* not shown on a phone, so not downloaded there either (346 KB) */}
              <source media="(max-width: 760px)" srcSet="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" />
              <source media="(prefers-reduced-motion: reduce)" srcSet="/agent/founders-still.png" />
              <img src="/agent/founders.webp" alt="MD Media's founders, ready to chat" width={240} height={156} decoding="async" />
            </picture>
          </span>
        )}
        <button type="button" className={`sa-badge${open ? ' sa-badge-open' : ''}`} onClick={() => { dismissNudge(); if (!open && hasChat) setView('chat'); setOpen(v => !v) }} aria-expanded={open} aria-label={open ? 'Close the chat' : 'Chat with MD Media'}>
          {open ? Icon.down : <><span className="sa-badge-icon">{Icon.chat}</span><span className="sa-badge-label">Ask MD Media</span></>}
        </button>
      </div>
    </div>
  )
}
