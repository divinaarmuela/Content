import { spaceMono } from '../components/space-mono'
import MdNav from '../components/md-nav/MdNav'
import MdFooter from '../components/md-footer/MdFooter'
import LamaContact from '../components/lama/LamaContact'
import Reveal from '../components/lama/Reveal'
import Rule from '../components/lama/Rule'
import { archivo, sometype, interTight } from '../components/lama/fonts'
import styles from './events.module.css'
import { media } from '../lib/asset'
import EventBooking from './EventBooking'
import FloatingCta from './FloatingCta'


const ACCENT = '#FFFFFF'
const SANS = "var(--font-inter-tight), 'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif"
/** short section labels: the body face, not a typewriter one, and barely tracked */
const LABEL: React.CSSProperties = { fontFamily: SANS, fontSize: 13, fontWeight: 500, letterSpacing: '0.04em', textTransform: 'uppercase' }
const HERO_VIDEO = media('jason-hero.mp4')

// Future CMS seam: this array becomes a database fetch in the CMS pass.

const manifesto = [
  'It’s for you if you’ve ever left a “networking” event feeling like everyone was selling and no one was listening.',
  'It’s for you if you’re more interested in what someone does than what they can do for you.',
  'It’s for you if you get curious about industries that aren’t yours, if you’d rather ask a good question than deliver a good pitch.',
  'It’s for the givers. The ones who connect two people who’ll never work with them, just because it makes sense. The ones who show up to learn, not to leverage.',
]

const expect = [
  { title: 'Small by design', body: 'Capped numbers so every conversation can go somewhere real. You’ll meet the room, not a crowd.' },
  { title: 'Mixed industries', body: 'Founders, marketers, creators, and builders from different worlds, chosen for curiosity, not category.' },
  { title: 'No pitching', body: 'Come to learn, give, and connect. The best business that comes from these rooms is never the point of them.' },
]

const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`

export default function EventsPage() {
  return (
    <div className={`${spaceMono.variable} ${archivo.variable} ${sometype.variable} ${interTight.variable}`} style={{ background: '#0B0B0B', color: '#ffffff', fontFamily: SANS, fontWeight: 400, WebkitFontSmoothing: 'antialiased', overflowX: 'hidden', position: 'relative' }}>
      <div style={{ position: 'fixed', inset: 0, zIndex: 200, pointerEvents: 'none', mixBlendMode: 'overlay', opacity: 0.05, backgroundImage: NOISE }} />

      <MdNav band />

      {/* HERO */}
      <header style={{ position: 'relative', minHeight: '92vh', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: '140px clamp(20px, 4vw, 52px) clamp(44px, 6vh, 72px)', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: 0, zIndex: 0, opacity: 0.4 }}>
          <video src={HERO_VIDEO} autoPlay muted loop playsInline preload="auto" aria-label="Guests at an MD Media event" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </div>
        <div style={{ position: 'absolute', inset: 0, zIndex: 1, background: 'linear-gradient(180deg, rgba(11,11,11,0.55) 0%, rgba(11,11,11,0.5) 45%, #0B0B0B 100%)' }} />
        <div style={{ position: 'relative', zIndex: 3, width: '100%' }}>
          <Reveal gate={false}>
            <p style={{ ...LABEL, color: 'rgba(255,255,255,0.65)', margin: '0 0 30px' }}>events / the room</p>
          </Reveal>
          <h1 style={{ fontWeight: 500, fontSize: 'clamp(2.6rem, 8.5vw, 7.5rem)', lineHeight: 0.92, letterSpacing: '-0.045em', margin: '0 0 28px', maxWidth: 1100 }}>
            <Reveal gate={false} delay={120} className="block"><span style={{ display: 'block', paddingBottom: '0.08em' }}>A room for the people</span></Reveal>
            <Reveal gate={false} delay={240} className="block"><span style={{ display: 'block', paddingBottom: '0.08em', color: 'rgba(255,255,255,0.55)' }}>who are loud for a living.</span></Reveal>
          </h1>
          <Reveal gate={false} delay={360}>
            <p style={{ maxWidth: 600, fontSize: 'clamp(1.05rem, 1.5vw, 1.25rem)', lineHeight: 1.55, color: 'rgba(255,255,255,0.7)', margin: 0 }}>Small, intentional gatherings for founders, marketers, and builders who{'’'}d rather ask a good question than deliver a good pitch.</p>
          </Reveal>
          <Reveal gate={false} delay={480}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 34 }}>
              <a href="#join" className={styles.btn}>Secure your room <span className={styles.arrow} aria-hidden>→</span></a>
            </div>
          </Reveal>
        </div>
      </header>

      {/* WHY EVENTS */}
      <section style={{ padding: 'clamp(80px, 13vh, 170px) clamp(20px, 4vw, 52px)', borderTop: '1px solid rgba(255,255,255,0.16)' }}>
        <div className={styles.whyGrid}>
          <div>
            <p style={{ ...LABEL, color: ACCENT, margin: '0 0 22px' }}>why we do this</p>
            <Rule className="bg-white/30" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            <h2 style={{ fontWeight: 500, fontSize: 'clamp(1.5rem, 3vw, 2.4rem)', lineHeight: 1.18, letterSpacing: '-0.025em', margin: 0, textWrap: 'balance' }}>
              <Reveal gate={false} className="block"><span style={{ display: 'block', paddingBottom: '0.08em' }}>We build visibility for a living, so we</span></Reveal>
              <Reveal gate={false} delay={120} className="block"><span style={{ display: 'block', paddingBottom: '0.08em' }}>know how lonely the work can be.</span></Reveal>
            </h2>
            <Reveal gate={false}>
              <p style={{ fontSize: 'clamp(1.05rem, 1.3vw, 1.2rem)', lineHeight: 1.6, color: 'rgba(255,255,255,0.7)', margin: 0 }}>The people who put themselves out there every day, posting, pitching, building in public, rarely have a room that gets it. Most {'“'}networking{'”'} is transactional: everyone selling, no one listening.</p>
            </Reveal>
            <Reveal gate={false}>
              <p style={{ fontSize: 'clamp(1.05rem, 1.3vw, 1.2rem)', lineHeight: 1.6, color: 'rgba(255,255,255,0.55)', margin: 0 }}>So we started hosting the kind of gathering we always wanted to be in. No name-tag small talk, no leverage. Just genuinely interesting people, curious about each other{'’'}s work, in a space designed for real conversation. Content-led marketing is about connection, our events are simply that idea, offline.</p>
            </Reveal>
          </div>
        </div>
      </section>

      {/* WHO THIS ROOM IS FOR */}
      <section style={{ padding: 'clamp(80px, 13vh, 180px) clamp(20px, 4vw, 52px)', borderTop: '1px solid rgba(255,255,255,0.16)', background: '#0E0E0E' }}>
        <h2 style={{ fontWeight: 500, fontSize: 'clamp(2rem, 5.5vw, 4.4rem)', lineHeight: 1.0, letterSpacing: '-0.04em', margin: '0 0 clamp(48px, 7vh, 80px)', maxWidth: 1000, textWrap: 'balance' }}>
          <Reveal gate={false} className="block"><span style={{ display: 'block', paddingBottom: '0.08em' }}>This room isn{'’'}t for everyone.</span></Reveal>
          <Reveal gate={false} delay={120} className="block"><span style={{ display: 'block', paddingBottom: '0.08em', color: 'rgba(255,255,255,0.5)' }}>And that{'’'}s the point.</span></Reveal>
        </h2>

        <div style={{ maxWidth: 1180 }}>
          <Rule className="bg-white/20" />
          {manifesto.map(text => (
            <div key={text}>
              <Reveal gate={false}>
                <div style={{ padding: 'clamp(26px, 3.4vh, 38px) 0' }}>
                  <p style={{ fontSize: 'clamp(1.15rem, 2vw, 1.7rem)', lineHeight: 1.35, letterSpacing: '-0.015em', margin: 0, color: 'rgba(255,255,255,0.92)', textWrap: 'balance' }}>{text}</p>
                </div>
              </Reveal>
              <Rule className="bg-white/20" />
            </div>
          ))}
        </div>

        <Reveal gate={false}>
          <p style={{ fontSize: 'clamp(1.3rem, 2.6vw, 2.2rem)', lineHeight: 1.3, letterSpacing: '-0.02em', margin: 'clamp(48px, 7vh, 80px) 0 0', maxWidth: 900, textWrap: 'balance' }}>If you{'’'}re loud for a living, content, marketing, social, building something, but you{'’'}ve never had a room that actually gets it{'…'} <span style={{ color: ACCENT }}>this is the one.</span></p>
        </Reveal>
      </section>

      {/* WHAT TO EXPECT */}
      <section style={{ padding: 'clamp(80px, 12vh, 160px) clamp(20px, 4vw, 52px)', borderTop: '1px solid rgba(255,255,255,0.16)' }}>
        <p style={{ ...LABEL, color: 'rgba(255,255,255,0.4)', margin: '0 0 clamp(40px, 6vh, 64px)' }}>what to expect</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'clamp(28px, 4vw, 60px)' }}>
          {expect.map((item, i) => (
            <div key={item.title}>
              <Rule className="bg-white/30" />
              <Reveal gate={false} delay={i * 120}>
                <div style={{ marginTop: 24 }}>
                  <h3 style={{ fontWeight: 500, fontSize: 'clamp(1.3rem, 2vw, 1.7rem)', letterSpacing: '-0.02em', margin: '0 0 12px' }}>{item.title}</h3>
                  <p style={{ fontSize: '1rem', lineHeight: 1.55, color: 'rgba(255,255,255,0.58)', margin: 0 }}>{item.body}</p>
                </div>
              </Reveal>
            </div>
          ))}
        </div>
      </section>

      {/* UPCOMING */}
      {/* JOIN */}
      <section id="join" style={{ scrollMarginTop: 70, position: 'relative', padding: 'clamp(100px, 16vh, 210px) clamp(20px, 4vw, 52px)', borderTop: '1px solid rgba(255,255,255,0.16)', textAlign: 'center' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <h2 style={{ fontWeight: 500, fontSize: 'clamp(2rem, 5.5vw, 4.6rem)', lineHeight: 1.0, letterSpacing: '-0.04em', margin: '0 0 28px' }}>
            <Reveal gate={false} className="block"><span style={{ display: 'block', paddingBottom: '0.08em' }}>Sound like your kind of room?</span></Reveal>
          </h2>
          <Reveal gate={false} delay={120}>
            <p style={{ maxWidth: 540, margin: '0 auto 40px', fontSize: 'clamp(1.05rem, 1.5vw, 1.22rem)', lineHeight: 1.55, color: 'rgba(255,255,255,0.6)' }}>Rooms are kept small, so seats are limited. Pick a date and book yours below.</p>
          </Reveal>
          <Reveal gate={false} delay={240}>
            {/* The same reset /book gets from its layout's .bk-scope.
                globals.css styles the marketing site with bare element
                selectors, so Tailwind's preflight is scoped away — which left
                every <a> here browser-blue and every <button> wearing the
                browser's own light button face, white text and all. The
                booking components all paint themselves, so they only need the
                browser's defaults out of the way. Scoped to this section so
                nothing else on the events page shifts. */}
            <style>{`
              /* :where() everywhere, so the whole reset has ZERO specificity
                 and any class on a component beats it — the same reason the
                 dashboard's preflight is wrapped this way. Written without it
                 first, and '.ev-book button' promptly out-ranked the policy
                 button's own text-[11px], blowing its label up to body size. */
              :where(.ev-book) :where(a, a:visited, a:active) { color: inherit; }
              :where(.ev-book) :where(button) {
                background: transparent;
                color: inherit;
                /* family only — 'font' shorthand would take font-size with it */
                font-family: inherit;
                -webkit-appearance: none;
                appearance: none;
              }
              :where(.ev-book) :where(ul, ol) { list-style: none; margin: 0; padding: 0; }
              /* iOS zooms the page when a focused field is under 16px */
              :where(.ev-book) :where(input, textarea, select) { font-size: 16px; font-family: inherit; }
              /* the shared booking parts (policy, hold timer, service copy)
                 set their small labels in wide-tracked capitals; on this page
                 they follow the homepage: body face, barely tracked */
              .ev-book .uppercase { letter-spacing: 0.04em; font-weight: 500; }
              .ev-book button.uppercase {
                text-transform: none; letter-spacing: 0; font-size: 14px;
                border-radius: 999px; padding: 10px 18px; min-height: 44px;
              }
            `}</style>
            <div id="invite-form" className="ev-book">
              <EventBooking />
            </div>
          </Reveal>
        </div>
      </section>

      <LamaContact gate={false} />
      <MdFooter />
      <FloatingCta />
    </div>
  )
}
