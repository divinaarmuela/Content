'use client'

import { useEffect, useState } from 'react'

/**
 * The /ai-agents hero's moving picture (the owner, 10 Dec 2026: "can we build a very good hero section?"): a message
 * arrives at an hour nobody is at the desk, the agent answers in seconds, and the job lands ready. Three of the page's
 * own made-up businesses (demo-agents-core), each in its own colour world ([data-theme], ai-agents.css), one after
 * another. It is a scripted picture, not the live agent: the live ones are in "Try one" below. Decorative, so hidden
 * from screen readers; with reduced motion it shows the first scene whole and stays still.
 */
type Scene = { theme: string; business: string; when: string; ask: string; reply: string; done: string; took: string }

const SCENES: readonly Scene[] = [
  { theme: 'restaurant', business: 'Olive & Ember', when: 'Fri · 11:47 pm', ask: 'Table for 4 tomorrow at 7? One of us is gluten-free.',
    reply: 'Done. 4 at 7:00 pm Saturday, and I’ve told the kitchen about the gluten-free guest. See you then!', done: 'Table booked · Sat 7:00 pm · 4 guests', took: 'Replied in 3 seconds' },
  { theme: 'clinic', business: 'Glow Room', when: 'Sun · 8:12 am', ask: 'Can I get a facial this Friday afternoon?',
    reply: 'Friday has 2:30 or 4:00 free. I’ve held 4:00 for you. Can I take a name and mobile to confirm?', done: 'Booking held · Fri 4:00 pm', took: 'Replied in 2 seconds' },
  { theme: 'trades', business: 'Ironbark Builders', when: 'Mon · 6:05 am', ask: 'How much to redo a small bathroom? Roughly.',
    reply: 'Most bathrooms land between $25k and $45k, and take 3 to 4 weeks. I can book a site visit so you get a real number.', done: 'Lead sent to the team · site visit requested', took: 'Replied in 4 seconds' },
]

// how long each beat lasts, in ms: the question, the typing dots, the answer, the result, then a pause before the next
const BEATS = [700, 1300, 1500, 1400, 3200]

export default function HeroChat() {
  const [i, setI] = useState(0)
  const [step, setStep] = useState(4) // 4 = the whole scene, the server's picture and the reduced-motion one
  const [still, setStill] = useState(true)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setStill(false)
    setStep(0)
  }, [])

  useEffect(() => {
    if (still) return
    const t = window.setTimeout(() => {
      if (step < BEATS.length - 1) setStep(step + 1)
      else { setI((i + 1) % SCENES.length); setStep(0) }
    }, BEATS[step])
    return () => window.clearTimeout(t)
  }, [i, step, still])

  const s = SCENES[i]
  return (
    <div className="aia-hc" data-theme={s.theme} aria-hidden="true">
      <div className="aia-hc-glow" />
      <div className="aia-hc-card" key={i}>
        <div className="aia-hc-top">
          <span className="aia-hc-orb" />
          <div><b>{s.business}</b><small>AI agent · online</small></div>
          <span className="aia-hc-when hm-mono">{s.when}</span>
        </div>
        <div className="aia-hc-body">
          {step >= 1 && <p className="aia-hc-me">{s.ask}</p>}
          {step === 2 && <p className="aia-hc-bot aia-hc-dots"><i /><i /><i /></p>}
          {step >= 3 && <p className="aia-hc-bot">{s.reply}</p>}
          {step >= 4 && <p className="aia-hc-done"><span>✓</span>{s.done}</p>}
        </div>
        <div className="aia-hc-foot hm-mono">
          <span className={step >= 3 ? 'is-on' : ''}>{s.took}</span>
          <span>{i + 1} / {SCENES.length}</span>
        </div>
      </div>
    </div>
  )
}
