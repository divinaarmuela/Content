import SiteNav from '../components/md-nav/MdNav'
import ScrollObserver from '../components/ScrollObserver'
import GradientHero from '../components/GradientHero'
import MdFooter from '../components/md-footer/MdFooter'
import { interTight } from '../components/lama/fonts'
import './services.css'
import JsonLd from '../components/json-ld/JsonLd'
import { simplePageGraph } from '../lib/schema-core'
import { metadata } from './layout'

const CALENDLY = '/book-call?cta=services'

const services = [
  {
    name: 'Content Production',
    sub: 'Photo · video · copy',
    desc: 'Monthly shoots and editing produced in-house. One shoot feeds weeks of content across every channel.',
    href: '/content',
  },
  {
    name: 'Ongoing Marketing',
    sub: 'Strategy · social · ads · email',
    desc: 'Consistent marketing without the full-time hire. Content, campaigns, and reporting run by one pod.',
    href: '/marketing',
  },
  {
    name: 'Brand & Strategy',
    sub: 'Identity · messaging · positioning',
    desc: 'Logo, identity, messaging, and the full visual system that makes you look like the business you’re becoming.',
    href: '/branding',
  },
  {
    name: 'Personal Brand',
    sub: 'Voice · presence · inbound',
    desc: 'Voice positioning, monthly shoots, and a content system that generates qualified inbound leads.',
    href: '/work',
  },
  {
    name: 'Podcast Studio',
    sub: 'Recording · production · clips',
    desc: 'A full podcast pipeline: recording, editing, and the short-form clips that carry it across platforms.',
    href: '/events',
  },
  {
    name: 'Custom Websites',
    sub: 'Conversion · speed · SEO',
    desc: 'The place your content sends people. Built to convert the attention everything else earns.',
    href: '/services/custom-websites',
  },
]

export default function ServicesPage() {
  return (
    <>
      <JsonLd graph={simplePageGraph({ path: '/services', title: String(metadata.title), description: String(metadata.description), crumb: 'Services', type: 'CollectionPage' })} />
      <SiteNav />
      <main className={`ed-main svc-27 ${interTight.variable}`}>
        <GradientHero
          asciiHands
          showMarquee={false}
          tag="Services · Melbourne"
          headline={{
            base: <>One<span className="hl-hide"> team.<br />One</span> system.</>,
            mid: <><span className="hl-hide">One </span>team.<br />One<span className="hl-hide"> system.</span></>,
            blob: <>One team.<br />One system.</>,
          }}
          desc={
            <>
              <span className="reveal-mask">
                <span className="reveal-inner" style={{ animationDelay: '0.6s' }}>
                  Six ways to work with us, all produced by the same
                </span>
              </span>{' '}
              <span className="reveal-mask">
                <span className="reveal-inner" style={{ animationDelay: '0.68s' }}>
                  in-house crew. Start where the gap is biggest.
                </span>
              </span>
            </>
          }
          actions={
            <a href={CALENDLY} className="svc-btn svc-btn-light">
              Book a strategy call <span aria-hidden="true">→</span>
            </a>
          }
        />

        <section className="ed-section">
          <div className="container">
            <p className="ed-eyebrow">What we do</p>
            <h2 className="ed-heading">Start with content. Scale into the rest.</h2>
            <p className="ed-lede">
              Every service runs on the same engine: strategy first, produced in-house, measured monthly.
              Most clients start with one and add the others as the numbers come in.
            </p>
            <div className="ed-rows fade-up">
              {services.map(s => (
                <a key={s.href} className="ed-row" href={s.href}>
                  <span className="ed-row-name">
                    {s.name}
                    <span className="ed-row-sub">{s.sub}</span>
                  </span>
                  <span className="ed-row-desc">{s.desc}</span>
                  <span className="ed-row-arw" aria-hidden="true">→</span>
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="cta-section" id="contact">
          <div className="container">
            <div className="cta-split">
              <div className="cta-left">
                <p className="cta-ready">Not sure where to start?</p>
                <h2 className="cta-heading">
                  Ten minutes.<br />
                  We&apos;ll tell you <span className="blue">straight.</span>
                </h2>
                <p className="cta-sub">
                  A short call to map where the biggest gap is (content, brand or distribution) and what closing it looks like.
                </p>
                <div className="cta-btns">
                  <a href={CALENDLY} className="svc-btn svc-btn-dark">
                    Book a call <span aria-hidden="true">→</span>
                  </a>
                  <a href="http://scorecard.mdmmarketing.com.au" className="svc-btn svc-btn-soft" target="_blank" rel="noreferrer noopener">
                    Free diagnostic <span aria-hidden="true">→</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <MdFooter />
      <ScrollObserver />
    </>
  )
}
