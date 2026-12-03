import 'server-only'
import { table } from '@/lib/db'
import type { Client, ContentItem, SocialAccount, SocialPost } from '@/lib/db-types'
import { accessibleClientIds } from './production-access'
import { clientCommentRows, coverOf, type ClientCommentRow, type CommentIn, type PostCard, type PostIn } from './client-comments-core'
import type { TeamUser } from './authz'

/**
 * The clients' comments on posts, newest first, for the people who may read them — ONE loader, so the Comments view
 * and its PDF (3 Dec 2026) list exactly the same rows. Each person sees their own clients (`accessibleClientIds`).
 * `posts` is what the PDF's post cards say beyond a comment row: the post's words, its networks and its picture.
 */
export async function loadClientCommentRows(user: TeamUser): Promise<{
  rows: ClientCommentRow[]
  clientName: (id: string) => string | undefined
  posts: Map<string, PostCard & { cover: string | null }>
}> {
  const [comments, posts, clients, items, accounts, mine] = await Promise.all([
    table<CommentIn>('post_comments').list({ where: r => r.author_role === 'client', fresh: true }),
    table<SocialPost>('social_posts').list(),
    table<Client>('clients').list(),
    table<ContentItem>('content_items').list(),
    table<SocialAccount>('social_accounts').list().catch(() => [] as SocialAccount[]),
    accessibleClientIds(user),
  ])
  const clientName = new Map(clients.map(c => [c.id, String(c.name ?? '')]))
  const itemTitle = new Map(items.map(i => [i.id, String((i as { title?: string | null }).title ?? '')]))
  const rows = clientCommentRows({
    comments, posts: posts as unknown as PostIn[],
    clientName: id => clientName.get(id), itemTitle: id => itemTitle.get(id),
    allowed: mine === null ? null : new Set(mine),
  })
  const platformOf = new Map(accounts.map(a => [a.id, String(a.platform ?? '')]))
  const wanted = new Set(rows.map(r => r.post_id))
  const cards = new Map<string, PostCard & { cover: string | null }>()
  for (const p of posts) {
    if (!wanted.has(p.id)) continue
    const row = p as unknown as { caption?: string | null; channels?: string[] | null; slides?: unknown }
    cards.set(p.id, {
      caption: String(row.caption ?? ''),
      platforms: [...new Set((row.channels ?? []).map(id => platformOf.get(id) ?? '').filter(Boolean))],
      cover: coverOf(row.slides),
      thumb: null,
    })
  }
  return { rows, clientName: id => clientName.get(id), posts: cards }
}

/**
 * A small JPEG of each post's picture, for the PDF. The site's own small-copy route (/api/img) hands back a shrunk
 * WebP; pdfkit reads JPEG and PNG, so it is turned into a JPEG here. Best effort and bounded: a picture that will not
 * come in a few seconds is left out, and the card simply has no picture.
 */
export async function withThumbs<T extends PostCard & { cover: string | null }>(cards: Map<string, T>, origin: string, max = 40): Promise<Map<string, T>> {
  const todo = [...cards.entries()].filter(([, c]) => c.cover).slice(0, max)
  const sharp = (await import('sharp')).default
  const one = async ([id, card]: [string, T]) => {
    try {
      const res = await fetch(`${origin}/api/img?u=${encodeURIComponent(card.cover!)}&w=640`, { signal: AbortSignal.timeout(8000) })
      if (!res.ok) return
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.byteLength > 12_000_000) return // the original came back unshrunk and is too big to put in a document
      card.thumb = await sharp(buf, { failOn: 'none' }).rotate().resize({ width: 220, height: 276, fit: 'cover' }).jpeg({ quality: 76 }).toBuffer()
      cards.set(id, card)
    } catch { /* no picture on this card */ }
  }
  // six at a time, so a long export does not open forty connections at once
  for (let i = 0; i < todo.length; i += 6) await Promise.all(todo.slice(i, i + 6).map(one))
  return cards
}
