import { NextRequest, NextResponse } from 'next/server'
import { table } from '@/lib/db'
import type { Client } from '@/lib/db-types'
import { isShareToken } from '@/app/lib/connect-link-core'
import { mdAppReady, statusFor } from '@/app/lib/md-app'
import { mdAppDialogUrl, signMdAppState } from '@/app/lib/md-app-core'

/**
 * THE CLIENT CONNECTS META THEMSELVES (the owner, 4 Dec 2026: "how to create this link for connection"). Ten clients
 * were connected through one team member's Facebook; the rest are not under it, so the client (or whoever runs their
 * Page) has to say yes. GET /api/connect/<their portal token>/meta sends them to Facebook's own screen; they come back
 * to /connect/<token>/meta. Token-authed like the rest of /api/connect: no Clerk, any host.
 *
 * ONE GUARD: a client whose Meta accounts are already ticked is not connected again from a link. The link is a
 * address anyone holding it can open, and a second sign-in would replace the connection the reports are reading.
 */
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  const page = (done: string) => NextResponse.redirect(new URL(`/connect/${encodeURIComponent(token)}/meta?done=${done}`, req.url), 302)
  if (!isShareToken(token)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const client = (await table<Client>('clients').list({ where: r => r.share_token === token, limit: 1 }))[0]
  if (!client) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const ready = mdAppReady()
  if (!ready.ok) return page('error')
  const now = await statusFor(client.id)
  if (now.connection && now.assets.some(a => a.picked && a.kind !== 'ad_account')) return page('already')
  // THE CONNECTION THAT DOES NOT EXPIRE, BY DEFAULT (the owner, 4 Dec 2026: "but this is the business one that doesn't
  // expire, right?"). Meta has two kinds. A BUSINESS connection belongs to the client's business portfolio and never
  // lapses (proven on eight clients today). A PERSON'S login lapses 90 days after that person last signed in, and the
  // link first used that one. The link now asks for the business kind; `?kind=person` is the way through for a client
  // whose Page is not in a business portfolio, who cannot finish Facebook's business screen.
  const person = req.nextUrl.searchParams.get('kind') === 'person' && !!ready.env.adsConfigId
  const state = signMdAppState({ clientId: client.id, userId: 'client-link', now: Date.now(), link: true, ...(person ? { kind: 'ads' as const } : {}) }, ready.env.appSecret)
  return NextResponse.redirect(mdAppDialogUrl({ appId: ready.env.appId, configId: person ? ready.env.adsConfigId! : ready.env.configId, redirectUri: ready.env.redirectUri, state }), 302)
}
