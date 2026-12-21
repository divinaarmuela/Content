import type { Design, Img } from './email-design-core'

/**
 * STOCK PHOTOS FOR CLIENT EMAILS (the owner, 21 Dec 2026: "let it find images online"). Licensed only: Pixabay
 * (free for commercial use, no attribution needed) — never pictures lifted from Google or any page. Pixabay's terms
 * forbid hotlinking for good, so a CHOSEN photo is copied into our own storage (R2) and the email links our copy; only
 * the picker's search results show Pixabay's own preview addresses. The AI gives a slot a `query`; the app fills it
 * with the top result. Pure: the search and the copy are handed in.
 */

export interface Photo {
  id: number
  /** shown in the picker only (Pixabay allows temporary display) */
  preview: string
  /** the file we copy into R2 when the photo is chosen */
  source: string
  alt: string
  photographer: string
  page: string
  width: number
  height: number
}

const PIXABAY_FILE = /^https:\/\/(cdn\.)?pixabay\.com\//
const PIXABAY_PAGE = /^https:\/\/(www\.)?pixabay\.com\//
export const isStockFile = (u: string) => PIXABAY_FILE.test(u)

/** Pixabay's /api answer → our photos: https pixabay.com files only, anything else is dropped. */
export function parseStock(json: unknown): Photo[] {
  const hits = (json as { hits?: unknown })?.hits
  if (!Array.isArray(hits)) return []
  const out: Photo[] = []
  for (const h of hits as Record<string, unknown>[]) {
    const source = String(h?.largeImageURL ?? h?.webformatURL ?? '')
    const preview = String(h?.webformatURL ?? h?.previewURL ?? source)
    if (!isStockFile(source) || !isStockFile(preview)) continue
    const page = String(h.pageURL ?? '')
    out.push({
      id: Number(h.id) || 0, source, preview,
      alt: String(h.tags ?? '').slice(0, 200),
      photographer: String(h.user ?? '').slice(0, 120),
      page: PIXABAY_PAGE.test(page) ? page : 'https://pixabay.com/',
      width: Number(h.imageWidth) || 0, height: Number(h.imageHeight) || 0,
    })
  }
  return out
}

/** A chosen photo laid into a slot: OUR copy's address, the slot's own words kept, the credit kept for our records. */
export function photoInto(slot: Img, p: Photo, ourUrl: string): Img {
  return { ...slot, url: ourUrl, alt: slot.alt || p.alt, credit: { photographer: p.photographer, page: p.page } }
}

export interface StockDeps {
  search(q: string): Promise<Photo[]>
  /** copy the photo into our storage; resolves to our https address */
  keep(p: Photo): Promise<string>
}

/**
 * Every EMPTY slot that has a query gets the top result for it, copied into our storage. A slot that already has a
 * picture is left alone; a search or copy that fails leaves the slot empty — "Picture needed", sending stays blocked.
 */
export async function fillPhotos(design: Design, deps: StockDeps): Promise<{ design: Design; filled: number }> {
  const searches = new Map<string, Promise<Photo[]>>()
  const used = new Set<number>()
  let filled = 0
  const fill = async (im: Img | null | undefined): Promise<Img | null | undefined> => {
    if (!im || im.url || !im.query) return im
    if (!searches.has(im.query)) searches.set(im.query, deps.search(im.query).catch(() => []))
    const p = (await searches.get(im.query)!).find(r => !used.has(r.id)) // two slots, same search: different photos
    if (!p) return im
    used.add(p.id)
    try {
      const url = await deps.keep(p)
      filled++
      return photoInto(im, p, url)
    } catch { return im }
  }
  const blocks = []
  for (const b of design.blocks) {
    if (b.type === 'image') blocks.push({ ...b, image: (await fill(b.image))! })
    else if (b.type === 'hero') blocks.push({ ...b, image: (await fill(b.image)) ?? null })
    else if (b.type === 'columns') blocks.push({ ...b, left: { ...b.left, image: (await fill(b.left.image)) ?? null }, right: { ...b.right, image: (await fill(b.right.image)) ?? null } })
    else blocks.push(b)
  }
  return { design: { ...design, blocks }, filled }
}

export const PHOTOS_NOT_SET_UP = 'Photo search isn’t set up yet — ask an admin to add the Pixabay key'
