import type { Metadata } from 'next'
import { archivo, sometype } from '../components/lama/fonts'
import MdNav from '../components/md-nav/MdNav'
import MdFooter from '../components/md-footer/MdFooter'
import '../components/home-v2/home.css'
import AgentShowcase from './AgentShowcase'
import HeroChat from './HeroChat'
import Silk from './Silk'
import './ai-agents.css'

/**
 * /ai-agents — five example AI agents a visitor can talk to, one per kind of business (the owner, 8 Dec 2026: "create
 * a page called AI agents … 5 different agents … restaurant agent, financial agents etc … handle bookings, enquiries").
 * Every business is made up and labelled a demo (demo-agents-core). One goal: book the call.
 *
 * IN THE HOME PAGE'S LOOK (the owner, of the first build on the older cream template: "look at our agent main page,
 * it's so nice"): the dark page, the home page's type and its own classes (`.hm`, home.css), and each agent drawn as
 * the messenger widget the site's own agent is — a welcome screen first, the chat behind it.
 */
export const metadata: Metadata = {
  title: 'AI agents for your business — MD Media, Melbourne',
  description: 'Custom-built AI agents that pair with your website to take bookings and answer enquiries, day and night. Try five examples.',
  robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/ai-agents' },
}

const BOOK = '/book-call?cta=ai-agents'

// WHY, WHAT, HOW (the owner, 8 Dec 2026: "be better in the words … we can pair them with your site, custom build, and
// why you need this"; 10 Dec 2026: "explain like why we need it … research online"). Every number below is a published
// study, read at its source on 10 Dec 2026 and cited on the page. Add none that is not; say nothing the agent cannot do.
const stats: { n: string; t: string; src: string; href: string }[] = [
  { n: '23%', t: 'of businesses never answered an online enquiry at all.', src: 'Harvard Business Review, audit of 2,241 companies', href: 'https://hbr.org/2011/03/the-short-life-of-online-sales-leads' },
  { n: '42 hrs', t: 'was the average wait for a reply from the ones that did.', src: 'Harvard Business Review, 2011', href: 'https://hbr.org/2011/03/the-short-life-of-online-sales-leads' },
  { n: '7×', t: 'as likely to turn an enquiry into a real lead when you reply within the hour, not later.', src: 'Harvard Business Review, 2011', href: 'https://hbr.org/2011/03/the-short-life-of-online-sales-leads' },
  { n: '40%', t: 'of Australians now expect a reply within an hour.', src: 'InMoment, 1,215 Australians, 2025', href: 'https://www.bandt.com.au/aussies-uneasy-about-ai-agents-chatbots/' },
]
const why: [string, string][] = [
  ['The first business to reply usually wins', 'Someone ready to book is asking three places at once. Whoever answers first, with a real answer, gets the booking. An agent answers in seconds, every time.'],
  ['Enquiries don’t keep office hours', 'People look you up at night, on weekends and on their lunch break, when your team is busy or home. The agent is there for all of it, so the morning starts with bookings, not a backlog.'],
  ['Your team stops repeating itself', 'Opening hours, prices, availability, what to bring. The agent answers the questions you get every day, so your people take the conversations that need a person.'],
  ['Every enquiry arrives ready', 'It asks what your team would ask, then hands over the booking or the lead with the details already taken: who, what and when.'],
]
// The doubts a business owner has before saying yes, answered with only what is true today.
const faq: [string, string][] = [
  ['Will it make things up?', 'It answers only from what you approve: your services, prices, hours and policies. If a question is outside that, it says so and passes it to your team.'],
  ['Won’t my customers want a person?', 'Some will, and that’s fine. Four in ten Australians are uneasy about AI support (InMoment, 2025), so ours never traps anyone: a person can always take over, and you can read every conversation.'],
  ['Is it just another chatbot?', 'A template chatbot answers from a menu. Yours is written around your business and talks the way your team does, so it can hold a real conversation and finish with a booking.'],
  ['What does it cost to find out?', 'Nothing. Book a 10-minute call, tell us what your team answers every day, and we’ll tell you honestly whether an agent will pay for itself.'],
]
const built: [string, string][] = [
  ['Custom built', 'Not a template bot. We write it around your services, your prices, your hours and the way you talk to customers.'],
  ['Paired with your site', 'It wears your brand and sits on the pages you choose. We build websites too, so the site and the agent are made to work together.'],
  // ONLY WHAT IS TRUE TODAY (the owner, 8 Dec 2026: "is this true, agent is in FB or Instagram?"): the agent answers on a
  // website. Replying inside Instagram and Facebook messages is not built, so the page does not say it is.
  ['On your website, day and night', 'It answers every visitor the moment they ask, and sends each booking or enquiry to your inbox or booking system. Instagram and Facebook messages are next on our list.'],
  ['You stay in charge', 'It answers only from what you have approved. Anything else it passes to a person, and you can read every conversation.'],
]
const steps: [string, string][] = [
  ['We learn the job', 'A short call to map your services, your prices and the questions your team answers every day.'],
  ['We build and connect it', 'Written for your business, styled to your brand, and connected to your site and your bookings.'],
  ['You test it, then it goes live', 'You talk to it first and tell us what to change. We keep tuning it as your business does.'],
]

export default function AiAgentsPage() {
  return (
    <div className={`hm aia ${archivo.variable} ${sometype.variable}`}>
      <MdNav />
      <main>
        <section className="aia-top">
        <div className="aia-top-bg" aria-hidden="true">
          <Silk color="#b08a6c" sheenColor="#f9f4eb" speed={3} scale={1.1} sheen={0.5} depth={0.3} glow={0} noiseIntensity={1.2}
            rotation={-0.2} mouseInteraction={false} clickRipple={false} />
        </div>
        <div className="hm-wrap aia-hero">
          <div className="aia-hero-copy">
            <p className="hm-mono aia-eyebrow"><span className="aia-live" />AI agents · custom built in Melbourne</p>
            <h1>Every enquiry answered. <em>In seconds.</em></h1>
            <p className="aia-hero-lede">Your customers ask at 11 pm and expect an answer now, not tomorrow morning. We build an AI agent for your website that replies day and night, takes the booking or the enquiry, and hands your team a ready job.</p>
            <div className="aia-hero-ctas">
              <a className="aia-cta aia-cta-fill" href={BOOK}>Get one for your business</a>
              <a className="aia-cta-text" href="#try">Try one first ↓</a>
            </div>
            <ul className="aia-hero-proof hm-mono">
              <li>Built around your business</li>
              <li>Answers only what you approve</li>
              <li>A person can always take over</li>
            </ul>
          </div>
          <HeroChat />
        </div>
        </section>

        <div className="hm-wrap hm-sec">
          <div className="hm-mono hm-label"><span>Why speed matters</span></div>
          <ul className="aia-stats">
            {stats.map(s => (
              <li key={s.n}>
                <b>{s.n}</b>
                <p>{s.t}</p>
                <a className="hm-mono" href={s.href} target="_blank" rel="noopener noreferrer">{s.src}</a>
              </li>
            ))}
          </ul>
        </div>

        <div className="hm-wrap hm-sec" id="try">
          <div className="hm-mono hm-label"><span>Try one</span></div>
          <AgentShowcase bookHref={BOOK} />
        </div>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">Why your business needs one.</h2>
            <ol className="aia-rowlist">
              {why.map(([t, d], i) => (
                <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>
              ))}
            </ol>
          </div>
        </div>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">Built for you. Paired with your site.</h2>
            <ol className="aia-rowlist">
              {built.map(([t, d], i) => (
                <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>
              ))}
            </ol>
          </div>
        </div>

        <div className="hm-wrap hm-sec">
          <p className="hm-mono hm-label">How we build yours</p>
          <ol className="aia-how">
            {steps.map(([t, d], i) => (
              <li key={t}><span className="hm-mono">( 0{i + 1} )</span><h2>{t}</h2><p>{d}</p></li>
            ))}
          </ol>
        </div>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">Fair questions.</h2>
            <ol className="aia-rowlist">
              {faq.map(([t, d], i) => (
                <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>
              ))}
            </ol>
          </div>
          <a className="aia-cta aia-cta-end" href={BOOK}>Book a 10-minute call</a>
        </div>
      </main>
      <MdFooter />
    </div>
  )
}
