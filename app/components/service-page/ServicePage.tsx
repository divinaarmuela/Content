import MdNav from '../md-nav/MdNav'
import MdFooter from '../md-footer/MdFooter'
import LogoWall from '../logo-wall/LogoWall'
import { archivo, sometype, interTight } from '../lama/fonts'
import './service-page.css'
import './service-page-27.css'
import LazyLoop from '../lazy-loop/LazyLoop'

/**
 * One template for the five service pages (Oct 2026 design). Each page passes its copy;
 * the layout, nav, footer and logo wall are shared so the pages cannot drift apart.
 */

export const CALENDLY = '/book-call'

// Strategy & Consulting and Paid Advertising have no page yet — they point at the closest live page until theirs exist.
export const SERVICE_LINKS = {
  strategy: { n: '01', name: 'Strategy & Consulting', href: '/services/strategy' },
  branding: { n: '02', name: 'Branding Suite', href: '/services/branding-suite' },
  websites: { n: '03', name: 'Custom Websites', href: '/services/custom-websites' },
  content: { n: '04', name: 'Content & Visibility', href: '/services/content-visibility' },
} as const
type ServiceKey = keyof typeof SERVICE_LINKS

/** A loop (`video`, served as `${video}.mp4` with `${video}.jpg` poster), a still (`image`), or neither (a labelled empty slot). */
/** `device`: show the clip inside a drawn phone or laptop (for site recordings). */
export type Media = { video?: string; image?: string; label: string; device?: 'phone' | 'laptop'; /** laptop + phone shown together; `video` is the phone clip */ laptop?: string; /** a still for the laptop screen instead of a clip */ laptopImage?: string }

export type ServicePageProps = {
  current: ServiceKey
  hero: Media
  /** a vertical (9:16) hero film beside the headline instead of the wide strip under it; the lead moves up beside it */
  heroSide?: boolean
  /** a link shown under the hero, e.g. to the live site the hero film shows */
  heroLink?: { href: string; label: string }
  /** Selected work straight under the hero (Custom Websites: the sites are the proof — the owner, 1 Nov 2026) */
  workFirst?: boolean
  lead: string
  body: string
  familiar?: { heading: string; pairs: [string, string][] }
  covered: { title: string; desc: string; href?: string }[]
  steps: [string, string][]
  related: { key: ServiceKey; desc: string }[]
  /** `builtSite`: we built the site `href` opens — the card says so under its name. */
  work: { name: string; href: string; media: Media; builtSite?: boolean; desc?: string; stack?: string[] }[]
  quote?: { text: string; who: string; tags: string[] }
  logosTitle?: string
  faqs: [string, string][]
}

function Slot({ media }: { media: Media }) {
  if ((media.laptop || media.laptopImage) && media.video) {
    return (
      <div className="dv-pair">
        <div className="dv dv-laptop"><div className="dv-screen">{media.laptopImage
          // eslint-disable-next-line @next/next/no-img-element
          ? <img className="dv-video" src={media.laptopImage} alt={`${media.label} (desktop)`} loading="lazy" />
          : <LazyLoop className="dv-video" src={media.laptop!} label={`${media.label} (desktop)`} />}</div></div>
        <div className="dv dv-phone"><div className="dv-screen"><LazyLoop className="dv-video" src={media.video} label={`${media.label} (phone)`} /></div></div>
      </div>
    )
  }
  if (media.device === 'laptop' && media.image) {
    return (
      <div className="dv dv-laptop">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="dv-screen"><img className="dv-video" src={media.image} alt={media.label} /></div>
      </div>
    )
  }
  if (media.device && media.video) {
    return (
      <div className={`dv dv-${media.device}`}>
        <div className="dv-screen"><LazyLoop className="dv-video" src={media.video} label={media.label} /></div>
      </div>
    )
  }
  if (media.video) {
    return (
      <LazyLoop className="cv-media" src={`${media.video}`} label={media.label} />
    )
  }
  // eslint-disable-next-line @next/next/no-img-element
  if (media.image) return <img className="cv-media" src={media.image} alt={media.label} loading="lazy" />
  return <div className="cv-placeholder">{media.label}</div>
}


export default function ServicePage(p: ServicePageProps) {
  const me = SERVICE_LINKS[p.current]
  const selectedWork = (
          <section className="cv-wrap cv-sec">
            <div className="cv-split">
              <h2 className="cv-eyebrow">Selected work</h2>
              <a className="cv-view" href="/work">All work <span aria-hidden="true">→</span></a>
            </div>
            <div className={`cv-work${p.work.some(w => w.media.laptop || w.media.laptopImage) ? ' cv-work-pairs' : ''}`}>
              {p.work.map((w, i) => (
                <a key={w.name} href={w.href} className="cv-card" {...(/^https?:/.test(w.href) ? { target: '_blank', rel: 'noreferrer noopener' } : {})}>
                  <div className={`cv-card-media${(w.media.laptop || w.media.laptopImage) ? ' cv-card-pair' : w.media.device ? ' cv-card-device' : ''}`}><Slot media={w.media} /></div>
                  <span className="cv-card-cap">
                    <span className="cv-card-name">{w.name} <span className="cv-arw" aria-hidden="true">→</span></span>
                    {w.builtSite && <span className="cv-card-site">Website we built · {new URL(w.href).hostname.replace(/^www\./, '')}</span>}
                    {w.desc && <span className="cv-card-desc">{w.desc}</span>}
                    {w.stack && (
                      <span className="cv-stack" aria-label="Built with">
                        {w.stack.map(t => <span key={t} className="cv-chip">{t}</span>)}
                      </span>
                    )}
                  </span>
                </a>
              ))}
            </div>
          </section>
  )
  return (
    <div className={`${archivo.variable} ${sometype.variable} ${interTight.variable}`}>
      <MdNav />
      <main className="cv cv-27">
        {p.heroSide ? (
          <div className="cv-wrap cv-head cv-head-side">
            <div className="cv-side-text">
              <p className="cv-crumb"><a href="/services">Services</a> / {me.name}</p>
              <h1 className="cv-h1">{me.name}</h1>
              <p className="cv-lead">{p.lead}</p>
            </div>
            <div className="cv-hero cv-hero-side"><Slot media={p.hero} /></div>
          </div>
        ) : (
        <div className="cv-wrap cv-head">
          <p className="cv-crumb"><a href="/services">Services</a> / {me.name}</p>
          <h1 className="cv-h1">{me.name}</h1>
          <div className={`cv-hero${p.hero.device ? ' cv-hero-device' : ''}`}><Slot media={p.hero} /></div>
          {p.heroLink && <a className="cv-hero-link" href={p.heroLink.href} target="_blank" rel="noreferrer noopener">{p.heroLink.label} <span aria-hidden="true">→</span></a>}
        </div>
        )}

        {p.workFirst && selectedWork}

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">Overview</h2>
          {!p.heroSide && <p className="cv-lead">{p.lead}</p>}
          <p className="cv-body">{p.body}</p>
        </section>

        {p.familiar && (
          <section className="cv-wrap cv-sec">
            <h2 className="cv-eyebrow">Sound familiar?</h2>
            <p className="cv-h2">{p.familiar.heading}</p>
            <div className="cv-pairs-head cv-eyebrow" aria-hidden="true">
              <span>What you’re seeing</span><span>What’s usually behind it</span>
            </div>
            {p.familiar.pairs.map(([seen, behind]) => (
              <div key={seen} className="cv-pair">
                <p>{seen}</p>
                <p>{behind}</p>
              </div>
            ))}
          </section>
        )}

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">What’s covered</h2>
          <ol className="cv-rows">
            {p.covered.map((c, i) => {
              const inner = (
                <>
                  <span className="cv-row-t">{c.title}</span>
                  <span className="cv-row-d">{c.desc}</span>
                </>
              )
              return <li key={c.title}>{c.href ? <a className="cv-row" href={c.href}>{inner}</a> : <div className="cv-row">{inner}</div>}</li>
            })}
          </ol>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">How we work</h2>
          <ol className="cv-steps">
            {p.steps.map(([t, d], i) => (
              <li key={t}>
                <span className="cv-idx">{i + 1}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">Part of the bigger picture</h2>
          <p className="cv-body cv-narrow">One team across strategy, brand, web and content. Here’s how this work connects to the rest.</p>
          <ul className="cv-rows">
            {p.related.map(r => (
              <li key={r.key}>
                <a className="cv-row cv-row-link" href={SERVICE_LINKS[r.key].href}>
                  <span className="cv-row-t">{SERVICE_LINKS[r.key].name}</span>
                  <span className="cv-row-d">{r.desc}</span>
                  <span className="cv-view">View <span aria-hidden="true">→</span></span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        {!p.workFirst && selectedWork}

        {p.quote && (
          <section className="cv-wrap cv-sec">
            <h2 className="cv-eyebrow">Client word</h2>
            <blockquote className="cv-quote">“{p.quote.text}”</blockquote>
            <p className="cv-cite">
              <span>{p.quote.who}</span>
              {p.quote.tags.map(t => <span key={t} className="cv-tag">{t}</span>)}
            </p>
          </section>
        )}

        <LogoWall className="cv-wrap cv-sec" title={p.logosTitle} />

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">Common questions</h2>
          <dl className="cv-rows">
            {p.faqs.map(([q, a]) => (
              <div key={q} className="cv-row cv-faq">
                <dt className="cv-row-t">{q}</dt>
                <dd className="cv-row-d">{a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="cv-wrap cv-sec">
          <h2 className="cv-eyebrow">All services</h2>
          <ul className="cv-all">
            {Object.entries(SERVICE_LINKS).map(([key, s]) => (
              <li key={key}>
                {key === p.current
                  ? <span aria-current="page" className="cv-current"><span>{s.name}</span></span>
                  : <a href={s.href}><span>{s.name}</span><span className="cv-arw" aria-hidden="true">→</span></a>}
              </li>
            ))}
          </ul>
        </section>

        <section className="cv-wrap cv-cta">
          <p>Have a project in mind?</p>
          <span className="cv-cta-btns">
            <a className="cv-btn cv-btn-primary" href={CALENDLY}>Book a call <span aria-hidden="true">→</span></a>
            <a className="cv-btn cv-btn-soft" href="mailto:hello@mdmmarketing.com.au">hello@mdmmarketing.com.au</a>
          </span>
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
