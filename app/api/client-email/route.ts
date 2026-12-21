import { NextResponse } from 'next/server'
import { requireRole, authzErrorResponse, type TeamUser } from '@/app/lib/authz'
import {
  addContact, asDoc, deleteTemplate, designWithAi, editWithAi, getCampaign, listCampaigns, listTemplates, loadRecipients,
  renameTemplate, saveTemplate, sendChunk, sendTest, wordsWithAi,
} from '@/app/lib/client-email'
import { BATCH_CAP } from '@/app/lib/client-email-send-core'
import { sanitizeDesign } from '@/app/lib/email-design-core'
import type { OnStep } from '@/app/lib/email-ai-core'

/**
 * CLIENT EMAILS (the owner, 21 Dec 2026) — a super admin's only. GET: who it would go to, the emails already sent and
 * (with ?campaign=) one sent email. POST { action }: write (AI), contact (add an address to a client), test (to the
 * signed-in person only), send (one chunk of at most 50; the page drives the chunks).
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
    const [recipients, campaigns, templates] = await Promise.all([loadRecipients(), listCampaigns(), listTemplates()])
    return NextResponse.json({ recipients, campaigns, templates, me: { email: me.email, name: me.name } })
  } catch (e) { return fail(e) }
}

/** LIVE PROGRESS: one JSON object per line — {type:'step'} as the work happens, then {type:'result'|'error'}. */
function streamed(run: (on: OnStep) => Promise<{ ok: true } & Record<string, unknown> | { ok: false; error: string }>): Response {
  const enc = new TextEncoder()
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => { try { ctrl.enqueue(enc.encode(JSON.stringify(o) + '\n')) } catch { /* the page went away */ } }
      try {
        const r = await run(step => send({ type: 'step', step }))
        send(r.ok ? { ...r, type: 'result' } : { type: 'error', error: r.error })
      } catch (e) {
        send({ type: 'error', error: e instanceof Error ? e.message : 'It stopped' })
      } finally { ctrl.close() }
    },
  })
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
}

export async function POST(req: Request) {
  const me = await gate()
  if (me instanceof NextResponse) return me
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return fail(new Error('Bad request'), 400) }
  try {
    switch (body.action) {
      case 'design': {
        const brief = String(body.brief ?? '')
        const different = body.different ? sanitizeDesign(body.different) : null
        const kw = body.keepWords as { subject?: unknown; preheader?: unknown } | null | undefined
        const opts = {
          different, keepPhotos: body.keepPhotos !== false,
          keepWords: kw ? { subject: String(kw.subject ?? ''), preheader: String(kw.preheader ?? '') } : null,
        }
        if (!body.stream) {
          const r = await designWithAi(brief, opts)
          return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 502 })
        }
        return streamed(on => designWithAi(brief, opts, on))
      }
      case 'edit': {
        const current = asDoc(body.doc)
        const instruction = String(body.instruction ?? '')
        if (!body.stream) {
          const r = await editWithAi(current, instruction)
          return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 502 })
        }
        return streamed(on => editWithAi(current, instruction, on))
      }
      case 'words': {
        const r = await wordsWithAi(String(body.brief ?? ''), sanitizeDesign(body.design))
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 502 })
      }
      case 'template-save': {
        await saveTemplate(String(body.name ?? ''), sanitizeDesign(body.design), { id: me.id, name: me.name ?? null })
        return NextResponse.json({ templates: await listTemplates() })
      }
      case 'template-rename': {
        await renameTemplate(String(body.id ?? ''), String(body.name ?? ''))
        return NextResponse.json({ templates: await listTemplates() })
      }
      case 'template-delete': {
        await deleteTemplate(String(body.id ?? ''))
        return NextResponse.json({ templates: await listTemplates() })
      }
      case 'contact': {
        const r = await addContact(String(body.clientId ?? ''), String(body.name ?? ''), String(body.email ?? ''))
        return r.ok ? NextResponse.json({ ok: true, recipients: await loadRecipients() }) : NextResponse.json({ error: r.error }, { status: 400 })
      }
      case 'test': {
        if (!me.email) return fail(new Error('Your account has no email address'), 400)
        const s = (body.sample ?? {}) as Record<string, unknown>
        await sendTest(me.email, asDoc(body.doc), {
          firstName: String(s.firstName ?? ''), clientName: String(s.clientName ?? ''),
        })
        return NextResponse.json({ ok: true, to: me.email })
      }
      case 'send': {
        const targets = Array.isArray(body.targets) ? body.targets.slice(0, BATCH_CAP + 1) : []
        const chunk = await sendChunk({
          campaignId: String(body.campaignId ?? ''), doc: asDoc(body.doc),
          totalPlanned: Number(body.totalPlanned) || targets.length,
          targets: targets.map((t: Record<string, unknown>) => ({
            clientId: String(t.clientId ?? ''), clientName: String(t.clientName ?? ''), email: String(t.email ?? ''), firstName: String(t.firstName ?? ''),
          })),
          by: { id: me.id, name: me.name ?? null },
        })
        return NextResponse.json(chunk)
      }
      default: return fail(new Error('Unknown action'), 400)
    }
  } catch (e) { return fail(e, 400) }
}
