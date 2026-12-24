'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTable } from '@/lib/db-client'
import type { Client, ClientBrand } from '@/lib/db-types'
import { brandList } from '../../lib/brand-list-core'
import BrandPanel from '../clients/[id]/BrandPanel'

/**
 * BRAND, ON THE EDITOR AND DESIGNER PAGES (the owner, 23 Dec 2026: "in editor page have tab called brand, for all active
 * clients … have it here so editor and designer can have access"). Every active client; press one and it is the very
 * panel the client's own Brand tab draws, so there is one brand, not two. Which client is open is in the address
 * (`?brand=<id>`, `?brand=all` for the list), so Back works and a link can be sent.
 */
export function BrandTabs({ brand }: { brand: string | null }) {
  const path = usePathname() ?? ''
  const tab = (on: boolean) => `inline-flex min-h-11 items-center rounded-full px-5 text-[13px] font-semibold transition-colors sm:min-h-9 ${on ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`
  return (
    <nav aria-label="Cards or brand" className="flex w-fit rounded-full border border-border bg-surface p-1">
      <Link href={path} aria-current={!brand ? 'page' : undefined} className={tab(!brand)}>{path === '/dashboard/editor' ? 'Jobs' : 'Cards'}</Link>
      <Link href={`${path}?brand=all`} aria-current={brand ? 'page' : undefined} className={tab(!!brand)}>Brand</Link>
    </nav>
  )
}

export function BrandTab({ brand }: { brand: string }) {
  const path = usePathname() ?? ''
  const clients = useTable<Client>('clients')
  const scans = useTable<ClientBrand>('client_brand')
  const [search, setSearch] = useState('')
  const rows = useMemo(() => brandList(clients.rows as never, scans.rows as never, search), [clients.rows, scans.rows, search])

  if (clients.loading || scans.loading) return <Skeleton className="h-64 w-full rounded-card" />

  if (brand !== 'all') {
    const client = clients.rows.find(c => c.id === brand)
    return (
      <div className="flex flex-col gap-4">
        <Link href={`${path}?brand=all`} className="inline-flex min-h-11 w-fit items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All clients
        </Link>
        <h2 className="text-[20px] font-semibold">{client?.name ?? 'This client isn’t here any more'}</h2>
        {client && <BrandPanel key={client.id} clientId={client.id} />}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex min-h-11 w-full items-center gap-2 rounded-full border border-border bg-surface px-4 sm:max-w-sm">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a client" aria-label="Find a client"
          className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground sm:text-[14px]" />
      </label>
      {rows.length === 0 && <p className="py-6 text-[14px] text-muted-foreground">No active client by that name.</p>}
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(r => (
          <li key={r.id} className="min-w-0">
            <Link href={`${path}?brand=${encodeURIComponent(r.id)}`} className="flex min-h-16 items-center gap-3 rounded-inner border border-border bg-card px-4 py-3 hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                <span className="block text-[13px] text-muted-foreground">
                  {r.none ? 'None' : r.files === 0 ? 'No files yet' : `${r.files} ${r.files === 1 ? 'file' : 'files'}`}
                </span>
              </span>
              <span className="flex shrink-0 -space-x-1" aria-hidden>
                {r.colours.map(hex => <span key={hex} className="h-5 w-5 rounded-full border border-border" style={{ backgroundColor: hex }} />)}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
