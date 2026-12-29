import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, ClientDeliverableFile } from '@/lib/db-types'
import { authzErrorResponse, requireRole } from '@/app/lib/authz'
import { cleanFileName, fileProblem, isOurUpload, sortFiles } from '@/app/lib/deliverable-files-core'
import { deleteStoredObject, headStoredObject, publicBase, r2Configured, signUpload } from '@/app/lib/storage'

/**
 * A CLIENT'S DELIVERABLE FILES (the owner, 29 Dec 2026) — the Deliverables tab on a client's own page.
 *
 * GET     everyone on the team reads (never a client: 'scheduler' is the lowest TEAM role).
 * POST    { step: 'sign', name, size, type }  → a presigned URL; the browser PUTs the bytes straight to R2
 *         { step: 'save', name, size, type, url } → the row, once the server has seen the file is really there
 * DELETE  ?file=<id> → the row and its bytes
 * Adding and removing: any super admin or account manager, for any client (the owner, 29 Dec 2026: "can any account
 * managers or super admin do this and upload it"), checked HERE — the page hiding a button is only what it looks like.
 */
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

async function mayEdit(_clientId: string) {
  const me = await requireRole('scheduler')
  return { me, edit: me.role === 'super_admin' || me.role === 'account_manager' }
}

export async function GET(_req: Request, { params }: Ctx) {
  return withRequestCache(async () => {
    try {
      const { id } = await params
      const { edit } = await mayEdit(id)
      const files = await table<ClientDeliverableFile>('client_deliverable_files').list({ by: { client_id: id } })
      return NextResponse.json({ files: sortFiles(files), can_edit: edit })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const { id } = await params
    const { me, edit } = await mayEdit(id)
    if (!edit) return NextResponse.json({ error: 'Only a super admin or an account manager can add files' }, { status: 403 })
    const client = await table<Client>('clients').get(id)
    if (!client) return NextResponse.json({ error: 'That client is not here any more' }, { status: 404 })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const name = cleanFileName(body?.name)
    const size = Number(body?.size)
    const type = typeof body?.type === 'string' && body.type ? body.type.slice(0, 120) : 'application/octet-stream'
    const files = table<ClientDeliverableFile>('client_deliverable_files')
    const already = (await files.list({ by: { client_id: id } })).length
    const why = fileProblem(name, size, already)
    if (why || !name) return NextResponse.json({ error: why ?? 'That file has no name' }, { status: 400 })

    if (body?.step === 'sign') {
      if (!r2Configured()) return NextResponse.json({ error: 'File storage is not set up' }, { status: 503 })
      const signed = await signUpload(`deliverable-${name}`, type, { expiresIn: 60 * 60 })
      return NextResponse.json({ signedUrl: signed.signedUrl, publicUrl: signed.publicUrl, contentType: type })
    }

    if (body?.step === 'save') {
      const url = body?.url
      if (!isOurUpload(url, publicBase())) return NextResponse.json({ error: 'That is not one of our uploads' }, { status: 400 })
      // the bytes must really be there before a row points at them
      const head = await headStoredObject(url)
      if (!head) return NextResponse.json({ error: 'The upload did not arrive. Try again' }, { status: 409 })
      const row = await files.insert({
        client_id: id, name, url, size: head.bytes ?? size, content_type: head.contentType ?? type,
        uploaded_by: me.id, uploaded_by_name: String(me.name || me.email || '').trim() || null,
        uploaded_at: new Date().toISOString(),
      } as Omit<ClientDeliverableFile, 'id'>)
      return NextResponse.json({ file: row })
    }

    return NextResponse.json({ error: 'Unknown step' }, { status: 400 })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const { id } = await params
    const { edit } = await mayEdit(id)
    if (!edit) return NextResponse.json({ error: 'Only a super admin or an account manager can remove files' }, { status: 403 })
    const fileId = new URL(req.url).searchParams.get('file') ?? ''
    const files = table<ClientDeliverableFile>('client_deliverable_files')
    const row = fileId ? await files.get(fileId) : null
    // a file of ANOTHER client is "not here", whoever asks
    if (!row || row.client_id !== id) return NextResponse.json({ error: 'That file is not here any more' }, { status: 404 })
    await files.remove(row.id)
    await deleteStoredObject(row.url)
    return NextResponse.json({ ok: true })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
}
