import { buildLlmsTxt } from '../lib/llms-core'
import { CASE_STUDIES, WORK_SLUG_MOVED, isCaseStudyCategory, postPath, workPath } from '../lib/case-studies-core'
import { ORG_DESCRIPTION } from '../lib/schema-core'
import { getSiteProjects } from '../lib/websiteData'
import { getJournalPosts } from '../lib/journalPosts'
import { metadata as strategy } from '../services/strategy/page'
import { metadata as branding } from '../services/branding-suite/page'
import { metadata as websites } from '../services/custom-websites/page'
import { metadata as content } from '../services/content-visibility/page'
import { metadata as campaign } from '../campaign-shoots/page'
import { metadata as hospitality } from '../services/hospitality/page'
import { metadata as attribution } from '../services/attribution-tracking/page'
import { metadata as agents } from '../ai-agents/page'

// same refresh as the sitemap
export const revalidate = 300

const SERVICE_PAGES = [
  ['/services/strategy', strategy], ['/services/branding-suite', branding], ['/services/custom-websites', websites],
  ['/services/content-visibility', content], ['/campaign-shoots', campaign], ['/services/hospitality', hospitality],
  ['/services/attribution-tracking', attribution], ['/ai-agents', agents],
] as const

export async function GET() {
  const [projects, posts] = await Promise.all([getSiteProjects(), getJournalPosts()])
  const body = buildLlmsTxt({
    summary: ORG_DESCRIPTION,
    services: SERVICE_PAGES.map(([path, m]) => ({ path, title: String(m.title), description: String(m.description ?? '') })),
    // every case study an answer engine can quote: our own (/case-studies), journal posts filed as case studies,
    // and the CMS projects under /work
    work: [
      ...CASE_STUDIES.map(c => ({ path: `/case-studies/${c.slug}`, title: `${c.client}: case study`, description: c.metaDescription })),
      ...posts.filter(p => isCaseStudyCategory(p.category)).map(p => ({ path: postPath(p), title: p.title, description: p.standfirst })),
      // a project moved to its own written study (WORK_SLUG_MOVED) is listed once, by that study
      ...projects.filter(p => !WORK_SLUG_MOVED[p.slug]).map(p => ({ path: workPath(p.slug), title: `${p.name}: case study`, description: p.desc })),
    ],
    journal: posts.filter(p => !isCaseStudyCategory(p.category)).map(p => ({ path: postPath(p), title: p.title, description: p.standfirst })),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
