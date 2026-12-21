import type { DocMeta, MetaPatch, SearchHit } from '@/app/lib/docs-core'

/**
 * Everything the Docs screen asks of the server, as one interface — the real one talks to /api/docs; a test harness
 * can hand the same screen an in-memory one.
 */
export type Workspace = {
  pages: DocMeta[]
  favourites: string[]
  me: { id: string; name: string }
  people: { id: string; name: string }[]
  clients: { id: string; name: string }[]
}

export interface DocsApi {
  workspace(): Promise<Workspace>
  getPage(id: string): Promise<{ page: DocMeta; content: unknown[] }>
  create(input: { parent_id?: string | null; title?: string; after_id?: string | null }): Promise<DocMeta>
  patch(id: string, patch: MetaPatch): Promise<DocMeta>
  save(id: string, content: unknown[], session: string, seq: number, opts?: { keepalive?: boolean }): Promise<{ stale: boolean; updated_at: string }>
  action(id: string, action: 'trash' | 'restore' | 'duplicate' | 'favourite' | 'unfavourite'): Promise<{ page?: DocMeta }>
  deleteForever(id: string): Promise<void>
  search(q: string): Promise<SearchHit[]>
  /** upload a file; resolves to the address it can be read from */
  upload(file: File): Promise<string>
}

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
  getPage: async id => j(await fetch(`/api/docs/${encodeURIComponent(id)}`, { cache: 'no-store' })),
  create: async input => (await j<{ page: DocMeta }>(await fetch('/api/docs', json('POST', input)))).page,
  patch: async (id, patch) => (await j<{ page: DocMeta }>(await fetch(`/api/docs/${encodeURIComponent(id)}`, json('PATCH', patch)))).page,
  save: async (id, content, session, seq, opts) => {
    const body = { content, session, seq }
    // a keepalive request (the tab is closing) is capped at 64 KB by browsers; past that, a normal one is our best try
    const keep = !!opts?.keepalive && JSON.stringify(body).length < 60_000
    return j(await fetch(`/api/docs/${encodeURIComponent(id)}`, json('PUT', body, keep)))
  },
  action: async (id, action) => j(await fetch(`/api/docs/${encodeURIComponent(id)}/action`, json('POST', { action }))),
  deleteForever: async id => { await j(await fetch(`/api/docs/${encodeURIComponent(id)}`, { method: 'DELETE' })) },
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
