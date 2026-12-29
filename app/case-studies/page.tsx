import type { Metadata } from 'next'
import JsonLd from '../components/json-ld/JsonLd'
import { archivo, sometype, interTight } from '../components/lama/fonts'
import MdNav from '../components/md-nav/MdNav'
import MdFooter from '../components/md-footer/MdFooter'
import { caseStudiesIndexGraph } from '../lib/schema-core'
import { CASE_STUDIES, isCaseStudyCategory } from '../lib/case-studies-core'
import { getJournalPosts } from '../lib/journalPosts'
import { getSiteProjects } from '../lib/websiteData'

/** /work projects with a full story behind them, listed here too (the owner, 29 Dec 2026). They keep their /work address. */
const FEATURED_WORK = ['park-noire', 'real-deal']
import { ogImages } from '../lib/schema-core'

export const revalidate = 300

const TITLE = 'Case Studies | Content, Brand & Paid Media Results | MD Media'
const DESCRIPTION = 'How MD Media has helped Melbourne brands grow: the brief, the strategy, the content and the results, client by client.'
const SANS = 'font-[family-name:var(--font-inter-tight),Helvetica,Arial,sans-serif]'

export const metadata: Metadata = {
  title: TITLE, description: DESCRIPTION, robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/case-studies' },
  openGraph: { images: ogImages(), type: 'website', url: 'https://www.mdmmarketing.com.au/case-studies', title: TITLE, description: DESCRIPTION, siteName: 'MD Media Marketing', locale: 'en_AU' },
}

/** THE CASE STUDIES SECTION (29 Dec 2026): every case study, written for the section or filed as one in the Journal. */
export default async function CaseStudiesIndex() {
  const [all, projects] = await Promise.all([getJournalPosts(), getSiteProjects()])
  const posts = all.filter(p => isCaseStudyCategory(p.category))
  const isVid = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)
  const work = FEATURED_WORK.map(slug => projects.find(p => p.slug === slug)).filter(Boolean).map(p => p!)
  const items = [
    ...CASE_STUDIES.map(c => ({ path: `/case-studies/${c.slug}`, client: c.client, title: c.headline, line: c.kicker, img: c.cover?.src ?? '' })),
    ...posts.map(p => ({ path: `/case-studies/${p.slug}`, client: p.title.split(/[:|]/)[0].replace(/case study/i, '').trim(), title: p.title, line: p.standfirst, img: p.coverUrl })),
    ...work.map(p => ({ path: `/work/${p.slug}`, client: p.name, title: p.name, line: p.desc,
      img: [...p.galleryUrls, p.cardMedia, p.heroMedia].find(u => u && !isVid(u)) ?? '', video: [p.cardMedia, p.heroMedia].find(u => u && isVid(u)) ?? '' })),
  ] as { path: string; client: string; title: string; line: string; img: string; video?: string }[]
  return (
    <div className={`${archivo.variable} ${sometype.variable} ${interTight.variable} bg-ink min-h-screen`}>
      <JsonLd graph={caseStudiesIndexGraph({ title: TITLE, description: DESCRIPTION, studies: items.map(i => ({ path: i.path, name: i.client })) })} />
      <MdNav band />
      <main className="mx-auto max-w-[1180px] px-6 pb-24 pt-32 sm:px-10 sm:pt-36">
        <p className={`${SANS} text-[13px] font-medium text-cream/55`}>Case studies</p>
        <h1 className="mt-4 max-w-[18ch] font-lamah font-medium text-cream leading-[1.02] tracking-[-0.035em] text-[clamp(2.2rem,5.5vw,4.4rem)]">The work, and what it did for the business.</h1>
        <p className={`mt-6 max-w-[56ch] ${SANS} text-cream/65 text-[clamp(1.05rem,1.4vw,1.25rem)] leading-[1.55]`}>{DESCRIPTION}</p>
        <div className="mt-14 grid gap-6 md:grid-cols-2">
          {items.map(i => (
            <a key={i.path} href={i.path} className="group block overflow-hidden rounded-2xl border border-cream/10 bg-cream/[0.03] text-cream no-underline transition-colors hover:border-cream/30">
              {i.video ? (
                <video src={i.video} poster={i.img || undefined} autoPlay muted loop playsInline preload="metadata" aria-label={i.client} className="block aspect-[16/10] w-full object-cover" />
              ) : i.img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.img} alt={i.client} loading="lazy" className="block aspect-[16/10] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" />
              ) : null}
              <div className="p-6">
                <p className={`${SANS} text-[13px] font-medium text-cream/55`}>{i.client}</p>
                <h2 className="mt-2 font-lamah font-medium leading-[1.15] tracking-[-0.02em] text-[clamp(1.3rem,2.2vw,1.7rem)]">{i.title}</h2>
                <p className={`mt-3 ${SANS} line-clamp-3 text-[15px] leading-[1.55] text-cream/65`}>{i.line}</p>
                <span className={`mt-5 inline-block ${SANS} text-sm font-medium text-cream`}>Read the case study <span aria-hidden>→</span></span>
              </div>
            </a>
          ))}
        </div>
        <p className={`mt-14 ${SANS} text-[15px] text-cream/60`}>Films and campaigns are on <a href="/work" className="text-cream underline underline-offset-4">our Work page</a>.</p>
      </main>
      <MdFooter />
    </div>
  )
}
