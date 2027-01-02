import type { Metadata } from 'next'
import { BRANDS as WALL_BRANDS, logoFile } from './components/logo-wall/LogoWall'
import JsonLd from './components/json-ld/JsonLd'
import { homeGraph, KEY_FACTS } from './lib/schema-core'
import PressClip from './components/site-2027/PressClip'
import Site2027, { Footer2027 } from './components/site-2027/Site2027'
import ApplyForm from './components/site-2027/ApplyForm'
import { FILMS } from './components/site-2027/media-2027'
import LazyLoop from './components/lazy-loop/LazyLoop'
import HeroVideo from './components/site-2027/HeroVideo'
import PortalShowcase from './components/site-2027/PortalShowcase'
import ClinicResults from './components/site-2027/ClinicResults'
import Reviews2027 from './components/site-2027/Reviews2027'

/** THE 2027 HOMEPAGE (the owner's handoff, 28 Dec 2026: "make it live"). */
export const metadata: Metadata = {
  title: 'MD Media: Melbourne Growth and Production Partner · 2027',
  description: 'Content-led growth for established brands ready to scale. Strategy, in-house production and paid media under one senior Melbourne team. Q1 2027 intake open.',
  keywords: 'Melbourne marketing agency, content production, paid media, growth partner, MD Media',
  robots: 'index, follow, max-image-preview:large',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/' },
  openGraph: {
    type: 'website',
    url: 'https://www.mdmmarketing.com.au/',
    title: 'MD Media: Melbourne Growth and Production Partner',
    description: 'Content-led growth for established brands ready to scale. Q1 2027 intake open.',
    images: [{ url: 'https://www.mdmmarketing.com.au/og/mdmedia-team.jpg', width: 1200, height: 630, alt: 'The MD Media team' }],
    siteName: 'MD Media',
    locale: 'en_AU',
  },
}

// THE CLIENTS' LOGOS (the owner, 28 Dec 2026: "use proper logos", "if you don't find them, make them"): Park Noire,
// Bond St and A to A are their own files; Longines, Raffaele Ciuca, PMI and Bare Society are drawn wordmarks
const BRANDS: [string, string, string, number][] = [
  ['Longines', '/2027/logos/longines.svg', 'Swatch Group Switzerland hero video', 26],
  ['Raffaele Ciuca', '/2027/logos/raffaele-ciuca.svg', '70th Anniversary hero documentary', 58],
  ['PMI', '/2027/logos/pmi.svg', 'Hero Event Highlights Video', 44],
  ['Park Noire', '/2027/logos/park-noire.png', 'Campaign & brand positioning', 22],
  ['Bond Street Dental', '/2027/logos/bond-st-dental.png', 'AHPRA-compliant clinical content', 26],
  ['Addicted to Audio', '/2027/logos/addicted-to-audio.png', 'Product & production shoots', 54],
  ['Bare Society Laser', '/2027/logos/bare-society-laser.svg', 'Launch and content', 40],
]

// every logo on file: the flagship marks, then the content logo wall's brands not already in them
const FLAGSHIP_NAMES = new Set(['Park Noire', 'Bond St Dental', 'Addicted to Audio'])
const ALL_LOGOS: [string, string][] = [
  ...BRANDS.map(([n, logo]) => [n, logo] as [string, string]),
  ...WALL_BRANDS.filter(b => !FLAGSHIP_NAMES.has(b)).map(b => [b, `/logos/content-visibility/${logoFile(b)}.png`] as [string, string]),
]

/** the enquiry buttons again, down the page: phones only, where the top bar has just the Menu button */
function EnquireStrip() {
  return (
    <div className="cta-strip">
      <a href="#apply" className="btn btn-light">Apply for Q1 2027 <span>→</span></a>
      <a href="/book-call" className="btn btn-ghost">Book a call</a>
    </div>
  )
}

export default function HomePage() {
  return (
    <Site2027 active="home">
      <JsonLd graph={homeGraph({ name: String(metadata.title), description: String(metadata.description) })} />
      <main>
        <header className="hero">
          {/* THE HERO IS THE SHOWREEL IN COLOUR (the owner, 28 Dec 2026: the old site's hero, not grey) */}
          <div className="hero-video">
            <HeroVideo />
          </div>
          <div className="wrap">
            <div className="hero-top">
              <div className="eyebrow">Melbourne Growth &amp; Production Partner · Q1 2027 Intake Open (Limited Spots)</div>
              <div className="hero-side">Get seen.<br />Get known.<br />Get booked.</div>
            </div>
            <h1>Content-led growth built for established brands <em>ready to scale.</em></h1>
            <div className="hero-row">
              <p className="sub">We plan, produce and distribute the content that turns attention into booked revenue: strategy, in-house production and paid media under one senior team.</p>
              <div className="hero-actions">
                <a href="#apply" className="btn btn-light">Apply for a Q1 2027 spot <span>→</span></a>
                <a href="/work" className="btn btn-ghost">View our work</a>
              </div>
              <a href="#reviews" className="hero-reviews">Read our clients’ Google reviews <span>↓</span></a>
            </div>
            <div className="hero-meta">
              <div><b>14-person Melbourne studio</b><span>Strategy, production, paid media, operations</span></div>
              <div><b>Live client portal</b><span>app.mdmmarketing.com.au</span></div>
              <div><b>From $4,500+ ex GST / month</b><span>Monthly partnerships</span></div>
              <div><b>Limited Q1 2027 intake</b><span>By application</span></div>
            </div>
          </div>
        </header>

        {/* the featured case study, its own section under the full-screen hero (28 Dec 2026) */}
        <section className="proof-sec">
          <div className="wrap">
            <div className="proof">
              <div className="proof-photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" src="/2027/clinic-treatment-still.jpg" alt="Melbourne Laser & Skin Clinic treatment still, photographed by MD Media" />
              </div>
              <div>
                <div className="lbl">Featured Client Case Study</div>
                <div className="client">Melbourne Laser &amp; Skin Clinic<small>Meta ads, performance content and landing pages, August to November 2026</small></div>
                <div className="metric">736 purchases in a single month</div>
                <p className="metric-note">Up <b>90%</b> from 388 while ad spend rose 60%.</p>
              </div>
              <div>
                <div className="lbl">The results</div>
                <ClinicResults />
                <div className="baseline">Meta-reported conversion data.</div>
                <a href="/case-studies/luxe-laser-skin-solutions" className="read" style={{ display: 'inline-block', marginTop: 16 }}>Read the case study <span>→</span></a>
              </div>
            </div>
          </div>
        </section>

        <EnquireStrip />

        <section className="selected" id="selected-work">
          <div className="wrap">
            <div className="top">
              <div>
                <div className="eyebrow">Selected Work Preview</div>
                <h2>Flagship films and campaigns, as we made them.</h2>
              </div>
              <a href="/work" className="btn btn-ghost">View selected work →</a>
            </div>
            <div className="sel-grid">
              <a className="sel-card" href="/case-studies/raffaele-ciuca-70-years">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/2027/raffaele-ciuca-atelier.jpg" alt="Raffaele Ciuca atelier still from the 70th Anniversary shoot" loading="lazy" />
                <LazyLoop className="card-video" video={FILMS.rc.preview} phoneVideo={FILMS.rc.phone} label="Preview of the Raffaele Ciuca 70th Anniversary film" />
                <div className="kicker">Raffaele Ciuca · 70th Anniversary</div>
                <h3>Raffaele Ciuca</h3>
                <p>50-minute 70th Anniversary documentary and 1,583 stills.</p>
                <p className="press">Featured at Melbourne Fashion Week, in the Herald Sun and on 9NEWS</p>
                <span className="btn btn-light sel-cta">Read the case study <span>→</span></span>
              </a>
              <a className="sel-card longines" href="/work#longines">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/2027/longines-wrist.jpg" alt="Longines watch still from the Swatch Group Longines film" loading="lazy" />
                <LazyLoop className="card-video" video={FILMS.longines.preview} phoneVideo={FILMS.longines.phone} label="Preview of the Longines campaign film" />
                <div className="kicker">Longines · Swatch Group</div>
                <h3>Longines</h3>
                <p>Hero video approved by Switzerland HQ.</p>
              </a>
            </div>
          </div>
        </section>

        {/* FEATURED IN (Divina, 30 Dec 2026: "use their logos"): the press our work has been in, as their own marks */}
        <section className="press-row" aria-label="In the press">
          <div className="wrap">
            <PressClip
              loop="/case-studies/rc/9news-loop.mp4" loopPhone="/case-studies/rc/9news-loop-m.mp4" loopPoster="/case-studies/rc/9news-runway.jpg" full="/case-studies/rc/9news.mp4" poster="/case-studies/rc/9news.jpg"
              title="Raffaele Ciuca, on the evening news"
              text="9NEWS told the story of 70 years of a Melbourne bridal house as a family affair, from the campaign we produced."
              caseStudy="/case-studies/raffaele-ciuca-70-years"
            />
            <div className="press-also">
              <span>Our work featured in</span>
              <ul>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <li><img src="/2027/press/herald-sun.svg" alt="Herald Sun logo" loading="lazy" /></li>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <li><img src="/2027/press/9news.svg" alt="9NEWS logo" loading="lazy" /></li>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <li><img src="/2027/press/melbourne-fashion-week.svg" alt="Melbourne Fashion Week logo" loading="lazy" /></li>
              </ul>
            </div>
          </div>
        </section>

        <Reviews2027 />

        <EnquireStrip />

        <section className="tiers" id="tiers">
          {/* the old site's links still land here: /#services (the nav's Services), /#contact (other pages' Contact) */}
          <span id="services" className="anchor" />
          <div className="wrap">
            <div className="sec-head">
              <div>
                <div className="eyebrow">Partnerships</div>
                <h2>Three ways to partner with us.</h2>
              </div>
              <p>Ongoing growth partnerships, flagship films, and the brand and web foundations that turn attention into bookings.</p>
            </div>
            <div className="tier-grid">
              <div className="tier feature">
                <div className="num">( 01 ) · Monthly</div>
                <h3>Growth Partner Retainer</h3>
                <div className="price">From $4,500+ ex GST / month</div>
                <p className="desc">An ongoing partnership for established brands that want consistent production and paid media working toward bookings and revenue.</p>
                <ul>
                  <li>Monthly content and campaign production</li>
                  <li>Paid media strategy and execution</li>
                  <li>A dedicated senior account lead</li>
                  <li>Reporting tied to bookings and revenue</li>
                  <li>Live client portal</li>
                </ul>
                <a href="#apply" className="foot">Apply for Q1 2027 →</a>
              </div>
              <div className="tier">
                <div className="num">( 02 ) · Project</div>
                <h3>Flagship Campaign &amp; Documentary</h3>
                <div className="price">Project-based</div>
                <p className="desc">Hero films, launches and event productions: the format behind work like the Longines hero video and the Raffaele Ciuca 70th Anniversary documentary.</p>
                <ul>
                  <li>Hero films, from concept to delivery</li>
                  <li>Launches and event productions</li>
                  <li>Structured approvals at each stage</li>
                </ul>
                <a href="/work" className="foot">See flagship films →</a>
              </div>
              <div className="tier">
                <div className="num">( 03 ) · Project</div>
                <h3>Brand &amp; Conversion Web</h3>
                <div className="price">Project-based</div>
                <p className="desc">The foundations your content and campaigns point to, designed so attention turns into enquiries and bookings.</p>
                <ul>
                  <li>Brand identity</li>
                  <li>High-converting custom web builds</li>
                  <li>Designed to convert attention into booked revenue</li>
                </ul>
                <a href="#apply" className="foot">Discuss a project →</a>
              </div>
            </div>
          </div>
        </section>

        <section className="machine" id="operate">
          <div className="wrap">
            <div className="sec-head">
              <div>
                <div className="eyebrow">How We Operate</div>
                <h2>One Melbourne partner, from first idea to booked revenue.</h2>
              </div>
              <p>A dedicated studio, a live client portal, and reporting tied to the commercial result.</p>
            </div>
            <div className="mach-grid">
              <div className="mach">
                <div className="k">14<small>people</small></div>
                <h3>A dedicated Melbourne studio</h3>
                <p>Strategy, production, paid media and creative under one roof, so you never manage five freelancers.</p>
                <div className="roles">{['Strategy', 'Photo & Video', 'Editing', 'Design', 'Paid Media', 'Client Partner', 'Operations', 'Tech & Systems'].map(r => <span key={r}>{r}</span>)}</div>
              </div>
              <div className="mach">
                <div className="k">Clear<small>reporting</small></div>
                <h3>Built for commercial accountability</h3>
                <p>Clear monthly deliverables, structured approvals, and reporting tied to real bookings and revenue.</p>
                <div className="gov">
                  {[['Monthly deliverables', 'Agreed with you'], ['Structured approvals', 'At every stage'], ['Performance reporting', 'Bookings and revenue'], ['Client portal', 'Always up to date']].map(([a, b]) => (
                    <div key={a}><span>{a}</span><span>{b}</span></div>
                  ))}
                </div>
              </div>
              {/* THE LIVE CLIENT PORTAL, the real thing to click through (the owner, 28 Dec 2026: "that should be in the live
                  client portal section") */}
              <div className="mach mach-portal" id="portal">
                <div className="k">Live<small>portal</small></div>
                <h3>Live client portal</h3>
                <p>Every brief, cut, post and result in one place you can approve. Click through it: approve the brief, leave a note on a cut, sign off the graphics and see the month booked.</p>
                <PortalShowcase />
              </div>
            </div>
          </div>
        </section>

        {/* #apply itself is the form (ApplyForm), so an Apply button lands on step one (mobile audit, 2 Jan 2027) */}
        <section className="qual" id="intake">
          <span id="contact" className="anchor" />
          <div className="wrap">
            <div className="sec-head">
              <div>
                <div className="eyebrow">Q1 2027 Intake</div>
                <h2>Apply for a Q1 2027 partnership.</h2>
              </div>
              <p>We take on a limited number of new partners each quarter. A short application helps us confirm we&apos;re the right fit before a strategy call.</p>
            </div>
            <div className="fit-grid">
              <div className="fit yes">
                <h3><span className="ic">[ + ]</span>Who we work best with</h3>
                <ul>
                  <li>Established brands ready to scale</li>
                  <li>Businesses investing $4,500 to $15,000 ex GST per month</li>
                  <li>Teams that want one senior partner across strategy, production and paid media</li>
                  <li>Brands that value clear deliverables, structured approvals and measurable outcomes</li>
                </ul>
              </div>
              <div className="fit no">
                <h3><span className="ic">[ - ]</span>When we aren&apos;t the right fit</h3>
                <ul>
                  <li>One-off content requests without an ongoing growth plan</li>
                  <li>Monthly investment under $4,500 ex GST</li>
                  <li>Projects without agreed deliverables</li>
                  <li>Brands looking for content volume without a growth goal</li>
                </ul>
              </div>
            </div>
            <ApplyForm />
          </div>
        </section>
        {/* BRANDS WE'VE WORKED WITH, right above the footer (the owner, 29 Dec 2026: "with more of the logos", smaller):
            the flagship marks first, then every brand from the content logo wall */}
        <section className="brands">
          <div className="wrap">
            <div className="top">
              <div className="eyebrow">Brands We’ve Worked With</div>
              <div className="note">Luxury, events, hospitality, health and lifestyle</div>
            </div>
            <p className="facts">{KEY_FACTS}</p>
            <ul className="logo-cloud">
              {ALL_LOGOS.map(([n, logo]) => (
                // eslint-disable-next-line @next/next/no-img-element
                <li key={n}><img src={logo} alt={`${n} logo`} loading="lazy" /></li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <div className="home-foot"><Footer2027 heading="Ready to scale with a partner who owns the outcome?" /></div>
    </Site2027>
  )
}
