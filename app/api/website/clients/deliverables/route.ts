import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, ClientDeliverable, TeamUser, TeamUserClient } from '@/lib/db-types'
import { authzErrorResponse, requireRole } from '@/app/lib/authz'
import { accessibleClientIds } from '@/app/lib/production-access'
import { cleanDeliverablesPatch, deliverableRows, mayEditDeliverables, readDeliverables } from '@/app/lib/deliverables-core'

/**
 * THE DELIVERABLES SHEET (the owner, 17 Dec 2026) — the Clients page's second tab.
 *
 * GET   everyone on the team reads every client's row (never a client account: `requireRole('scheduler')` is the
 *       lowest TEAM role). Two reads, clients and the sheet, joined here.
 * PATCH one client's row: a super admin, or an account manager who is on that client. Checked here, on the server —
 *       the page greying a box out is only what it looks like.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  return withRequestCache(async () => {
    try {
      const me = await requireRole('scheduler')
      const mine = me.role === 'account_manager' ? await accessibleClientIds(me) : null
      const [clients, stored, links, team] = await Promise.all([
        table<Client>('clients').list(),
        table<ClientDeliverable>('client_deliverables').list(),
        table<TeamUserClient>('team_user_clients').list(),
        table<TeamUser>('team_users').list(),
      ])
      // ASSIGNED TO IS THE CLIENT'S OWN ACCOUNT MANAGERS (the owner, 17 Dec 2026: "can't we list from the AM in the
      // client page"), the same people the Clients tab shows: active account managers and super admins on the client
      const people = new Map(team.map(u => [u.id, u]))
      const managers = new Map<string, string[]>()
      for (const l of links) {
        const u = people.get(l.team_user_id)
        if (!u || u.active_status === false || !['account_manager', 'super_admin'].includes(String(u.role))) continue
        const list = managers.get(l.client_id) ?? []
        const name = String(u.name || u.email || '').trim()
        if (name && !list.includes(name)) list.push(name)
        managers.set(l.client_id, list)
      }
      const rows = deliverableRows(clients, stored, id => mayEditDeliverables(me.role, mine, id))
        .map(r => ({ ...r, managers: managers.get(r.client_id) ?? [] }))
      return NextResponse.json({ rows })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function PATCH(req: Request) {
  try {
    const me = await requireRole('account_manager')
    const body = (await req.json().catch(() => null)) as { client_id?: unknown; patch?: unknown } | null
    const clientId = typeof body?.client_id === 'string' ? body.client_id.trim() : ''
    if (!clientId) return NextResponse.json({ error: 'Which client?' }, { status: 400 })
    const mine = me.role === 'account_manager' ? await accessibleClientIds(me) : null
    if (!mayEditDeliverables(me.role, mine, clientId)) {
      return NextResponse.json({ error: 'Only a super admin or this client’s account manager can change this row' }, { status: 403 })
    }
    const checked = cleanDeliverablesPatch(body?.patch)
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
    const client = await table<Client>('clients').get(clientId)
    if (!client) return NextResponse.json({ error: 'That client is not here any more' }, { status: 404 })

    const saved = await table<ClientDeliverable>('client_deliverables').upsert({
      id: clientId, client_id: clientId, ...checked.patch, updated_by: me.id, updated_at: new Date().toISOString(),
    } as Partial<ClientDeliverable> & { id: string })
    return NextResponse.json({ row: readDeliverables(saved) })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}
