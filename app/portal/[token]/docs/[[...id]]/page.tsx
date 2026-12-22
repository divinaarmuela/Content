import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { portalOwnerByToken } from '../../../../lib/portal-owner'

export const metadata: Metadata = { title: 'Your documents — MD Media', robots: 'noindex, nofollow' }
export const dynamic = 'force-dynamic'

/**
 * THE OLD DOCUMENTS ADDRESS. Documents is a tab of the one portal now (22 Dec 2026: "it should be on the portal
 * with the docs tab"), so a link sent before still lands — on the tab, with the same page open.
 */
export default async function PortalDocsPage({ params }: { params: Promise<{ token: string; id?: string[] }> }) {
  const { token: raw, id } = await params
  const owner = await portalOwnerByToken(raw)
  if (!owner) notFound()
  const pageId = id?.[0] ?? null
  redirect(`/portal/${encodeURIComponent(owner.token)}/home?tab=documents${pageId ? `&id=${encodeURIComponent(pageId)}` : ''}`)
}
