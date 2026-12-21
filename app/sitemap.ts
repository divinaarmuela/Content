import type { MetadataRoute } from 'next'
import { buildSitemapEntries } from './lib/sitemap-core'
import { getSiteProjects } from './lib/websiteData'
import { getJournalPosts } from './lib/journalPosts'

// same refresh as the case-study and journal pages, so a newly published one appears within five minutes
export const revalidate = 300

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [caseStudies, posts] = await Promise.all([getSiteProjects(), getJournalPosts()])
  return buildSitemapEntries({ caseStudies, posts })
}
