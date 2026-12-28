import type { Metadata } from 'next'
import JsonLd from './components/json-ld/JsonLd'
import { homeGraph } from './lib/schema-core'
import Site2027, { Footer2027 } from './components/site-2027/Site2027'
import ApplyForm from './components/site-2027/ApplyForm'
import { FILMS } from './components/site-2027/media-2027'
import PortalShowcase from './components/site-2027/PortalShowcase'

/** THE 2027 HOMEPAGE (the owner's handoff, 28 Dec 2026: "make it live"). */
export const metadata: Metadata = {
  title: 'MD Media: Melbourne Growth & Production Partner · 2027',
  description: 'Content-led growth for established brands ready to scale. Strategy, in-house production and paid media under one senior Melbourne team. Q1 2027 intake open.',
  keywords: 'Melbourne marketing agency, content production, paid media, growth partner, MD Media',
  robots: 'index, follow, max-image-preview:large',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/' },
  openGraph: {
    type: 'website',
    url: 'https://www.mdmmarketing.com.au/',
    title: 'MD Media: Melbourne Growth & Production Partner',
    description: 'Content-led growth for established brands ready to scale. Q1 2027 intake open.',
    images: 'https://www.mdmmarketing.com.au/2027/raffaele-ciuca-armadale.jpg',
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

export default function HomePage() {
  return (
    <Site2027 active="home">
      <JsonLd graph={homeGraph({ name: String(metadata.title), description: String(metadata.description) })} />
      <main>
        <header className="hero">
          {/* THE HERO IS THE RAFFAELE CIUCA FILM (the owner, 28 Dec 2026): a silent loop, the still until it loads */}
          <div className="hero-video" aria-hidden>
            <video src={FILMS.rc.hero} poster={FILMS.rc.poster} autoPlay muted loop playsInline preload="auto" />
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
                <a href="#apply" className="btn btn-light">Apply for a Q1 2027 Spot <span>↗</span></a>
                <a href="/work" className="btn btn-ghost">View Our Work</a>
              </div>
            </div>
            <div className="hero-meta">
              <div><b>13-person Melbourne studio</b><span>Strategy, production, paid media, operations</span></div>
              <div><b>Live client portal</b><span>app.mdmmarketing.com.au</span></div>
              <div><b>From $4,500+ ex GST / month</b><span>Monthly partnerships</span></div>
              <div><b>Limited Q1 2027 intake</b><span>By application</span></div>
            </div>
            <div className="hero-credit">Hero film · Raffaele Ciuca 70th Anniversary Film Premiere</div>
          </div>
        </header>

        {/* the featured case study, its own section under the full-screen hero (28 Dec 2026) */}
        <section className="proof-sec">
          <div className="wrap">
            <div className="proof">
              <div className="proof-photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/2027/clinic-treatment-still.jpg" alt="Melbourne Laser & Skin Clinic treatment still, photographed by MD Media" />
                <span>Melbourne Laser &amp; Skin Clinic</span>
              </div>
              <div>
                <div className="lbl">Featured Client Case Study</div>
                <div className="client">Melbourne Laser &amp; Skin Clinic<small>Meta ads and content, August to November 2026</small></div>
                <div className="metric">368 deposit-paid bookings in one month</div>
                <p className="metric-note">Up <b>90%</b> from 194 as ad spend scaled 60%.</p>
              </div>
              <div>
                <div className="lbl">The results</div>
                <div className="support">
                  <div><b>A$18.77 per confirmed booking</b><span>Down 15.8% while scaling</span></div>
                  <div><b>$190 to $660+ treatments</b><span>Acquiring clients for $190 to $660+ treatments, delivering roughly 10x first-visit return on the lead $190 treatment before repeat visits.</span></div>
                </div>
                <div className="baseline">Confirmed deposit-paid appointments.</div>
                <a href="/work#clinic" className="read" style={{ display: 'inline-block', marginTop: 16 }}>Read Case Study <span>↗</span></a>
              </div>
            </div>
          </div>
        </section>

        <section className="selected" id="selected-work">
          <div className="wrap">
            <div className="top">
              <div>
                <div className="eyebrow">Selected Work Preview</div>
                <h2>Flagship films and campaigns, as we made them.</h2>
              </div>
              <a href="/work" className="btn btn-ghost">View selected work ↗</a>
            </div>
            <div className="sel-grid">
              <a className="sel-card" href="/work#raffaele-ciuca">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/2027/raffaele-ciuca-atelier.jpg" alt="Raffaele Ciuca atelier still from the 70th Anniversary shoot" loading="lazy" />
                <video className="card-video" src={FILMS.rc.preview} poster={FILMS.rc.poster} autoPlay muted loop playsInline preload="metadata" aria-hidden />
                <div className="kicker">Raffaele Ciuca · 70th Anniversary</div>
                <h3>Raffaele Ciuca</h3>
                <p>50-minute 70th Anniversary documentary and 1,583 stills.</p>
              </a>
              <a className="sel-card longines" href="/work#longines">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/2027/longines-wrist.jpg" alt="Longines watch still from the Swatch Group Longines film" loading="lazy" />
                <video className="card-video" src={FILMS.longines.preview} poster={FILMS.longines.poster} autoPlay muted loop playsInline preload="metadata" aria-hidden />
                <div className="kicker">Longines · Swatch Group</div>
                <h3>Longines</h3>
                <p>Hero video approved by Switzerland HQ.</p>
              </a>
            </div>
          </div>
        </section>

        <section className="brands">
          <div className="wrap">
            <div className="top">
              <div className="eyebrow">Flagship Brands We Work With</div>
              <div className="note">Established brands across luxury, events and lifestyle</div>
            </div>
            <div className="brand-grid">
              {BRANDS.map(([n, logo, t, h]) => (
                // eslint-disable-next-line @next/next/no-img-element
                <div className="brand" key={n}><div className="wm"><img src={logo} alt={`${n} logo`} style={{ height: h }} loading="lazy" /></div><div className="tag">{t}</div></div>
              ))}
            </div>
          </div>
        </section>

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
                <a href="#apply" className="foot">Apply for Q1 2027 ↗</a>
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
                <a href="/work" className="foot">See flagship films ↗</a>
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
                <a href="#apply" className="foot">Discuss a project ↗</a>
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
                <div className="k">13<small>people</small></div>
                <h3>A dedicated Melbourne studio</h3>
                <p>Strategy, production, paid media and creative under one roof, so you never manage five freelancers.</p>
                <div className="roles">{['Strategy', 'Photo & Video', 'Editing', 'Design', 'Paid Media', 'Client Partner', 'Operations', 'Tech & Systems'].map(r => <span key={r}>{r}</span>)}</div>
              </div>
              <div className="mach">
                <div className="k">Live<small>portal</small></div>
                <h3>Live client portal</h3>
                <p>Follow every project from strategy through to launch, in one place.</p>
                <div className="dash">
                  <div className="side"><i className="on" /><i /><i /><i /><i /><i /></div>
                  <div className="main">
                    <div className="bar"><b>Your project</b><span>Client portal view</span></div>
                    <div className="stages">
                      {[['Strategy', 'done', 'Done'], ['Production', 'done', 'Done'], ['Editing', 'done', 'Done'], ['Client Review', 'live', 'In review'], ['Live', 'next', 'Next']].map(([t, c, w], i) => (
                        <div className="stage" key={t}><span className="n">{i + 1}</span><span>{t}</span><span className={`s ${c}`}>{w}</span></div>
                      ))}
                    </div>
                    <div className="url">app.mdmmarketing.com.au</div>
                  </div>
                </div>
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
            </div>
          </div>
        </section>

        <section className="portal-sec" id="portal">
          <div className="wrap">
            <div className="sec-head">
              <div>
                <div className="eyebrow">Inside the client portal</div>
                <h2>Every brief, cut, post and result, in one place you can approve.</h2>
              </div>
              <p>This is the portal our clients use every day. Click through it: approve the brief, leave a note on a cut, sign off the graphics and see the month booked.</p>
            </div>
            <PortalShowcase />
          </div>
        </section>

        <section className="qual" id="apply">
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
                  <li>Businesses investing $4,500 to $5,000+ ex GST per month</li>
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
      </main>
      <Footer2027 heading="Ready to scale with a partner who owns the outcome?" />
    </Site2027>
  )
}
