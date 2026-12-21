'use client'

import { useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import DocsApp from './ui/DocsApp'
import { httpDocsApi } from './ui/api'

/**
 * DOCS — the team's own pages (the owner, 21 Dec 2026). The screen lives in the LAYOUT so it stays mounted while
 * the address changes from page to page: the tree, the cache of opened pages and the open folders are kept, and
 * switching pages is instant. The page files under it render nothing.
 */
export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id?: string[] }>()
  const router = useRouter()
  const pageId = params?.id?.[0] ?? null
  const navigate = useCallback((id: string | null) => { router.push(id ? `/dashboard/docs/${id}` : '/dashboard/docs') }, [router])
  return (
    <>
      <DocsApp api={httpDocsApi} pageId={pageId} navigate={navigate} />
      {children}
    </>
  )
}
