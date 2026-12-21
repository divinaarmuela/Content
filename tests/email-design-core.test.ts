import { describe, it, expect } from 'vitest'
import {
  BLOCK_TYPES, BUILT_IN_TEMPLATES, MAX_BLOCKS, blankBlock, contrast, designWords, docProblem, fromTemplate, inline,
  mergeWords, missingImages, parseAiDesign, parseAiWords, readable, renderDesignHtml, sanitizeDesign, sanitizeDoc,
  toTemplate, type Design,
} from '@/app/lib/email-design-core'

const U = 'https://app.example/api/email-unsubscribe?e=a%40b.com&t=xyz'
const R = (d: Design, extra: Record<string, unknown> = {}) =>
  renderDesignHtml(d, { subject: 'S', preheader: 'Pre here', firstName: 'Sam', business: 'Acme', unsubscribeUrl: U, ...extra })

const every: Design = sanitizeDesign({
  theme: {},
  blocks: BLOCK_TYPES.map(b => blankBlock(b.type)).map(b =>
    b.type === 'image' ? { ...b, image: { url: 'https://cdn.example/p.png', alt: 'A photo' } } : b),
})

describe('sanitising', () => {
  it('drops unknown block types and caps the count', () => {
    const d = sanitizeDesign({ blocks: [{ type: 'script' }, { type: 'html', html: '<b>' }, { type: 'text', text: 'ok' }, ...Array(40).fill({ type: 'divider' })] })
    expect(d.blocks[0]).toEqual({ type: 'text', text: 'ok' })
    expect(d.blocks.length).toBe(MAX_BLOCKS)
  })
  it('refuses bad colours and fixes unreadable text', () => {
    const d = sanitizeDesign({ theme: { accent: 'red', background: '#ffffff', text: '#fefefe', font: 'Comic Sans', corners: 'blob' } })
    expect(d.theme.accent).toBe('#1838e0')
    expect(d.theme.font).toBe('sans')
    expect(d.theme.corners).toBe('soft')
    expect(contrast(d.theme.text, d.theme.background)).toBeGreaterThanOrEqual(4.5)
    expect(readable('#ffff00', '#ffffff')).toBe('#111827')
    expect(readable('#000000', '#0b1020')).toBe('#ffffff')
  })
  it('allows only http(s) links and https pictures', () => {
    const d = sanitizeDesign({ blocks: [
      { type: 'button', label: 'Go', url: 'javascript:alert(1)' },
      { type: 'image', image: { url: 'http://insecure.example/a.png', alt: 'x' } },
      { type: 'image', image: { url: 'data:image/png;base64,AAA', alt: 'x' } },
    ] })
    expect(d.blocks[0]).toMatchObject({ url: '' })
    expect(d.blocks[1]).toMatchObject({ image: { url: '' } })
    expect(d.blocks[2]).toMatchObject({ image: { url: '' } })
  })
  it('caps text lengths', () => {
    const d = sanitizeDesign({ blocks: [{ type: 'hero', heading: 'x'.repeat(1000) }, { type: 'text', text: 'y'.repeat(99999) }] })
    expect((d.blocks[0] as { heading: string }).heading.length).toBe(150)
    expect((d.blocks[1] as { text: string }).text.length).toBe(3000)
  })
})

describe('rendering', () => {
  it('renders every block type as table-based, inline-styled HTML with the footer', () => {
    const h = R(every)
    expect(h).toContain('role="presentation"')
    expect(h).not.toMatch(/<style|class="/)
    expect(h).toContain('https://www.mdmmarketing.com.au/MDLogo-trim.png')
    expect(h).toContain('https://cdn.example/p.png')
    expect(h).toContain('alt="A photo"')
    expect(h).toMatch(/display:none[^>]*>Pre here/)
    expect(h).toContain('&bull;')
    expect(h).toContain('<strong>bold</strong>')
    expect(h).toContain('ABN 75 681 730 512')
    expect(h).toContain(U.replace(/&/g, '&amp;'))
    expect(h).toContain('Unsubscribe')
  })
  it('always adds the footer — even to an empty design', () => {
    const h = R({ theme: every.theme, blocks: [] })
    expect(h).toContain('Unit 56/23 Chambers Rd')
    expect(h).toContain('Unsubscribe')
  })
  it('escapes everything; only **bold** and https links become markup', () => {
    const d = sanitizeDesign({ blocks: [
      { type: 'text', text: '<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://a.example) **b**' },
      { type: 'hero', heading: '<img src=x onerror=1>' },
      { type: 'quote', text: '"><svg onload=1>', cite: '' },
    ] })
    const h = R(d, { firstName: '<i>x</i>' })
    expect(h).not.toContain('<script>')
    expect(h).not.toContain('<img src=x')
    expect(h).not.toContain('<svg')
    expect(h).not.toContain('href="javascript')
    expect(h).toContain('href="https://a.example/"')
    expect(inline('a **b** c', '#000')).toBe('a <strong>b</strong> c')
  })
  it('personalises every text', () => {
    const d = sanitizeDesign({ blocks: [{ type: 'hero', heading: 'For {business}' }, { type: 'text', text: 'Hi {first_name},' }] })
    const h = R(d)
    expect(h).toContain('For Acme')
    expect(h).toContain('Hi Sam,')
  })
  it('shows an empty picture slot only in the editor preview, never in a send', () => {
    const d = sanitizeDesign({ blocks: [{ type: 'image', image: { url: '', alt: 'Team photo' } }] })
    expect(R(d, { preview: true })).toContain('Picture needed')
    expect(R(d)).not.toContain('Picture needed')
  })
})

describe('what blocks sending', () => {
  const doc = (blocks: unknown[]) => sanitizeDoc({ subject: 'Hi', preheader: '', design: { blocks } })
  it('an empty picture slot blocks sending until filled or removed', () => {
    expect(docProblem(doc([{ type: 'text', text: 'x' }, { type: 'image', image: { url: '', alt: '' } }]))).toMatch(/picture/i)
    expect(docProblem(doc([{ type: 'text', text: 'x' }, { type: 'hero', heading: 'h', image: { url: '', alt: '' } }]))).toMatch(/picture/i)
    expect(docProblem(doc([{ type: 'text', text: 'x' }, { type: 'image', image: { url: 'https://c.example/a.png', alt: '' } }]))).toBeNull()
    expect(missingImages(sanitizeDesign({ blocks: [{ type: 'columns', left: { image: { url: '' } }, right: {} }] }))).toHaveLength(1)
  })
  it('needs a subject, words, and a working button', () => {
    expect(docProblem(sanitizeDoc({ subject: '', design: { blocks: [{ type: 'text', text: 'x' }] } }))).toMatch(/subject/)
    expect(docProblem(doc([{ type: 'divider' }]))).toMatch(/words/)
    expect(docProblem(doc([{ type: 'text', text: 'x' }, { type: 'button', label: 'Go', url: '' }]))).toMatch(/button/)
  })
  it('the built-in templates are sendable once given a subject', () => {
    for (const t of BUILT_IN_TEMPLATES) expect(docProblem({ subject: 'Hi', preheader: '', design: t.design })).toBeNull()
  })
})

describe('templates', () => {
  it('round-trips a design through save and load', () => {
    const t = toTemplate('  Newsletter  ', every)
    expect(t.name).toBe('Newsletter')
    const back = fromTemplate(JSON.parse(JSON.stringify(t)))
    expect(back).toEqual(every)
    expect(() => toTemplate(' ', every)).toThrow()
    expect(fromTemplate({ design: { blocks: [{ type: 'evil' }] } }).blocks).toEqual([])
  })
})

describe('the AI', () => {
  it('a design: JSON only, no invented pictures, tags stripped', () => {
    const ai = 'Sure!\n```json\n' + JSON.stringify({
      subject: 'Summer <b>offer</b>', preheader: 'p',
      theme: { accent: '#ff5500' },
      blocks: [
        { type: 'header', style: 'dark' },
        { type: 'hero', heading: 'H', image: { url: 'https://made-up.example/x.jpg', alt: 'beach' } },
        { type: 'image', image: { url: 'https://given.example/a.png', alt: 'ours' } },
        { type: 'marquee', text: 'nope' },
      ],
    }) + '\n```'
    const r = parseAiDesign(ai, 'Summer offer, use https://given.example/a.png')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.doc.subject).toBe('Summer offer')
    expect(r.doc.design.blocks.map(b => b.type)).toEqual(['header', 'hero', 'image'])
    expect(r.doc.design.blocks[1]).toMatchObject({ image: { url: '', alt: 'beach' } })
    expect(r.doc.design.blocks[2]).toMatchObject({ image: { url: 'https://given.example/a.png' } })
  })
  it('refuses garbage', () => {
    expect(parseAiDesign('no json here', '').ok).toBe(false)
    expect(parseAiDesign('{"subject": "x", "blocks": [', '').ok).toBe(false)
    expect(parseAiDesign('{"subject":"","blocks":[{"type":"text","text":"a"},{"type":"divider"}]}', '').ok).toBe(false)
  })
  it('rewriting the words keeps the layout, colours, links and pictures', () => {
    const original = sanitizeDesign({ theme: { accent: '#ff5500' }, blocks: [
      { type: 'header', style: 'brand' },
      { type: 'hero', heading: 'Old', subheading: 'old sub', bg: '#0b1020', align: 'center' },
      { type: 'button', label: 'Old btn', url: 'https://keep.example/', style: 'outline', align: 'center' },
      { type: 'image', image: { url: 'https://keep.example/p.png', alt: 'old alt' } },
      { type: 'list', items: ['a', 'b'] },
    ] })
    const words = designWords(original)
    expect(JSON.stringify(words)).not.toContain('keep.example')
    const ai = JSON.stringify({ subject: 'New', preheader: 'np', blocks: [
      { type: 'header' },
      { type: 'hero', heading: 'New', subheading: 'new sub', bg: '#ffffff' },
      { type: 'button', label: 'New btn', url: 'https://evil.example/' },
      { type: 'text', text: 'type changed — ignored' },
      { type: 'list', items: ['x', 'y', 'z'] },
      { type: 'text', text: 'extra block — ignored' },
    ] })
    const r = parseAiWords(ai, original)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.design.theme).toEqual(original.theme)
    expect(r.design.blocks.map(b => b.type)).toEqual(original.blocks.map(b => b.type))
    expect(r.design.blocks[1]).toMatchObject({ heading: 'New', subheading: 'new sub', bg: '#0b1020', align: 'center' })
    expect(r.design.blocks[2]).toMatchObject({ label: 'New btn', url: 'https://keep.example/', style: 'outline' })
    expect(r.design.blocks[3]).toEqual(original.blocks[3])
    expect(r.design.blocks[4]).toMatchObject({ items: ['x', 'y', 'z'] })
    expect(mergeWords(original, 'junk')).toEqual(original)
  })
})
