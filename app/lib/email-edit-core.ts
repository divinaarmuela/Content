import { BLOCK_TYPES, sanitizeDesign, type Block, type BlockType, type Design, type Img } from './email-design-core'

/**
 * CHANGING A DESIGN THAT EXISTS (the owner, 21 Dec 2026: "using the same design that AI created, enhance it further
 * using AI … I told it to change the design but the image changed when I didn't tell it"). Pure.
 *
 * The AI is told to change only what was asked; this file makes sure of it: blocks it dropped without being asked
 * come back, pictures it swapped without being asked come back, and a redesign reuses the photos already chosen.
 */

// ---- the pictures in a design, in reading order ---------------------------------------------------------------

type Slot = { get: () => Img | null | undefined; set: (im: Img | null) => Block }
function slotsOf(b: Block): Slot[] {
  switch (b.type) {
    case 'image': return [{ get: () => b.image, set: im => ({ ...b, image: im ?? { url: '', alt: '' } }) }]
    case 'hero': return [{ get: () => b.image, set: im => ({ ...b, image: im }) }]
    case 'columns': return [
      { get: () => b.left.image, set: im => ({ ...b, left: { ...b.left, image: im } }) },
      { get: () => b.right.image, set: im => ({ ...b, right: { ...b.right, image: im } }) },
    ]
    default: return []
  }
}
export function photosOf(d: Design): Img[] {
  return d.blocks.flatMap(b => slotsOf(b).map(s => s.get()).filter((im): im is Img => !!im && !!im.url))
}
export const imageUrlsOf = (d: Design) => photosOf(d).map(im => im.url)
/** Is any picture slot waiting for a stock photo (empty, with a search)? */
export const wantsPhotos = (d: Design) => d.blocks.some(b => slotsOf(b).some(s => { const im = s.get(); return !!im && !im.url && !!im.query }))

/** "Keep my photos" on a redesign: the photos already chosen go, in order, into the new layout's picture slots; only
 *  slots left over are filled from stock photos afterwards. */
export function carryPhotos(from: Design, into: Design): Design {
  const queue = [...photosOf(from)]
  const blocks = into.blocks.map(b => {
    let out = b
    slotsOf(b).forEach((_, i) => {
      const slot = slotsOf(out)[i]
      const im = slot.get()
      if (!im || !queue.length) return
      const keep = queue.shift()!
      out = slot.set({ ...keep, alt: keep.alt || im.alt })
    })
    return out
  })
  return { ...into, blocks }
}

// ---- keeping an AI edit to what was asked ------------------------------------------------------------------------

const asksRemoval = (s: string) => /\b(remove|delete|drop|take (out|away)|get rid|without|fewer|shorter|cut)\b/i.test(s)
export const asksNewPhoto = (s: string) => /\b(photo|picture|image|pic|img|visual)s?\b/i.test(s)

/** Which edited block stands for each original one: same type, in order (an inserted block is skipped over). */
function matchBlocks(a: Block[], b: Block[]): (number | null)[] {
  const out: (number | null)[] = []
  let j = 0
  for (const blk of a) {
    let k = j
    while (k < b.length && b[k].type !== blk.type) k++
    if (k < b.length) { out.push(k); j = k + 1 } else out.push(null)
  }
  return out
}

/**
 * The AI's edited design, held to the instruction:
 * - a block it dropped comes back where it was, unless the instruction asked for something to go;
 * - a picture it changed goes back to the original, unless the instruction is about a picture AND the AI asked for a
 *   new one (an empty slot with a stock search, filled afterwards).
 */
export function guardEdit(original: Design, edited: Design, instruction: string): Design {
  const map = matchBlocks(original.blocks, edited.blocks)
  const photoAsked = asksNewPhoto(instruction)
  const blocks = [...edited.blocks]
  // pictures first, on the matched pairs
  map.forEach((k, i) => {
    if (k == null) return
    const o = original.blocks[i]
    let e = blocks[k]
    slotsOf(o).forEach((os, n) => {
      const was = os.get()
      if (!was?.url) return
      const es = slotsOf(e)[n]
      const now = es?.get()
      if (now?.url === was.url) return
      if (photoAsked && now && !now.url && now.query) return // a new photo, asked for
      e = es.set(now ? { ...was, alt: now.alt || was.alt, ...(now.link ? { link: now.link } : {}) } : was)
    })
    blocks[k] = e
  })
  if (!asksRemoval(instruction)) {
    // put back each dropped block, just after the block that came before it
    let inserted = 0
    map.forEach((k, i) => {
      if (k != null) return
      const prev = map.slice(0, i).reverse().find(x => x != null)
      const at = (prev == null ? 0 : (prev as number) + 1) + inserted
      blocks.splice(at, 0, original.blocks[i])
      inserted++
    })
  }
  return sanitizeDesign({ theme: edited.theme, blocks })
}

// ---- "What changed", in plain words ----------------------------------------------------------------------------

const LABEL = Object.fromEntries(BLOCK_TYPES.map(b => [b.type, b.label])) as Record<BlockType, string>
const quote = (s: string) => `‘${s.length > 40 ? `${s.slice(0, 38)}…` : s}’`
function nameOf(b: Block): string {
  const t = (b as { heading?: string }).heading || (b as { label?: string }).label || (b as { text?: string }).text || ''
  return t ? `${LABEL[b.type].toLowerCase()} ${quote(t.split('\n')[0])}` : LABEL[b.type].toLowerCase()
}
const COLOUR_NAMES: [string, string][] = [['accent', 'Accent colour'], ['background', 'Card colour'], ['page', 'Background colour'], ['text', 'Text colour']]

export function describeChanges(a: Design, b: Design): string[] {
  const out: string[] = []
  for (const [k, label] of COLOUR_NAMES) if (a.theme[k as keyof typeof a.theme] !== b.theme[k as keyof typeof b.theme]) out.push(`${label} → ${b.theme[k as keyof typeof b.theme]}`)
  if (a.theme.font !== b.theme.font) out.push('Font changed')
  if (a.theme.corners !== b.theme.corners) out.push(`Corners → ${b.theme.corners}`)
  const map = matchBlocks(a.blocks, b.blocks)
  const used = new Set(map.filter((x): x is number => x != null))
  map.forEach((k, i) => { if (k == null) out.push(`Removed the ${nameOf(a.blocks[i])}`) })
  b.blocks.forEach((blk, k) => { if (!used.has(k)) out.push(`Added a ${nameOf(blk)}`) })
  let moved = false
  map.forEach((k, i) => {
    if (k == null) return
    const x = a.blocks[i], y = b.blocks[k]
    if (JSON.stringify(x) === JSON.stringify(y)) return
    const xi = slotsOf(x).map(s => s.get()?.url ?? ''), yi = slotsOf(y).map(s => s.get()?.url ?? '')
    if (xi.join() !== yi.join()) out.push(`New photo in the ${LABEL[x.type].toLowerCase()}`)
    const strip = (v: Block) => JSON.stringify({ ...v, image: undefined, left: undefined, right: undefined })
    const words = (v: Block) => JSON.stringify([(v as { heading?: string }).heading, (v as { subheading?: string }).subheading, (v as { text?: string }).text, (v as { label?: string }).label, (v as { items?: string[] }).items, (v as { cite?: string }).cite])
    if (x.type === 'button' && y.type === 'button' && x.url !== y.url) out.push('Button link changed')
    if ((x as { bg?: string }).bg !== (y as { bg?: string }).bg) out.push(`${LABEL[x.type]} background → ${(y as { bg?: string }).bg || 'none'}`)
    if (words(x) !== words(y) || (x.type === 'columns' && JSON.stringify([x.left.heading, x.left.text, x.right.heading, x.right.text]) !== JSON.stringify(y.type === 'columns' ? [y.left.heading, y.left.text, y.right.heading, y.right.text] : []))) {
      out.push(`Reworded the ${LABEL[x.type].toLowerCase()}`)
    } else if (strip(x) !== strip(y) && !(x.type === 'button' && y.type === 'button' && x.url !== y.url) && (x as { bg?: string }).bg === (y as { bg?: string }).bg) {
      out.push(`Restyled the ${LABEL[x.type].toLowerCase()}`)
    }
    if (k !== i) moved = true
  })
  if (moved && !out.some(s => s.startsWith('Added') || s.startsWith('Removed'))) out.push('Blocks reordered')
  return out.length ? out : ['Nothing changed']
}

// ---- undo / redo ---------------------------------------------------------------------------------------------

export interface History<T> { past: T[]; present: T; future: T[] }
export const HISTORY_CAP = 10
export const startHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] })
/** A new state: the old one goes on the undo stack (at most 10), redo is cleared. The same state again is ignored. */
export function record<T>(h: History<T>, next: T): History<T> {
  if (JSON.stringify(next) === JSON.stringify(h.present)) return h
  return { past: [...h.past, h.present].slice(-HISTORY_CAP), present: next, future: [] }
}
/** Replace the present without a new undo step (typing in the same field a moment later). */
export const replace = <T,>(h: History<T>, next: T): History<T> => ({ ...h, present: next })
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h
  return { past: [...h.past, h.present].slice(-HISTORY_CAP), present: h.future[0], future: h.future.slice(1) }
}

// ---- the AI's brief for an edit ---------------------------------------------------------------------------------

/** Does this instruction need the web (facts, trends, inspiration)? Otherwise a plain call is quicker. */
export const needsWeb = (s: string) => /\b(latest|current|today|this year|news|trend\w*|inspir\w*|ideas?|examples?|like (the|a|an)\b|research|look up|find out|what'?s on)\b/i.test(s)

export const EDIT_SYSTEM = `You edit an existing marketing email for MD Media. You are given the CURRENT design as JSON and ONE instruction.
Change ONLY what the instruction asks. Everything else — every other block, the order, colours, words, picture addresses and links — must come back exactly as it was, character for character.
You may add, change or remove blocks only where the instruction asks for it.
Picture addresses: keep every existing "url" exactly. Only if the instruction asks for a different or new photo for a block, set that picture's "url" to "" and give "photo_query" (3–6 words for a stock photo search). Never write a picture address yourself.
Return ONLY the full JSON object, no prose, no fences, in the same shape you were given:
{"subject": "", "preheader": "", "theme": {...}, "blocks": [...]}`
