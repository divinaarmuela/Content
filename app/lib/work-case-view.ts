import type { CaseStudyView } from '../case-studies/CaseStudyArticle'
import type { SiteProject } from './websiteData'
import { CASE_NUMBERS } from '../work/caseNumbers'
import { WORK_EXTRAS, type CaseStudySection } from './case-studies-core'

/**
 * A CMS PROJECT IN THE CASE STUDY LAYOUT, shared by /work/[slug] and the CMS projects that are case studies
 * (/case-studies/park-noire, /case-studies/real-deal). Pure: the page passes the crumb and the next link.
 */
export function workCaseView(project: SiteProject, crumb: readonly [string, string], next: CaseStudyView['next']): CaseStudyView {
  const extra = WORK_EXTRAS[project.slug] ?? {}
  const pics = (extra.gallery ?? project.galleryUrls).map((src, i) => ({ src, alt: `${project.name}, work by MD Media (${i + 1})` }))
  const sections: CaseStudySection[] = []
  if (project.study.challenge.length) sections.push({ heading: 'What the client needed', paragraphs: project.study.challenge, images: pics.slice(0, 1) })
  if (project.study.approach.length) sections.push({ heading: 'What we did', paragraphs: project.study.approach, images: pics.slice(1, 2) })
  const used = sections.reduce((n, s) => n + (s.images?.length ?? 0), 0)
  for (let i = used; i < pics.length; i += 4) sections.push({ paragraphs: [], images: pics.slice(i, i + 4) })
  if (extra.videos?.length) sections.push({ paragraphs: [], videos: extra.videos })
  return {
    client: project.name,
    kicker: project.desc,
    headline: project.name,
    intro: [project.desc],
    services: [...project.services, ...(project.industry ? [project.industry] : [])],
    cover: null,
    heroMedia: extra.heroVideos?.length || extra.heroVideo ? null : project.heroMedia || null,
    heroVideo: extra.heroVideo ?? null,
    film: extra.film ?? null,
    heroVideos: extra.heroVideos,
    numbers: CASE_NUMBERS[project.slug] ?? null,
    sections,
    result: { headline: project.result || null, lines: project.study.outcome },
    related: project.websiteUrl ? [['Visit their website', project.websiteUrl]] : [],
    crumb,
    next,
  }
}
