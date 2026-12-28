import { buildLlmsTxt } from '../lib/llms-core'
import { postPath } from '../lib/case-studies-core'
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
    work: projects.map(p => ({ path: `/work/${p.slug}`, title: `${p.name} — case study`, description: p.desc })),
    journal: posts.map(p => ({ path: postPath(p), title: p.title, description: p.standfirst })),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
