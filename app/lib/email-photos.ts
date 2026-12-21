import 'server-only'
import { createHash } from 'node:crypto'
import { putObject, r2Configured } from './storage'
import { isStockFile, parseStock, type Photo } from './email-photos-core'

/**
 * Pixabay search (PIXABAY_API_KEY). Its terms: results cached for 24 hours, and no permanent hotlinking — so a chosen
 * photo is downloaded here and stored in R2, and the email links our copy.
 */
const cache = new Map<string, { at: number; photos: Photo[] }>()
const DAY = 24 * 60 * 60_000
const KINDS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

export const stockConfigured = () => !!process.env.PIXABAY_API_KEY?.trim()

export async function searchStock(query: string): Promise<Photo[]> {
  const key = process.env.PIXABAY_API_KEY?.trim()
  if (!key) throw new Error('PIXABAY_API_KEY is not set')
  const q = query.trim().replace(/\s+/g, ' ').slice(0, 100).toLowerCase()
  if (!q) return []
  const hit = cache.get(q)
  if (hit && Date.now() - hit.at < DAY) return hit.photos
  const params = new URLSearchParams({ key, q, image_type: 'photo', safesearch: 'true', per_page: '18', orientation: 'horizontal' })
  const res = await fetch(`https://pixabay.com/api/?${params}`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`Pixabay answered ${res.status}`)
  const photos = parseStock(await res.json())
  cache.set(q, { at: Date.now(), photos })
  if (cache.size > 500) cache.delete(cache.keys().next().value!)
  return photos
}

/** Copy a chosen Pixabay photo into R2; our https address back. Only pixabay.com files, only real pictures, ≤ 8 MB. */
export async function keepStockPhoto(p: Pick<Photo, 'source'>): Promise<string> {
  if (!isStockFile(p.source)) throw new Error('Not a Pixabay photo')
  if (!r2Configured()) throw new Error('File storage is not configured')
  const res = await fetch(p.source, { signal: AbortSignal.timeout(20_000) })
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
  const ext = KINDS[type]
  if (!res.ok || !ext) throw new Error('The photo could not be downloaded')
  const bytes = Buffer.from(await res.arrayBuffer())
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new Error('The photo is too large')
  const name = createHash('sha1').update(bytes).digest('hex').slice(0, 24)
  const { publicUrl } = await putObject(`email-stock-${name}.${ext}`, bytes, type)
  return publicUrl
}
