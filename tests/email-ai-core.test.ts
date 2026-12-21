import { describe, it, expect, vi } from 'vitest'
import { designEmail, replySources, replyText, type AnyBlock } from '@/app/lib/email-ai-core'
import { docProblem, renderDesignHtml, sanitizeDesign } from '@/app/lib/email-design-core'
import { PHOTOS_NOT_SET_UP, fillPhotos, parseStock, type Photo } from '@/app/lib/email-photos-core'

const christmas = {
  subject: 'Merry Christmas from MD Media', preheader: 'Our holiday hours',
  theme: { accent: '#b3122e', page: '#f6efe2', background: '#fffaf0', text: '#2b1d14', font: 'serif', corners: 'soft' },
  blocks: [
    { type: 'header', style: 'dark' },
    { type: 'hero', heading: 'Merry Christmas, {business}', subheading: 'Thank you for a wonderful year', bg: '#14532d', align: 'center', image: { url: '', alt: 'Festive table', photo_query: 'christmas table candles' } },
    { type: 'callout', heading: 'Holiday hours', text: 'Closed **24 Dec – 5 Jan**.', bg: '#fde8c8' },
    { type: 'text', text: 'Hi {first_name},\n\nThank you for trusting us this year.' },
    { type: 'button', label: 'Book a January catch-up', url: 'https://www.mdmmarketing.com.au', style: 'solid', align: 'center' },
    { type: 'signoff', text: 'Warm wishes,\nThe MD Media team' },
  ],
}
const asText = JSON.stringify(christmas)

/** a web-search reply as the API returns it: searches, results, then text split around citations */
const searchReply: AnyBlock[] = [
  { type: 'text', text: 'Let me look for inspiration.' },
  { type: 'server_tool_use' },
  { type: 'web_search_tool_result', content: [
    { type: 'web_search_result', url: 'https://reallygoodemails.com/christmas', title: 'x' },
    { type: 'web_search_result', url: 'https://www.milled.com/a', title: 'y' },
    { type: 'web_search_result', url: 'https://reallygoodemails.com/other', title: 'z' },
    { type: 'web_search_result', url: 'https://dribbble.com/shots/1', title: 'w' },
    { type: 'web_search_result', url: 'https://example.org/4', title: 'v' },
  ] },
  { type: 'text', text: asText.slice(0, 40) },
  { type: 'text', text: asText.slice(40), citations: [{ url: 'https://reallygoodemails.com/christmas' }] } as AnyBlock,
]

const stock: Photo[] = [
  { id: 1, preview: 'https://cdn.pixabay.com/p/1_640.jpg', source: 'https://pixabay.com/get/1_1280.jpg', alt: 'christmas, table', photographer: 'anna', page: 'https://pixabay.com/photos/1/', width: 1280, height: 853 },
  { id: 2, preview: 'https://cdn.pixabay.com/p/2_640.jpg', source: 'https://pixabay.com/get/2_1280.jpg', alt: 'candles', photographer: 'ben', page: 'https://pixabay.com/photos/2/', width: 1280, height: 853 },
]
const R2 = (p: Photo) => Promise.resolve(`https://files.example/email-stock-${p.id}.jpg`)

describe('reading a web-search reply', () => {
  it('takes the JSON from the text after the last search result, joining citation-split pieces', () => {
    expect(JSON.parse(replyText(searchReply)).subject).toBe('Merry Christmas from MD Media')
  })
  it('lists up to 3 distinct sites looked at', () => {
    expect(replySources(searchReply)).toEqual(['reallygoodemails.com', 'milled.com', 'dribbble.com'])
  })
  it('a malformed answer is a clear error, not a crash', async () => {
    const r = await designEmail('xmas', null, { search: async () => [{ type: 'text', text: 'I could not do it {oops' }], plain: vi.fn(), photos: null })
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/cut off or garbled/) })
  })
})

describe('designing', () => {
  it('Christmas keeps its red and green — nothing forces it back to blue', async () => {
    const r = await designEmail('Christmas closure', null, { search: async () => searchReply, plain: vi.fn(), photos: null })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.doc.design.theme.accent).toBe('#b3122e')
    expect(r.doc.design.blocks[1]).toMatchObject({ bg: '#14532d' })
    const html = renderDesignHtml(r.doc.design, { subject: 's', preheader: 'p', unsubscribeUrl: 'https://u' })
    expect(html).not.toMatch(/#1838e0/i)
    expect(html).toContain('#b3122e')
    expect(r.searched).toBe(true)
    expect(r.sources).toHaveLength(3)
  })
  it('without the Anthropic key: the plain AI, no search, and the page is told', async () => {
    const plain = vi.fn(async () => asText)
    const r = await designEmail('Christmas', null, { search: null, plain, photos: null })
    expect(plain).toHaveBeenCalledOnce()
    expect(r.ok && r.searched).toBe(false)
    expect(r.ok && r.notes.join(' ')).toMatch(/Web search is off/)
  })
  it('photo_query slots are filled from stock photos, copied to our storage', async () => {
    const search = vi.fn(async () => stock)
    const keep = vi.fn(R2)
    const r = await designEmail('Christmas', null, { search: async () => searchReply, plain: vi.fn(), photos: { search, keep } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(search).toHaveBeenCalledWith('christmas table candles')
    expect(keep).toHaveBeenCalledWith(stock[0])
    expect(r.doc.design.blocks[1]).toMatchObject({ image: { url: 'https://files.example/email-stock-1.jpg', credit: { photographer: 'anna', page: 'https://pixabay.com/photos/1/' } } })
    expect(docProblem(r.doc)).toBeNull()
  })
  it('no photo key: slots stay "Picture needed" and sending stays blocked', async () => {
    const r = await designEmail('Christmas', null, { search: async () => searchReply, plain: vi.fn(), photos: null })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.doc.design.blocks[1]).toMatchObject({ image: { url: '', query: 'christmas table candles' } })
    expect(docProblem(r.doc)).toMatch(/picture/i)
    expect(r.notes.join(' ')).toContain(PHOTOS_NOT_SET_UP)
  })
  it('the AI still cannot invent picture addresses', async () => {
    const lying = JSON.stringify({ ...christmas, blocks: [christmas.blocks[0], { type: 'image', image: { url: 'https://made-up.example/x.jpg', alt: 'x', credit: { photographer: 'me', page: 'https://x.example' } } }, christmas.blocks[3]] })
    const r = await designEmail('Christmas', null, { search: null, plain: async () => lying, photos: null })
    expect(r.ok && r.doc.design.blocks[1]).toEqual({ type: 'image', image: { url: '', alt: 'x' } })
  })
})

describe('stock photos', () => {
  it('reads Pixabay hits, keeping only pixabay.com files', () => {
    const photos = parseStock({ total: 3, hits: [
      { id: 7, pageURL: 'https://pixabay.com/photos/tree-7/', tags: 'tree, snow', previewURL: 'https://cdn.pixabay.com/p/7_150.jpg', webformatURL: 'https://pixabay.com/get/7_640.jpg', largeImageURL: 'https://pixabay.com/get/7_1280.jpg', user: 'kim', imageWidth: 4000, imageHeight: 3000 },
      { id: 8, pageURL: 'https://evil.example', webformatURL: 'https://evil.example/a.jpg', largeImageURL: 'https://evil.example/b.jpg' },
      { id: 9, webformatURL: 'http://pixabay.com/get/9.jpg', largeImageURL: 'http://pixabay.com/get/9.jpg' },
    ] })
    expect(photos).toEqual([{ id: 7, source: 'https://pixabay.com/get/7_1280.jpg', preview: 'https://pixabay.com/get/7_640.jpg', alt: 'tree, snow', photographer: 'kim', page: 'https://pixabay.com/photos/tree-7/', width: 4000, height: 3000 }])
    expect(parseStock({ error: 'bad key' })).toEqual([])
    expect(parseStock(null)).toEqual([])
  })
  it('two slots with the same search get different photos; a failed copy leaves the slot empty', async () => {
    const d = sanitizeDesign({ blocks: [
      { type: 'image', image: { url: '', alt: '', query: 'snow' } },
      { type: 'image', image: { url: '', alt: '', query: 'snow' } },
      { type: 'image', image: { url: '', alt: '', query: 'snow' } },
      { type: 'image', image: { url: 'https://files.example/kept.jpg', alt: '', query: 'snow' } },
    ] })
    const r = await fillPhotos(d, { search: async () => stock, keep: async p => { if (p.id === 2) throw new Error('down'); return `https://files.example/${p.id}.jpg` } })
    const urls = r.design.blocks.map(b => (b.type === 'image' ? b.image.url : null))
    expect(urls).toEqual(['https://files.example/1.jpg', '', '', 'https://files.example/kept.jpg'])
    expect(r.filled).toBe(1)
  })
})

describe('web search fails (no credit, refused tool)', () => {
  it('falls back to the plain AI and says so', async () => {
    const r = await designEmail('Christmas hours', null, {
      search: async () => { throw new Error('Your credit balance is too low') },
      plain: async () => asText,
      photos: null,
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.searched).toBe(false)
      expect(r.notes.join(' ')).toMatch(/could not run/)
    }
  })
})

import { applyStep, ndjsonReader, searchStepper, type Step } from '@/app/lib/email-ai-core'

describe('live progress', () => {
  it('a step with the same id updates in place; new ids go on the end', () => {
    let log: Step[] = []
    log = applyStep(log, { id: 'a', label: 'A', state: 'running' })
    log = applyStep(log, { id: 'b', label: 'B', state: 'running' })
    log = applyStep(log, { id: 'a', label: 'A', state: 'done' })
    expect(log.map(s => `${s.id}:${s.state}`)).toEqual(['a:done', 'b:running'])
    expect(applyStep(log, { id: 'b', label: '', state: 'done' })[1].label).toBe('B')
  })
  it('reads a stream of JSON lines split anywhere, skipping a broken line', () => {
    const read = ndjsonReader()
    expect(read('{"type":"step","st')).toEqual([])
    expect(read('ep":1}\n{"type":"res')).toEqual([{ type: 'step', step: 1 }])
    expect(read('ult"}\nnot json\n{"x":2}\n')).toEqual([{ type: 'result' }, { x: 2 }])
  })
  it('one line per real web search, each ticked when its results arrive, then what it looked at', () => {
    const steps: Step[] = []
    const on = searchStepper(s => { const i = steps.findIndex(x => x.id === s.id); if (i < 0) steps.push(s); else steps[i] = { ...steps[i], ...s, label: s.label || steps[i].label } })
    on({ type: 'server_tool_use', name: 'web_search', input: { query: 'christmas email design' } } as never)
    expect(steps).toEqual([{ id: 'search-1', label: 'Searching the web: christmas email design', state: 'running' }])
    on(searchReply[2])
    on({ type: 'server_tool_use', name: 'web_search', input: { query: 'agency holiday hours email' } } as never)
    on({ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'too_many_requests' } })
    expect(steps.map(s => `${s.id}:${s.state}`)).toEqual(['search-1:done', 'looked:done', 'search-2:failed'])
    expect(steps.find(s => s.id === 'looked')!.label).toBe('Looked at reallygoodemails.com, milled.com, dribbble.com, example.org')
  })
  it('the whole design reports its steps in order, with photos', async () => {
    const steps: Step[] = []
    const r = await designEmail('Christmas', null, {
      search: async (_s, _u, on) => { for (const b of searchReply) on?.({ ...b, ...(b.type === 'server_tool_use' ? { name: 'web_search', input: { query: 'xmas emails' } } : {}) } as never); return searchReply },
      plain: vi.fn(),
      photos: { search: async () => stock, keep: R2 },
    }, s => { const i = steps.findIndex(x => x.id === s.id); if (i < 0) steps.push(s); else steps[i] = { ...steps[i], ...s, label: s.label || steps[i].label } })
    expect(r.ok).toBe(true)
    expect(steps.map(s => s.id)).toEqual(['brief', 'ask', 'search-1', 'looked', 'design', 'find-christmas table candles', 'keep-1'])
    expect(steps.every(s => s.state === 'done')).toBe(true)
    expect(steps.find(s => s.id === 'keep-1')!.label).toBe('Saving photo 1 of 1')
  })
  it('a failed search is shown as a cross with the reason, and the plain AI carries on', async () => {
    const steps: Step[] = []
    const r = await designEmail('Christmas', null, {
      search: async () => { throw new Error('credit balance is too low') }, plain: async () => asText, photos: null,
    }, s => { const i = steps.findIndex(x => x.id === s.id); if (i < 0) steps.push(s); else steps[i] = { ...steps[i], ...s } })
    expect(r.ok).toBe(true)
    expect(steps.find(s => s.id === 'websearch')).toMatchObject({ state: 'failed', detail: 'Web search couldn’t run — designing without it' })
    expect(steps.find(s => s.id === 'photos')).toMatchObject({ state: 'failed' })
    expect(steps.find(s => s.id === 'design')).toMatchObject({ state: 'done' })
  })
})
