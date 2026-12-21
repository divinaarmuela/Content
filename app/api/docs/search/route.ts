import { requireDocsUser, search } from '@/app/lib/docs'
import { respond } from '../respond'

/** The quick finder over every live page's title and words.  GET ?q= → { hits } */
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  return respond(async () => {
    await requireDocsUser()
    const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 200)
    return { hits: await search(q) }
  })
}
