import { archivo, sometype, interTight } from '../components/lama/fonts'
import LazyLoop from '../components/lazy-loop/LazyLoop'
import MdNav from '../components/md-nav/MdNav'
import MdFooter from '../components/md-footer/MdFooter'
import ScrollObserver from '../components/ScrollObserver'
import ClinicResults from '../components/site-2027/ClinicResults'
import SiteMedia from '../components/SiteMedia'
import type { CaseNumbers } from '../work/caseNumbers'
import type { CaseStudySection, CaseStudyVideo } from '../lib/case-studies-core'
import type { Faq } from '../lib/schema-core'

/**
 * ONE CASE STUDY PAGE (29 Dec 2026; the owner: "this is the layout I want", pointing at an agency's editorial case
 * study: "ours are all cramped in the middle with no videos or cool layout"). Wide and left-aligned: a large title,
 * the work full width straight after it (the client's own videos playing, or the cover), then each part of the story
 * as text on the left half with its pictures beside it or across the page, the results as cards, the questions.
 */
const SANS = 'font-[family-name:var(--font-inter-tight),Helvetica,Arial,sans-serif]'
const INVERT = 'transition-[background-color,color,border-color] duration-[350ms] ease-[ease]'
const BODY = `${SANS} text-cream/75 text-[clamp(1.0625rem,1.25vw,1.2rem)] leading-[1.7]`
const WRAP = 'mx-auto w-full max-w-[1440px] px-6 sm:px-12'
const H2 = 'font-lamah font-medium text-cream leading-[1.1] tracking-[-0.025em] text-[clamp(1.6rem,3vw,2.6rem)]'

export type CaseStudyView = {
  client: string
  kicker: string
  headline: string
  dateLabel?: string | null
  intro: string[]
  services: string[]
  cover: { src: string; alt: string } | null
  heroVideo?: { src: string; poster: string } | null
  heroVideos?: CaseStudyVideo[]
  /** the finished film with sound, before the story */
  film?: { src: string; poster: string; title: string } | null
  sections: CaseStudySection[]
  results?: 'luxe'
  faqs?: readonly Faq[]
  related?: readonly (readonly [string, string])[]
  /** where the page sits: Case studies by default; the /work pages say Work */
  crumb?: readonly [string, string]
  /** any picture or film across the page under the title, kept in its own shape (a /work project's hero) */
  heroMedia?: string | null
  /** a /work project's figures (app/work/caseNumbers.ts) */
  numbers?: CaseNumbers | null
  /** a /work project's result line and what changed */
  result?: { headline: string | null; lines: string[] } | null
  next?: { name: string; href: string } | null
}

const isVideo = (src: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(src)

/** a picture, or a silent looping film when the CMS gave a video */
function Pic({ src, alt, className }: { src: string; alt: string; className: string }) {
  if (isVideo(src)) return <LazyLoop video={src} label={alt} className={className} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} />
}

type Img = NonNullable<CaseStudySection['images']>[number]

function Loop({ v, className = '' }: { v: CaseStudyVideo; className?: string }) {
  return (
    <figure className={`relative m-0 overflow-hidden bg-cream/[0.04] ${className}`}>
      <LazyLoop video={v.src} poster={v.poster} label={v.label || 'Work by MD Media'} className="absolute inset-0 h-full w-full object-cover" />
    </figure>
  )
}

function Strip({ videos }: { videos: CaseStudyVideo[] }) {
  const cols = videos.length >= 4 ? 'grid-cols-2 lg:grid-cols-4' : videos.length === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'
  return (
    <div className={`grid gap-1.5 ${cols}`}>
      {videos.map((v, i) => <Loop key={v.src} v={v} className={`aspect-[9/16] ${videos.length === 3 && i === 2 ? 'hidden sm:block' : ''}`} />)}
    </div>
  )
}

/** Pictures across the page: one fills it, two sit side by side, more make a tidy grid. */
function Gallery({ images }: { images: Img[] }) {
  if (images.length === 1) {
    return <Pic src={images[0].src} alt={images[0].alt} className="block max-h-[88vh] w-full rounded-2xl object-cover" />
  }
  return (
    <div className={`grid gap-3 sm:gap-4 ${images.length === 2 ? 'sm:grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
      {images.map(img => (
        <Pic key={img.src} src={img.src} alt={img.alt}
          className={`block w-full rounded-2xl object-cover ${images.length === 2 ? 'aspect-[4/5]' : 'aspect-[3/4]'}`} />
      ))}
    </div>
  )
}

function Paragraphs({ s }: { s: CaseStudySection }) {
  // "• " lines recovered from Wix are a list
  const blocks: ({ kind: 'p'; text: string } | { kind: 'ul'; items: string[] })[] = []
  for (const p of s.paragraphs) {
    const last = blocks[blocks.length - 1]
    if (p.startsWith('• ')) { if (last?.kind === 'ul') last.items.push(p.slice(2)); else blocks.push({ kind: 'ul', items: [p.slice(2)] }) }
    else blocks.push({ kind: 'p', text: p })
  }
  return (
    <>
      {blocks.map((b, i) => b.kind === 'p'
        ? <p key={i} className={`mb-5 ${BODY}`}>{b.text}</p>
        : <ul key={i} className={`mb-5 list-disc space-y-1.5 pl-5 marker:text-cream/40 ${BODY}`}>{b.items.map(t => <li key={t}>{t}</li>)}</ul>)}
    </>
  )
}

function Section({ s, flip }: { s: CaseStudySection; flip: boolean }) {
  const images = s.images ?? []
  // pictures with no words: across the page on their own
  if (!s.heading && s.paragraphs.length === 0 && !s.bullets) {
    if (!images.length && !s.videos?.length) return null
    return (
      <section className={`${WRAP} pt-[clamp(32px,6vh,72px)]`}>
        {images.length > 0 && <Gallery images={images} />}
        {s.videos && s.videos.length > 0 && <div className={images.length ? 'mt-4' : ''}><Strip videos={s.videos} /></div>}
      </section>
    )
  }
  // one picture sits beside the words; two or more go across the page under them
  const beside = images.length === 1 ? images[0] : null
  const across = images.length > 1 ? images : []
  return (
    <section className={`${WRAP} py-[clamp(48px,8vh,110px)]`}>
      <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-16">
        <div className={`lg:col-span-6 ${beside && flip ? 'lg:order-2 lg:col-start-7' : ''}`}>
          {s.heading && <h2 className={`mb-6 ${H2}`}>{s.heading}</h2>}
          <Paragraphs s={s} />
          {s.bullets && (
            <ol className={`mt-8 grid gap-3 ${BODY}`}>
              {s.bullets.map((t, i) => {
                const [lead, ...rest] = t.split(': ')
                return (
                  <li key={t} className="grid grid-cols-[2.25rem_1fr] gap-3 border-t border-cream/15 pt-4">
                    <span className="text-cream/40">{i + 1}</span>
                    <span>{rest.length ? <><b className="font-medium text-cream">{lead}.</b> {rest.join(': ')}</> : t}</span>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
        {beside && (
          <div className={`lg:col-span-5 ${flip ? 'lg:order-1 lg:col-start-1' : 'lg:col-start-8'}`}>
            <Pic src={beside.src} alt={beside.alt} className="block max-h-[85vh] w-full rounded-2xl object-cover lg:sticky lg:top-28" />
          </div>
        )}
      </div>
      {across.length > 0 && <div className="mt-[clamp(32px,6vh,72px)]"><Gallery images={across} /></div>}
      {s.videos && s.videos.length > 0 && <div className="mt-[clamp(32px,6vh,72px)]"><Strip videos={s.videos} /></div>}
      {s.film && (
        <video src={s.film.src} poster={s.film.poster} controls playsInline preload="none" aria-label={s.film.title}
          className="mt-[clamp(32px,6vh,72px)] block aspect-[16/9] w-full rounded-2xl bg-black object-contain" />
      )}
    </section>
  )
}

const CRUMB = ['Case studies', '/case-studies'] as const

export default function CaseStudyArticle({ v, graph }: { v: CaseStudyView; graph: React.ReactNode }) {
  return (
    <div className={`${archivo.variable} ${sometype.variable} ${interTight.variable} bg-ink min-h-screen`}>
      {graph}
      <MdNav band />
      <main>
        {/* ── TITLE ── */}
        <header className={`${WRAP} pb-[clamp(40px,7vh,90px)] pt-32 sm:pt-36`}>
          <div className={`${SANS} flex flex-wrap items-center gap-x-3 gap-y-2 text-[14px] text-cream/55`}>
            <a href={(v.crumb ?? CRUMB)[1]} className="text-cream/55 no-underline transition-colors hover:text-cream">{(v.crumb ?? CRUMB)[0]}</a>
            <span aria-hidden>/</span>
            <span className="text-cream/80">{v.client}</span>
            {v.dateLabel && <><span aria-hidden>·</span><span>{v.dateLabel}</span></>}
          </div>
          <h1 className="mt-8 max-w-[16ch] font-lamah font-medium text-cream leading-[0.98] tracking-[-0.04em] text-[clamp(2.6rem,7vw,6.4rem)]">{v.headline}</h1>
          <div className="mt-10 grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              {v.intro.length === 0 && <p className={`${SANS} text-cream/75 text-[clamp(1.1rem,1.5vw,1.35rem)] leading-[1.55]`}>{v.kicker}</p>}
              {v.intro.map(p => <p key={p} className={`mb-4 ${SANS} text-cream/75 text-[clamp(1.1rem,1.5vw,1.35rem)] leading-[1.55]`}>{p}</p>)}
            </div>
            {v.services.length > 0 && (
              <div className="lg:col-span-4 lg:col-start-9">
                <p className={`${SANS} mb-3 text-[13px] font-medium text-cream/50`}>What we did</p>
                <ul className={`${SANS} m-0 list-none p-0 text-[15px] leading-[1.9] text-cream/85`}>
                  {v.services.map(s => <li key={s} className="border-b border-cream/10 py-1.5">{s}</li>)}
                </ul>
              </div>
            )}
          </div>
        </header>

        {/* ── THE WORK, FULL WIDTH ── */}
        {v.heroVideos && v.heroVideos.length > 0 ? (
          <div className="px-1.5"><Strip videos={v.heroVideos} /></div>
        ) : v.heroVideo ? (
          <div className="relative aspect-[16/9] max-h-[92vh] w-full overflow-hidden bg-cream/[0.04]">
            <video src={v.heroVideo.src} poster={v.heroVideo.poster} autoPlay muted loop playsInline preload="metadata" aria-label={`${v.client}: ${v.kicker}`} className="absolute inset-0 h-full w-full object-cover" />
          </div>
        ) : v.heroMedia ? (
          <div className="flex w-full justify-center bg-cream/[0.03]">
            <SiteMedia src={v.heroMedia} alt={v.client} adapt className="block max-h-[92vh] w-auto max-w-full object-contain" />
          </div>
        ) : v.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.cover.src} alt={v.cover.alt} className="block max-h-[92vh] w-full object-cover" />
        ) : null}

        {/* ── THE FILM ── */}
        {v.film && (
          <section className={`${WRAP} pt-[clamp(56px,9vh,120px)]`} aria-label="The film">
            <h2 className={H2}>The film</h2>
            <video src={v.film.src} poster={v.film.poster} controls playsInline preload="none" aria-label={v.film.title}
              className="mt-8 block aspect-[16/9] w-full rounded-2xl bg-black object-contain" />
          </section>
        )}

        {/* ── RESULTS ── */}
        {v.results === 'luxe' && (
          <section className={`${WRAP} pt-[clamp(56px,9vh,120px)]`} aria-label="Results">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <h2 className={H2}>The numbers</h2>
                <p className={`mt-3 ${SANS} text-[15px] text-cream/55`}>August to October 2026, Meta-reported conversion data.</p>
              </div>
              <div className="cs-results h27 lg:col-span-8" style={{ background: 'transparent', minHeight: 0 }}><ClinicResults /></div>
            </div>
          </section>
        )}

        {v.numbers && (
          <section className={`${WRAP} pt-[clamp(56px,9vh,120px)]`} aria-label="The numbers">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <h2 className={H2}>{v.numbers.heading.join(' ')}</h2>
                <p className={`mt-4 ${BODY}`}>{v.numbers.intro}</p>
              </div>
              <div className="lg:col-span-8">
                <div className="grid gap-3 sm:grid-cols-3">
                  {v.numbers.headline.map(n => (
                    <div key={n.label} className="rounded-2xl border border-cream/15 bg-cream/[0.04] p-6">
                      <p className="m-0 font-lamah font-medium leading-none tracking-[-0.04em] text-cream text-[clamp(2.6rem,5vw,4.2rem)]">{n.value}</p>
                      <p className={`m-0 mt-4 ${SANS} text-[15px] text-cream/65`}>{n.label}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                  {v.numbers.detail.map(n => (
                    <div key={n.label} className="rounded-2xl border border-cream/10 p-5">
                      <p className="m-0 font-lamah font-medium leading-none tracking-[-0.02em] text-cream text-[clamp(1.6rem,2.6vw,2.2rem)]">{n.value}</p>
                      <p className={`m-0 mt-2 ${SANS} text-sm text-cream/55`}>{n.label}</p>
                    </div>
                  ))}
                </div>
                <p className={`mt-4 ${SANS} text-[13px] leading-[1.55] text-cream/40`}>{v.numbers.source}</p>
              </div>
            </div>
          </section>
        )}

        {v.sections.map((s, i) => <Section key={i} s={s} flip={i % 2 === 1} />)}

        {v.result && (v.result.headline || v.result.lines.length > 0) && (
          <section className={`${WRAP} py-[clamp(48px,8vh,110px)]`} aria-label="The result">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <h2 className={`mb-6 ${H2}`}>The result</h2>
                {v.result.headline && <p className="m-0 font-lamah font-medium leading-[1.1] tracking-[-0.025em] text-cream text-[clamp(1.8rem,3.6vw,3rem)]">{v.result.headline}</p>}
              </div>
              {v.result.lines.length > 0 && (
                <ol className={`m-0 list-none p-0 lg:col-span-6 lg:col-start-7 ${BODY}`}>
                  {v.result.lines.map((t, i) => (
                    <li key={t} className="grid grid-cols-[2.25rem_1fr] gap-3 border-t border-cream/15 py-4 last:border-b">
                      <span className="text-cream/40">{i + 1}</span><span className="text-cream/85">{t}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        )}

        {/* ── QUESTIONS ── */}
        {v.faqs && v.faqs.length > 0 && (
          <section className={`${WRAP} py-[clamp(48px,8vh,110px)]`} id="faq">
            <div className="grid gap-8 lg:grid-cols-12">
              <h2 className={`lg:col-span-4 ${H2}`}>Frequently asked questions</h2>
              <div className="lg:col-span-8">
                {v.faqs.map(([q, a]) => (
                  <details key={q} className="group border-t border-cream/15 py-5 last:border-b">
                    <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 ${SANS} text-[18px] font-medium text-cream`}>
                      {q}<span aria-hidden className="text-2xl font-light text-cream/50 transition-transform duration-300 group-open:rotate-45">+</span>
                    </summary>
                    <p className={`mt-3 max-w-[70ch] ${BODY}`}>{a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* ── NEXT ── */}
        <section className="border-t border-cream/15 py-16 sm:py-24">
          <div className={WRAP}>
            {v.related && v.related.length > 0 && (
              <>
                {(v.crumb ?? CRUMB)[1] !== '/work' && <p className={`m-0 mb-4 ${SANS} text-[13px] font-medium text-cream/45`}>The services behind this work</p>}
                <div className="flex flex-wrap gap-2">
                  {v.related.map(([label, href]) => (
                    <a key={href} href={href} className={`rounded-full border border-cream/20 bg-cream/[0.06] px-4 py-2 ${SANS} text-sm font-medium text-cream no-underline ${INVERT} visited:text-cream hover:border-cream hover:bg-cream hover:text-ink`}>{label} →</a>
                  ))}
                </div>
              </>
            )}
            {v.next && (
              <a href={v.next.href} className="group mt-12 block no-underline">
                <span className={`block ${SANS} text-[13px] font-medium text-cream/45`}>Next case study</span>
                <span className="mt-2 block font-lamah font-medium text-cream leading-[1] tracking-[-0.03em] text-[clamp(1.8rem,4.5vw,3.4rem)] transition-opacity group-hover:opacity-70">{v.next.name} →</span>
              </a>
            )}
            <p className="mt-14 max-w-[18ch] font-lamah font-medium text-cream leading-[1.02] tracking-[-0.035em] text-[clamp(2rem,4.5vw,3.8rem)]">Want results like these in 2027?</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="/#apply" className={`inline-flex items-center gap-2 rounded-full border border-cream bg-cream px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-ink no-underline ${INVERT} visited:text-ink hover:bg-transparent hover:text-cream`}>
                Apply for a Q1 2027 spot <span aria-hidden="true">→</span>
              </a>
              <a href="/book-call" className={`inline-flex items-center gap-2 rounded-full border border-cream/20 bg-cream/[0.06] px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-cream no-underline ${INVERT} visited:text-cream hover:border-cream hover:bg-cream hover:text-ink`}>
                Book a call <span aria-hidden="true">→</span>
              </a>
              <a href={(v.crumb ?? CRUMB)[1]} className={`inline-flex items-center rounded-full border border-cream/20 bg-cream/[0.06] px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-cream no-underline ${INVERT} visited:text-cream hover:border-cream hover:bg-cream hover:text-ink`}>
                {(v.crumb ?? CRUMB)[1] === '/work' ? 'All work' : 'All case studies'}
              </a>
            </div>
          </div>
        </section>
      </main>
      <MdFooter />
      <ScrollObserver />
    </div>
  )
}
