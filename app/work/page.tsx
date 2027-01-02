import type { Metadata } from 'next'
import JsonLd from '../components/json-ld/JsonLd'
import { workIndexGraph } from '../lib/schema-core'
import { getSiteProjects } from '../lib/websiteData'
import ClinicResults from '../components/site-2027/ClinicResults'
import Film2027 from '../components/site-2027/Film2027'
import Site2027, { Footer2027 } from '../components/site-2027/Site2027'
import { WORK_SLUG_MOVED, workPath } from '../lib/case-studies-core'

/** THE 2027 WORK PAGE (the owner's handoff, 28 Dec 2026: "make it live"). */
export const metadata: Metadata = {
  title: 'Selected Work | MD Media Melbourne',
  description: 'Campaigns, flagship films, and growth engines built for established brands: Longines, Raffaele Ciuca, PMI, Park Noire and Melbourne Laser & Skin Clinic.',
  robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/work' },
}

// case-study links follow the CMS: refresh at most every 5 minutes
export const revalidate = 300

/** what each card's photo shows (the photo is a background, so it is named here for screen readers) */
const WORK_PHOTO_ALT: Record<string, string> = {"pmi": "Finalists at the PMI Australia Project Management Achievement Awards", "longines": "Longines watch campaign film still", "park-noire": "Park Noire menswear campaign", "pattons": "Pattons fabric structures at the Australian Open at dusk"}

type Proj = { id: string; n: string; kind: string; v: string; big: string; bigStyle?: string; bigSize?: number; cap: string; cat: string; title: string; what: string; result: string; slug?: string }
const MAIN: Proj[] = [
  { id: 'pmi', n: '01', kind: 'Event Production', v: 'v-pmi', big: 'PMI', cap: 'Flagship Event Production', cat: 'PMI', title: 'Flagship Event Production', what: 'Hero event highlights film capturing Melbourne’s premier project management awards and leadership summit.', result: 'One night at W Melbourne became a hero highlights film, vertical social edits, winner interviews, photography and a B-roll library.', slug: 'pmi' },
  { id: 'longines', n: '02', kind: 'Luxury · Hero Film', v: 'v-longines', big: 'Longines', bigStyle: 'wide', cap: 'Swatch Group · Approved by Switzerland HQ', cat: 'Longines (Swatch Group)', title: 'Flagship Campaign Film', what: 'Luxury timepiece campaign filmed in Melbourne for the Swatch Group.', result: 'The hero film was approved directly by Longines’ headquarters in Switzerland.', slug: 'longines' },
  { id: 'park-noire', n: '03', kind: 'Campaign & Positioning', v: 'v-park', big: 'Park Noire', bigStyle: 'light', cap: 'Menswear Campaigns & Content', cat: 'Park Noire', title: 'Menswear Campaigns & Content', what: 'Monthly campaign shoots for a Melbourne menswear label.', result: 'One visual world for the brand, from the November campaign film to the e-commerce photography.', slug: 'park-noire' },
  { id: 'pattons', n: '04', kind: 'Major Events', v: 'v-pattons', big: 'Pattons', bigStyle: 'light', cap: 'Australian Open · F1 Grand Prix', cat: 'Pattons', title: 'Australian Open & F1 Grand Prix', what: 'Films of the fabric structures Pattons builds at the Australian Open and the Formula 1 Australian Grand Prix.', result: 'Our content helped Pattons win awards and secure both tenders for 5 to 10 years.', slug: 'pattons' },
]

export default async function WorkPage() {
  // "View full case study" shows only when that study is actually published in the CMS, never a dead link
  const projects = await getSiteProjects().catch(() => [])
  const published = new Set(projects.map(p => p.slug))
  const study = (slug?: string) => (slug && (published.has(slug) || WORK_SLUG_MOVED[slug]) ? workPath(slug) : null)

  return (
    <Site2027 active="work">
      <JsonLd graph={workIndexGraph({ title: String(metadata.title), description: String(metadata.description), studies: projects.map(p => ({ path: workPath(p.slug), name: p.name })) })} />
      <main>
        <header className="work-hero">
          <div className="wrap">
            <div className="eyebrow">Portfolio · 2027</div>
            <h1>Selected Work</h1>
            <p>Campaigns, flagship films, and growth engines built for established brands.</p>
            <div className="principles two">
              <div><b>What we worked on</b><span>The film, campaign and production behind each brand.</span></div>
              <div><b>The result</b><span>What it delivered for the client.</span></div>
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
                  <div className={`visual ${p.v} has-photo${p.id === 'longines' || p.id === 'park-noire' ? ' has-film' : ''}`} role="img" aria-label={WORK_PHOTO_ALT[p.id] ?? `${p.cat}, ${p.title}`}>
                    {p.id === 'longines' && <Film2027 film="longines" />}
                    {p.id === 'park-noire' && <Film2027 film="park" />}
                    <div className="idx"><span>( {p.n} ) {p.kind}</span><span className="badge">Featured</span></div>
                    <div style={alt ? { textAlign: 'right' } : undefined}><div className={`big ${p.bigStyle ?? ''}`.trim()}>{p.big}</div><div className="cap">{p.cap}</div></div>
                  </div>
                  <div className="body">
                    <div className="cat">{p.cat}</div>
                    <h2>{p.title}</h2>
                    <div className="block"><div className="lbl">What we worked on</div><p>{p.what}</p></div>
                    <div className="block"><div className="lbl">The result</div><p>{p.result}</p></div>
                    {href && <a href={href} className="btn btn-light" style={{ marginTop: 28 }}>Read the full case study <span>→</span></a>}
                  </div>
                </article>
              )
            })}

            <div className="next-grid">
              <article className="proj" id="raffaele-ciuca">
                <div className="visual v-rc has-photo has-film" role="img" aria-label="The Raffaele Ciuca Bridal boutique in Armadale at dusk">
                  <Film2027 film="rc" />
                  <div className="idx"><span>( 05 ) Documentary</span><span className="badge">Featured</span></div>
                  <div><div className="big serif" style={{ fontSize: 34 }}>Raffaele Ciuca</div><div className="cap">70th Anniversary Heritage Documentary &amp; Campaign</div></div>
                </div>
                <div className="body">
                  <div className="cat">Raffaele Ciuca</div>
                  <h2>70th Anniversary Heritage Documentary &amp; Campaign</h2>
                  <div className="block"><div className="lbl">What we worked on</div><p>50-minute anniversary film and 1,583 campaign stills celebrating 70 years of an iconic Melbourne bridal house.</p></div>
                  <div className="block"><div className="lbl">The production</div><p className="factline">Produced in-house, from concept to delivery.</p></div>
                  <div className="block"><div className="lbl">The result</div><p className="factline">Featured at Melbourne Fashion Week, in the Herald Sun and on 9NEWS.</p></div>
                  <a href="/case-studies/raffaele-ciuca-70-years" className="btn btn-light" style={{ marginTop: 28 }}>Read the full case study <span>→</span></a>
                </div>
              </article>

              <article className="proj" id="clinic">
                <div className="visual v-clinic has-photo" role="img" aria-label="A treatment at Melbourne Laser & Skin Clinic, photographed by MD Media">
                  <div className="idx"><span>( 06 ) Campaign</span><span className="badge">Featured</span></div>
                  <div><div className="big light" style={{ fontSize: 32 }}>Melbourne Laser &amp; Skin Clinic</div><div className="cap">Performance Content &amp; Paid Acquisition</div></div>
                </div>
                <div className="body">
                  <div className="cat">Melbourne Laser &amp; Skin Clinic</div>
                  <h2>Performance Content &amp; Paid Acquisition</h2>
                  <div className="block"><div className="lbl">What we worked on</div><p>Meta ads, performance content, treatment landing pages and conversion optimisation for a Melbourne Laser &amp; Skin Clinic, August to November 2026.</p></div>
                  <div className="block"><div className="lbl">The results</div>
                    <p className="cr-lead"><b>736 purchases in a single month</b> at <b>A$9.39</b> each and a <b>4.22x</b> return on ad spend, while ad spend rose 60%.</p>
                    <ClinicResults />
                    <div className="baseline">Meta-reported conversion data.</div>
                  </div>
                  <a href="/case-studies/luxe-laser-skin-solutions" className="btn btn-light" style={{ marginTop: 28 }}>Read the full case study <span>→</span></a>
                </div>
              </article>
            </div>

            <div className="curation">
              <div>
                <b>Planning your next campaign?</b>
                <p>Tell us about your brand and the outcome you want in 2027.</p>
              </div>
              <a href="/#apply" className="btn btn-dark">Apply for Q1 2027 →</a>
            </div>
          </div>
        </section>
      </main>
      <Footer2027 heading="Want results like these for your brand?" />
    </Site2027>
  )
}
