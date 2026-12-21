import { describe, it, expect, vi } from 'vitest'
import { sanitizeDesign, type EmailDoc } from '@/app/lib/email-design-core'
import {
  carryPhotos, describeChanges, guardEdit, needsWeb, record, redo, replace, startHistory, undo, HISTORY_CAP,
} from '@/app/lib/email-edit-core'
import { designEmail, editEmail, type DesignDeps } from '@/app/lib/email-ai-core'

const PHOTO = 'https://files.example/email-stock-1.jpg'
const PHOTO2 = 'https://files.example/upload-2.png'
const design = sanitizeDesign({
  theme: { accent: '#b3122e', background: '#fffaf0', page: '#f6efe2', text: '#2b1d14', font: 'serif', corners: 'soft' },
  blocks: [
    { type: 'header', style: 'dark' },
    { type: 'hero', heading: 'Merry Christmas', subheading: 'Thanks for the year', bg: '#14532d', align: 'center', image: { url: PHOTO, alt: 'table', credit: { photographer: 'anna', page: 'https://pixabay.com/photos/1/' } } },
    { type: 'text', text: 'Hi {first_name},\n\nWe close on 24 Dec.' },
    { type: 'image', image: { url: PHOTO2, alt: 'team' } },
    { type: 'button', label: 'Book a call', url: 'https://www.mdmmarketing.com.au/', style: 'solid', align: 'center' },
    { type: 'signoff', text: 'Warm wishes' },
  ],
})
const doc: EmailDoc = { subject: 'Christmas hours', preheader: 'We close 24 Dec', design }
const reply = (d: object) => JSON.stringify(d)
const deps = (text: string, extra: Partial<DesignDeps> = {}): DesignDeps => ({ search: null, plain: vi.fn(async () => text), photos: null, ...extra })
const clone = () => JSON.parse(JSON.stringify(design))

describe('Ask AI to change it', () => {
  it('only the asked-for change: everything else comes back byte-identical', async () => {
    const d = clone()
    d.blocks[4].label = 'Book a January call'
    // the AI "helpfully" also swapped a photo and dropped the sign-off
    d.blocks[3].image.url = 'https://made-up.example/x.jpg'
    d.blocks.splice(5, 1)
    const r = await editEmail(doc, 'change the button text to Book a January call', deps(reply({ subject: doc.subject, preheader: doc.preheader, theme: d.theme, blocks: d.blocks })))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const want = clone()
    want.blocks[4].label = 'Book a January call'
    expect(JSON.stringify(r.doc.design)).toBe(JSON.stringify(sanitizeDesign(want)))
    expect(r.changes).toEqual(['Reworded the button'])
  })
  it('keeps photos unless a new photo is asked for — then fills it from stock', async () => {
    const d = clone()
    d.blocks[1].image = { url: '', alt: 'warm fireplace', photo_query: 'cosy fireplace christmas' }
    const photos = { search: vi.fn(async () => [{ id: 9, preview: 'https://cdn.pixabay.com/9.jpg', source: 'https://pixabay.com/get/9.jpg', alt: 'fire', photographer: 'kim', page: 'https://pixabay.com/photos/9/', width: 1, height: 1 }]), keep: vi.fn(async () => 'https://files.example/email-stock-9.jpg') }
    const asked = await editEmail(doc, 'a warmer photo for the top', deps(reply({ ...doc, theme: d.theme, blocks: d.blocks }), { photos }))
    expect(asked.ok && asked.doc.design.blocks[1]).toMatchObject({ image: { url: 'https://files.example/email-stock-9.jpg' } })
    expect(asked.ok && asked.doc.design.blocks[3]).toEqual(design.blocks[3])
    expect(asked.ok && asked.changes).toEqual(['New photo in the big heading'])
    const notAsked = await editEmail(doc, 'make the heading shorter and punchier', deps(reply({ ...doc, theme: d.theme, blocks: d.blocks.map((b: { type: string }, i: number) => (i === 1 ? { ...b, heading: 'Merry Xmas!' } : b)) }), { photos }))
    expect(notAsked.ok && notAsked.doc.design.blocks[1]).toMatchObject({ heading: 'Merry Xmas!', image: { url: PHOTO } })
  })
  it('restores blocks the AI dropped without being asked, in place; a removal that was asked stays removed', () => {
    const edited = sanitizeDesign({ theme: design.theme, blocks: [design.blocks[0], design.blocks[1], design.blocks[4], design.blocks[5]] })
    expect(guardEdit(design, edited, 'make the button red').blocks).toEqual(design.blocks)
    expect(guardEdit(design, edited, 'remove the text and the picture').blocks).toHaveLength(4)
  })
  it('an added block is kept and named in the summary', async () => {
    const d = clone()
    d.blocks.splice(3, 0, { type: 'callout', heading: 'Holiday hours', text: 'Closed 24 Dec – 5 Jan', bg: '' })
    d.blocks[4 + 1].style = 'solid'
    d.theme.accent = '#cc0000'
    const r = await editEmail(doc, 'add a section about our holiday hours and make the accent red', deps(reply({ ...doc, theme: d.theme, blocks: d.blocks })))
    expect(r.ok && r.changes).toEqual(['Accent colour → #cc0000', 'Added a highlight box ‘Holiday hours’'])
    expect(r.ok && r.doc.design.blocks.map(b => b.type)).toEqual(['header', 'hero', 'text', 'callout', 'image', 'button', 'signoff'])
  })
  it('uses the web only when the instruction needs facts or ideas', async () => {
    expect(needsWeb('make the button red')).toBe(false)
    expect(needsWeb('use ideas from the latest christmas emails')).toBe(true)
    const search = vi.fn(async () => [{ type: 'text', text: reply(doc.design ? { ...doc, theme: design.theme, blocks: design.blocks } : {}) }])
    await editEmail(doc, 'make the button red', deps(reply({ ...doc, theme: design.theme, blocks: design.blocks }), { search }))
    expect(search).not.toHaveBeenCalled()
  })
  it('summary wording', () => {
    const b = sanitizeDesign({ ...clone(), theme: { ...design.theme, font: 'sans' } })
    b.blocks[1] = { ...b.blocks[1], bg: '#7f1d1d' } as never
    expect(describeChanges(design, b)).toEqual(['Font changed', 'Big heading background → #7f1d1d'])
    expect(describeChanges(design, design)).toEqual(['Nothing changed'])
  })
})

describe('Change the design', () => {
  const newLayout = { subject: 'Ho ho ho', preheader: 'new', theme: { accent: '#0f766e' }, blocks: [
    { type: 'header', style: 'brand' },
    { type: 'image', image: { url: '', alt: 'x', photo_query: 'snow' } },
    { type: 'columns', left: { heading: 'A', text: 'a', image: { url: '', alt: '', photo_query: 'gift' } }, right: { heading: 'B', text: 'b', image: { url: '', alt: '', photo_query: 'tree' } } },
    { type: 'text', text: 'Hi' },
  ] }
  it('keeps my photos (in order) and my words; only extra slots get new stock photos', async () => {
    const keep = vi.fn(async () => 'https://files.example/email-stock-new.jpg')
    const plain = vi.fn(async () => reply(newLayout))
    const r = await designEmail('Christmas', design, { search: null, plain, photos: { search: async () => [{ id: 1, preview: 'https://cdn.pixabay.com/1.jpg', source: 'https://pixabay.com/get/1.jpg', alt: '', photographer: 'p', page: 'https://pixabay.com/photos/1/', width: 1, height: 1 }], keep } },
      () => {}, { keepPhotos: true, keepWords: { subject: doc.subject, preheader: doc.preheader } })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const imgs = r.doc.design.blocks.flatMap(b => b.type === 'image' ? [b.image.url] : b.type === 'columns' ? [b.left.image?.url, b.right.image?.url] : [])
    expect(imgs).toEqual([PHOTO, PHOTO2, 'https://files.example/email-stock-new.jpg'])
    expect(keep).toHaveBeenCalledTimes(1)
    expect(r.doc.subject).toBe('Christmas hours')
    expect(r.doc.preheader).toBe('We close 24 Dec')
    expect(String((plain.mock.calls[0] as unknown[])[1])).toContain('KEEP THE WORDS')
    expect(String((plain.mock.calls[0] as unknown[])[1])).toContain('We close on 24 Dec.')
  })
  it('with both off, the new layout brings its own photos and words', async () => {
    const r = await designEmail('Christmas', design, { search: null, plain: async () => reply(newLayout), photos: null }, () => {}, { keepPhotos: false, keepWords: null })
    expect(r.ok && r.doc.subject).toBe('Ho ho ho')
    expect(r.ok && r.doc.design.blocks[1]).toMatchObject({ image: { url: '' } })
  })
  it('carryPhotos fills slots in reading order', () => {
    const into = sanitizeDesign({ blocks: [{ type: 'image', image: { url: '' } }, { type: 'text', text: 'x' }, { type: 'image', image: { url: '' } }, { type: 'image', image: { url: '' } }] })
    expect(carryPhotos(design, into).blocks.map(b => (b.type === 'image' ? b.image.url : '-'))).toEqual([PHOTO, '-', PHOTO2, ''])
  })
})

describe('undo / redo', () => {
  it('records, undoes, redoes, caps at 10 and clears redo on a new change', () => {
    let h = startHistory(0)
    for (let i = 1; i <= 12; i++) h = record(h, i)
    expect(h.past).toHaveLength(HISTORY_CAP)
    h = undo(undo(h))
    expect(h.present).toBe(10)
    h = redo(h)
    expect(h.present).toBe(11)
    h = record(h, 99)
    expect(h.future).toEqual([])
    expect(record(h, 99)).toBe(h)
    expect(replace(h, 100)).toMatchObject({ present: 100, past: h.past })
    expect(undo(startHistory(1))).toEqual(startHistory(1))
  })
})
