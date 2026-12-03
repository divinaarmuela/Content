'use client'

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import CallEmbed from '../book-call/CallEmbed'
import { readFirstVisit, visitUtm } from '../lib/utm-core'
import { SITE_AGENT_LIMITS, showsSiteAgent } from '../lib/site-agent-core'
import type { CallAnswers } from '../lib/book-call-core'
import './site-agent.css'

/**
 * THE WEBSITE'S AGENT, AS A BADGE (the owner, 3 Dec 2026: "an agent badge sitting bottom right"). Bottom right on the
 * public marketing pages only (site-agent-core `showsSiteAgent`). It asks /book-call's questions one at a time, saves
 * the lead, and opens the Calendly calendar inside the chat. /book-call stays as it is and is always one tap away.
 *
 * Its own stylesheet, every rule under `.sa`, because globals.css styles the marketing site by bare element.
 */
const GREETING = 'Hi, I’m MD Media’s AI assistant. I can answer questions about what we do and book you a free 10-minute call. What are you looking for help with?'

type Part = { type: string; text?: string; state?: string; toolCallId?: string; output?: unknown }

const Calendar = memo(function Calendar({ prefill, answers }: { prefill: { name?: string; email?: string }; answers: CallAnswers }) {
  return <div className="sa-cal"><CallEmbed prefill={prefill} answers={answers} /></div>
}, (a, b) => JSON.stringify(a) === JSON.stringify(b))

export default function SiteAgent() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const transport = useMemo(() => new DefaultChatTransport({
    api: '/api/site-agent',
    // the ad that brought them and the page they are on ride along, so the lead carries them as a form lead does
    body: () => ({ tracking: { utm: visitUtm(), first_visit: readFirstVisit(), page: window.location.pathname } }),
  }), [])
  const { messages, sendMessage, status, error } = useChat({ transport })
  const busy = status === 'submitted' || status === 'streaming'
  const full = messages.length >= SITE_AGENT_LIMITS.messages
  const booked = messages.some(m => (m.parts as Part[]).some(p => p.type === 'tool-book_call' && p.state === 'output-available' && (p.output as { ok?: boolean })?.ok))

  const calRef = useRef<HTMLDivElement>(null)
  // newest words stay in view; once the calendar is there, ITS top does (it is taller than the chat)
  useEffect(() => {
    if (!open) return
    if (booked && calRef.current) calRef.current.scrollIntoView({ block: 'start' })
    else endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, status, open, booked])
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])

  if (!showsSiteAgent(pathname)) return null

  const send = (words: string) => {
    const t = words.trim()
    if (!t || busy || full) return
    setText('')
    void sendMessage({ text: t.slice(0, SITE_AGENT_LIMITS.input) })
  }
  const lastId = messages[messages.length - 1]?.id

  return (
    <div className={`sa${booked ? ' sa-wide' : ''}`}>
      {open && (
        // divs, not <section>/<header>: globals.css pads every bare <section> on the marketing site by 100px
        <div className="sa-panel" role="dialog" aria-label="Chat with MD Media">
          <div className="sa-head">
            <div>
              <p className="sa-title">MD Media</p>
              <p className="sa-sub">AI assistant · book a free 10-minute call</p>
            </div>
            <button type="button" className="sa-x" onClick={() => setOpen(false)} aria-label="Close the chat">×</button>
          </div>

          <div className="sa-log" aria-live="polite">
            <div className="sa-msg sa-bot"><p>{GREETING}</p></div>
            {messages.map(m => (
              <div key={m.id} className="sa-turn">
                {(m.parts as Part[]).map((p, i) => {
                  if (p.type === 'text' && p.text?.trim()) {
                    return <div key={i} className={`sa-msg ${m.role === 'user' ? 'sa-me' : 'sa-bot'}`}><p>{p.text}</p></div>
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
                  if (p.type === 'tool-book_call' && p.state === 'output-available') {
                    const out = p.output as { ok?: boolean; prefill?: { name?: string; email?: string }; answers?: CallAnswers }
                    if (out?.ok && out.prefill && out.answers) return <div key={p.toolCallId ?? i} ref={calRef}><Calendar prefill={out.prefill} answers={out.answers} /></div>
                  }
                  return null
                })}
              </div>
            ))}
            {status === 'submitted' && <div className="sa-msg sa-bot sa-typing" aria-label="Typing"><span /><span /><span /></div>}
            {error && (
              <div className="sa-msg sa-bot sa-error">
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
              placeholder="Type your message" />
            <button type="submit" className="sa-send" disabled={busy || full || !text.trim()}>Send</button>
          </form>
          <p className="sa-foot">AI assistant. Your details go to MD Media to arrange your call. <a href="/privacy">Privacy</a> · <a href="/book-call">Use the form instead</a></p>
        </div>
      )}

      <button type="button" className="sa-badge" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-label={open ? 'Close the chat' : 'Chat with MD Media'}>
        <span className="sa-dot" aria-hidden />
        {open ? 'Close' : 'Chat with us'}
      </button>
    </div>
  )
}
