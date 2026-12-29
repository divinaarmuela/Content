/**
 * A CLIENT'S DELIVERABLE FILES (the owner, 29 Dec 2026: "allow them to add deliverables in clients page as a file").
 *
 * The documents that record what a client gets or got: a campaign's Final Deliverables PDF, a signed scope, a
 * spreadsheet of what went out. They sit on the client's Deliverables tab. The browser uploads straight to R2 with a
 * presigned URL (nothing large crosses Vercel's request limit); the server keeps one row per file.
 *
 * Pure: no I/O, so every rule here is tested.
 */

/** 200 MB. A deliverables record is a document, not a master film; this still takes a long PDF or a zip of stills. */
export const FILE_MAX_BYTES = 200 * 1024 * 1024
export const FILES_PER_CLIENT = 100
export const NAME_MAX = 160

const KINDS: [kind: FileKind, exts: string[]][] = [
  ['pdf', ['pdf']],
  ['doc', ['doc', 'docx', 'pages', 'rtf', 'txt', 'md', 'odt']],
  ['sheet', ['xls', 'xlsx', 'csv', 'numbers', 'ods']],
  ['slides', ['ppt', 'pptx', 'key', 'odp']],
  ['image', ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic']],
  ['video', ['mp4', 'mov', 'm4v', 'webm']],
  ['zip', ['zip']],
]
export type FileKind = 'pdf' | 'doc' | 'sheet' | 'slides' | 'image' | 'video' | 'zip'

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name.trim())
  return m ? m[1].toLowerCase() : ''
}

/** What kind of file this is, by its extension; null when we do not take it. */
export function fileKind(name: string): FileKind | null {
  const ext = extensionOf(name)
  for (const [kind, exts] of KINDS) if (exts.includes(ext)) return kind
  return null
}

export const ACCEPT = KINDS.flatMap(([, exts]) => exts.map(e => `.${e}`)).join(',')

/** The file's name as shown: trimmed, no path, no control characters, at most NAME_MAX. Null when nothing is left. */
export function cleanFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const base = raw.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const name = base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  if (!name) return null
  if (name.length <= NAME_MAX) return name
  const ext = extensionOf(name)
  // keep the extension, so a cut name is still a PDF
  return ext ? `${name.slice(0, NAME_MAX - ext.length - 2).trimEnd()}….${ext}` : name.slice(0, NAME_MAX)
}

/** Why this file cannot be added, in words for the person; null when it can. */
export function fileProblem(name: unknown, size: unknown, already = 0): string | null {
  const clean = cleanFileName(name)
  if (!clean) return 'That file has no name'
  if (!fileKind(clean)) return 'Add a PDF, a document, a spreadsheet, slides, a picture, a video or a zip'
  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes <= 0) return 'That file is empty'
  if (bytes > FILE_MAX_BYTES) return 'That file is over 200 MB'
  if (already >= FILES_PER_CLIENT) return `A client holds ${FILES_PER_CLIENT} files at most. Remove one first`
  return null
}

/** Is this URL one we handed out for an upload: on our storage base, one key, no path tricks. */
export function isOurUpload(url: unknown, base: string | null): url is string {
  if (typeof url !== 'string' || !base) return false
  const root = base.replace(/\/$/, '')
  if (!url.startsWith(`${root}/`)) return false
  const key = url.slice(root.length + 1)
  return Boolean(key) && !key.includes('/') && !key.includes('..') && !key.includes('?') && !key.includes('#')
}

/** 1.4 MB, 820 KB, 12 bytes */
export function sizeLabel(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** Newest first; a tie (same second) by name, so the list never shuffles between loads. */
export function sortFiles<T extends { uploaded_at: string; name: string }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => (b.uploaded_at.localeCompare(a.uploaded_at)) || a.name.localeCompare(b.name))
}
