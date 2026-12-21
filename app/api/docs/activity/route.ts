import { requireDocsUser } from '@/app/lib/docs'
import { listActivity } from '@/app/lib/docs-history'
import { respond } from '../respond'

/** DOCS ACTIVITY — GET ?person=&page=&from=YYYY-MM-DD&to=YYYY-MM-DD → { entries } (newest first, up to 200). */
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return respond(async () => {
    await requireDocsUser()
    const q = new URL(req.url).searchParams
    const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
    return { entries: await listActivity({ person: q.get('person'), page: q.get('page'), from: day(q.get('from')), to: day(q.get('to')) }) }
  })
}
