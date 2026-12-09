// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { generateJSON } from '@tiptap/html'
import { reportEditorExtensions } from '@/app/lib/report-editor-schema'
import { docToMarkdown, type DocNode } from '@/app/lib/report-markdown'
import { docToHtml, readDoc } from '@/app/lib/report-doc'
import { allFigures, carriesFigures, figureHtml, figureName, figureNode, figuresIn, hoistFigures, readFigure, sheetParts, tileList, type Figure } from '@/app/lib/report-figures'
import type { PlatformFigures, ReportData } from '@/app/lib/client-report-core'

const platform = (name: string, over: Partial<PlatformFigures> = {}): PlatformFigures => ({
  platform: name, handle: 'acct', views: 100, reach: 50, interactions: 10, profileVisits: 4, linkTaps: 0,
  followers: { start: 10, end: 12, previousEnd: 10, gained: 2 },
  viewsFromFollowers: null, viewsFromNonFollowers: null,
  previous: { views: 80, reach: 40, interactions: 9 },
  daily: [{ date: '2026-09-01', views: 5, engagement: 1, followersGained: 0 }],
  topPosts: [], ...over,
} as unknown as PlatformFigures)

const data = (platforms: PlatformFigures[], over: Partial<ReportData> = {}): ReportData =>
  ({ month: '2026-09', platforms, audience: null, candidates: [], ...over } as unknown as ReportData)

const p = (text: string): DocNode => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const fig = (kind: Figure['kind'], platformName = '', hide: string[] = []): Figure => ({ kind, platform: platformName, hide })
const saved = (content: DocNode[], figures = true) => JSON.stringify({ type: 'doc', content, ...(figures ? { figures: true } : {}) })
const kinds = (parts: ReturnType<typeof sheetParts>) => parts.map(x => (x.type === 'figure' ? `${x.figure.kind}:${x.figure.platform}` : 'words'))

describe('which figures a report can show', () => {
  it('lists them in the usual order, and leaves out any with no numbers behind it', () => {
    const d = data([platform('instagram'), platform('linkedin', { daily: [], previous: { views: null, reach: null, interactions: null } } as never)])
    expect(allFigures(d, null).map(f => `${f.kind}:${f.platform}`)).toEqual([
      'summary:', 'platform:instagram', 'tiles:instagram', 'daily:instagram', 'compare:instagram', 'platform:linkedin', 'tiles:linkedin',
    ])
  })
  it('names each one in plain words', () => {
    expect(figureName(fig('tiles', 'instagram'))).toBe('Instagram number tiles')
    expect(figureName(fig('summary'))).toBe('Summary table')
  })
  it('Instagram has two more tiles than the rest', () => {
    expect(tileList(platform('instagram')).map(t => t.label)).toEqual(['Views', 'Accounts reached', 'Interactions', 'Followers gained', 'Profile visits', 'Bio link taps'])
    expect(tileList(platform('linkedin'))).toHaveLength(4)
  })
})

describe('a figure in the document says which figure, never a number', () => {
  it('reads back only a kind it knows, and only words as its parts', () => {
    expect(readFigure({ kind: 'tiles', platform: 'instagram', hide: ['Views', 7, null] })).toEqual({ kind: 'tiles', platform: 'instagram', hide: ['Views'] })
    expect(readFigure({ kind: 'script' })).toBeNull()
    expect(readFigure(null)).toBeNull()
  })
  it('the editor reads the block back as the same figure', () => {
    const f = fig('tiles', 'instagram', ['Bio link taps'])
    const json = generateJSON(figureHtml(f) + '<p>Words</p>', reportEditorExtensions()) as DocNode
    expect(json.content?.[0]).toEqual(figureNode(f))
    expect(figuresIn(json)).toEqual([f])
  })
  it('is left out of the Markdown and of the written report’s HTML: it is not words', () => {
    const doc: DocNode = { type: 'doc', content: [figureNode(fig('tiles', 'instagram')), p('Words')] }
    expect(docToMarkdown(doc)).toBe('Words')
    expect(docToHtml(doc)).toBe('<p>Words</p>')
  })
  it('a figure dropped inside a list is lifted out to sit after it', () => {
    const doc: DocNode = { type: 'doc', content: [
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('one'), figureNode(fig('daily', 'instagram'))] }] }, p('after'),
    ] }
    expect(hoistFigures(doc).content?.map(n => n.type)).toEqual(['bulletList', 'reportFigure', 'paragraph'])
    expect(figuresIn(hoistFigures(doc))).toHaveLength(1)
  })
})

describe('the report, top to bottom', () => {
  const d = data([platform('instagram')])
  it('a report nobody has rearranged: every figure in the usual order, then the words', () => {
    expect(kinds(sheetParts({ body: '# Summary\n\nWords', body_doc: null }, d))).toEqual(['summary:', 'platform:instagram', 'tiles:instagram', 'daily:instagram', 'compare:instagram', 'words'])
    // a document saved before figures were blocks is drawn the same way
    expect(kinds(sheetParts({ body: 'x', body_doc: saved([p('Words')], false) }, d))).toEqual(['summary:', 'platform:instagram', 'tiles:instagram', 'daily:instagram', 'compare:instagram', 'words'])
  })
  it('a report that carries its figures is drawn in its own order', () => {
    const doc = saved([p('Intro'), figureNode(fig('tiles', 'instagram', ['Views'])), p('Middle'), p('More'), figureNode(fig('summary'))])
    const parts = sheetParts({ body: 'x', body_doc: doc }, d)
    expect(kinds(parts)).toEqual(['words', 'tiles:instagram', 'words', 'summary:'])
    expect(parts[2]).toEqual({ type: 'html', html: '<p>Middle</p><p>More</p>' })
    expect(parts[1]).toEqual({ type: 'figure', figure: fig('tiles', 'instagram', ['Views']) })
  })
  it('with every figure taken out, none comes back by itself', () => {
    const doc = saved([p('Only words')])
    expect(carriesFigures(readDoc(doc))).toBe(true)
    expect(kinds(sheetParts({ body: 'x', body_doc: doc }, d))).toEqual(['words'])
  })
  it('a figure with no numbers this month, or for an account not in the report, is skipped', () => {
    const doc = saved([figureNode(fig('audience')), figureNode(fig('tiles', 'facebook')), figureNode(fig('tiles', 'instagram'))])
    expect(kinds(sheetParts({ body: 'x', body_doc: doc }, d))).toEqual(['tiles:instagram'])
  })
})

/* ── labels that say what the number is (the owner, 8 Dec 2026, MGMT's November report: a LinkedIn post "0 views" in
      third place, 61 views for a month whose posts had 853, "+1378%" on followers lost) ── */
import { postCount, topPostsTitle, viewsAreWhole } from '@/app/lib/report-figures'
import { change } from '@/app/lib/client-report-core'
import { seenByKind } from '@/app/lib/report-charts-core'

describe('a post with no view count says how many it reached', () => {
  it('views when the platform counts them, reach when it does not', () => {
    expect(postCount({ views: 255, reach: 393 })).toEqual({ value: 255, word: 'views' })
    expect(postCount({ views: 0, reach: 55 })).toEqual({ value: 55, word: 'reached' })
    expect(postCount({ views: 0 })).toEqual({ value: 0, word: 'views' })
  })
  it('the heading only says "by views" when every card shows views', () => {
    expect(topPostsTitle([{ views: 9, reach: 4 }, { views: 3 }])).toBe('Top posts by views')
    expect(topPostsTitle([{ views: 9, reach: 4 }, { views: 0, reach: 55 }])).toBe('Top posts')
  })
})

describe('a month\'s views that are fewer than its own posts\' views are not shown as the month\'s views', () => {
  const posts = [
    { platform: 'linkedin', format: 'video', views: 255, reach: 393 },
    { platform: 'linkedin', format: 'video', views: 330, reach: 400 },
    { platform: 'linkedin', format: 'carousel', views: 0, reach: 55 },
    { platform: 'instagram', format: 'video', views: 500, reach: 300 },
  ] as never[]
  it('LinkedIn: 61 against 585 from its posts is not whole; Instagram is', () => {
    expect(viewsAreWhole(platform('linkedin', { views: 61 }), posts)).toBe(false)
    expect(viewsAreWhole(platform('instagram', { views: 97702 }), posts)).toBe(true)
    expect(viewsAreWhole(platform('tiktok', { views: 10 }), [])).toBe(true)
  })
  it('then there is no Views tile and no views-each-day chart', () => {
    const li = platform('linkedin', { views: 61 })
    expect(tileList(li, posts).map(t => t.label)).not.toContain('Views')
    expect(tileList(li, posts).map(t => t.label)).toContain('Accounts reached')
    expect(tileList(platform('instagram', { views: 97702 }), posts).map(t => t.label)).toContain('Views')
    const d = data([li], { candidates: posts } as never)
    expect(allFigures(d, null).some(f => f.kind === 'daily' && f.platform === 'linkedin')).toBe(false)
  })
  it('by kind of post: one measure for the whole bar, named', () => {
    expect(seenByKind(posts, 'instagram').unit).toBe('views')
    const li = seenByKind(posts, 'linkedin')
    expect(li.unit).toBe('reached')
    expect(li.parts.find(p => p.label === 'Reels')?.value).toBe(793)
    expect(li.parts.find(p => p.label === 'Carousels')?.value).toBe(55)
  })
})

describe('no percentage across a loss', () => {
  it('followers lost against followers lost, or a gain against a loss, is not a percentage', () => {
    expect(change(-266, -18)).toBeNull()
    expect(change(20, -5)).toBeNull()
    expect(change(-3, 7)).toBeNull()
    expect(change(20, 12)).toEqual({ text: '+67%', up: true })
  })
})

/* 9 Dec 2026, Shan Personal's Facebook: five carousels, none with a view count, under "Top posts by views" */
describe('a list where no post has a view count is ranked by reach, and says so', () => {
  it('names the measure the cards show', () => {
    expect(topPostsTitle([{ views: 0, reach: 27 }, { views: 0, reach: 15 }])).toBe('Top posts by reach')
    expect(topPostsTitle([{ views: 9 }, { views: 0, reach: 15 }])).toBe('Top posts')
    expect(topPostsTitle([{ views: 9 }, { views: 3 }])).toBe('Top posts by views')
  })
  it('the report on screen uses the same heading as the PDF', () => {
    const src = require('node:fs').readFileSync('app/dashboard/reports/ReportFigures.tsx', 'utf8')
    expect(src).toContain('topPostsTitle(p.topPosts)')
    expect(src).not.toContain('posts by views</h3>')
  })
})

/* the owner, 9 Dec 2026: "in posts don't include any stories … either fb or instagram" */
describe('a story is not a post on the analytics pages', () => {
  it('trimPost drops a story, by its product type or its link', async () => {
    const { trimPost } = await import('@/app/lib/social-analytics-core')
    expect(trimPost({ _id: 'a', mediaProductType: 'STORY', platformPostUrl: 'https://www.instagram.com/stories/x/1' })).toBeNull()
    expect(trimPost({ _id: 'b', platforms: [{ platform: 'facebook', platformPostUrl: 'https://www.facebook.com/stories/123/abc' }] })).toBeNull()
    expect(trimPost({ _id: 'c', platformPostUrl: 'https://www.instagram.com/reel/ABC/' })?.id).toBe('c')
  })
})
