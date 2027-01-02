/**
 * Structured data (JSON-LD) for the public marketing site — pure builders, no imports.
 *
 * WHY THIS EXISTS (21 Dec 2026): the root layout used to inject ONE graph on every page — a WebPage called
 * "Content Production & Creative Assets" pointing at the homepage, a content-production Service and an FAQPage —
 * so every route described itself as the same page. Each page now builds its own graph here:
 *   - the homepage carries the full business entity (#organization) and the site (#website);
 *   - every other page carries compact references to those two plus its own WebPage, Service and breadcrumb.
 * FAQ markup is built only from the same arrays the page renders, and placeholder answers are dropped.
 */

export const SITE = 'https://www.mdmmarketing.com.au'
export const ORG_ID = `${SITE}/#organization`
export const WEBSITE_ID = `${SITE}/#website`

export type Node = Record<string, unknown>
export type Graph = { '@context': 'https://schema.org'; '@graph': Node[] }

/** Absolute URL for a site path ('/' → 'https://www.mdmmarketing.com.au/'). */
export const abs = (path: string) => (path === '/' || path === '' ? `${SITE}/` : `${SITE}${path.startsWith('/') ? path : `/${path}`}`)
const ref = (id: string) => ({ '@id': id })

// ── business facts: the same ones the old global graph published ──────────────────────────────────────
const BUSINESS = {
  name: 'MD Media Marketing',
  legalName: 'MD Media Marketing Pty Ltd',
  abn: '75 681 730 512',
  alternateName: 'MD Media',
  email: 'hello@mdmmarketing.com.au',
  telephone: '+61447764477',
  logo: `${SITE}/MDLogo-trim.png`,
  foundingDate: '2024',
  address: {
    '@type': 'PostalAddress',
    streetAddress: '27 Ascot Vale Rd',
    addressLocality: 'Flemington',
    addressRegion: 'VIC',
    postalCode: '3031',
    addressCountry: 'AU',
  },
  sameAs: [
    'https://www.instagram.com/mdmedia._',
    'https://www.linkedin.com/company/mdmedia-marketing/',
    'https://www.tiktok.com/@mdmedia._',
    'https://youtube.com/@mdmediapodcast',
  ],
  founders: [
    { id: 'divina-armuela', name: 'Divina Armuela', jobTitle: 'Co-Founder & Managing Director' },
    { id: 'martin-kormushoski', name: 'Martin Kormushoski', jobTitle: 'Co-Founder & Chief Production Officer (CPO)' },
  ],
}

/** The industries our work is in, taken from the published case studies (correct here, not in the graphs). */
export const NICHES = [
  'Hospitality', 'Finance', 'Construction', 'Personal branding',
  'Luxury and fashion', 'Beauty and aesthetic clinics', 'Events and awards', 'Property', 'Food and grocery retail',
] as const

/** Named clients, as text (the logo wall alone only names them in alt text). */
export const NAMED_CLIENTS = [
  'Longines (Swatch Group)', 'Raffaele Ciuca', 'PMI Australia', 'Pattons', 'Park Noire', 'Luxe Laser & Skin Solutions',
  'BAS Foods', "Cecconi's", 'Waterside', 'Intersign', 'Real Deal', 'Alia Fragrance', 'Senorita Debutante', 'Stretchworks',
] as const

/** The key facts as one plain paragraph: shown on the homepage and About, and the head of /llms.txt. */
export const KEY_FACTS =
  'MD Media Marketing Pty Ltd (ABN 75 681 730 512), trading as MD Media, is a Melbourne growth and production agency ' +
  'at 27 Ascot Vale Rd, Flemington VIC 3031. It was founded by Divina Armuela (Co-Founder and Managing Director) and ' +
  'Martin Kormushoski (Co-Founder and Chief Production Officer). We work across hospitality, finance, construction and personal branding, ' +
  'as well as luxury, fashion, beauty and events. Clients include ' +
  NAMED_CLIENTS.slice(0, -1).join(', ') + ' and ' + NAMED_CLIENTS[NAMED_CLIENTS.length - 1] + '.'

const personId = (id: string) => `${SITE}/#${id}`

/** One Person node per founder, each tied back to the business. */
function founderNodes(): Node[] {
  return BUSINESS.founders.map(f => ({
    '@type': 'Person', '@id': personId(f.id), name: f.name, jobTitle: f.jobTitle,
    worksFor: ref(ORG_ID), affiliation: ref(ORG_ID),
  }))
}

/** The business in one sentence — the homepage entity and /llms.txt both use it. */
export const ORG_DESCRIPTION =
  'Melbourne growth and production partner: content-led growth for established brands ready to scale, with brand strategy, content production, website development and paid marketing.'

const AREA_SERVED = [
  { '@type': 'City', name: 'Melbourne', containedInPlace: { '@type': 'State', name: 'Victoria' } },
  { '@type': 'Country', name: 'Australia' },
]

/** The service pages, in the order the homepage catalog lists them. */
export const SERVICES = [
  { path: '/services/strategy', name: 'Strategy & Consulting', serviceType: 'Marketing strategy and brand consulting' },
  { path: '/services/branding-suite', name: 'Branding Suite', serviceType: 'Brand strategy and visual identity design' },
  { path: '/services/custom-websites', name: 'Custom Websites', serviceType: 'Custom website design and development' },
  { path: '/services/content-visibility', name: 'Content & Visibility', serviceType: 'Brand content production and creative direction' },
  { path: '/campaign-shoots', name: 'Campaign Shoots', serviceType: 'Ecommerce campaign photography and video production' },
  { path: '/services/hospitality', name: 'Hospitality', serviceType: 'Hospitality marketing and venue content production' },
  { path: '/services/attribution-tracking', name: 'Attribution Tracking', serviceType: 'Marketing attribution and conversion tracking implementation' },
  { path: '/ai-agents', name: 'AI Agents', serviceType: 'Custom website AI agents and customer enquiry automation' },
] as const
export type ServicePath = (typeof SERVICES)[number]['path']

const serviceId = (path: string) => `${abs(path)}#service`

/** Compact org + site nodes every non-home page repeats, so its references resolve inside its own graph. */
function compactEntities(): Node[] {
  return [
    { '@type': 'Organization', '@id': ORG_ID, name: BUSINESS.name, legalName: BUSINESS.legalName, url: abs('/'), logo: BUSINESS.logo },
    {
      '@type': 'WebSite', '@id': WEBSITE_ID, url: abs('/'), name: BUSINESS.name,
      alternateName: BUSINESS.alternateName, inLanguage: 'en-AU', publisher: ref(ORG_ID),
    },
  ]
}

export type Crumb = { name: string; path: string }

function breadcrumb(pageUrl: string, crumbs: Crumb[]): Node {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: [{ name: 'Home', path: '/' }, ...crumbs].map((c, i) => ({
      '@type': 'ListItem', position: i + 1, name: c.name, item: abs(c.path),
    })),
  }
}

// ── FAQ: only what the page shows, never a placeholder ────────────────────────────────────────────────
export type Faq = readonly [question: string, answer: string]

/** An answer that is a stand-in for copy nobody has written yet. */
export function isPlaceholderAnswer(answer: string): boolean {
  const a = answer.trim()
  return a === '' || /^placeholder\b/i.test(a) || /\b(TBC|TBD|TODO|lorem ipsum)\b/i.test(a)
}

/** The questions safe to publish: drops placeholders and any question the page marks as unfinished. */
export function publishableFaqs(faqs: readonly Faq[], unfinished: readonly string[] = []): Faq[] {
  return faqs.filter(([q, a]) => !isPlaceholderAnswer(a) && !unfinished.includes(q))
}

const faqEntities = (faqs: readonly Faq[]) =>
  faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }))

// ── page graphs ───────────────────────────────────────────────────────────────────────────────────────
const wrap = (nodes: Node[]): Graph => ({ '@context': 'https://schema.org', '@graph': nodes })

export function homeGraph(opts: { name: string; description: string }): Graph {
  const url = abs('/')
  const pageId = `${SITE}/#webpage`
  const contactPointId = `${SITE}/#contact-point`
  const contactId = `${SITE}/#contact`
  const catalogId = `${SITE}/#services-catalog`
  return wrap([
    {
      '@type': ['Organization', 'LocalBusiness'],
      '@id': ORG_ID,
      name: BUSINESS.name,
      legalName: BUSINESS.legalName,
      alternateName: BUSINESS.alternateName,
      taxID: `ABN ${BUSINESS.abn}`,
      identifier: { '@type': 'PropertyValue', propertyID: 'ABN', value: BUSINESS.abn },
      url,
      description: ORG_DESCRIPTION,
      logo: BUSINESS.logo,
      image: BUSINESS.logo,
      email: BUSINESS.email,
      telephone: BUSINESS.telephone,
      address: BUSINESS.address,
      areaServed: AREA_SERVED,
      foundingDate: BUSINESS.foundingDate,
      founder: BUSINESS.founders.map(f => ref(personId(f.id))),
      knowsAbout: [...SERVICES.map(s => s.serviceType), ...NICHES],
      audience: NICHES.map(n => ({ '@type': 'BusinessAudience', name: n })),
      sameAs: BUSINESS.sameAs,
      contactPoint: ref(contactPointId),
      hasOfferCatalog: ref(catalogId),
    },
    ...founderNodes(),
    {
      '@type': 'ContactPoint', '@id': contactPointId, contactType: 'sales',
      email: BUSINESS.email, telephone: BUSINESS.telephone, url: `${url}#contact`,
      areaServed: 'AU', availableLanguage: 'en-AU',
    },
    {
      '@type': 'WebSite', '@id': WEBSITE_ID, url, name: BUSINESS.name,
      alternateName: BUSINESS.alternateName, inLanguage: 'en-AU', publisher: ref(ORG_ID),
    },
    {
      '@type': 'WebPage', '@id': pageId, url, name: opts.name, description: opts.description, inLanguage: 'en-AU',
      isPartOf: ref(WEBSITE_ID), publisher: ref(ORG_ID), about: ref(ORG_ID), mainEntity: ref(ORG_ID), hasPart: ref(contactId),
    },
    {
      '@type': 'WebPageElement', '@id': contactId, url: `${url}#contact`, name: 'Contact MD Media',
      isPartOf: ref(pageId), about: ref(contactPointId),
    },
    {
      '@type': 'OfferCatalog', '@id': catalogId, name: 'MD Media services',
      itemListElement: SERVICES.map(s => ({
        '@type': 'Offer',
        itemOffered: { '@type': 'Service', '@id': serviceId(s.path), name: s.name, url: abs(s.path) },
      })),
    },
  ])
}

type PageOpts = {
  path: string
  name: string
  description: string
  crumbs: Crumb[]
  type?: 'WebPage' | 'CollectionPage' | 'AboutPage'
  /** extra properties on the page node (e.g. mainEntity) */
  page?: Node
  extra?: Node[]
}

function pageGraph(o: PageOpts): Graph {
  const url = abs(o.path)
  return wrap([
    ...compactEntities(),
    {
      '@type': o.type ?? 'WebPage', '@id': `${url}#webpage`, url, name: o.name, description: o.description,
      inLanguage: 'en-AU', isPartOf: ref(WEBSITE_ID), publisher: ref(ORG_ID),
      breadcrumb: ref(`${url}#breadcrumb`), ...o.page,
    },
    ...(o.extra ?? []),
    breadcrumb(url, o.crumbs),
  ])
}

/** A service page: WebPage + Service + breadcrumb, plus FAQPage when it has publishable answers. */
export function serviceGraph(opts: { path: ServicePath; title: string; description: string; faqs?: readonly Faq[] }): Graph {
  const svc = SERVICES.find(s => s.path === opts.path)!
  const url = abs(opts.path)
  const faqs = opts.faqs ?? []
  const pageId = `${url}#webpage`
  const extra: Node[] = [{
    '@type': 'Service', '@id': serviceId(opts.path), url, name: svc.name, serviceType: svc.serviceType,
    description: opts.description, provider: ref(ORG_ID), areaServed: AREA_SERVED, mainEntityOfPage: ref(pageId),
  }]
  if (faqs.length > 0) {
    extra.push({ '@type': 'FAQPage', '@id': `${url}#faq`, url, isPartOf: ref(pageId), mainEntity: faqEntities(faqs) })
  }
  return pageGraph({
    path: opts.path, name: opts.title, description: opts.description,
    crumbs: [{ name: svc.name, path: opts.path }],
    page: { about: ref(serviceId(opts.path)) },
    extra,
  })
}

/** A plain landing page (e.g. /content, /website). */
export function simplePageGraph(opts: { path: string; title: string; description: string; crumb: string; type?: PageOpts['type'] }): Graph {
  return pageGraph({
    path: opts.path, name: opts.title, description: opts.description, type: opts.type,
    crumbs: [{ name: opts.crumb, path: opts.path }],
    page: opts.type === 'AboutPage'
      ? { about: ref(ORG_ID), mainEntity: ref(ORG_ID), mentions: BUSINESS.founders.map(f => ref(personId(f.id))) }
      : undefined,
    // the About page names the founders, so it carries their Person nodes (their @ids resolve inside this graph)
    extra: opts.type === 'AboutPage' ? founderNodes() : undefined,
  })
}

export type ListEntry = { path: string; name: string }

function itemList(id: string, name: string, items: ListEntry[]): Node {
  return {
    '@type': 'ItemList', '@id': id, name, numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(it.path), name: it.name })),
  }
}

export function workIndexGraph(opts: { title: string; description: string; studies: ListEntry[] }): Graph {
  const url = abs('/work')
  return pageGraph({
    path: '/work', name: opts.title, description: opts.description, type: 'CollectionPage',
    crumbs: [{ name: 'Work', path: '/work' }],
    page: { mainEntity: ref(`${url}#case-studies`) },
    extra: [itemList(`${url}#case-studies`, 'MD Media case studies', opts.studies)],
  })
}

export function journalIndexGraph(opts: { title: string; description: string; posts: ListEntry[] }): Graph {
  const url = abs('/journal')
  return pageGraph({
    path: '/journal', name: opts.title, description: opts.description, type: 'CollectionPage',
    crumbs: [{ name: 'Journal', path: '/journal' }],
    page: { mainEntity: ref(`${url}#blog`) },
    extra: [
      {
        '@type': 'Blog', '@id': `${url}#blog`, url, name: 'MD Media Journal', publisher: ref(ORG_ID),
        inLanguage: 'en-AU', mainEntityOfPage: ref(`${url}#webpage`),
        blogPost: opts.posts.map(p => ({ '@type': 'BlogPosting', '@id': `${abs(p.path)}#article`, url: abs(p.path), headline: p.name })),
      },
      itemList(`${url}#posts`, 'MD Media Journal articles', opts.posts),
    ],
  })
}

/** Only an http(s) image URL is a usable schema image (case-study media can be a video). */
const imageOrNull = (url: string | null | undefined) =>
  url && /^https?:\/\//.test(url) && !/\.(mp4|webm|mov)(\?|$)/i.test(url) ? url : null

export function caseStudyGraph(p: {
  slug: string; name: string; desc: string; industry: string; services: string[]; image?: string | null
  /** where the page lives: /work/{slug} unless it is in the case study section */
  path?: string
}): Graph {
  const path = p.path ?? `/work/${p.slug}`
  const section = path.startsWith('/case-studies/') ? { name: 'Case studies', path: '/case-studies' } : { name: 'Work', path: '/work' }
  const url = abs(path)
  const image = imageOrNull(p.image)
  return pageGraph({
    path, name: `${p.name} — Case Study`, description: p.desc,
    crumbs: [section, { name: p.name, path }],
    page: { mainEntity: ref(`${url}#case-study`) },
    extra: [{
      '@type': 'CreativeWork', '@id': `${url}#case-study`, url, name: `${p.name} — MD Media case study`,
      headline: p.name, description: p.desc, inLanguage: 'en-AU',
      ...(p.industry ? { genre: p.industry } : {}),
      ...(p.services.length ? { keywords: p.services.join(', ') } : {}),
      ...(image ? { image } : {}),
      author: ref(ORG_ID), publisher: ref(ORG_ID), creator: ref(ORG_ID),
      mainEntityOfPage: ref(`${url}#webpage`),
    }],
  })
}

export function blogPostGraph(p: {
  slug: string; title: string; standfirst: string; coverUrl?: string | null; category?: string
  /** ISO date from the CMS; null when the post only carries a display label */
  publishedAt?: string | null
}): Graph {
  const path = `/journal/${p.slug}`
  const url = abs(path)
  const image = imageOrNull(p.coverUrl)
  const date = p.publishedAt && /^\d{4}-\d{2}-\d{2}/.test(p.publishedAt) ? p.publishedAt : null
  return pageGraph({
    path, name: p.title, description: p.standfirst,
    crumbs: [{ name: 'Journal', path: '/journal' }, { name: p.title, path }],
    page: { mainEntity: ref(`${url}#article`) },
    extra: [{
      '@type': 'BlogPosting', '@id': `${url}#article`, url, headline: p.title, description: p.standfirst,
      inLanguage: 'en-AU',
      ...(p.category ? { articleSection: p.category } : {}),
      ...(image ? { image } : {}),
      ...(date ? { datePublished: date } : {}),
      author: ref(ORG_ID), publisher: ref(ORG_ID),
      mainEntityOfPage: ref(`${url}#webpage`),
    }],
  })
}

/** JSON for a <script type="application/ld+json">: `<` escaped so no string can close the tag. */
export function serializeJsonLd(graph: Graph): string {
  return JSON.stringify(graph).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** Every @id a graph defines and every @id it points at — for the tests and the live check. */
export function graphIds(graph: Graph): { defined: string[]; referenced: string[] } {
  const defined: string[] = []
  const referenced: string[] = []
  const walk = (v: unknown, top: boolean) => {
    if (Array.isArray(v)) { v.forEach(x => walk(x, false)); return }
    if (!v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    const keys = Object.keys(o)
    if (typeof o['@id'] === 'string') {
      if (keys.length === 1) referenced.push(o['@id'])
      else defined.push(o['@id'])
    }
    for (const k of keys) if (k !== '@id') walk(o[k], false)
    void top
  }
  graph['@graph'].forEach(n => walk(n, true))
  return { defined, referenced }
}

/** A case study page under /case-studies (29 Dec 2026): an Article about the client, its FAQ when the page shows one. */
export function caseStudyArticleGraph(p: {
  slug: string; headline: string; title: string; description: string; client: string
  image?: string | null; publishedAt?: string | null; faqs?: readonly Faq[]
}): Graph {
  const path = `/case-studies/${p.slug}`
  const url = abs(path)
  const image = p.image ? imageOrNull(p.image.startsWith('http') ? p.image : abs(p.image)) : null
  const date = p.publishedAt && /^\d{4}-\d{2}-\d{2}/.test(p.publishedAt) ? p.publishedAt : null
  const faqs = p.faqs ?? []
  const extra: Node[] = [{
    '@type': 'Article', '@id': `${url}#article`, url, headline: p.headline, description: p.description, inLanguage: 'en-AU',
    about: { '@type': 'Organization', name: p.client },
    ...(image ? { image } : {}), ...(date ? { datePublished: date } : {}),
    author: ref(ORG_ID), publisher: ref(ORG_ID), mainEntityOfPage: ref(`${url}#webpage`),
  }]
  if (faqs.length) extra.push({ '@type': 'FAQPage', '@id': `${url}#faq`, url, isPartOf: ref(`${url}#webpage`), mainEntity: faqEntities(faqs) })
  return pageGraph({
    path, name: p.title, description: p.description,
    crumbs: [{ name: 'Case studies', path: '/case-studies' }, { name: p.client, path }],
    page: { mainEntity: ref(`${url}#article`) },
    extra,
  })
}

/** The /case-studies index. */
export function caseStudiesIndexGraph(opts: { title: string; description: string; studies: ListEntry[] }): Graph {
  const url = abs('/case-studies')
  return pageGraph({
    path: '/case-studies', name: opts.title, description: opts.description, type: 'CollectionPage',
    crumbs: [{ name: 'Case studies', path: '/case-studies' }],
    page: { mainEntity: ref(`${url}#case-studies`) },
    extra: [itemList(`${url}#case-studies`, 'MD Media case studies', opts.studies)],
  })
}

/**
 * THE SHARE PICTURE FOR A PAGE THAT HAS NONE OF ITS OWN (29 Dec 2026 audit: 40 of 44 pages in the sitemap had no
 * og:image, so a link pasted into LinkedIn or iMessage showed a blank box). A page that sets `openGraph` replaces
 * its parent's whole openGraph, the generated /opengraph-image card included, so each one names its picture here:
 * its own photo when it has one, else the MD Media card.
 */
export const OG_DEFAULT = 'https://www.mdmmarketing.com.au/opengraph-image'
export function ogImages(src?: string | null): { url: string; width?: number; height?: number }[] {
  const own = src && !/\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) ? (src.startsWith('/') ? `https://www.mdmmarketing.com.au${src}` : src) : null
  return own ? [{ url: own }] : [{ url: OG_DEFAULT, width: 1200, height: 630 }]
}

/** A page title with the brand after it when there is room (Google shows about 60 characters), never a dash. */
export function seoTitle(title: string, brand = 'MD Media'): string {
  const t = title.replace(/\s*[\u2013\u2014]\s*/g, ': ').trim()
  return t.length + brand.length + 3 <= 62 ? `${t} | ${brand}` : t
}

/** A meta description cut at a word, at most about 160 characters, no dashes. */
export function seoDescription(text: string, max = 158): string {
  const t = text.replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:.\s]+$/, '') + '…'
}
