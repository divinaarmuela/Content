import { normaliseProfile, profileHasContent } from './brand-profile-core'

/**
 * THE BRAND TAB'S LIST on the Editor and Designer pages (the owner, 23 Dec 2026: "in editor page have tab called brand,
 * for all active clients … if none just show client name and show none"). Pure: every active client, by name, with the
 * first few colours and how many files there are, or nothing at all. No I/O.
 */
export type BrandListRow = { id: string; name: string; colours: string[]; files: number; none: boolean }

type ClientRow = { id: string; name?: string | null; status?: string | null; brand_profile?: unknown }
type ScanRow = { id?: string; client_id?: string | null; docs?: unknown; profile?: unknown }

const count = (v: unknown): number => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0)

export function brandList(clients: readonly ClientRow[], scans: readonly ScanRow[], search = ''): BrandListRow[] {
  const scanOf = new Map(scans.map(s => [String(s.client_id ?? s.id), s]))
  const q = search.trim().toLowerCase()
  return clients
    .filter(c => (c.status ?? 'active') === 'active' && (!q || String(c.name ?? '').toLowerCase().includes(q)))
    .map(c => {
      const profile = c.brand_profile ? normaliseProfile(c.brand_profile) : null
      const scan = scanOf.get(c.id)
      const files = (profile?.logo_files.length ?? 0) + count(scan?.docs)
      // a scan nobody has opened yet is not on the client's row, and is still a brand
      const has = profileHasContent(profile) || files > 0 || (!profile && count(scan?.profile) > 0)
      return { id: c.id, name: String(c.name ?? 'Client'), colours: (profile?.colours ?? []).slice(0, 5).map(x => x.hex), files, none: !has }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
