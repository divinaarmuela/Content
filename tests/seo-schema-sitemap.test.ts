import { describe, expect, it } from 'vitest'
import { buildSitemapEntries, STATIC_ROUTES } from '../app/lib/sitemap-core'
import { CASE_STUDIES } from '../app/lib/case-studies-core'
import {
  blogPostGraph, caseStudyGraph, graphIds, homeGraph, isPlaceholderAnswer, journalIndexGraph,
  publishableFaqs, serializeJsonLd, serviceGraph, SERVICES, ORG_ID, WEBSITE_ID, type Graph,
} from '../app/lib/schema-core'

describe('sitemap entries', () => {
  it('static routes then published records, deduped, bad slugs dropped, no fake lastmod', () => {
    const e = buildSitemapEntries({
      caseStudies: [{ slug: 'sample-project' }, { slug: 'sample-project' }, { slug: 'Bad Slug' }],
      posts: [{ slug: 'a-post', publishedAt: '2026-07-14' }, { slug: 'b-post', publishedAt: null }],
    })
    // + /case-studies and our own case studies (29 Dec 2026)
    expect(e.length).toBe(STATIC_ROUTES.length + 3 + 1 + CASE_STUDIES.length)
    expect(e[0]).toEqual({ url: 'https://www.mdmmarketing.com.au/' })
    expect(e.find(x => x.url.endsWith('/journal/a-post'))?.lastModified).toBe('2026-07-14')
    expect(e.find(x => x.url.endsWith('/journal/b-post'))).not.toHaveProperty('lastModified')
    expect(e.find(x => x.url.endsWith('/work/sample-project'))).not.toHaveProperty('lastModified')
  })
  it('never lists private, redirecting, off-host or legal routes', () => {
    const urls = buildSitemapEntries({ caseStudies: [], posts: [] }).map(x => x.url)
    for (const bad of ['/marketing', '/book', '/podcast-bookings', '/privacy', '/terms', '/dashboard', '/portal', '#'])
      expect(urls.some(u => u.includes(bad))).toBe(false)
  })
})

function checkGraph(g: Graph) {
  const { defined, referenced } = graphIds(g)
  expect(new Set(defined).size).toBe(defined.length)
  for (const r of referenced) expect(defined).toContain(r)
  for (const id of defined) expect(id).not.toMatch(/contentvisibility|attributiontracking|brandingsuite|customwebsites|campaignshoots|aiagents/)
}

describe('json-ld graphs', () => {
  it('home: full entity, every reference resolves', () => {
    const g = homeGraph({ name: 'Home', description: 'd' })
    checkGraph(g)
    expect(graphIds(g).defined).toEqual(expect.arrayContaining([ORG_ID, WEBSITE_ID]))
  })
  it('service pages resolve and only carry real FAQ answers', () => {
    for (const s of SERVICES) checkGraph(serviceGraph({ path: s.path, title: 't', description: 'd', faqs: [['Q?', 'A.']] }))
    const g = serviceGraph({ path: '/services/hospitality', title: 't', description: 'd', faqs: publishableFaqs([['Q1', 'Real.'], ['Q2', 'Placeholder: x']]) })
    const faq = g['@graph'].find(n => n['@type'] === 'FAQPage') as { mainEntity: unknown[] }
    expect(faq.mainEntity).toHaveLength(1)
    expect(serviceGraph({ path: '/services/strategy', title: 't', description: 'd' })['@graph'].some(n => n['@type'] === 'FAQPage')).toBe(false)
  })
  it('placeholders and marked-unfinished answers are dropped', () => {
    expect(isPlaceholderAnswer('Placeholder: where you shoot.')).toBe(true)
    expect(isPlaceholderAnswer('Yes, we do.')).toBe(false)
    expect(publishableFaqs([['A', 'ok'], ['B', 'half']], ['B'])).toEqual([['A', 'ok']])
  })
  it('article graphs: no invented dates, no video as image', () => {
    const b = blogPostGraph({ slug: 'x', title: 'T', standfirst: 's', publishedAt: null, coverUrl: '' })
    checkGraph(b)
    expect(JSON.stringify(b)).not.toContain('datePublished')
    const c = caseStudyGraph({ slug: 'p', name: 'P', desc: 'd', industry: '', services: [], image: 'https://x/v.mp4' })
    checkGraph(c)
    expect(JSON.stringify(c)).not.toContain('"image"')
    checkGraph(journalIndexGraph({ title: 't', description: 'd', posts: [{ path: '/journal/x', name: 'X' }] }))
  })
  it('serialisation cannot close the script tag', () => {
    const s = serializeJsonLd(blogPostGraph({ slug: 'x', title: '</script><b>', standfirst: '' }))
    expect(s).not.toContain('<')
  })
})

import { buildLlmsTxt } from '../app/lib/llms-core'
describe('llms.txt', () => {
  it('summary, contact, then each section as absolute links', () => {
    const t = buildLlmsTxt({
      summary: 'Sum.',
      services: [{ path: '/services/strategy', title: 'Strategy', description: 'Plan.' }],
      work: [{ path: '/work/pattons', title: 'Pattons — case study', description: 'Shoot.' }],
      journal: [],
    })
    expect(t).toContain('> Sum.')
    expect(t).toContain('hello@mdmmarketing.com.au')
    expect(t).toContain('## Services\n\n- [Strategy](https://www.mdmmarketing.com.au/services/strategy): Plan.')
    expect(t).toContain('- [Pattons — case study](https://www.mdmmarketing.com.au/work/pattons): Shoot.')
    expect(t).not.toContain('## Journal')
  })
  it('is not in the sitemap', () => {
    expect(buildSitemapEntries({ caseStudies: [], posts: [] }).some(e => e.url.includes('llms'))).toBe(false)
  })
})
