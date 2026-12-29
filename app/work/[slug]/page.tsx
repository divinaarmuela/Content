import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import JsonLd from '../../components/json-ld/JsonLd'
import { caseStudyGraph, ogImages, seoDescription } from '../../lib/schema-core'
import { clients } from '../../components/lama/workData'
import { getSiteProject, getSiteProjects } from '../../lib/websiteData'
import CaseStudyArticle from '../../case-studies/CaseStudyArticle'
import { workPath } from '../../lib/case-studies-core'
import { workCaseView } from '../../lib/work-case-view'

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
    ? projects.filter(p => workPath(p.slug) === `/work/${p.slug}`).map(p => ({ slug: p.slug }))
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
  // a project that is a case study lives in the case study section (next.config.ts redirects too)
  if (workPath(slug) !== `/work/${slug}`) permanentRedirect(workPath(slug))
  const [project, all] = await Promise.all([getSiteProject(slug), getSiteProjects()])
  if (!project) notFound()
  const work = all.filter(p => workPath(p.slug) === `/work/${p.slug}`)
  const index = work.findIndex(p => p.slug === project.slug)
  const next = work.length > 1 ? work[(index + 1) % work.length] : null
  const v = workCaseView(project, ['Work', '/work'], next && next.slug !== project.slug ? { name: next.name, href: `/work/${next.slug}` } : null)
  const graph = <JsonLd graph={caseStudyGraph({ slug: project.slug, name: project.name, desc: project.desc, industry: project.industry, services: project.services, image: [project.heroMedia, project.cardMedia].find(u => u && !/\.(mp4|webm|mov)(\?|$)/i.test(u)) ?? null })} />
  return <CaseStudyArticle v={v} graph={graph} />
}
