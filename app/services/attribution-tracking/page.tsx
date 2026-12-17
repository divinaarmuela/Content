import type { Metadata } from 'next'
import MdNav from '../../components/md-nav/MdNav'
import MdFooter from '../../components/md-footer/MdFooter'
import LogoWall from '../../components/logo-wall/LogoWall'
import { archivo, sometype } from '../../components/lama/fonts'
import { CALENDLY } from '../../components/service-page/ServicePage'
import '../../components/service-page/service-page.css'
import './attribution.css'
import AttributionArt from './AttributionArt'

/**
 * Attribution Tracking (the owner, 17 Dec 2026: "this is a new page on the site as a service"). The copy is the
 * owner's own document, "MD Media | Attribution Tracking Service Page Copy", word for word. It has its own sections
 * (the four questions, the A–D stack), so it uses the service pages' look rather than the ServicePage template.
 */

const URL = 'https://www.mdmmarketing.com.au/services/attribution-tracking'

export const metadata: Metadata = {
  title: 'Attribution Tracking — MD Media, Melbourne',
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

const pad = (i: number) => String(i + 1).padStart(2, '0')

const STRUGGLES: [string, string][] = [
  ['Knowing where to spend', 'This often leads to incorrect decisions, including turning off marketing channels that might seem costly at face value but are ultimately bringing you quality results.'],
  ['Knowing what actually converts', 'Without an attribution workflow in place, it becomes difficult to pinpoint which marketing effort, campaign or creative actually contributed to a conversion.'],
]

const WHY: [string, string][] = [
  ['We live and breathe this stuff.', 'We’re a team of creatives and tech aficionados who live, breathe and eat this stuff daily.'],
  ['We’ve faced this problem ourselves.', 'You can trust us because we’ve encountered this very problem in our own business. That’s why we offer this solution.'],
  ['We know what our responsibility is.', 'Your responsibility is the growth of your business. Our responsibility is the growth of your marketing.'],
]

const QUESTIONS: [string, string][] = [
  ['Which channels are bringing you conversions?', 'Can you break down how many of those visits led to purchases or enquiries, and the dollar value they generated?'],
  ['Which ads are bringing you conversions?', 'Of all the ads you launched across your different content pillars, can you pinpoint which ones contributed to conversions?'],
  ['Where are your customers in their awareness journey?', 'Do you know where most of your prospective customers sit in the customer awareness journey? Are they completely unaware, problem aware, solution aware, product aware or most aware?'],
  ['Where are you losing your customers?', 'Do you know where your customers or prospective clients are dropping off across your marketing channels and funnels?'],
]

const TOOLS = [
  'Google Search Console',
  'Google Analytics 4 (GA4)',
  'Google Tag Manager (GTM)',
  'Microsoft Clarity',
  'Custom-built reporting dashboard',
  'Meta Pixel',
  'Meta Conversions API (CAPI)',
]

export default function AttributionTrackingPage() {
  return (
    <div className={`${archivo.variable} ${sometype.variable}`}>
      <MdNav />
      <main className="cv">
        <div className="cv-wrap cv-head">
          <p className="cv-crumb"><a href="/services">Services</a> / Attribution Tracking</p>
          <h1 className="cv-h1">Attribution Tracking Made Simple.</h1>
          <p className="cv-lead">95% of businesses don’t know what’s keeping their business running.</p>
          <p className="cv-body">Is it organic? Is it paid ads? Is it referrals? Or is it everything?</p>
          <p className="cv-body" style={{ marginTop: 16 }}>
            At MD Media, we design and engineer attribution tracking workflows that help you understand what’s actually bringing in enquiries, purchases and revenue.
          </p>
          <p style={{ marginTop: 28 }}><a className="cv-view" href={CALENDLY}>( Explore your options today! )</a></p>
        </div>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">The problem</h2>
          <p className="cv-h2">Are you struggling to streamline your workflow?</p>
          <p className="cv-body" style={{ marginBottom: 32 }}>
            8 out of 10 businesses struggle to optimise and properly allocate their marketing spend to the right channels because they don’t know what’s bringing in quality enquiries for their service or purchases for their store.
          </p>
          {STRUGGLES.map(([t, d]) => (
            <div key={t} className="cv-pair">
              <p>{t}</p>
              <p>{d}</p>
            </div>
          ))}
          <p className="cv-body" style={{ marginTop: 24, color: 'var(--cv-ink)' }}>At MD Media, this is exactly the issue we help businesses solve.</p>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">Why MD Media?</h2>
          <p className="cv-body" style={{ marginBottom: 32 }}>
            MD Media is a creative studio that has worked with 50+ businesses, taking care of their marketing efforts and helping them achieve quality results. Through attribution tracking, we help businesses understand what’s working and how their prospective clients move through the customer awareness journey.
          </p>
          <ol className="cv-steps">
            {WHY.map(([t, d], i) => (
              <li key={t}>
                <span className="cv-idx">[ {pad(i)} ]</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">But is this even an issue?</h2>
          <p className="cv-h2">That’s a great question!</p>
          <p className="cv-body">
            Think of it like this. You’ve just started a business and decide to spend a significant amount on marketing across Google, Meta, TikTok, Reddit, LinkedIn and whatever else you can get your hands on.
          </p>
          <p className="cv-body" style={{ marginTop: 16 }}>
            Within a couple of months, you see a surge in traffic from direct visits, referrals, paid ads and organic social. When you look back, you can see that:
          </p>
          <ul className="cv-body" style={{ margin: '16px 0', paddingLeft: 20 }}>
            <li>Google brought you 1,000 visits.</li>
            <li>Meta brought you 2,000 visits.</li>
            <li>LinkedIn brought you more visits.</li>
            <li>Reddit brought you more visits.</li>
          </ul>
          <p className="cv-body" style={{ marginBottom: 32 }}>And so on. But can you answer these four questions?</p>
          <ol className="cv-rows">
            {QUESTIONS.map(([t, d], i) => (
              <li key={t}>
                <div className="cv-row">
                  <span className="cv-idx">{pad(i)}</span>
                  <span className="cv-row-t">{t}</span>
                  <span className="cv-row-d">{d}</span>
                </div>
              </li>
            ))}
          </ol>
          <p className="cv-body" style={{ marginTop: 24, color: 'var(--cv-ink)' }}>
            If you don’t have an answer to any one of these questions, or to all of them, this is exactly why you need attribution tracking.
          </p>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">How attribution works</h2>
          <AttributionArt />
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">What does our attribution workflow stack include?</h2>
          <ol className="cv-rows">
            <li>
              <div className="cv-row">
                <span className="cv-idx">A</span>
                <span className="cv-row-t">Review and mapping</span>
                <span className="cv-row-d">We conduct a complete review of your existing setup. Don’t have one? No worries, we’ll map it out for you.</span>
              </div>
            </li>
            <li>
              <div className="cv-row">
                <span className="cv-idx">B</span>
                <span className="cv-row-t">Installation and implementation</span>
                <span className="cv-row-d">
                  We set up and implement your tracking stack based on what your business needs. This can include:
                  <span className="cv-stack" aria-label="This can include" style={{ marginTop: 12 }}>
                    {TOOLS.map(t => <span key={t} className="cv-chip">{t}</span>)}
                  </span>
                </span>
              </div>
            </li>
            <li>
              <div className="cv-row">
                <span className="cv-idx">C</span>
                <span className="cv-row-t">Testing and walkthrough</span>
                <span className="cv-row-d">Once everything is set up, we test your tracking workflow and walk you through how it works, so you know what you’re looking at and how to use it.</span>
              </div>
            </li>
            <li>
              <div className="cv-row">
                <span className="cv-idx">D</span>
                <span className="cv-row-t">Custom requirements</span>
                <span className="cv-row-d">We can also accommodate custom tracking requests or requirements based on the nature of your business.</span>
              </div>
            </li>
          </ol>
        </section>

        <LogoWall className="cv-wrap cv-sec" />

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">Let’s discuss your options.</h2>
          <p className="cv-body">Whether you have an existing tracking setup or are starting from scratch, let’s talk about what your business needs.</p>
        </section>

        <section className="cv-wrap cv-cta">
          <p>Explore your options today!</p>
          <a href={CALENDLY}>( Book a call )</a>
          <a href="mailto:hello@mdmmarketing.com.au">( hello@mdmmarketing.com.au )</a>
        </section>
      </main>

      <MdFooter
        bar={
          <>
            <span><a href="https://www.instagram.com/mdmedia._" target="_blank" rel="noreferrer noopener">@mdmedia._</a> | <a href="/">mdmmarketing.com.au</a></span>
            <span>© MD Media</span>
          </>
        }
      />
    </div>
  )
}
