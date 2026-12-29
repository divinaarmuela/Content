import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import JsonLd from '../../components/json-ld/JsonLd'
import { caseStudyGraph, ogImages, seoDescription } from '../../lib/schema-core'
import { clients } from '../../components/lama/workData'
import { getSiteProject, getSiteProjects } from '../../lib/websiteData'
import { CASE_NUMBERS } from '../caseNumbers'
import CaseStudyArticle, { type CaseStudyView } from '../../case-studies/CaseStudyArticle'
import { WORK_EXTRAS, type CaseStudySection } from '../../lib/case-studies-core'

// case pages refresh from the CMS at most every 5 minutes; slugs added via
// the dashboard render on demand (dynamicParams defaults to true)
export const revalidate = 300

/**
 * Prerender the slugs the CMS actually publishes.
 *
 * This used to return the hardcoded `clients` list, which meant a path was
 * built for every project whether or not it was published. Unpublishing one
 * then left a prerendered entry behind: the body correctly became Next's 404,
 * but it was served with HTTP 200 — a soft 404 that Google keeps indexed.
 *
 * Driving it from the published list means a hidden project has no prerendered
 * path at all, so it falls through to `notFound()` and answers a real 404.
 * dynamicParams defaults to true, so a project published later still renders
 * on demand.
 */
export async function generateStaticParams() {
  const projects = await getSiteProjects()
  return projects.length > 0
    ? projects.map(p => ({ slug: p.slug }))
    : clients.map(c => ({ slug: c.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const project = await getSiteProject(slug)
  if (!project) return {}
  return {
    title: { absolute: `${project.name} Case Study | MD Media` },
    description: seoDescription(project.desc),
    robots: 'index, follow',
    alternates: { canonical: `https://www.mdmmarketing.com.au/work/${project.slug}` },
    openGraph: {
      type: 'article',
      url: `https://www.mdmmarketing.com.au/work/${project.slug}`,
      title: `${project.name} Case Study | MD Media`,
      description: seoDescription(project.desc),
      images: ogImages([project.cardMedia, project.heroMedia, ...project.galleryUrls].find(u => u && !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)) ?? null),
      siteName: 'MD Media Marketing',
      locale: 'en_AU',
    },
  }
}

/**
 * A /work CASE STUDY IN THE CASE STUDY LAYOUT (the owner, 29 Dec 2026: "all case study layout pages the same as the
 * new one"). The CMS project fills the same wide page as /case-studies: the title, the hero across the page, the
 * figures, what the client needed and what we did with the first pictures beside them, the rest of the pictures
 * across the page, the result, the next project.
 */
export default async function CaseStudyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [project, all] = await Promise.all([getSiteProject(slug), getSiteProjects()])
  if (!project) notFound()

  const index = all.findIndex(p => p.slug === project.slug)
  const next = all.length > 1 ? all[(index + 1) % all.length] : null
  const pics = project.galleryUrls.map((src, i) => ({ src, alt: `${project.name}, work by MD Media (${i + 1})` }))
  const sections: CaseStudySection[] = []
  if (project.study.challenge.length) sections.push({ heading: 'What the client needed', paragraphs: project.study.challenge, images: pics.slice(0, 1) })
  if (project.study.approach.length) sections.push({ heading: 'What we did', paragraphs: project.study.approach, images: pics.slice(1, 2) })
  const used = sections.reduce((n, s) => n + (s.images?.length ?? 0), 0)
  // the rest across the page, four to a row
  for (let i = used; i < pics.length; i += 4) sections.push({ paragraphs: [], images: pics.slice(i, i + 4) })
  const extra = WORK_EXTRAS[project.slug] ?? {}
  if (extra.videos?.length) sections.push({ paragraphs: [], videos: extra.videos })

  const v: CaseStudyView = {
    client: project.name,
    kicker: project.desc,
    headline: project.name,
    intro: [project.desc],
    services: [...project.services, ...(project.industry ? [project.industry] : [])],
    cover: null,
    heroMedia: extra.heroVideos?.length ? null : project.heroMedia || null,
    heroVideos: extra.heroVideos,
    numbers: CASE_NUMBERS[project.slug] ?? null,
    sections,
    result: { headline: project.result || null, lines: project.study.outcome },
    related: project.websiteUrl ? [['Visit their website', project.websiteUrl]] : [],
    crumb: ['Work', '/work'],
    next: next && next.slug !== project.slug ? { name: next.name, href: `/work/${next.slug}` } : null,
  }
  const graph = <JsonLd graph={caseStudyGraph({ slug: project.slug, name: project.name, desc: project.desc, industry: project.industry, services: project.services, image: [project.heroMedia, project.cardMedia].find(u => u && !/\.(mp4|webm|mov)(\?|$)/i.test(u)) ?? null })} />
  return <CaseStudyArticle v={v} graph={graph} />
}
