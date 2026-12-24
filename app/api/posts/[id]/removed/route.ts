import { NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import type { PostAnalytic, PublishJob } from '@/lib/db-types'
import { authzErrorResponse, requireSignedIn } from '@/app/lib/authz'
import { loadPostState, mayActOn } from '@/app/lib/post-stage'
import { removedPlatforms } from '@/app/lib/post-analytics-core'

/**
 * GET /api/posts/<id>/removed — the networks a posted post is no longer on, from what the provider last reported
 * (`post_analytics`, refreshed with the numbers). Read only when a posted post is opened, and only that post's own rows:
 * its booking names its jobs, and a report carries its job's item (reading both whole tables took 14 seconds).
 */
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestCache(async () => {
    try {
      const user = await requireSignedIn()
      const { id } = await params
      const { post } = await loadPostState(id)
      if (!post) return NextResponse.json({ error: 'That post is not there any more.' }, { status: 404 })
      if (user.role === 'client' || !(await mayActOn(user, post))) return NextResponse.json({ error: 'Not one of your posts.' }, { status: 403 })
      const jobIds = post.booking?.job_ids ?? []
      const jobs = await Promise.all(jobIds.map(j => table<PublishJob>('publish_jobs').get(j)))
      const items = [...new Set(jobs.map(j => j?.content_item_id).filter((x): x is string => !!x))]
      const rows = (await Promise.all(items.map(item_id => table<PostAnalytic>('post_analytics').list({ by: { item_id } })))).flat()
        .filter(r => jobIds.includes(String(r.publish_job_id ?? '')))
      return NextResponse.json({ removed: [...new Set(rows.flatMap(r => removedPlatforms(r.raw)))] })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
