/**
 * DOCS — the team's own pages (the owner, 21 Dec 2026: "exactly like Notion, quick, adaptive, autosaves quickly").
 *
 * Pure logic only: the page tree, ordering keys, trash rules, breadcrumbs, the plain-text copy used by search, input
 * cleaning and who may use Docs. No I/O, so every rule here is unit-tested (tests/docs-core.test.ts).
 *
 * Storage shape (lib/db-types: docs_pages, docs_bodies, docs_favourites):
 *  - docs_pages  — one row per page WITHOUT its content, so the whole sidebar tree loads in one small read
 *  - docs_bodies — the same id: the BlockNote content, its plain-text copy for search, and the save counters
 *  - docs_favourites — `<team user>__<page>`, a person's starred pages
 */

import type { Role } from './identity-core'

export type DocMeta = {
  id: string
  parent_id: string | null
  /** fractional order key among siblings — compare as plain strings */
  sort_key: string
  title: string
  icon: string | null
  /** an https picture, or `color:<name>` / `gradient:<name>` from COVER_SWATCHES */
  cover: string | null
  cover_y: number | null
  client_id: string | null
  full_width: boolean
  small_text: boolean
  created_by: string
  created_by_name: string | null
  created_at: string
  updated_by: string | null
  updated_by_name: string | null
  updated_at: string
  archived_at: string | null
  /** 'database' for a database page (stage 2); missing/null for a normal page */
  kind?: string | null
}

export type DocNode = DocMeta & { children: DocNode[] }

/* ── who may use Docs ─────────────────────────────────────────────────────── */

/** Every team role; never a client (the owner: "for the whole team … clients must NOT see it"). */
export function mayUseDocs(role: Role | null | undefined): boolean {
  return !!role && role !== 'client'
}

/* ── fractional order keys ────────────────────────────────────────────────── */

// Base-62 digits in ASCII order, so a plain string compare orders keys.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const BASE = DIGITS.length
const MID = DIGITS[Math.floor(BASE / 2)]

function digit(s: string, i: number, fallback: number): number {
  return i < s.length ? DIGITS.indexOf(s[i]) : fallback
}

/**
 * A key strictly between `a` and `b` (either may be null = open end). Keys are base-62 strings with no trailing
 * "0"; any two distinct keys always have room between them, so reordering never has to renumber siblings.
 */
export function keyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) throw new Error(`keyBetween: ${a} is not before ${b}`)
  if (a !== null && !isValidKey(a)) throw new Error(`bad key ${a}`)
  if (b !== null && !isValidKey(b)) throw new Error(`bad key ${b}`)
  const lo = a ?? ''
  let out = ''
  for (let i = 0; ; i++) {
    const l = digit(lo, i, 0)
    const h = b === null ? BASE : digit(b, i, BASE)
    if (l === h) { out += DIGITS[l]; continue }
    if (h - l > 1) {
      const m = Math.floor((l + h) / 2)
      return out + DIGITS[m]
    }
    // adjacent digits: keep l, then anything above the rest of `lo`
    out += DIGITS[l]
    const rest = lo.slice(i + 1)
    // find a key above `rest` with no upper bound
    return out + keyAbove(rest)
  }
}

function keyAbove(rest: string): string {
  let out = ''
  for (let i = 0; ; i++) {
    const l = digit(rest, i, 0)
    if (l < BASE - 1) return out + DIGITS[l + 1 + Math.floor((BASE - 1 - l - 1) / 2)]
    out += DIGITS[l]
  }
}

export function isValidKey(k: string): boolean {
  return typeof k === 'string' && k.length > 0 && k.length < 200 && [...k].every(c => DIGITS.includes(c)) && !k.endsWith('0')
}

export const FIRST_KEY = MID

/** The key that puts a page at `index` among `siblings` (already sorted, the moving page left out). */
export function keyForIndex(siblings: { sort_key: string }[], index: number): string {
  const i = Math.max(0, Math.min(index, siblings.length))
  const before = i > 0 ? siblings[i - 1].sort_key : null
  const after = i < siblings.length ? siblings[i].sort_key : null
  if (before !== null && after !== null && before >= after) return keyBetween(before, null) // corrupt order: append
  return keyBetween(before, after)
}

export const byKey = (a: { sort_key: string; id: string }, b: { sort_key: string; id: string }): number =>
  a.sort_key < b.sort_key ? -1 : a.sort_key > b.sort_key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/* ── the tree ─────────────────────────────────────────────────────────────── */

/** True when the page or any page above it is in the trash. */
export function isInTrash(id: string, byId: Map<string, DocMeta>): boolean {
  const seen = new Set<string>()
  let cur = byId.get(id)
  while (cur && !seen.has(cur.id)) {
    if (cur.archived_at) return true
    seen.add(cur.id)
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
  }
  return false
}

/**
 * The live tree (nothing from the trash). A page whose parent is missing becomes a top-level page, so a page is
 * never lost because something above it went wrong; a loop in parent links is broken at the page that closes it.
 */
export function buildTree(pages: DocMeta[]): DocNode[] {
  const byId = new Map(pages.map(p => [p.id, p]))
  const nodes = new Map<string, DocNode>()
  for (const p of pages) if (!isInTrash(p.id, byId)) nodes.set(p.id, { ...p, children: [] })
  const roots: DocNode[] = []
  for (const n of nodes.values()) {
    const parent = n.parent_id ? nodes.get(n.parent_id) : undefined
    if (parent && !wouldCycle(n.id, parent.id, byId)) parent.children.push(n)
    else roots.push(n)
  }
  const sortDeep = (list: DocNode[]) => { list.sort(byKey); for (const c of list) sortDeep(c.children) }
  sortDeep(roots)
  return roots
}

function wouldCycle(id: string, parentId: string, byId: Map<string, DocMeta>): boolean {
  const seen = new Set<string>()
  let cur: string | null = parentId
  while (cur && !seen.has(cur)) {
    if (cur === id) return true
    seen.add(cur)
    cur = byId.get(cur)?.parent_id ?? null
  }
  return false
}

/** Every page below `id` (not including it). */
export function descendantIds(id: string, pages: DocMeta[]): string[] {
  const kids = new Map<string, string[]>()
  for (const p of pages) if (p.parent_id) kids.set(p.parent_id, [...(kids.get(p.parent_id) ?? []), p.id])
  const out: string[] = []
  const stack = [...(kids.get(id) ?? [])]
  const seen = new Set<string>([id])
  while (stack.length) {
    const c = stack.pop()!
    if (seen.has(c)) continue
    seen.add(c); out.push(c)
    stack.push(...(kids.get(c) ?? []))
  }
  return out
}

/** May `id` be moved under `newParent`? Not under itself or anything inside it. */
export function canMoveUnder(id: string, newParent: string | null, pages: DocMeta[]): boolean {
  if (newParent === null) return true
  if (newParent === id) return false
  if (!pages.some(p => p.id === newParent)) return false
  return !descendantIds(id, pages).includes(newParent)
}

/** The pages above `id`, top first (not including it). */
export function breadcrumbs(id: string, pages: DocMeta[]): DocMeta[] {
  const byId = new Map(pages.map(p => [p.id, p]))
  const out: DocMeta[] = []
  const seen = new Set<string>([id])
  let cur = byId.get(id)?.parent_id ?? null
  while (cur && !seen.has(cur)) {
    const p = byId.get(cur)
    if (!p) break
    out.unshift(p); seen.add(cur)
    cur = p.parent_id
  }
  return out
}

/** What the trash lists: pages put there directly (not the pages that went with a parent). Newest first. */
export function trashList(pages: DocMeta[]): DocMeta[] {
  const byId = new Map(pages.map(p => [p.id, p]))
  return pages
    .filter(p => p.archived_at && !(p.parent_id && isInTrash(p.parent_id, byId)))
    .sort((a, b) => (b.archived_at ?? '').localeCompare(a.archived_at ?? ''))
}

/** Where a restored page goes: back under its parent if that is still live, otherwise to the top level. */
export function restoreParent(page: DocMeta, pages: DocMeta[]): string | null {
  if (!page.parent_id) return null
  const byId = new Map(pages.map(p => [p.id, p]))
  return byId.has(page.parent_id) && !isInTrash(page.parent_id, byId) ? page.parent_id : null
}

/** The last key among a parent's live children, for "add a page at the end". */
export function lastChildKey(parentId: string | null, pages: DocMeta[]): string | null {
  const keys = pages.filter(p => (p.parent_id ?? null) === parentId && !p.archived_at).map(p => p.sort_key).filter(isValidKey).sort()
  return keys.length ? keys[keys.length - 1] : null
}

/** Flatten the visible tree for keyboard/drag maths: depth-first, only into expanded pages. */
export function flattenVisible(tree: DocNode[], expanded: Set<string>, depth = 0): { node: DocNode; depth: number }[] {
  const out: { node: DocNode; depth: number }[] = []
  for (const n of tree) {
    out.push({ node: n, depth })
    if (expanded.has(n.id) && n.children.length) out.push(...flattenVisible(n.children, expanded, depth + 1))
  }
  return out
}

/**
 * Where a dragged page lands. `pos`: 'before' / 'after' the target (same parent as the target) or 'inside' it (the
 * last child). Returns null when the move is not allowed (into itself or its own sub-pages) or changes nothing.
 */
export function planMove(
  dragId: string, targetId: string, pos: 'before' | 'after' | 'inside', pages: DocMeta[],
): { parent_id: string | null; sort_key: string } | null {
  if (dragId === targetId) return null
  const target = pages.find(p => p.id === targetId)
  if (!target) return null
  const parent = pos === 'inside' ? target.id : (target.parent_id ?? null)
  if (!canMoveUnder(dragId, parent, pages)) return null
  const siblings = pages
    .filter(p => (p.parent_id ?? null) === parent && p.id !== dragId && !p.archived_at)
    .sort(byKey)
  let index: number
  if (pos === 'inside') index = siblings.length
  else {
    const ti = siblings.findIndex(s => s.id === targetId)
    index = pos === 'before' ? ti : ti + 1
  }
  return { parent_id: parent, sort_key: keyForIndex(siblings, index) }
}

/* ── the plain-text copy (search) ─────────────────────────────────────────── */

type AnyBlock = { type?: string; props?: Record<string, unknown>; content?: unknown; children?: unknown }

function inlineText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) {
    // a table: { type: 'tableContent', rows: [{ cells: [...] }] }
    const rows = (content as { rows?: { cells?: unknown[] }[] } | null)?.rows
    if (Array.isArray(rows)) {
      return rows.map(r => (r.cells ?? []).map(c => inlineText(Array.isArray(c) ? c : (c as { content?: unknown })?.content)).join(' ')).join('\n')
    }
    return ''
  }
  return content.map(c => {
    if (typeof c === 'string') return c
    const ic = c as { type?: string; text?: string; content?: unknown; props?: Record<string, unknown> }
    if (ic.type === 'text') return ic.text ?? ''
    if (ic.type === 'link') return inlineText(ic.content)
    if (ic.type === 'mention') return `@${String(ic.props?.name ?? '')}`
    if (ic.type === 'pageLink') return String(ic.props?.title ?? '')
    return typeof ic.text === 'string' ? ic.text : inlineText(ic.content)
  }).join('')
}

/** All the words on a page, one block a line, for search. Capped so one huge page cannot bloat the search read. */
export function blocksToPlainText(blocks: unknown, cap = 20_000): string {
  const lines: string[] = []
  let size = 0
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const raw of list) {
      if (size > cap) return
      if (!raw || typeof raw !== 'object') continue
      const b = raw as AnyBlock
      let line = inlineText(b.content)
      const caption = b.props?.caption ?? b.props?.name
      if (!line && typeof caption === 'string') line = caption
      if (line.trim()) { lines.push(line.trim()); size += line.length + 1 }
      walk(b.children)
    }
  }
  walk(blocks)
  return lines.join('\n').slice(0, cap)
}

/** Every page id this page links to (page links), for later backlinks. */
export function linkedPageIds(blocks: unknown): string[] {
  const out = new Set<string>()
  const walkInline = (content: unknown) => {
    if (!Array.isArray(content)) return
    for (const c of content) {
      const ic = c as { type?: string; props?: Record<string, unknown>; content?: unknown }
      if (ic?.type === 'pageLink' && typeof ic.props?.pageId === 'string') out.add(ic.props.pageId)
      if (ic?.type === 'link') walkInline(ic.content)
    }
  }
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const b of list as AnyBlock[]) { walkInline(b.content); walk(b.children) }
  }
  walk(blocks)
  return [...out]
}

/* ── search ───────────────────────────────────────────────────────────────── */

export type SearchHit = { id: string; title: string; icon: string | null; snippet: string | null; score: number; /** a database row, not a page */ row?: boolean }

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')

/**
 * Rank pages for the quick finder. Every word of the query must appear in the title or the text; a title match
 * outranks a text match, a title that starts with the query outranks both, and a recent page wins a tie.
 */
export function searchPages(
  q: string, pages: Pick<DocMeta, 'id' | 'title' | 'icon' | 'updated_at'>[], texts: Map<string, string>, limit = 20,
): SearchHit[] {
  const query = norm(q.trim())
  if (!query) return []
  const words = query.split(/\s+/).filter(Boolean)
  const hits: SearchHit[] = []
  for (const p of pages) {
    const title = norm(p.title || 'Untitled')
    const text = texts.get(p.id) ?? ''
    const ntext = norm(text)
    let score = 0
    let ok = true
    for (const w of words) {
      if (title.includes(w)) score += 10
      else if (ntext.includes(w)) score += 3
      else { ok = false; break }
    }
    if (!ok) continue
    if (title.startsWith(query)) score += 20
    if (title === query) score += 20
    let snippet: string | null = null
    const at = ntext.indexOf(words.find(w => !title.includes(w)) ?? words[0])
    if (at >= 0) {
      const start = Math.max(0, at - 40)
      snippet = (start > 0 ? '…' : '') + text.slice(start, at + 80).replace(/\s+/g, ' ').trim() + (at + 80 < text.length ? '…' : '')
    }
    hits.push({ id: p.id, title: p.title, icon: p.icon, snippet, score: score + Date.parse(p.updated_at || '0') / 1e13 })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

/* ── cleaning what a browser sends ────────────────────────────────────────── */

export const COVER_SWATCHES: Record<string, string> = {
  'color:sand': '#E9E5DC',
  'color:sky': '#D6E6F5',
  'color:mint': '#D5EDE1',
  'color:rose': '#F5D9DC',
  'color:lilac': '#E5DDF3',
  'color:ink': '#1F2430',
  'gradient:sunrise': 'linear-gradient(120deg,#F6D365 0%,#FDA085 100%)',
  'gradient:ocean': 'linear-gradient(120deg,#89F7FE 0%,#66A6FF 100%)',
  'gradient:blue': 'linear-gradient(120deg,#1838E0 0%,#6C8CFF 100%)',
  'gradient:forest': 'linear-gradient(120deg,#96E6A1 0%,#4CA86B 100%)',
  'gradient:dusk': 'linear-gradient(120deg,#A18CD1 0%,#FBC2EB 100%)',
  'gradient:night': 'linear-gradient(120deg,#232526 0%,#414345 100%)',
}

export function coverStyle(cover: string | null): { background: string } | null {
  if (!cover) return null
  if (COVER_SWATCHES[cover]) return { background: COVER_SWATCHES[cover] }
  if (/^https:\/\//.test(cover)) return { background: `center / cover no-repeat url("${cover.replace(/["\\]/g, '')}")` }
  return null
}

export const MAX_TITLE = 300

export type MetaPatch = Partial<Pick<DocMeta, 'title' | 'icon' | 'cover' | 'cover_y' | 'client_id' | 'full_width' | 'small_text' | 'parent_id' | 'sort_key'>>

/** Keep only fields a person may change, each in a shape we accept. Returns an error word for a bad value. */
export function cleanMetaPatch(raw: unknown): { patch: MetaPatch } | { error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const patch: MetaPatch = {}
  if ('title' in r) patch.title = String(r.title ?? '').replace(/[\r\n]+/g, ' ').slice(0, MAX_TITLE)
  if ('icon' in r) {
    const v = r.icon == null ? null : String(r.icon).trim()
    if (v !== null && (v.length === 0 || [...v].length > 8)) return { error: 'Pick one emoji for the icon' }
    patch.icon = v
  }
  if ('cover' in r) {
    const v = r.cover == null ? null : String(r.cover)
    if (v !== null && !COVER_SWATCHES[v] && !/^https:\/\/[^\s"'<>]{1,1000}$/.test(v)) return { error: 'That cover is not one we can show' }
    patch.cover = v
  }
  if ('cover_y' in r) {
    const n = Number(r.cover_y)
    patch.cover_y = r.cover_y == null || !Number.isFinite(n) ? null : Math.max(0, Math.min(100, Math.round(n)))
  }
  if ('client_id' in r) patch.client_id = r.client_id ? String(r.client_id).slice(0, 100) : null
  if ('full_width' in r) patch.full_width = !!r.full_width
  if ('small_text' in r) patch.small_text = !!r.small_text
  if ('parent_id' in r) patch.parent_id = r.parent_id ? String(r.parent_id) : null
  if ('sort_key' in r) {
    const k = String(r.sort_key ?? '')
    if (!isValidKey(k)) return { error: 'Bad order' }
    patch.sort_key = k
  }
  return { patch }
}

/** The biggest content we store for one page (RTDB node + Vercel body limits). */
export const MAX_CONTENT_BYTES = 3_500_000

/* ── uploads ─────────────────────────────────────────────────────────────── */

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024

/** Is this file one a page may hold? Never HTML/SVG/script (they could run in our domain's reader). */
export function uploadProblem(name: string, type: string, size: number): string | null {
  if (!name) return 'Pick a file to add'
  if (!Number.isFinite(size) || size <= 0) return 'That file is empty'
  if (size > MAX_UPLOAD_BYTES) return 'That file is too large. Use one under 200 MB.'
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (/^(html?|svg|xhtml|js|mjs|exe|bat|cmd|sh|ps1|msi|php)$/.test(ext)) return 'That kind of file cannot be added to a page'
  if (/html|svg|javascript|x-msdownload/i.test(type)) return 'That kind of file cannot be added to a page'
  return null
}

/* ── time words ───────────────────────────────────────────────────────────── */

export function editedAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`
  return new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Where a floating menu goes: under its trigger (left edges lined up, or right edges for `align: 'right'`), flipped
 * above when it would run off the bottom, and always kept 8px inside the window.
 */
export function placePopover(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { w: number; h: number },
  view: { w: number; h: number },
  align: 'left' | 'right' = 'left',
  gap = 4,
): { left: number; top: number } {
  const m = 8
  let left = align === 'right' ? anchor.right - size.w : anchor.left
  left = Math.max(m, Math.min(left, view.w - size.w - m))
  let top = anchor.bottom + gap
  if (top + size.h > view.h - m) {
    const above = anchor.top - gap - size.h
    top = above >= m ? above : Math.max(m, view.h - m - size.h)
  }
  return { left, top }
}
