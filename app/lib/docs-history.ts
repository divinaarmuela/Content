import 'server-only'
import { table } from '@/lib/db'
import type { DocsActivity } from '@/lib/db-types'

/**
 * DOCS ACTIVITY — one line per thing done in Docs. Written from server routes only, and NEVER in the way of the
 * thing itself: a failed log line is reported and dropped, the save or move it describes has already happened.
 */
export type ActivityInput = { page_id: string | null; page_title: string | null; kind: string; detail: string | null }

export async function logDocsActivity(who: { id: string | null; name: string | null }, a: ActivityInput): Promise<void> {
  try {
    await table<DocsActivity>('docs_activity').insert({
      at: new Date().toISOString(), actor_id: who.id ?? null, actor_name: who.name || 'Someone', kind: a.kind,
      page_id: a.page_id, page_title: (a.page_title ?? '').slice(0, 300) || null, detail: a.detail ? a.detail.slice(0, 300) : null,
    })
  } catch (e) { console.error('[docs activity]', e) }
}
