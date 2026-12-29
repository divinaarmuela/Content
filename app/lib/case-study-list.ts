import { CASE_STUDIES, WORK_CASE_STUDIES, WORK_EXTRAS, isCaseStudyCategory } from './case-studies-core'
import { getJournalPosts } from './journalPosts'
import { getSiteProjects } from './websiteData'

export type CaseStudyItem = { slug: string; path: string; client: string; title: string; line: string; img: string; video?: string }

const isVid = (u: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u)

/**
 * EVERY CASE STUDY, IN ONE ORDER: written for the section, filed as one in the Journal, and the CMS projects that are
 * case studies. The index lists it and each page's "next" walks it, so the section never hands over to a Work page.
 */
export async function caseStudyList(): Promise<CaseStudyItem[]> {
  const [posts, projects] = await Promise.all([getJournalPosts(), getSiteProjects()])
  return [
    ...CASE_STUDIES.map(c => ({ slug: c.slug, path: `/case-studies/${c.slug}`, client: c.client, title: c.headline, line: c.kicker,
      img: c.cover?.src ?? c.heroVideo?.poster ?? '' })),
    ...posts.filter(p => isCaseStudyCategory(p.category)).map(p => ({ slug: p.slug, path: `/case-studies/${p.slug}`,
      client: p.title.split(/[:|]/)[0].replace(/case study/i, '').trim(), title: p.title, line: p.standfirst, img: p.coverUrl })),
    ...WORK_CASE_STUDIES.map(s => projects.find(p => p.slug === s)).filter(p => !!p).map(p => ({ slug: p!.slug, path: `/case-studies/${p!.slug}`,
      client: p!.name, title: p!.name, line: p!.desc,
      img: WORK_EXTRAS[p!.slug]?.card ?? [...p!.galleryUrls, p!.cardMedia, p!.heroMedia].find(u => u && !isVid(u)) ?? '', video: WORK_EXTRAS[p!.slug]?.heroVideo?.src ?? [p!.cardMedia, p!.heroMedia].find(u => u && isVid(u)) })),
  ]
}

/** the case study after this one, round to the first */
export function nextCaseStudy(list: CaseStudyItem[], slug: string): { name: string; href: string } | null {
  const i = list.findIndex(c => c.slug === slug)
  if (i < 0 || list.length < 2) return null
  const n = list[(i + 1) % list.length]
  return { name: n.client, href: n.path }
}
