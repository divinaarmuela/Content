import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, SocialAccount } from '@/lib/db-types'
import { connectLinkFor } from '@/app/lib/social-connect'
import { syncSocialAccounts } from '@/app/lib/publish'
import { refreshClientAccountsHealth } from '@/app/lib/account-health'
import { connectLinkPath, isConnectable, isShareToken, parseFor, parseMeta, parseNetworks, parseOff, scopesFor, type ConnectedAccount } from '@/app/lib/connect-link-core'
import { needsReconnect, readStoredHealth } from '@/app/lib/account-health-core'

/**
 * THE CLIENT'S OWN CONNECT LINK — its three calls, token-authed, no Clerk.
 *
 * The token is the client's portal share token, the same credential the
 * portal link trusts; this route is deliberately absent from the middleware
 * matcher so it answers on any host with no session, exactly like /portal.
 *
 * What the token buys, and nothing more: the client's name, which networks
 * are connected (platform and handle — never a provider id or a token), a
 * sign-in URL for a network the manager ticked, and a re-read of the
 * provider's list after a sign-in. All of it is the client acting on their
 * own accounts.
 */

export const dynamic = 'force-dynamic'

/** WHO THE LINK IS FOR (15 Sep 2026): the `for=` contact, only when that
 *  person is on this client — anything else reads as the business. */
async function contactOnClient(clientId: string, id: string | null): Promise<string | null> {
  if (!id) return null
  const c = await table<{ id: string; client_id: string }>('client_contacts').get(id).catch(() => null)
  return c && c.client_id === clientId ? c.id : null
}

async function clientFor(token: string): Promise<Client | null> {
  if (!isShareToken(token)) return null
  return (await table<Client>('clients').list({ where: r => r.share_token === token, limit: 1 }))[0] ?? null
}

/** the check's verdict as the client's page reads it: expired, or soon */
function healthFacts(raw: unknown): Pick<ConnectedAccount, 'reconnect' | 'soon' | 'reason'> {
  const h = readStoredHealth(raw)
  return { reconnect: needsReconnect(h), soon: h?.level === 'watch', reason: h?.reason ?? null }
}

/** what the page draws: platform + handle, nothing a stranger could use */
async function connectedFor(clientId: string): Promise<ConnectedAccount[]> {
  const rows = await table<SocialAccount>('social_accounts').list({ by: { client_id: clientId } })
  return rows
    .filter(a => a.active !== false)
    .map(a => ({
      platform: String(a.platform), username: a.username ?? null, name: a.name ?? null,
      ...healthFacts((a as { health?: unknown }).health),
    }))
}

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  return withRequestCache(async () => {
    const { token } = await ctx.params
    const client = await clientFor(token)
    if (!client) return NextResponse.json({ error: 'This link is not valid' }, { status: 404 })
    return NextResponse.json({ client: client.name, connected: await connectedFor(client.id) })
  })
}

/** start the network's sign-in; the network sends the client back to this link */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  return withRequestCache(async () => {
    const { token } = await ctx.params
    const client = await clientFor(token)
    if (!client) return NextResponse.json({ error: 'This link is not valid' }, { status: 404 })
    const body = await req.json().catch(() => ({})) as { platform?: unknown; networks?: unknown; for?: unknown; off?: unknown; inbox?: unknown; meta?: unknown }
    if (!isConnectable(body.platform)) {
      return NextResponse.json({ error: 'That network cannot be connected here' }, { status: 400 })
    }
    // only a network the manager ticked — the link's own list, re-read here
    // rather than trusted from the button
    const allowed = parseNetworks(typeof body.networks === 'string' ? body.networks : null)
    if (!allowed.includes(body.platform)) {
      return NextResponse.json({ error: 'That network is not on this link' }, { status: 400 })
    }
    // who the link is for comes back with them, so the sync can tag the new account
    const forContact = await contactOnClient(client.id, parseFor(body.for))
    // what the link switched off (16 Oct 2026): those areas are left out of what Zernio asks the network for
    const off = parseOff(body.off, body.inbox)
    const link = await connectLinkFor(client.id, body.platform, { path: connectLinkPath(token, allowed, forContact, off, parseMeta(body.meta) && !forContact) }, { scopes: scopesFor(body.platform, off) })
    if ('error' in link) return NextResponse.json({ error: link.error }, { status: link.status })
    return NextResponse.json({ authUrl: link.authUrl })
  })
}

/** back from the network: re-read the provider's list into ours */
export async function PUT(req: Request, ctx: { params: Promise<{ token: string }> }) {
  return withRequestCache(async () => {
    const { token } = await ctx.params
    const client = await clientFor(token)
    if (!client) return NextResponse.json({ error: 'This link is not valid' }, { status: 404 })
    if (!client.social_profile_id) return NextResponse.json({ synced: 0, connected: [] })
    let synced = 0
    try {
      // a link made for one of the client's people: the accounts new in
      // this sync are theirs (15 Sep 2026)
      const forContact = await contactOnClient(client.id, parseFor(new URL(req.url).searchParams.get('for')))
      synced = await syncSocialAccounts(client.id, client.social_profile_id, { tagNewWith: forContact })
      // a reconnect is a token that works again: read the provider's verdict
      // now rather than showing "expired" until tomorrow's 7 am check
      await refreshClientAccountsHealth(client.id)
    } catch (e) {
      console.error('[connect-link] sync failed for', client.id, e)
    }
    return NextResponse.json({ synced, connected: await connectedFor(client.id) })
  })
}
