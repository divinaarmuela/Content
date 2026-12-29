import type { DocMeta, MetaPatch, SearchHit } from '@/app/lib/docs-core'
import { watchTable } from '@/lib/db-client'
import type { CommentRow, NewComment, ShareAccess } from '@/app/lib/docs-share-core'
import type { ActivityLite } from '@/app/lib/docs-history-core'
import type { DbRow, DbSchema, RowPatch, SchemaOp } from '@/app/lib/docs-db-core'

/**
 * Everything the Docs screen asks of the server, as one interface — the real one talks to /api/docs; a test harness
 * can hand the same screen an in-memory one.
 */
export type Workspace = {
  pages: DocMeta[]
  favourites: string[]
  me: { id: string; name: string }
  people: { id: string; name: string }[]
  clients: { id: string; name: string; share_token?: string | null }[]
}

export interface DocsApi {
  workspace(): Promise<Workspace>
  /** the page list, live (optional: a test harness may leave it out and the list loads once) */
  subscribePages?(onPages: (pages: DocMeta[]) => void): () => void
  getPage(id: string): Promise<{ page: DocMeta; content: unknown[] }>
  create(input: { parent_id?: string | null; title?: string; after_id?: string | null; kind?: 'database' }): Promise<DocMeta>
  patch(id: string, patch: MetaPatch): Promise<DocMeta>
  save(id: string, content: unknown[], session: string, seq: number, opts?: { keepalive?: boolean; live?: boolean }): Promise<{ stale: boolean; updated_at: string }>
  action(id: string, action: 'trash' | 'restore' | 'duplicate' | 'favourite' | 'unfavourite'): Promise<{ page?: DocMeta }>
  deleteForever(id: string): Promise<void>
  search(q: string): Promise<SearchHit[]>
  /** upload a file; resolves to the address it can be read from */
  upload(file: File): Promise<string>

  /* databases (stage 2) */
  getDatabase(id: string): Promise<{ schema: DbSchema; rev: number; rows: DbRow[] }>
  schemaOp(id: string, op: SchemaOp): Promise<{ schema: DbSchema; rev: number }>
  createRow(databaseId: string, input: { id: string; sort_key?: string; title?: string; values?: Record<string, unknown> }): Promise<DbRow>
  patchRow(rowId: string, patch: RowPatch, session: string, seq: number): Promise<{ row: DbRow; taken: string[] }>
  rowAction(rowId: string, action: 'trash' | 'restore' | 'duplicate'): Promise<{ row: DbRow }>
  deleteRowForever(rowId: string): Promise<void>
  getRow(rowId: string): Promise<{ row: DbRow; schema: DbSchema; database: DocMeta; content: unknown[] }>

  /* sharing to the client portal + comments (stage 3) */
  getShare(id: string): Promise<ShareState>
  setShare(id: string, input: { access: 'off' | ShareAccess; include_subpages: boolean }): Promise<ShareState>
  comments(id: string): Promise<CommentRow[]>
  addComment(id: string, input: NewComment & { client_key: string }): Promise<CommentRow>
  resolveComment(pageId: string, commentId: string, resolved: boolean): Promise<CommentRow>

  /* page history + activity */
  history(id: string): Promise<{ versions: VersionMeta[]; latest_at: string | null }>
  version(id: string, versionId: string): Promise<{ version: VersionMeta; content: unknown[] }>
  restoreVersion(id: string, versionId: string, seenLatestAt: string | null): Promise<{ restored_at: string }>
  activity(filter: { person?: string | null; page?: string | null; from?: string | null; to?: string | null }): Promise<ActivityLite[]>
}

export type VersionMeta = { id: string; page_id: string; at: string; started_at: string; actor_id: string | null; actor_name: string; reason: string; title: string | null; icon: string | null }

export type ShareState = { access: 'off' | ShareAccess; include_subpages: boolean; client_id: string | null; shared_by_name: string | null; inherited_from: string | null }

async function j<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string })?.error || `Something went wrong (${res.status})`)
  return body as T
}

const json = (method: string, body?: unknown, keepalive = false): RequestInit => ({
  method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), keepalive,
})

export const httpDocsApi: DocsApi = {
  workspace: async () => j<Workspace>(await fetch('/api/docs', { cache: 'no-store' })),
  subscribePages: onPages => watchTable<DocMeta>('docs_pages', onPages, m => console.warn('docs: live page list paused:', m)),
  getPage: async id => j(await fetch(`/api/docs/${encodeURIComponent(id)}`, { cache: 'no-store' })),
  create: async input => (await j<{ page: DocMeta }>(await fetch('/api/docs', json('POST', input)))).page,
  patch: async (id, patch) => (await j<{ page: DocMeta }>(await fetch(`/api/docs/${encodeURIComponent(id)}`, json('PATCH', patch)))).page,
  save: async (id, content, session, seq, opts) => {
    const body = { content, session, seq, ...(opts?.live ? { live: true } : {}) }
    // a keepalive request (the tab is closing) is capped at 64 KB by browsers; past that, a normal one is our best try
    const keep = !!opts?.keepalive && JSON.stringify(body).length < 60_000
    return j(await fetch(`/api/docs/${encodeURIComponent(id)}`, json('PUT', body, keep)))
  },
  action: async (id, action) => j(await fetch(`/api/docs/${encodeURIComponent(id)}/action`, json('POST', { action }))),
  deleteForever: async id => { await j(await fetch(`/api/docs/${encodeURIComponent(id)}`, { method: 'DELETE' })) },
  getDatabase: async id => j(await fetch(`/api/docs/db/${encodeURIComponent(id)}`, { cache: 'no-store' })),
  schemaOp: async (id, op) => j(await fetch(`/api/docs/db/${encodeURIComponent(id)}`, json('POST', { op }))),
  createRow: async (dbId, input) => (await j<{ row: DbRow }>(await fetch(`/api/docs/db/${encodeURIComponent(dbId)}/rows`, json('POST', input)))).row,
  patchRow: async (id, patch, session, seq) => j(await fetch(`/api/docs/rows/${encodeURIComponent(id)}`, json('PATCH', { patch, session, seq }))),
  rowAction: async (id, action) => j(await fetch(`/api/docs/rows/${encodeURIComponent(id)}`, json('POST', { action }))),
  deleteRowForever: async id => { await j(await fetch(`/api/docs/rows/${encodeURIComponent(id)}`, { method: 'DELETE' })) },
  getRow: async id => j(await fetch(`/api/docs/rows/${encodeURIComponent(id)}`, { cache: 'no-store' })),
  getShare: async id => j(await fetch(`/api/docs/${encodeURIComponent(id)}/share`, { cache: 'no-store' })),
  setShare: async (id, input) => j(await fetch(`/api/docs/${encodeURIComponent(id)}/share`, json('PUT', input))),
  comments: async id => (await j<{ comments: CommentRow[] }>(await fetch(`/api/docs/${encodeURIComponent(id)}/comments`, { cache: 'no-store' }))).comments,
  addComment: async (id, input) => (await j<{ comment: CommentRow }>(await fetch(`/api/docs/${encodeURIComponent(id)}/comments`, json('POST', input)))).comment,
  resolveComment: async (pageId, commentId, resolved) => (await j<{ comment: CommentRow }>(await fetch(`/api/docs/${encodeURIComponent(pageId)}/comments`, json('PATCH', { comment_id: commentId, resolved })))).comment,
  history: async id => j(await fetch(`/api/docs/${encodeURIComponent(id)}/history`, { cache: 'no-store' })),
  version: async (id, v) => j(await fetch(`/api/docs/${encodeURIComponent(id)}/history?v=${encodeURIComponent(v)}`, { cache: 'no-store' })),
  restoreVersion: async (id, v, seen) => j(await fetch(`/api/docs/${encodeURIComponent(id)}/history`, json('POST', { version_id: v, seen_latest_at: seen }))),
  activity: async f => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(f)) if (v) q.set(k, v)
    return (await j<{ entries: ActivityLite[] }>(await fetch(`/api/docs/activity?${q}`, { cache: 'no-store' }))).entries
  },
  search: async q => (await j<{ hits: SearchHit[] }>(await fetch(`/api/docs/search?q=${encodeURIComponent(q)}`))).hits,
  upload: async file => {
    const signed = await j<{ signedUrl: string; publicUrl: string; contentType: string }>(
      await fetch('/api/docs/upload', json('POST', { name: file.name, type: file.type, size: file.size })),
    )
    const put = await fetch(signed.signedUrl, { method: 'PUT', headers: { 'content-type': signed.contentType }, body: file })
    if (!put.ok) throw new Error('The upload did not finish. Try again.')
    return signed.publicUrl
  },
}
