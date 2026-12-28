import type { Metadata } from 'next'
import JsonLd from '../components/json-ld/JsonLd'
import { workIndexGraph } from '../lib/schema-core'
import { getSiteProjects } from '../lib/websiteData'
import Film2027 from '../components/site-2027/Film2027'
import Site2027, { Footer2027 } from '../components/site-2027/Site2027'

/** THE 2027 WORK PAGE (the owner's handoff, 28 Dec 2026: "make it live"). */
export const metadata: Metadata = {
  title: 'Selected Work | MD Media Melbourne',
  description: 'Campaigns, flagship films, and growth engines built for established brands: Longines, Raffaele Ciuca, PMI, Park Noire and Melbourne Laser & Skin Clinic.',
  robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/work' },
}

// case-study links follow the CMS: refresh at most every 5 minutes
export const revalidate = 300

type Proj = { id: string; n: string; kind: string; v: string; big: string; bigStyle?: string; bigSize?: number; cap: string; cat: string; title: string; what: string; slug?: string }
const MAIN: Proj[] = [
  { id: 'pmi', n: '01', kind: 'Event Production', v: 'v-pmi', big: 'PMI', cap: 'Flagship Event Production', cat: 'PMI', title: 'Flagship Event Production', what: 'Hero event highlights film capturing Melbourne’s premier project management awards and leadership summit.', slug: 'pmi' },
  { id: 'longines', n: '02', kind: 'Luxury · Hero Film', v: 'v-longines', big: 'Longines', bigStyle: 'wide', cap: 'Swatch Group · Approved by Switzerland HQ', cat: 'Longines (Swatch Group)', title: 'Flagship Campaign Film', what: 'Luxury timepiece campaign filmed in Melbourne and approved directly by Switzerland HQ.', slug: 'longines' },
  { id: 'park-noire', n: '03', kind: 'Campaign & Positioning', v: 'v-park', big: 'Park Noire', bigStyle: 'light', cap: 'Brand Launch & Campaign Direction', cat: 'Park Noire', title: 'Brand Launch & Campaign Direction', what: 'End-to-end visual identity and launch campaign built to position a new Melbourne venue from day one.', slug: 'park-noire' },
]

export default async function WorkPage() {
  // "View full case study" shows only when that study is actually published in the CMS, never a dead link
  const projects = await getSiteProjects().catch(() => [])
  const published = new Set(projects.map(p => p.slug))
  const study = (slug?: string) => (slug && published.has(slug) ? `/work/${slug}` : null)

  return (
    <Site2027 active="work">
      <JsonLd graph={workIndexGraph({ title: String(metadata.title), description: String(metadata.description), studies: projects.map(p => ({ path: `/work/${p.slug}`, name: p.name })) })} />
      <main>
        <header className="work-hero">
          <div className="wrap">
            <div className="eyebrow">Portfolio · 2027</div>
            <h1>Selected Work</h1>
            <p>Campaigns, flagship films, and growth engines built for established brands.</p>
            <div className="principles">
              <div><b>What we worked on</b><span>The film, campaign and production behind each brand.</span></div>
              <div><b>The result</b><span>What the campaign delivered for the brand.</span></div>
              <div><b>How it helped the client</b><span>How the work helped the brand be seen, known and booked.</span></div>
            </div>
          </div>
        </header>

        <section className="work-list" style={{ paddingBottom: 0 }}>
          <div className="wrap">
            {MAIN.map((p, i) => {
              const href = study(p.slug)
              const alt = i % 2 === 1
              return (
                <article className={`proj${alt ? ' alt' : ''}`} id={p.id} key={p.id}>
                  <div className={`visual ${p.v} has-photo${p.id === 'longines' || p.id === 'park-noire' ? ' has-film' : ''}`}>
                    {p.id === 'longines' && <Film2027 film="longines" label="Play the Longines film" />}
                    {p.id === 'park-noire' && <Film2027 film="park" label="Play the clip" />}
                    <div className="idx"><span>( {p.n} ) {p.kind}</span><span className="badge">Featured</span></div>
                    <div style={alt ? { textAlign: 'right' } : undefined}><div className={`big ${p.bigStyle ?? ''}`.trim()}>{p.big}</div><div className="cap">{p.cap}</div></div>
                  </div>
                  <div className="body">
                    <div className="cat">{p.cat}</div>
                    <h2>{p.title}</h2>
                    <div className="block"><div className="lbl">What we worked on</div><p>{p.what}</p></div>
                    {href && <a href={href} className="more">View full case study ↗</a>}
                  </div>
                </article>
              )
            })}

            <div className="next-grid">
              <article className="proj" id="raffaele-ciuca">
                <div className="visual v-rc has-photo has-film">
                  <Film2027 film="rc" label="Play the film" />
                  <div className="idx"><span>( 04 ) Documentary</span><span className="badge">Featured</span></div>
                  <div><div className="big serif" style={{ fontSize: 34 }}>Raffaele Ciuca</div><div className="cap">70th Anniversary Heritage Documentary &amp; Campaign</div></div>
                </div>
                <div className="body">
                  <div className="cat">Raffaele Ciuca</div>
                  <h2>70th Anniversary Heritage Documentary &amp; Campaign</h2>
                  <div className="block"><div className="lbl">What we worked on</div><p>50-minute anniversary film and 1,583 campaign stills celebrating 70 years of an iconic Melbourne bridal house.</p></div>
                  <div className="block"><div className="lbl">The production</div><p className="factline">Produced in-house, from concept to delivery.</p></div>
                </div>
              </article>

              <article className="proj" id="clinic">
                <div className="visual v-clinic has-photo">
                  <div className="idx"><span>( 05 ) Campaign</span><span className="badge">Featured</span></div>
                  <div><div className="big light" style={{ fontSize: 32 }}>Melbourne Laser &amp; Skin Clinic</div><div className="cap">Performance Content &amp; Paid Acquisition</div></div>
                </div>
                <div className="body">
                  <div className="cat">Melbourne Laser &amp; Skin Clinic</div>
                  <h2>Performance Content &amp; Paid Acquisition</h2>
                  <div className="block"><div className="lbl">What we worked on</div><p>Meta ads and content for a Melbourne Laser &amp; Skin Clinic, August to November 2026.</p></div>
                  <div className="block"><div className="lbl">The results</div>
                    <div className="metric-stack">
                      <div><b>368 deposit-paid bookings in one month</b><span>Up 90% from 194 as ad spend scaled 60%.</span></div>
                      <div><b>A$18.77 per confirmed booking</b><span>Down 15.8% while scaling.</span></div>
                      <div><b>$190 to $660+ treatments</b><span>Acquiring clients for $190 to $660+ treatments, delivering roughly 10x first-visit return on the lead $190 treatment before repeat visits.</span></div>
                    </div>
                  </div>
                  <div className="block"><div className="lbl">How it helped the client</div><p className="factline">368 deposit-paid bookings in one month · A$18.77 per booking · ~10x first-visit return on $190 lead treatment</p>
                    <div className="baseline">Confirmed deposit-paid appointments.</div></div>
                </div>
              </article>
            </div>

            <div className="curation">
              <div>
                <b>Planning your next campaign?</b>
                <p>Tell us about your brand and the outcome you want in 2027.</p>
              </div>
              <a href="/#apply" className="btn btn-dark">Apply for Q1 2027 ↗</a>
            </div>
          </div>
        </section>
      </main>
      <Footer2027 heading="Want results like these for your brand?" />
    </Site2027>
  )
}
