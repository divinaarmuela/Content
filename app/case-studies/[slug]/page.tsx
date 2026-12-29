import type { Metadata } from 'next'
import { ogImages, seoDescription, seoTitle } from '../../lib/schema-core'
import { notFound } from 'next/navigation'
import JsonLd from '../../components/json-ld/JsonLd'
import { caseStudyArticleGraph } from '../../lib/schema-core'
import { CASE_STUDIES, POST_EXTRAS, WORK_CASE_STUDIES, isCaseStudyCategory } from '../../lib/case-studies-core'
import { getSiteProject } from '../../lib/websiteData'
import { workCaseView } from '../../lib/work-case-view'
import { caseStudyList, nextCaseStudy } from '../../lib/case-study-list'
import { caseStudyGraph } from '../../lib/schema-core'
import { formatPostDate, getJournalPost, getJournalPosts } from '../../lib/journalPosts'
import CaseStudyArticle, { type CaseStudyView } from '../CaseStudyArticle'

export const revalidate = 300

const SITE = 'https://www.mdmmarketing.com.au'

async function find(slug: string) {
  const own = CASE_STUDIES.find(c => c.slug === slug)
  if (own) return { kind: 'own' as const, own }
  if (WORK_CASE_STUDIES.includes(slug)) {
    const project = await getSiteProject(slug)
    return project ? { kind: 'work' as const, project } : null
  }
  const post = await getJournalPost(slug)
  if (post && isCaseStudyCategory(post.category)) return { kind: 'post' as const, post }
  return null
}

export async function generateStaticParams() {
  const posts = await getJournalPosts()
  return [...CASE_STUDIES.map(c => ({ slug: c.slug })), ...WORK_CASE_STUDIES.map(slug => ({ slug })), ...posts.filter(p => isCaseStudyCategory(p.category)).map(p => ({ slug: p.slug }))]
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const f = await find(slug)
  if (!f) return {}
  const url = `${SITE}/case-studies/${slug}`
  const isVid = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)
  const title = f.kind === 'own' ? f.own.metaTitle : f.kind === 'work' ? `${f.project.name} Case Study | MD Media` : seoTitle(f.post.title)
  const description = seoDescription(f.kind === 'own' ? f.own.metaDescription : f.kind === 'work' ? f.project.desc : f.post.standfirst)
  const image = f.kind === 'own' ? (f.own.cover?.src ?? f.own.heroVideos?.[0]?.poster)
    : f.kind === 'work' ? [f.project.cardMedia, f.project.heroMedia, ...f.project.galleryUrls].find(u => u && !isVid(u))
    : (f.post.coverUrl || POST_EXTRAS[slug]?.heroVideos?.[0]?.poster)
  return {
    title: { absolute: title }, description, robots: 'index, follow',
    alternates: { canonical: url },
    openGraph: { type: 'article', url, title, description, images: ogImages(image), siteName: 'MD Media Marketing', locale: 'en_AU' },
  }
}

export default async function CaseStudyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const f = await find(slug)
  if (!f) notFound()
  const next = nextCaseStudy(await caseStudyList(), slug)
  if (f.kind === 'work') {
    const p = f.project
    const graph = caseStudyGraph({ slug: p.slug, name: p.name, desc: p.desc, industry: p.industry, services: p.services, image: [p.heroMedia, p.cardMedia].find(u => u && !/\.(mp4|webm|mov)(\?|$)/i.test(u)) ?? null, path: `/case-studies/${p.slug}` })
    return <CaseStudyArticle v={workCaseView(p, ['Case studies', '/case-studies'], next)} graph={<JsonLd graph={graph} />} />
  }
  let v: CaseStudyView
  let graph
  if (f.kind === 'own') {
    const c = f.own
    v = { client: c.client, kicker: c.kicker, headline: c.headline, dateLabel: formatPostDate(c.publishedAt), intro: c.intro, services: c.services,
      cover: c.cover, heroVideo: c.heroVideo ?? null, heroVideos: c.heroVideos, film: c.film ?? null, sections: c.sections, results: c.results, faqs: c.faqs, related: c.related, next }
    graph = caseStudyArticleGraph({ slug, headline: c.headline, title: c.metaTitle, description: c.metaDescription, client: c.client, image: c.cover?.src, publishedAt: c.publishedAt, faqs: c.faqs })
  } else {
    const p = f.post
    const client = p.title.split(/[:|]/)[0].replace(/case study/i, '').trim() || p.title
    const extra = POST_EXTRAS[slug] ?? {}
    // the post's opening (no heading) is the page's intro: its lines in the title block, its "• " list as what we did,
    // its pictures across the page after the film
    const [first, ...rest] = p.sections
    const opening = first && !first.heading ? first : null
    const intro = opening ? opening.paragraphs.filter(x => !x.startsWith('• ')) : []
    const services = opening ? opening.paragraphs.filter(x => x.startsWith('• ')).map(x => x.slice(2)) : []
    const sections = opening ? [...(opening.images?.length ? [{ paragraphs: [], images: opening.images }] : []), ...rest] : p.sections
    v = { client, kicker: p.standfirst, headline: p.title, dateLabel: p.dateLabel, intro: intro.length ? intro : [p.standfirst], services,
      cover: p.coverUrl ? { src: p.coverUrl, alt: p.title } : null, heroVideo: extra.heroVideo ?? null, heroVideos: extra.heroVideos, sections: extra.videos ? [...sections, { paragraphs: [], videos: extra.videos }] : sections,
      related: extra.related ?? [['Content & Visibility', '/services/content-visibility'], ['Campaign Shoots', '/campaign-shoots']], next }
    graph = caseStudyArticleGraph({ slug, headline: p.title, title: p.title, description: p.standfirst, client, image: p.coverUrl, publishedAt: p.publishedAt })
  }
  return <CaseStudyArticle v={v} graph={<JsonLd graph={graph} />} />
}
