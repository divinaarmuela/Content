/**
 * CLIENT DELIVERABLES — what each client gets a month, on one sheet. Pure.
 *
 * The owner, 17 Dec 2026, with the team's "Client Deliverables Master Sheet": "in clients … add a tab called
 * deliverables … so that everyone can see everything like this and super admin or related AM can change … easy
 * table format, make sure no laggy and quick."
 *
 * One row per client, kept in `client_deliverables` under the client's own id. Everyone on the team reads every row;
 * a super admin changes any row and an account manager changes the rows of their own clients.
 */

/** the packages the sheet starts with. The list GROWS: a package somebody types on any row is offered on every row
 *  from then on, in its own colour (the owner, 17 Dec 2026: "when adding a package and it's not there give it a color
 *  so next time when choosing it goes there again"). */
export const PACKAGES = ['Content Creation', 'SMM', 'Ads', 'Project-based'] as const
export type PackageName = string
export const PACKAGE_MAX = 30
export const PACKAGES_PER_CLIENT = 8

/** the colours a package can wear; the page says what each looks like */
export const PACKAGE_TONES = ['green', 'red', 'amber', 'grey', 'blue'] as const
export type PackageTone = (typeof PACKAGE_TONES)[number]
const STARTING_TONE: Record<string, PackageTone> = { 'content creation': 'green', smm: 'red', ads: 'amber', 'project-based': 'grey' }

/** A package's colour: the starting four keep theirs; a new one gets a colour worked out from its name, so it is the
 *  same on every row, for everyone, every time, with nothing stored. */
export function packageTone(name: string): PackageTone {
  const key = name.trim().toLowerCase()
  if (STARTING_TONE[key]) return STARTING_TONE[key]
  let h = 0
  for (const ch of key) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return (['blue', 'amber', 'green', 'red', 'grey'] as const)[h % 5]
}

/** a typed package name as it is kept: trimmed, single spaces; a starting package keeps its own spelling */
export function packageName(typed: unknown): string | null {
  if (typeof typed !== 'string') return null
  const words = typed.replace(/\s+/g, ' ').trim()
  if (!words || words.length > PACKAGE_MAX) return null
  return PACKAGES.find(p => p.toLowerCase() === words.toLowerCase()) ?? words
}

/** every package there is to choose from: the starting four, then whatever any row carries, A to Z */
export function packageOptions(rows: readonly { packages?: readonly string[] | null }[]): string[] {
  const extra = new Map<string, string>()
  for (const r of rows) for (const p of r.packages ?? []) {
    const key = p.toLowerCase()
    if (!PACKAGES.some(s => s.toLowerCase() === key) && !extra.has(key)) extra.set(key, p)
  }
  return [...PACKAGES, ...[...extra.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))]
}

/** the counted columns, in the sheet's order */
export const COUNT_FIELDS = ['reels', 'graphics', 'stories', 'blog'] as const
/** the written columns */
export const TEXT_FIELDS = ['linkedin', 'assigned_to', 'scheduler', 'notes'] as const
export const TEXT_MAX: Record<(typeof TEXT_FIELDS)[number], number> = { linkedin: 60, assigned_to: 80, scheduler: 80, notes: 2000 }
export const COUNT_MAX = 9999

export type Deliverables = {
  ads: boolean | null
  reels: number | null
  graphics: number | null
  stories: number | null
  blog: number | null
  linkedin: string | null
  assigned_to: string | null
  scheduler: string | null
  notes: string | null
  packages: PackageName[]
}

export const EMPTY_DELIVERABLES: Deliverables = {
  ads: null, reels: null, graphics: null, stories: null, blog: null,
  linkedin: null, assigned_to: null, scheduler: null, notes: null, packages: [],
}

/** a row's packages, each once (whatever the capitals): the starting ones first in the sheet's order, then the rest as given */
export function cleanPackages(v: unknown): PackageName[] {
  const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v as object) : []
  const seen = new Map<string, string>()
  for (const item of list) {
    const name = packageName(item)
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name)
  }
  const starting = PACKAGES.filter(p => seen.has(p.toLowerCase()))
  const rest = [...seen.values()].filter(p => !PACKAGES.some(s => s === p))
  return [...starting, ...rest].slice(0, PACKAGES_PER_CLIENT)
}

/** A stored row as the sheet shows it: anything missing or malformed reads as empty, never as a crash. */
export function readDeliverables(row: unknown): Deliverables {
  const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  return {
    ads: typeof r.ads === 'boolean' ? r.ads : null,
    reels: count(r.reels), graphics: count(r.graphics), stories: count(r.stories), blog: count(r.blog),
    linkedin: text(r.linkedin), assigned_to: text(r.assigned_to), scheduler: text(r.scheduler), notes: text(r.notes),
    packages: cleanPackages(r.packages),
  }
}

/** What somebody typed in a count box: '' is empty, a whole number from 0 is itself, anything else is refused. */
export function countFrom(typed: string): number | null | undefined {
  const t = typed.trim()
  if (!t) return null
  if (!/^\d{1,4}$/.test(t)) return undefined
  return Number(t)
}

/**
 * A change sent to the server, checked. Only the sheet's own columns, each of its own kind; an unknown column or a
 * wrong kind refuses the whole change with the reason, so nothing half-lands.
 */
export function cleanDeliverablesPatch(input: unknown): { ok: true; patch: Partial<Deliverables> } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'Nothing to change' }
  const patch: Partial<Deliverables> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === 'ads') {
      if (value !== null && typeof value !== 'boolean') return { ok: false, error: 'Ads is Yes, No or empty' }
      patch.ads = value
    } else if ((COUNT_FIELDS as readonly string[]).includes(key)) {
      if (value !== null && !(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= COUNT_MAX)) {
        return { ok: false, error: 'A count is a whole number from 0, or empty' }
      }
      patch[key as (typeof COUNT_FIELDS)[number]] = value as number | null
    } else if ((TEXT_FIELDS as readonly string[]).includes(key)) {
      const field = key as (typeof TEXT_FIELDS)[number]
      if (value !== null && typeof value !== 'string') return { ok: false, error: 'That box takes words' }
      const words = typeof value === 'string' ? value.trim() : ''
      if (words.length > TEXT_MAX[field]) return { ok: false, error: `That is too long — ${TEXT_MAX[field].toLocaleString('en-AU')} characters at most` }
      patch[field] = words || null
    } else if (key === 'packages') {
      if (!Array.isArray(value)) return { ok: false, error: 'Packages come as a list' }
      if (value.some(v => packageName(v) === null)) return { ok: false, error: `A package name is 1 to ${PACKAGE_MAX} characters` }
      if (value.length > PACKAGES_PER_CLIENT) return { ok: false, error: `${PACKAGES_PER_CLIENT} packages a client at most` }
      patch.packages = cleanPackages(value)
    } else {
      return { ok: false, error: 'That column is not on the sheet' }
    }
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: 'Nothing to change' }
  return { ok: true, patch }
}

/**
 * Who may change a client's row: a super admin any row; an account manager the rows of the clients they are on
 * (`mine` = the client ids they work on, null = every client). Everybody else reads.
 */
export function mayEditDeliverables(role: string | null | undefined, mine: readonly string[] | null, clientId: string): boolean {
  if (role === 'super_admin') return true
  if (role !== 'account_manager') return false
  return mine === null || mine.includes(clientId)
}

const STATUS_ORDER: Record<string, number> = { active: 0, paused: 1, prospect: 2 }

export type DeliverableRow = Deliverables & { client_id: string; name: string; status: string; can_edit: boolean; managers?: string[] }

/** The sheet: every client that is not archived, active first, each group A to Z. */
export function deliverableRows(
  clients: readonly { id: string; name?: string | null; status?: string | null }[],
  stored: readonly { id: string }[],
  canEdit: (clientId: string) => boolean,
): DeliverableRow[] {
  const byId = new Map(stored.map(r => [r.id, r]))
  return clients
    .filter(c => c.status !== 'archived')
    .map(c => ({ client_id: c.id, name: String(c.name ?? ''), status: String(c.status ?? ''), can_edit: canEdit(c.id), ...readDeliverables(byId.get(c.id)) }))
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
}

/** does this row match what was typed in the search box? */
export function matchesDeliverable(row: DeliverableRow, typed: string): boolean {
  const q = typed.trim().toLowerCase()
  if (!q) return true
  return [row.name, row.assigned_to, ...(row.managers ?? []), row.scheduler, row.notes, ...row.packages].some(v => String(v ?? '').toLowerCase().includes(q))
}
