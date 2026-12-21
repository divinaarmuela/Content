import type { Metadata } from 'next'
import JsonLd from '../../components/json-ld/JsonLd'
import { serviceGraph } from '../../lib/schema-core'
import { archivo, sometype } from '../../components/lama/fonts'
import MdNav from '../../components/md-nav/MdNav'
import MdFooter from '../../components/md-footer/MdFooter'
import { LayoutDashboard } from 'lucide-react'
import LogoWall from '../../components/logo-wall/LogoWall'
import Silk from '../../ai-agents/Silk'
import { bookCallHref } from '../../lib/book-call-core'
import AttributionArt from './AttributionArt'
import HeroFeed from './HeroFeed'
import '../../components/home-v2/home.css'
import '../../ai-agents/ai-agents.css'
import './attribution.css'

/**
 * /services/attribution-tracking (the owner, 17 Dec 2026: "this is a new page on the site as a service", then "create a
 * nice hero section … like the ai agents page" and "the rest of the section looks boring"). Built in the /ai-agents
 * look: the dark home page type and classes (.hm, home.css) and that page's sections (.aia, ai-agents.css), with a silk
 * hero in MD blue. The words are the owner's document "MD Media | Attribution Tracking Service Page Copy".
 * Every button goes to the Book a call page, tagged with this page (the owner: "make sure it takes them to the book
 * call page cta in this page").
 */

const URL = 'https://www.mdmmarketing.com.au/services/attribution-tracking'
const BOOK = bookCallHref('attribution-tracking')

export const metadata: Metadata = {
  title: 'Conversion & Marketing Attribution Tracking Melbourne | MD Media',
  description:
    'We design and engineer attribution tracking workflows that help you understand what’s actually bringing in enquiries, purchases and revenue.',
  robots: 'index, follow',
  alternates: { canonical: URL },
  openGraph: {
    type: 'website',
    url: URL,
    title: 'Attribution Tracking Made Simple — MD Media',
    description: 'Is it organic? Is it paid ads? Is it referrals? Or is it everything?',
    siteName: 'MD Media Marketing',
    locale: 'en_AU',
  },
}

// the owner's own figures, from the page copy
const numbers: [string, string][] = [
  ['95%', 'of businesses don’t know what’s keeping their business running.'],
  ['8 in 10', 'businesses struggle to put their marketing spend on the right channels.'],
  ['50+', 'businesses whose marketing we’ve looked after.'],
]
const struggles: [string, string][] = [
  ['Knowing where to spend', 'This often leads to incorrect decisions, including turning off marketing channels that might seem costly at face value but are ultimately bringing you quality results.'],
  ['Knowing what actually converts', 'Without an attribution workflow in place, it becomes difficult to pinpoint which marketing effort, campaign or creative actually contributed to a conversion.'],
]
const questions: [string, string][] = [
  ['Which channels are bringing you conversions?', 'Can you break down how many of those visits led to purchases or enquiries, and the dollar value they generated?'],
  ['Which ads are bringing you conversions?', 'Of all the ads you launched across your different content pillars, can you pinpoint which ones contributed to conversions?'],
  ['Where are your customers in their awareness journey?', 'Do you know where most of your prospective customers sit in the customer awareness journey? Are they completely unaware, problem aware, solution aware, product aware or most aware?'],
  ['Where are you losing your customers?', 'Do you know where your customers or prospective clients are dropping off across your marketing channels and funnels?'],
]
const visits: [string, string, string][] = [
  ['google', 'Google', '1,000 visits'],
  ['meta', 'Meta', '2,000 visits'],
  ['linkedin', 'LinkedIn', '600 visits'],
  ['reddit', 'Reddit', '400 visits'],
]
const tools: [string, string | null][] = [
  ['Google Search Console', '/brand-icons/google.svg'],
  ['Google Analytics 4 (GA4)', '/brand-icons/googleanalytics.svg'],
  ['Google Tag Manager (GTM)', '/brand-icons/googletagmanager.svg'],
  ['Microsoft Clarity', '/brand-icons/microsoftclarity.png'],
  ['Custom-built reporting dashboard', null],
  ['Meta Pixel', '/brand-icons/meta.svg'],
  ['Meta Conversions API (CAPI)', '/brand-icons/meta.svg'],
]
const why: [string, string][] = [
  ['We live and breathe this stuff.', 'We’re a team of creatives and tech aficionados who live, breathe and eat this stuff daily.'],
  ['We’ve faced this problem ourselves.', 'You can trust us because we’ve encountered this very problem in our own business. That’s why we offer this solution.'],
  ['We know what our responsibility is.', 'Your responsibility is the growth of your business. Our responsibility is the growth of your marketing.'],
]

export default function AttributionTrackingPage() {
  return (
    <div className={`hm aia at ${archivo.variable} ${sometype.variable}`}>
      <JsonLd graph={serviceGraph({ path: '/services/attribution-tracking', title: String(metadata.title), description: String(metadata.description) })} />
      <MdNav />
      <main>
        <section className="aia-herowrap at-hero">
          <div className="aia-herobg" aria-hidden="true">
            <Silk color="#1838e0" sheenColor="#8ea2ff" speed={3} scale={1.1} sheen={0.45} depth={0.3} glow={0} noiseIntensity={1.2}
              rotation={-0.2} mouseInteraction={false} clickRipple={false} />
          </div>
          <div className="hm-wrap aia-hero">
            <div className="aia-hero-copy">
              <h1>Attribution tracking. <em>Made simple.</em></h1>
              <p className="aia-hero-lede">Is it organic? Is it paid ads? Is it referrals? Or is it everything? We design and engineer attribution tracking workflows that help you understand what’s actually bringing in enquiries, purchases and revenue.</p>
              <div className="aia-hero-ctas">
                <a className="aia-cta aia-cta-fill" href={BOOK}>Explore your options</a>
                <a className="aia-cta-text" href="#how">See how it works ↓</a>
              </div>
            </div>
            <HeroFeed />
          </div>
          <div className="hm-wrap">
            <ul className="at-herostats">
              {numbers.map(([n, t]) => <li key={n}><b>{n}</b><p>{t}</p></li>)}
            </ul>
          </div>
        </section>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">Are you struggling to streamline your workflow?</h2>
            <div>
              <p className="at-lead">8 out of 10 businesses struggle to optimise and properly allocate their marketing spend to the right channels because they don’t know what’s bringing in quality enquiries for their service or purchases for their store.</p>
              <ol className="aia-rowlist">
                {struggles.map(([t, d], i) => <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>)}
              </ol>
              <p className="at-strong">At MD Media, this is exactly the issue we help businesses solve.</p>
            </div>
          </div>
        </div>

        <div className="hm-wrap hm-sec" id="how">
          <h2 className="sr-only">How attribution works</h2>
          <AttributionArt />
        </div>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">But is this even an issue?</h2>
            <div>
              <p className="at-lead">That’s a great question! Think of it like this. You’ve just started a business and decide to spend a significant amount on marketing across Google, Meta, TikTok, Reddit, LinkedIn and whatever else you can get your hands on. Within a couple of months, you see a surge in traffic from direct visits, referrals, paid ads and organic social. When you look back, you can see that:</p>
              <ul className="at-visits">
                {visits.map(([k, n, v]) => (
                  <li key={k}>
                    <img src={`/brand-icons/${k}.svg`} alt="" width={18} height={18} />
                    <b>{n}</b><span>brought you {v}.</span>
                  </li>
                ))}
              </ul>
              <p className="at-lead">And so on. But can you answer these four questions?</p>
              <ol className="aia-rowlist">
                {questions.map(([t, d], i) => <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>)}
              </ol>
              <p className="at-strong">If you don’t have an answer to any one of these questions, or to all of them, this is exactly why you need attribution tracking.</p>
            </div>
          </div>
        </div>

        <div className="hm-wrap hm-sec">
          <p className="hm-mono hm-label">What our attribution workflow stack includes</p>
          <ol className="aia-how at-how">
            <li><span className="hm-mono">( A )</span><h2>Review and mapping</h2><p>We conduct a complete review of your existing setup. Don’t have one? No worries, we’ll map it out for you.</p></li>
            <li>
              <span className="hm-mono">( B )</span><h2>Installation and implementation</h2>
              <p>We set up and implement your tracking stack based on what your business needs. This can include:</p>
              <ul className="at-tools">
                {tools.map(([t, src]) => <li key={t}>{src ? <img src={src} alt="" width={16} height={16} /> : <LayoutDashboard size={16} aria-hidden="true" />}{t}</li>)}
              </ul>
            </li>
            <li><span className="hm-mono">( C )</span><h2>Testing and walkthrough</h2><p>Once everything is set up, we test your tracking workflow and walk you through how it works, so you know what you’re looking at and how to use it.</p></li>
            <li><span className="hm-mono">( D )</span><h2>Custom requirements</h2><p>We can also accommodate custom tracking requests or requirements based on the nature of your business.</p></li>
          </ol>
          <a className="aia-cta" href={BOOK}>Explore your options</a>
        </div>

        <div className="hm-wrap hm-sec">
          <div className="aia-two">
            <h2 className="aia-h2">Why MD Media?</h2>
            <div>
              <p className="at-lead">MD Media is a creative studio that has worked with 50+ businesses, taking care of their marketing efforts and helping them achieve quality results. Through attribution tracking, we help businesses understand what’s working and how their prospective clients move through the customer awareness journey.</p>
              <ol className="aia-rowlist">
                {why.map(([t, d], i) => <li key={t}><span className="hm-mono">( 0{i + 1} )</span><div><h3>{t}</h3><p>{d}</p></div></li>)}
              </ol>
            </div>
          </div>
        </div>

        <LogoWall className="hm-wrap hm-sec" />

        <div className="hm-wrap hm-sec at-end">
          <h2 className="aia-h2">Let’s discuss your options.</h2>
          <p className="at-lead">Whether you have an existing tracking setup or are starting from scratch, let’s talk about what your business needs.</p>
          <a className="aia-cta aia-cta-fill" href={BOOK}>Explore your options today</a>
        </div>
      </main>
      <MdFooter />
    </div>
  )
}
