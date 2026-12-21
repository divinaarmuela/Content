import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { portalOwnerByToken } from '../../../../lib/portal-owner'
import { portalDoc, portalDocList } from '../../../../lib/docs-share'
import PortalDocsApp from '../../../../components/portal/docs/PortalDocsApp'

export const metadata: Metadata = { title: 'Your documents — MD Media', robots: 'noindex, nofollow' }
export const dynamic = 'force-dynamic'

/**
 * THE CLIENT'S DOCUMENTS (Docs stage 3): the pages the team shared with this client, read in the Docs look, with
 * comments when the team allowed them. The first page arrives with the HTML (no spinner); moving between pages after
 * that happens in the browser from a cache (PortalDocsApp). Every read is checked again on the server
 * (/api/portal/docs) — a page not shared with THIS client is a 404, and unsharing is immediate.
 */
export default async function PortalDocsPage({ params }: { params: Promise<{ token: string; id?: string[] }> }) {
  const { token: raw, id } = await params
  {
    const owner = await portalOwnerByToken(raw)
    if (!owner) notFound()
    const pageId = id?.[0] ?? null
    const [list, doc] = await Promise.all([portalDocList(owner.client.id), pageId ? portalDoc(owner.client.id, pageId) : Promise.resolve(null)])
    if (pageId && !doc) notFound()
    return (
      <PortalDocsApp token={owner.token} clientName={owner.client.name} personName={owner.contact?.name ?? null}
        initialList={list} initialDoc={doc} initialId={pageId} />
    )
  }
}
