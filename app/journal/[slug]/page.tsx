import type { Metadata } from 'next'
import { ogImages, seoDescription, seoTitle } from '../../lib/schema-core'
import { notFound, permanentRedirect } from 'next/navigation'
import { isCaseStudyCategory } from '../../lib/case-studies-core'
import JsonLd from '../../components/json-ld/JsonLd'
import { blogPostGraph } from '../../lib/schema-core'
import { archivo, sometype, interTight } from '../../components/lama/fonts'
import Reveal from '../../components/lama/Reveal'
import MdNav from '../../components/md-nav/MdNav'
import MdFooter from '../../components/md-footer/MdFooter'
import ScrollObserver from '../../components/ScrollObserver'
import SiteMedia from '../../components/SiteMedia'
import { articles } from '../journalData'
import { getJournalPost, getJournalPosts } from '../../lib/journalPosts'

const CALENDLY = '/book-call?cta=journal-post'

/** Inter Tight for labels and body, pills that invert on hover: no typewriter
 *  labels or hairline boxes (the client, 29 Dec 2026), as on the homepage. */
const SANS = 'font-[family-name:var(--font-inter-tight),Helvetica,Arial,sans-serif]'
const INVERT = 'transition-[background-color,color,border-color] duration-[350ms] ease-[ease]'

export const revalidate = 300

/** Prerender what the CMS publishes, falling back to the shipped articles if
 *  the table is empty — same posture as /work/[slug], so unpublishing a post
 *  leaves no prerendered path answering 200 with a 404 body. */
export async function generateStaticParams() {
  const posts = await getJournalPosts()
  return posts.length > 0
    ? posts.map(p => ({ slug: p.slug }))
    : articles.map(a => ({ slug: a.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const post = await getJournalPost(slug)
  if (!post) return {}
  const title = seoTitle(post.title)
  const description = seoDescription(post.standfirst)
  return {
    title: { absolute: title },
    description,
    robots: 'index, follow',
    alternates: { canonical: `https://www.mdmmarketing.com.au/journal/${post.slug}` },
    openGraph: {
      type: 'article',
      url: `https://www.mdmmarketing.com.au/journal/${post.slug}`,
      title: post.title,
      description,
      images: ogImages(post.coverUrl || null),
      siteName: 'MD Media Marketing',
      locale: 'en_AU',
    },
  }
}

/**
 * Article in the static-pack design: header, cover, body sections with optional
 * headings and pull quotes, then the next post and a call to action.
 */
export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [post, all] = await Promise.all([getJournalPost(slug), getJournalPosts()])
  if (!post) notFound()
  // a case study lives in its own section now (29 Dec 2026); its old journal address moves there for good
  if (isCaseStudyCategory(post.category)) permanentRedirect(`/case-studies/${post.slug}`)

  const rest = all.filter(p => !isCaseStudyCategory(p.category) || p.slug === post.slug)
  const next = rest[(rest.findIndex(p => p.slug === post.slug) + 1) % rest.length]

  return (
    <div className={`${archivo.variable} ${sometype.variable} ${interTight.variable} bg-ink min-h-screen`}>
      <JsonLd graph={blogPostGraph({ slug: post.slug, title: post.title, standfirst: post.standfirst, coverUrl: post.coverUrl, category: post.category, publishedAt: post.publishedAt })} />
      <MdNav band />
      <main>
        {/* ── HEADER ── */}
        <header className="mx-auto max-w-[820px] px-6 pb-10 pt-32 sm:px-10 sm:pt-36">
          <a
            href="/journal"
            className={`inline-flex items-center gap-2 ${SANS} text-sm font-medium text-cream/55 no-underline transition-colors hover:text-cream`}
          >
            ← All entries
          </a>

          <div className={`mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 ${SANS}`}>
            {post.category && (
              <span className="rounded-full bg-cream/[0.08] px-3 py-1 text-xs font-medium uppercase tracking-[0.04em] text-cream">
                {post.category}
              </span>
            )}
            <span className="text-[13px] text-cream/55">
              {[post.dateLabel, `${post.readMins} min read`].filter(Boolean).join(' · ')}
            </span>
          </div>

          <h1 className="mt-6 max-w-[20ch] font-lamah font-medium text-cream leading-[1.02] tracking-[-0.035em] text-[clamp(2.1rem,5.5vw,4.4rem)]">
            <span className="block overflow-hidden">
              <Reveal gate={false}><span className="block pb-[0.08em]">{post.title}</span></Reveal>
            </span>
          </h1>

          {post.standfirst && (
            <p className={`mt-6 max-w-[54ch] ${SANS} text-cream/65 text-[clamp(1.05rem,1.5vw,1.3rem)] leading-[1.55]`}>
              {post.standfirst}
            </p>
          )}
        </header>

        {/* ── COVER ── */}
        {post.coverUrl && (
          <section className="mx-auto max-w-[1080px] px-6 pb-[clamp(40px,7vh,80px)] sm:px-10">
            <SiteMedia
              src={post.coverUrl}
              alt={post.title}
              className="block aspect-[16/9] w-full rounded-2xl bg-ink object-cover"
            />
          </section>
        )}

        {/* ── BODY ──
            Centred at the pack's measures: 820px for the header, 1080px for
            the cover, 720px for the prose. Left-aligning these stranded the
            text against one edge on a wide screen with the artwork floating
            away from it. */}
        <section className="mx-auto max-w-[720px] px-6 pb-[clamp(60px,9vh,110px)] sm:px-10">
          <div>
            {post.sections.map((section, i) => (
              <div key={i} className="mt-10 first:mt-0">
                {section.heading && (
                  <h2 className="mb-4 font-lamah font-medium text-cream leading-[1.2] tracking-[-0.02em] text-[clamp(1.3rem,2.4vw,1.9rem)]">
                    {section.heading}
                  </h2>
                )}
                {section.paragraphs.map((p, j) => (
                  <p key={j} className={`mb-5 ${SANS} text-cream/75 text-[clamp(1.0625rem,1.3vw,1.175rem)] leading-[1.7]`}>
                    {p}
                  </p>
                ))}
                {section.callout && (
                  <blockquote className="my-8 border-l-2 border-accent pl-6 font-lamah font-medium text-cream leading-[1.35] tracking-[-0.02em] text-[clamp(1.2rem,2.2vw,1.7rem)]">
                    {section.callout}
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* ── NEXT + CTA ── */}
        <section className="border-t border-cream/15 px-6 py-16 sm:px-10 sm:py-24">
          <div className="mx-auto max-w-[820px]">
          {next && next.slug !== post.slug && (
            <>
              <p className={`m-0 mb-4 ${SANS} text-[13px] font-medium text-cream/45`}>
                Next entry
              </p>
              <a href={`/journal/${next.slug}`} className="group inline-block no-underline">
                <span className="font-lamah font-medium text-cream leading-[1.1] tracking-tight text-[clamp(1.5rem,4vw,2.8rem)] transition-colors group-hover:text-accent">
                  {next.title} →
                </span>
              </a>
            </>
          )}

          <div className="mt-16 flex flex-wrap gap-3">
            <a
              href={CALENDLY}
              className={`inline-flex items-center gap-2 rounded-full border border-cream bg-cream px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-ink no-underline ${INVERT} visited:text-ink hover:bg-transparent hover:text-cream`}
            >
              Book a strategy call <span aria-hidden="true">→</span>
            </a>
            <a
              href="/journal"
              className={`inline-flex items-center rounded-full border border-cream/20 bg-cream/[0.06] px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-cream no-underline ${INVERT} visited:text-cream hover:border-cream hover:bg-cream hover:text-ink`}
            >
              All entries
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
