/**
 * IMPORT THE RECOVERED WIX BLOG POSTS into the Journal's CMS table (owner-approved, 21 Dec 2026).
 * The posts and where they came from: app/journal/recoveredPosts.ts.
 *
 *   npx jiti scripts/import-wix-posts.ts            # dry run: says what it would do, writes nothing
 *   npx jiti scripts/import-wix-posts.ts --write    # copy each cover into R2, then insert the posts
 *
 * IDEMPOTENT: a slug already in `journal_posts` (or already claimed in /mdm/uniq) is skipped, never overwritten,
 * so edits made in the CMS survive a re-run. Each new row first claims its slug with a conditional PUT on
 * /mdm/uniq/journal_posts/slug/<slug> — the same pointer lib/db.ts keeps — so two runs cannot insert it twice.
 * Covers go to R2 at a fixed key (journal/wix/<slug>.<ext>), so a re-run overwrites the same object, never a copy.
 * Run it BEFORE deploying the /post/* redirects in next.config.ts, or those redirects land on a 404.
 */
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { recoveredWixPosts } from '../app/journal/recoveredPosts'

const WRITE = process.argv.includes('--write')
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/)
  .filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] }))
const DB = String(env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || '').replace(/\/$/, '')
if (!DB) { console.error('Missing NEXT_PUBLIC_FIREBASE_DATABASE_URL in .env.local'); process.exit(1) }
const R2 = { bucket: env.R2_BUCKET, account: env.R2_ACCOUNT_ID, key: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY, base: env.R2_PUBLIC_BASE_URL }
if (WRITE && !(R2.bucket && R2.account && R2.key && R2.secret && R2.base)) { console.error('R2 is not configured in .env.local'); process.exit(1) }

async function main() {
  const rows = ((await (await fetch(`${DB}/mdm/tables/journal_posts.json`)).json()) ?? {}) as Record<string, { slug?: string; sort_order?: number }>
  const have = new Set(Object.values(rows).map(r => r.slug))
  let sort = Math.max(0, ...Object.values(rows).map(r => Number(r.sort_order) || 0))
  const s3 = WRITE ? new S3Client({
    region: 'auto', endpoint: `https://${R2.account}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2.key!, secretAccessKey: R2.secret! },
  }) : null

  for (const p of recoveredWixPosts) {
    if (have.has(p.slug)) { console.log(`skip   ${p.slug} (already in journal_posts)`); continue }
    if (!WRITE) { console.log(`would  ${p.slug}  ${p.publishedAt}  cover ← ${p.wixCover}`); continue }

    // the cover: from Wix into our own storage
    let cover = ''
    const res = await fetch(p.wixCover)
    if (res.ok) {
      const ext = (p.wixCover.match(/\.(jpe?g|png|webp)$/i)?.[1] ?? 'jpg').toLowerCase()
      const key = `journal/wix/${p.slug}.${ext}`
      await s3!.send(new PutObjectCommand({
        Bucket: R2.bucket!, Key: key, Body: Buffer.from(await res.arrayBuffer()),
        ContentType: res.headers.get('content-type') ?? `image/${ext === 'jpg' ? 'jpeg' : ext}`,
        CacheControl: 'public, max-age=31536000, immutable',
      }))
      cover = `${R2.base!.replace(/\/$/, '')}/${key}`
    } else {
      console.warn(`  cover for ${p.slug} did not load from Wix (${res.status}); posting without one`)
    }

    // claim the slug, then write the row
    const id = randomUUID()
    const claim = await fetch(`${DB}/mdm/uniq/journal_posts/slug/${p.slug}.json`, {
      method: 'PUT', headers: { 'if-match': 'null_etag' }, body: JSON.stringify(id),
    })
    if (!claim.ok) { console.log(`skip   ${p.slug} (slug already claimed: ${claim.status})`); continue }
    const now = new Date().toISOString()
    sort += 10
    const row = {
      id, created_at: now, updated_at: now,
      slug: p.slug, title: p.title, standfirst: p.standfirst, category: p.category, cover_url: cover,
      read_mins: p.readMins, published_at: p.publishedAt, featured: false, sections: p.sections,
      sort_order: sort, published: true,
    }
    const put = await fetch(`${DB}/mdm/tables/journal_posts/${id}.json`, { method: 'PUT', body: JSON.stringify(row) })
    if (!put.ok) throw new Error(`write journal_posts/${id}: ${put.status} ${await put.text()}`)
    console.log(`added  ${p.slug}`)
  }
  if (!WRITE) console.log('\nDry run. Add --write to import. Then revalidate the Journal (or wait 5 minutes).')
}

main().catch(e => { console.error(e); process.exit(1) })
