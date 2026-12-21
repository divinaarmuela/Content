import { NextResponse } from 'next/server'
import { withRequestCache } from '@/lib/db'
import { AuthzError, authzErrorResponse } from '@/app/lib/authz'
import { portalOwnerByToken } from '@/app/lib/portal-owner'
import { addComment, portalDatabase, portalDoc, portalDocList } from '@/app/lib/docs-share'

/**
 * THE CLIENT'S SHARED DOCS (stage 3). Token-bearer, like every /api/portal route; the client comes from the token,
 * never from the request, and every read asks docs-share-core's rules against fresh rows (unsharing is immediate).
 *   GET ?token=…            → { roots, all }               the Documents list
 *   GET ?token=…&id=<page>  → PortalDoc                    one page (404 unless shared with THIS client)
 *   GET ?token=…&db=<database> → PortalTable           a database in a shared page, read only, as text
 *   POST { token, id, body, parent_id?, block_id?, quote?, author_name?, client_key? } → { comment }
 */
export const dynamic = 'force-dynamic'

const fail = (e: unknown) => {
  const { error, status } = authzErrorResponse(e)
  if (status >= 500) console.error('[portal docs]', e)
  return NextResponse.json({ error: status >= 500 ? 'Something went wrong. Try again.' : error }, { status })
}

export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const u = new URL(req.url)
      const owner = await portalOwnerByToken(u.searchParams.get('token') ?? '')
      if (!owner) return NextResponse.json({ error: 'Invalid link' }, { status: 401 })
      const dbId = u.searchParams.get('db')
      if (dbId) {
        const t = await portalDatabase(owner.client.id, dbId)
        if (!t) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        return NextResponse.json(t, { headers: { 'cache-control': 'no-store' } })
      }
      const id = u.searchParams.get('id')
      if (!id) return NextResponse.json(await portalDocList(owner.client.id), { headers: { 'cache-control': 'no-store' } })
      const doc = await portalDoc(owner.client.id, id)
      if (!doc) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json(doc, { headers: { 'cache-control': 'no-store' } })
    } catch (e) { return fail(e) }
  })
}

export async function POST(req: Request) {
  return withRequestCache(async () => {
    try {
      const b = await req.json().catch(() => null)
      const owner = await portalOwnerByToken(String(b?.token ?? ''))
      if (!owner) return NextResponse.json({ error: 'Invalid link' }, { status: 401 })
      if (!b?.id) throw new AuthzError('Not found', 404)
      const comment = await addComment(String(b.id), {
        body: String(b.body ?? ''), parent_id: b.parent_id ? String(b.parent_id) : null, block_id: b.block_id ? String(b.block_id) : null,
        quote: b.quote ? String(b.quote) : null, internal: false, client_key: b.client_key ? String(b.client_key) : null,
      }, { kind: 'client', clientId: owner.client.id, clientName: owner.client.name, authorName: b.author_name ?? owner.contact?.name ?? null })
      return NextResponse.json({ comment })
    } catch (e) { return fail(e) }
  })
}
