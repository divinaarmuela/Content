import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { Client, ClientBrand } from '@/lib/db-types'
import { requireRole, authzErrorResponse, roleSatisfies } from '../../../../lib/authz'
import { headStoredObject, publicBase, signUpload } from '@/app/lib/storage'
import { addClientBrandFile } from '../../../../lib/brand-assets'
import { inngest } from '../../../../inngest/client'
import { mirrorBrandDoc } from '../../../../lib/gdrive-mirror'
import { normaliseProfile, toScanShape } from '../../../../lib/brand-profile-core'

/**
 * Brand guidelines per client.
 *
 * The browser uploads the PDF straight to storage with a signed URL (the
 * server never carries the bytes twice), then asks for a scan. The scan
 * itself runs as a BACKGROUND JOB: a real guidelines document is 60 image
 * heavy pages, chunked into several model calls, which is minutes of work —
 * far past any serverless request budget. Progress streams to the panel over
 * realtime and the profile appears when it lands.
 *
 * Extraction is paid once per document; everything downstream reads the
 * stored JSON, never the PDF again.
 */

/** Storage takes 5TB objects; this is only a sanity bound. Print masters run
 *  to hundreds of megabytes and are exactly what clients send. */
const MAX_PDF_BYTES = 2 * 1024 * 1024 * 1024

/**
 * LOGOS AND BRAND FILES (28 Sep 2026: Karly, "Mgmt have provided some new logos and assets that I need to ensure
 * designers and editors have access to"). Uploaded straight to storage like the guidelines PDF, then listed on the
 * profile's logo files, which every card's Brand tab shows. Pictures, vector and design files, PDFs, fonts and zips.
 */
const MAX_ASSET_BYTES = 1024 * 1024 * 1024
const BRAND_ASSET_EXT = /\.(png|jpe?g|webp|gif|svg|avif|heic|pdf|ai|eps|psd|indd|fig|sketch|zip|otf|ttf|woff2?|mp4|mov)$/i

/** an address in our own storage, with nothing tacked on */
const isOurs = (url: string): boolean => {
  const base = publicBase()?.replace(/\/$/, '')
  return !!base && url.startsWith(`${base}/`) && !/[?#]/.test(url)
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    // scheduler+: everyone producing or captioning for a client needs the
    // brand guide — schedulers write captions in the brand voice
    const user = await requireRole('scheduler')
    const { id } = await params
    const [data, client] = await Promise.all([
      table<ClientBrand>('client_brand').get(id),
      table<Client>('clients').get(id),
    ])
    return NextResponse.json({
      // the team's edited profile is the truth once it exists; the raw scan
      // only until then. Served in the scan's shape so every existing reader
      // (production brand card, portal theme) sees the edits at once.
      profile: client?.brand_profile
        ? toScanShape(normaliseProfile(client.brand_profile))
        : data?.profile ?? null,
      docs: data?.docs ?? [],
      updated_at: data?.updated_at ?? null,
      // a scan running right now, so reopening the tab shows it rather than
      // an idle page that looks like nothing happened
      scan: data?.scan_status
        ? (() => {
            // a scanning row with no heartbeat for 30 minutes is a dead job —
            // report it failed so the page never spins forever
            const running = data.scan_status === 'scanning' || data.scan_status === 'queued'
            const stale = running && data.updated_at
              && Date.now() - new Date(data.updated_at).getTime() > 30 * 60_000
            return stale
              ? { status: 'failed', done: 0, total: 1, message: 'The scan stalled — upload the PDF again.' }
              : {
                  status: data.scan_status,
                  done: data.scan_done ?? 0,
                  total: data.scan_total ?? 1,
                  message: data.scan_message ?? null,
                }
          })()
        : null,
      can_manage: roleSatisfies(user.role, 'account_manager'),
    })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    // ANYONE ON THE TEAM MAY ADD FILES (the owner, 23 Dec 2026: "allow anyone to update the files there which goes
    // through the ai scan"): an editor or designer adds a logo or the guidelines PDF from their page's Brand tab.
    // Adding is all this route does for them. A scan only fills what is empty, and changing or removing anything on
    // the profile is still an account manager's (brand/profile PATCH) and starting over a super admin's (DELETE).
    const user = await requireRole('scheduler')
    const { id } = await params
    const body = await req.json().catch(() => ({}))

    // ── sign: a URL the browser can PUT the PDF to ──
    if (body?.action === 'sign') {
      if (body?.type !== 'application/pdf') {
        return NextResponse.json({ error: 'Brand guidelines must be a PDF' }, { status: 415 })
      }
      if ((body?.size ?? 0) > MAX_PDF_BYTES) {
        return NextResponse.json({ error: 'That file is over 2GB.' }, { status: 413 })
      }
      const signed = await signUpload(String(body?.name ?? 'brand.pdf'), 'application/pdf')
      return NextResponse.json(signed)
    }

    // ── sign an asset: a logo or brand file for the profile's file list ──
    if (body?.action === 'sign_asset') {
      const name = String(body?.name ?? '').trim()
      if (!BRAND_ASSET_EXT.test(name)) {
        return NextResponse.json({ error: `${name || 'That file'} is not a logo or brand file — pictures, SVG, PDF, AI, EPS, PSD, fonts or a zip` }, { status: 415 })
      }
      if ((Number(body?.size) || 0) > MAX_ASSET_BYTES) {
        return NextResponse.json({ error: `${name} is over 1GB.` }, { status: 413 })
      }
      const signed = await signUpload(name, String(body?.type || 'application/octet-stream'))
      return NextResponse.json(signed)
    }

    // ── add files: the uploaded logos and brand files go onto the profile's file list ──
    if (body?.action === 'add_files') {
      const asked = (Array.isArray(body?.files) ? body.files as unknown[] : []).slice(0, 20)
        .map(f => ({ name: String((f as { name?: unknown })?.name ?? '').trim().slice(0, 200), url: String((f as { url?: unknown })?.url ?? '') }))
      if (asked.length === 0) return NextResponse.json({ error: 'No files to add' }, { status: 400 })
      let added = 0
      for (const f of asked) {
        // only a file in OUR storage, of a kind we take, and only once it is really there
        if (!isOurs(f.url) || !BRAND_ASSET_EXT.test(f.name)) return NextResponse.json({ error: `${f.name || 'That file'} was not uploaded here` }, { status: 400 })
        if (!await headStoredObject(f.url)) return NextResponse.json({ error: `${f.name} did not finish uploading. Please add it again.` }, { status: 409 })
        const res = await addClientBrandFile(id, f, user.email, 'team')
        if (!res.ok) return NextResponse.json({ error: res.error }, { status: 409 })
        if (res.added) added++
      }
      return NextResponse.json({ added })
    }

    // ── scan: hand the uploaded PDF to the background job ──
    if (body?.action === 'scan') {
      const url = String(body?.url ?? '')
      const filename = String(body?.filename ?? 'brand.pdf')
      // the job fetches this address, so it must be the PDF that was just uploaded, nothing else
      if (!isOurs(url)) {
        return NextResponse.json({ error: 'No uploaded document to scan' }, { status: 400 })
      }

      // mark it before dispatching, so the panel shows a scan in flight even
      // if the person navigates away a second later
      await table<ClientBrand>('client_brand').upsert({
        client_id: id, scan_status: 'queued', scan_done: 0, scan_total: 1,
        scan_message: null,
      })

      await inngest.send({
        name: 'app/brand.scan.requested',
        data: { clientId: id, url, filename, by: user.email },
      })

      // the document itself belongs in the client's `_Brand` folder — this is
      // the first point the server knows it exists and is uploaded (the sign
      // step above knows only a name and a size)
      mirrorBrandDoc(id, url, filename)

      // 202: accepted, not finished. The panel watches the brand channel and
      // fills itself in as chunks complete.
      return NextResponse.json({ queued: true }, { status: 202 })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}

/** Start over: drop the profile and its document history. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
  try {
    await requireRole('super_admin')
    const { id } = await params
    await table<ClientBrand>('client_brand').removeWhere(r => r.client_id === id)
    // the edited profile goes with it — "start over" means the whole thing
    await table('clients').update(id, {
      brand_profile: null, brand_profile_updated_at: new Date().toISOString(),
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    return NextResponse.json({ error }, { status })
  }
  })
}
