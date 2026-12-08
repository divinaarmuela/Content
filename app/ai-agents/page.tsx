import type { Metadata } from 'next'
import { archivo, sometype } from '../components/lama/fonts'
import MdNav from '../components/md-nav/MdNav'
import MdFooter from '../components/md-footer/MdFooter'
import '../components/home-v2/home.css'
import AgentShowcase from './AgentShowcase'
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
// why you need this"). Plain claims only: nothing here is a statistic, because we have none to cite.
const why: [string, string][] = [
  ['Enquiries don’t keep office hours', 'Most messages land at night and on weekends, when nobody is at the desk. A reply the next morning is often a customer who has already booked somewhere else.'],
  ['Your team stops repeating itself', 'Opening hours, prices, availability, what to bring. The agent answers the questions you get every day, so your people take the conversations that need a person.'],
  ['Every enquiry arrives ready', 'It asks what your team would ask, then hands over the booking or the lead with the details already taken: who, what and when.'],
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
        <div className="hm-wrap aia-hero">
          <h1>AI agents.</h1>
          <div className="aia-hero-side">
            <p>A custom-built assistant for your business. It lives on your website, replies in seconds, takes the booking or the enquiry, and hands your team a ready job.</p>
            <a className="aia-cta" href={BOOK}>Get one for your business</a>
          </div>
        </div>

        <div className="hm-wrap hm-sec">
          <div className="hm-split hm-mono hm-label"><span>Try one</span><span>Five businesses · five agents</span></div>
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
          <a className="aia-cta" href={BOOK}>Book a 10-minute call</a>
        </div>
      </main>
      <MdFooter />
    </div>
  )
}
