/**
 * THE EDITOR PAGE AS ONE LIST OF JOBS (the owner, 24 Dec 2026: "im think of rebuilding this instead of having columns …
 * the first submission is drive file which they have finished, and anything that needs replaced we can just replace,
 * the files approved will have approved tags"). Pure: where each FILE of a job stands, what the job needs next, and
 * which filter it sits under. Nothing here is stored: it is read off the card's stage, its files, the client's ticks
 * and the last send-back, so a tag can never disagree with the card.
 */
import { assetIdOf, changeAssetsOf, currentFiles, isRetiredAt, LOCKED_STATUSES, stillToReplace, type FinalFile } from './final-files-core'
import { clipApprovalsOf } from './clip-approvals-core'
import { finishedEditOf } from './card-link-core'
import { handInRound, roundOf } from './edit-round-core'
import { pendingHandIn } from './drive-handin-core'
import { isMarkedDone } from './done-core'

export type FileState = 'check' | 'grade' | 'client' | 'fix' | 'approved'
export const FILE_STATE_WORDS: Record<FileState, string> = {
  check: 'To check', grade: 'Colour grade', client: 'With client', fix: 'Needs replacing', approved: 'Approved',
}

export type JobBucket = 'none' | FileState
export const JOB_FILTERS: readonly { key: 'all' | JobBucket; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'none', label: 'No files yet' },
  { key: 'check', label: 'To check' },
  { key: 'grade', label: 'Colour grade' },
  { key: 'client', label: 'With client' },
  { key: 'fix', label: 'Needs replacing' },
  { key: 'approved', label: 'Approved' },
]
export type JobFilter = (typeof JOB_FILTERS)[number]['key']
export const JOB_FILTER_KEYS = JOB_FILTERS.map(f => f.key)

export type JobCard = {
  status?: unknown
  owner_id?: string | null
  final_files?: unknown
  clip_approvals?: unknown
  change_assets?: unknown
  change_note_at?: unknown
  edit_round?: unknown
  client_round?: unknown
  client_rounds?: unknown
  drive_handins?: unknown
  done_at?: unknown
  link_url?: string | null
  link_kind?: string | null
  link_final?: boolean | null
  raw_assets_url?: string | null
  adhoc_post?: boolean | null
}

/** the job's files as they stand: the newest of each, without the ones dropped from the version being shown */
export function jobFiles(card: JobCard): FinalFile[] {
  const sentBack = card.status === 'revision_required'
  const round = sentBack ? handInRound(card) : roundOf(card)
  return currentFiles(card).filter(f => !isRetiredAt(f, round))
}

/** where a whole card stands, for a file nobody has singled out */
function stateOfStage(status: string): FileState {
  if (LOCKED_STATUSES.includes(status)) return 'approved'
  if (status === 'client_review') return 'client'
  if (status === 'colour_grade') return 'grade'
  if (status === 'client_changes_requested' || status === 'revision_required') return 'fix'
  return 'check'
}

/** every file's tag, by asset id. A new file is a new file: it starts unapproved whatever the one before it was. */
export function fileStates(card: JobCard): Map<string, FileState> {
  const status = String(card.status ?? '')
  const files = jobFiles(card)
  const ticked = new Set(clipApprovalsOf(card).map(a => a.file_id))
  const stage = stateOfStage(status)
  const out = new Map<string, FileState>()
  // sent back to the editor: the files named are the ones to replace; when none was named it is the whole job, until
  // the first new file lands (final-files-core.hasFinishedWork reads it the same way)
  const named = changeAssetsOf(card).filter(a => files.some(f => assetIdOf(f) === a))
  const waiting = new Set(stillToReplace(card))
  const since = String(card.change_note_at ?? '')
  const anyNew = status === 'revision_required' && !!since && files.some(f => f.uploaded_at > since)
  for (const f of files) {
    const id = assetIdOf(f)
    if (ticked.has(f.id)) { out.set(id, 'approved'); continue }
    if (status !== 'revision_required') { out.set(id, stage); continue }
    out.set(id, named.length > 0 ? (waiting.has(id) ? 'fix' : 'check') : anyNew ? 'check' : 'fix')
  }
  return out
}

export type JobView = {
  states: FileState[]
  /** handed in as a Drive or Dropbox link, with no files of its own on the card */
  linkOnly: boolean
  approved: number
  /** "2 of 5 approved" · "No files yet" · "Drive link handed in" */
  files: string
  bucket: JobBucket
  /** what happens next, in a few words */
  next: string
}

const count = (states: readonly FileState[], s: FileState) => states.filter(x => x === s).length

export function jobView(card: JobCard): JobView {
  const status = String(card.status ?? '')
  const states = [...fileStates(card).values()]
  const linkOnly = states.length === 0 && finishedEditOf(card) !== null
  const all: FileState[] = linkOnly ? [stateOfStage(status)] : states
  const approved = count(all, 'approved')
  const files = linkOnly ? 'Link handed in' : states.length === 0 ? 'No files yet' : `${approved} of ${states.length} approved`

  if (all.length === 0) {
    const copying = pendingHandIn(card) !== null
    return { states: all, linkOnly, approved, files, bucket: 'none', next: copying ? 'Files copying in' : card.owner_id ? 'Waiting for files' : 'Needs an editor' }
  }
  const bucket: FileState = (['fix', 'check', 'grade', 'client'] as const).find(s => count(all, s) > 0) ?? 'approved'
  const n = count(all, bucket)
  const next = isMarkedDone(card) ? 'Done'
    : bucket === 'fix' ? `${n} to replace`
    // the editor still holds it: the files are in, and nobody has been asked to check them
    : bucket === 'check' ? (status === 'draft_uploaded' || status === 'revision_required' ? 'Ready to send for checking' : `${n} to check`)
    : bucket === 'grade' ? `${n} to colour grade`
    : bucket === 'client' ? `${n} with client`
    : status === 'scheduled' ? 'Booked in'
    : status === 'published' ? 'Posted'
    : 'All approved'
  return { states: all, linkOnly, approved, files, bucket, next }
}

export type JobRow<T> = { card: T; view: JobView }

/** how many jobs sit under each filter; a job is counted once, under what it needs next */
export function jobCounts(rows: readonly { view: JobView }[]): Record<JobFilter, number> {
  const out = { all: rows.length, none: 0, check: 0, grade: 0, client: 0, fix: 0, approved: 0 } as Record<JobFilter, number>
  for (const r of rows) out[r.view.bucket] += 1
  return out
}

/** every word typed is in the job's name, its client or its editor */
export function jobMatches(query: string, ...said: (string | null | undefined)[]): boolean {
  const text = said.filter(Boolean).join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w))
}

/** what still needs somebody comes first, the soonest due on top; then the approved, then the ones marked done */
export function sortJobs<T extends JobCard & { due_date?: string | null; updated_at?: string | null }>(rows: readonly JobRow<T>[]): JobRow<T>[] {
  const rank = (r: JobRow<T>) => (isMarkedDone(r.card) ? 2 : r.view.bucket === 'approved' ? 1 : 0)
  return [...rows].sort((a, b) =>
    rank(a) - rank(b)
    || String(a.card.due_date || '9999').localeCompare(String(b.card.due_date || '9999'))
    || String(b.card.updated_at ?? '').localeCompare(String(a.card.updated_at ?? '')))
}

/** "Overdue, 6 Dec" · "Today" · "9 Jan" · "No date". A finished job is never overdue. */
export function jobDue(card: JobCard & { due_date?: string | null }, today: string, finished: boolean): { words: string; late: boolean } {
  const day = String(card.due_date ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { words: 'No date', late: false }
  const said = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' as const } : {}) })
  if (finished) return { words: said, late: false }
  if (day < today) return { words: `Overdue, ${said}`, late: true }
  return { words: day === today ? 'Today' : said, late: day === today }
}

/** a board column named in an old link or an Overview tile, as the filter that holds the same jobs */
export function filterOfColumn(column: string | null | undefined): JobFilter {
  if (column === 'quality_check') return 'check'
  if (column === 'colour_grade') return 'grade'
  if (column === 'with_client') return 'client'
  if (['ready_to_post', 'booked', 'posted', 'delivered'].includes(String(column))) return 'approved'
  return 'all'
}

/* ── WHAT A COMMENT IS ABOUT ("i thought we would know the comments too which video its comment and which version") ── */

export type CommentPlace = { file_id: string; name: string; version: number | null; at: number | null }

/** the video, its version and the second a comment is on; null = the whole job */
export function commentPlace(
  c: { video_file_id?: string | null; video_file_name?: string | null; video_timestamp_sec?: number | null },
  files: readonly { id: string; name: string; version: number }[],
): CommentPlace | null {
  if (!c.video_file_id) return null
  const f = files.find(x => x.id === c.video_file_id)
  return {
    file_id: c.video_file_id, name: f?.name ?? c.video_file_name ?? 'A video', version: f?.version ?? null,
    at: typeof c.video_timestamp_sec === 'number' ? c.video_timestamp_sec : null,
  }
}

/* ── THE CLIENT ASKED FOR A CHANGE: which files it is about ── */

/** the files the client wrote on and has not approved. None = they wrote about the job as a whole. */
export function filesAskedAbout(card: JobCard, clientComments: readonly { video_file_id?: string | null }[]): string[] {
  const on = new Set(clientComments.map(c => c.video_file_id).filter(Boolean))
  const ticked = new Set(clipApprovalsOf(card).map(a => a.file_id))
  return jobFiles(card).filter(f => on.has(f.id) && !ticked.has(f.id)).map(assetIdOf)
}
