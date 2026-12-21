/**
 * DOCS PAGE HISTORY + ACTIVITY — the pure rules (tests/docs-history-core.test.ts).
 *
 * A VERSION is one editing session: the same person saving the same page with gaps under 10 minutes extends the
 * session's one stored snapshot instead of adding a new one (so history stays small: one row per session, not one
 * per autosave). A title / icon / cover change starts its own snapshot. Retention: every snapshot for 30 days, then
 * the last one of each day for a year, then none; never more than MAX_PER_PAGE for one page.
 */

export const SESSION_GAP_MS = 10 * 60_000
export const KEEP_ALL_DAYS = 30
export const KEEP_DAILY_DAYS = 365
export const MAX_PER_PAGE = 400
const DAY = 86_400_000

export type VersionReason = 'edit' | 'title' | 'icon' | 'cover' | 'restore'
export type VersionLite = { id: string; page_id: string; at: string; started_at: string; actor_id: string | null; actor_name: string; reason: string }

/** Does this save extend the last snapshot (same person, same kind, within 10 minutes) or start a new one? */
export function extendsSession(last: VersionLite | null | undefined, actorId: string | null, reason: VersionReason, nowMs: number): boolean {
  if (!last || reason === 'restore' || last.reason === 'restore') return false
  if ((last.actor_id ?? null) !== (actorId ?? null)) return false
  if (last.reason !== reason) return false
  return nowMs - Date.parse(last.at) < SESSION_GAP_MS
}

/** Which snapshots to delete. `now` in ms. */
export function retentionDrops(versions: VersionLite[], nowMs: number): string[] {
  const drop = new Set<string>()
  const byPage = new Map<string, VersionLite[]>()
  for (const v of versions) { const l = byPage.get(v.page_id) ?? []; l.push(v); byPage.set(v.page_id, l) }
  for (const list of byPage.values()) {
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at)) // newest first
    const keptDay = new Set<string>()
    for (const v of sorted) {
      const age = nowMs - Date.parse(v.at)
      if (age <= KEEP_ALL_DAYS * DAY) continue
      if (age > KEEP_DAILY_DAYS * DAY) { drop.add(v.id); continue }
      const day = v.at.slice(0, 10)
      if (keptDay.has(day)) drop.add(v.id); else keptDay.add(day)
    }
    const left = sorted.filter(v => !drop.has(v.id))
    for (const v of left.slice(MAX_PER_PAGE)) drop.add(v.id)
  }
  return [...drop]
}

/* ── the diff (block level, over the blocks' plain text) ─────────────────────────────────── */

export type DiffLine = { kind: 'same' | 'added' | 'removed'; text: string }

function inlineText(c: unknown): string {
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) {
    // a table's content
    const rows = (c as { rows?: { cells?: unknown[] }[] } | null)?.rows
    return Array.isArray(rows) ? rows.map(r => (r.cells ?? []).map(cell => inlineText((cell as { content?: unknown })?.content ?? cell)).join(' | ')).join('\n') : ''
  }
  return c.map(x => {
    const o = x as { type?: string; text?: string; content?: unknown; props?: { name?: string; title?: string } }
    if (o.type === 'text') return o.text ?? ''
    if (o.type === 'link') return inlineText(o.content)
    if (o.type === 'mention') return `@${o.props?.name ?? ''}`
    if (o.type === 'pageLink') return `[${o.props?.title || 'page'}]`
    return ''
  }).join('')
}

const PREFIX: Record<string, string> = { bulletListItem: '• ', numberedListItem: '1. ', checkListItem: '☐ ', heading: '# ', quote: '> ' }

/** One line per block (children indented), the words a person would read. */
export function blockLines(blocks: unknown, depth = 0): string[] {
  if (!Array.isArray(blocks)) return []
  const out: string[] = []
  for (const b of blocks) {
    const o = b as { type?: string; content?: unknown; props?: { checked?: boolean; url?: string; name?: string; caption?: string; databaseId?: string }; children?: unknown[] }
    let t = inlineText(o.content)
    if (!t && o.props?.url) t = `[${o.type}: ${o.props.name || o.props.caption || o.props.url}]`
    if (!t && o.type === 'database') t = '[database]'
    if (o.type === 'checkListItem') t = `${o.props?.checked ? '☑ ' : '☐ '}${t}`
    else t = `${PREFIX[o.type ?? ''] ?? ''}${t}`
    if (t.trim()) out.push(`${'  '.repeat(depth)}${t}`)
    out.push(...blockLines(o.children, depth + 1))
  }
  return out
}

/** Line diff (LCS) from `before` to `after`. Pages are small (MAX_CONTENT_BYTES), so the plain table is fine. */
export function diffLines(before: string[], after: string[]): DiffLine[] {
  const n = before.length, m = after.length
  if (n * m > 4_000_000) return [...before.map(text => ({ kind: 'removed' as const, text })), ...after.map(text => ({ kind: 'added' as const, text }))]
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = before[i] === after[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: DiffLine[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (before[i] === after[j]) { out.push({ kind: 'same', text: before[i] }); i++; j++ }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ kind: 'removed', text: before[i++] })
    else out.push({ kind: 'added', text: after[j++] })
  }
  while (i < n) out.push({ kind: 'removed', text: before[i++] })
  while (j < m) out.push({ kind: 'added', text: after[j++] })
  return out
}

export function diffBlocks(before: unknown, after: unknown): DiffLine[] { return diffLines(blockLines(before), blockLines(after)) }

/* ── restore: never over a newer save nobody has seen ─────────────────────────────────────── */

/** The restore is allowed only if the page's newest snapshot is still the one the person was looking at. */
export function mayRestore(latestAt: string | null, seenLatestAt: string | null): boolean {
  return (latestAt ?? null) === (seenLatestAt ?? null)
}

/* ── activity ─────────────────────────────────────────────────────────────────────────── */

export const ACTIVITY_KINDS = [
  'created', 'renamed', 'moved', 'duplicated', 'trashed', 'restored', 'deleted', 'shared', 'unshared',
  'comment_added', 'comment_resolved', 'comment_reopened', 'version_restored', 'icon', 'cover', 'client',
  'property_added', 'property_renamed', 'property_type', 'property_deleted', 'view_changed', 'cell', 'row_added', 'row_deleted',
] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export type ActivityLite = { id: string; at: string; actor_id: string | null; actor_name: string; kind: string; page_id: string | null; page_title: string | null; detail: string | null }

const q = (s: string | null | undefined) => `‘${s || 'Untitled'}’`

/** "Joy set Status → Done on ‘Shoot plan’" — the line a person reads. */
export function activityText(a: ActivityLite): string {
  const who = a.actor_name || 'Someone'
  const page = q(a.page_title)
  const d = a.detail ?? ''
  switch (a.kind) {
    case 'created': return `${who} created ${page}`
    case 'renamed': return `${who} renamed a page to ${page}`
    case 'moved': return `${who} moved ${page}${d ? ` into ${q(d)}` : ' to the top level'}`
    case 'duplicated': return `${who} duplicated ${page}`
    case 'trashed': return `${who} moved ${page} to the Trash`
    case 'restored': return `${who} restored ${page} from the Trash`
    case 'deleted': return `${who} deleted ${page} for good`
    case 'shared': return `${who} shared ${page} with the client${d ? ` (${d})` : ''}`
    case 'unshared': return `${who} stopped sharing ${page} with the client`
    case 'comment_added': return `${who} commented on ${page}${d ? `: “${d}”` : ''}`
    case 'comment_resolved': return `${who} resolved a comment on ${page}`
    case 'comment_reopened': return `${who} reopened a comment on ${page}`
    case 'version_restored': return `${who} restored an earlier version of ${page}${d ? ` (${d})` : ''}`
    case 'icon': return `${who} changed the icon of ${page}`
    case 'cover': return `${who} changed the cover of ${page}`
    case 'client': return `${who} set the client of ${page}${d ? ` to ${d}` : ''}`
    case 'property_added': return `${who} added the property ${q(d)} to ${page}`
    case 'property_renamed': return `${who} renamed a property to ${q(d)} on ${page}`
    case 'property_type': return `${who} changed the type of ${d ? q(d) : 'a property'} on ${page}`
    case 'property_deleted': return `${who} deleted the property ${q(d)} from ${page}`
    case 'view_changed': return `${who} changed the ${d ? `${q(d)} ` : ''}view of ${page}`
    case 'cell': return `${who} set ${d} on ${page}`
    case 'row_added': return `${who} added a row to ${page}`
    case 'row_deleted': return `${who} deleted ${page}`
    default: return `${who} changed ${page}`
  }
}

/** Kinds where a burst (a title typed, a cell edited over and over) is ONE line: same person, page, kind, detail key, within 10 min. */
const COALESCE = new Set(['renamed', 'cell', 'view_changed', 'icon', 'cover', 'property_renamed'])
export function coalescesWith(last: ActivityLite | null | undefined, next: { actor_id: string | null; kind: string; page_id: string | null; key?: string | null }, nowMs: number, lastKey?: string | null): boolean {
  if (!last || !COALESCE.has(next.kind)) return false
  return last.kind === next.kind && last.page_id === next.page_id && (last.actor_id ?? null) === (next.actor_id ?? null)
    && (lastKey ?? null) === (next.key ?? null) && nowMs - Date.parse(last.at) < SESSION_GAP_MS
}

export type ActivityFilter = { person?: string | null; page?: string | null; from?: string | null; to?: string | null }
export function filterActivity(list: ActivityLite[], f: ActivityFilter): ActivityLite[] {
  return list.filter(a => (!f.person || a.actor_id === f.person) && (!f.page || a.page_id === f.page)
    && (!f.from || a.at.slice(0, 10) >= f.from) && (!f.to || a.at.slice(0, 10) <= f.to))
    .sort((a, b) => b.at.localeCompare(a.at))
}

/** "Manal edited · Mon 21 Dec, 3:42pm" (Melbourne time). */
export function sessionLabel(v: { actor_name: string; reason: string; at: string; started_at?: string }, tz = 'Australia/Melbourne'): string {
  const verb = v.reason === 'restore' ? 'restored a version' : v.reason === 'title' ? 'renamed' : v.reason === 'icon' ? 'changed the icon' : v.reason === 'cover' ? 'changed the cover' : 'edited'
  const d = new Date(v.started_at ?? v.at)
  const day = d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz })
  const time = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz }).replace(/\s/g, '').toLowerCase()
  return `${v.actor_name || 'Someone'} ${verb} · ${day.replace(',', '')}, ${time}`
}

/* ── database changes, as activity ───────────────────────────────────────────────────── */

type SchemaLike = { properties: { id: string; name: string; type: string }[]; views: { id: string; name: string }[] }
type OpLike = { op: string; propId?: string; viewId?: string; name?: string; prop?: { name: string }; view?: { name: string }; type?: string }

/** One schema change → one activity line (null = too small to list, e.g. a select option's colour). */
export function schemaOpActivity(before: SchemaLike, op: OpLike): { kind: ActivityKind; detail: string | null; key: string } | null {
  const prop = op.propId ? before.properties.find(p => p.id === op.propId) : undefined
  const view = op.viewId ? before.views.find(v => v.id === op.viewId) : undefined
  switch (op.op) {
    case 'addProperty': return { kind: 'property_added', detail: op.prop?.name ?? null, key: `add:${op.prop?.name}` }
    case 'updateProperty': return op.name !== undefined && op.name !== prop?.name ? { kind: 'property_renamed', detail: op.name, key: `p:${op.propId}` } : null
    case 'retypeProperty': return { kind: 'property_type', detail: prop ? `${prop.name} → ${op.type}` : null, key: `t:${op.propId}` }
    case 'deleteProperty': return { kind: 'property_deleted', detail: prop?.name ?? null, key: `d:${op.propId}` }
    case 'addView': return { kind: 'view_changed', detail: op.view?.name ?? null, key: `v:new` }
    case 'updateView': case 'deleteView': return { kind: 'view_changed', detail: view?.name ?? null, key: `v:${op.viewId}` }
    default: return null
  }
}

/** The cells a row edit changed, as "Status → Done" (title as "Name → …"). Order-only moves are not activity. */
export function cellActivity(
  propsById: Map<string, { name: string }>, taken: string[], text: (cell: string) => string,
): { key: string; detail: string }[] {
  return taken.filter(c => c !== '_order' && c !== '_icon').map(c => {
    const name = c === 'title' ? 'Name' : propsById.get(c)?.name ?? 'a property'
    const v = text(c)
    return { key: c, detail: `${name} → ${v || 'empty'}`.slice(0, 200) }
  })
}
