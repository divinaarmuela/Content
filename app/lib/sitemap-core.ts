import { CASE_STUDIES, postPath, workPath } from './case-studies-core'
/**
 * The sitemap's URL list — pure, no imports (app/sitemap.ts feeds it the CMS records).
 *
 * Replaces public/sitemap.xml, a static file that listed only the homepage (21 Dec 2026).
 * Only public, indexable, self-canonical marketing routes belong here. Deliberately left out:
 *   /marketing (its canonical points at marketing.mdmmarketing.com.au), /podcast-bookings and /book
 *   (redirect / noindex), legal and utility pages (/privacy, /terms, /data-deletion, /book-call),
 *   and everything behind a login (dashboard, client, portal, api, auth).
 */
import { SITE } from './schema-core'

export const STATIC_ROUTES = [
  '/',
  '/services',
  '/services/strategy',
  '/services/branding-suite',
  '/services/custom-websites',
  '/services/content-visibility',
  '/campaign-shoots',
  '/services/hospitality',
  '/services/attribution-tracking',
  '/ai-agents',
  '/work',
  '/journal',
  '/events',
  '/about',
  // self-canonical landing pages that may duplicate /services/content-visibility and /services/custom-websites —
  // the owner decides whether they stay (see the report of 21 Dec 2026)
  '/content',

] as const

export type SitemapEntry = { url: string; lastModified?: string }

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Static routes, then every published case study and journal post. Bad or repeated slugs are dropped. */
export function buildSitemapEntries(input: {
  caseStudies: { slug: string }[]
  posts: { slug: string; category?: string | null; publishedAt?: string | null }[]
}): SitemapEntry[] {
  const out: SitemapEntry[] = []
  const seen = new Set<string>()
  const add = (path: string, lastModified?: string | null) => {
    const url = path === '/' ? `${SITE}/` : `${SITE}${path}`
    if (seen.has(url)) return
    seen.add(url)
    out.push(lastModified && /^\d{4}-\d{2}-\d{2}/.test(lastModified) ? { url, lastModified } : { url })
  }
  STATIC_ROUTES.forEach(p => add(p))
  for (const c of input.caseStudies) if (SLUG.test(c.slug)) add(workPath(c.slug))
  add('/case-studies')
  for (const c of CASE_STUDIES) add(`/case-studies/${c.slug}`, c.publishedAt)
  // a journal post filed as a case study lives under /case-studies (its /journal address redirects there)
  for (const p of input.posts) if (SLUG.test(p.slug)) add(postPath(p), p.publishedAt)
  return out
}
