import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse, type TeamUser } from '@/app/lib/authz'
import {
  addContact, asContent, asLook, getCampaign, listCampaigns, loadRecipients, sendChunk, sendTest, writeWithAi,
} from '@/app/lib/client-email'
import { BATCH_CAP } from '@/app/lib/client-email-send-core'

/**
 * CLIENT EMAILS (the owner, 21 Dec 2026) — a super admin's only. GET: who it would go to, the emails already sent and
 * (with ?campaign=) one sent email. POST { action }: write (AI), contact (add an address to a client), test (to the
 * signed-in person only), send (one chunk of at most 200; the page drives the chunks).
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function gate(): Promise<TeamUser | NextResponse> {
  try { return await requireRole('super_admin') } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}
const fail = (e: unknown, status = 500) => NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status })

export async function GET(req: Request) {
  const me = await gate()
  if (me instanceof NextResponse) return me
  try {
    const id = new URL(req.url).searchParams.get('campaign')
    if (id) {
      const c = await getCampaign(id)
      return c ? NextResponse.json({ campaign: c }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const [recipients, campaigns] = await Promise.all([loadRecipients(), listCampaigns()])
    return NextResponse.json({ recipients, campaigns, me: { email: me.email, name: me.name } })
  } catch (e) { return fail(e) }
}

export async function POST(req: Request) {
  const me = await gate()
  if (me instanceof NextResponse) return me
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return fail(new Error('Bad request'), 400) }
  try {
    switch (body.action) {
      case 'write': {
        const r = await writeWithAi(String(body.brief ?? ''))
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 502 })
      }
      case 'contact': {
        const r = await addContact(String(body.clientId ?? ''), String(body.name ?? ''), String(body.email ?? ''))
        return r.ok ? NextResponse.json({ ok: true, recipients: await loadRecipients() }) : NextResponse.json({ error: r.error }, { status: 400 })
      }
      case 'test': {
        if (!me.email) return fail(new Error('Your account has no email address'), 400)
        const s = (body.sample ?? {}) as Record<string, unknown>
        await sendTest(me.email, asContent(body.content), asLook(body.look), {
          firstName: String(s.firstName ?? ''), clientName: String(s.clientName ?? ''),
        })
        return NextResponse.json({ ok: true, to: me.email })
      }
      case 'send': {
        const targets = Array.isArray(body.targets) ? body.targets.slice(0, BATCH_CAP + 1) : []
        const results = await sendChunk({
          campaignId: String(body.campaignId ?? ''), content: asContent(body.content), look: asLook(body.look),
          totalPlanned: Number(body.totalPlanned) || targets.length,
          targets: targets.map((t: Record<string, unknown>) => ({
            clientId: String(t.clientId ?? ''), clientName: String(t.clientName ?? ''), email: String(t.email ?? ''), firstName: String(t.firstName ?? ''),
          })),
          by: { id: me.id, name: me.name ?? null },
        })
        return NextResponse.json({ results })
      }
      default: return fail(new Error('Unknown action'), 400)
    }
  } catch (e) { return fail(e, 400) }
}
