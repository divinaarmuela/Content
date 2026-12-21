import { NextResponse } from 'next/server'
import { authzErrorResponse } from '@/app/lib/authz'

/** Run a Docs route body; any AuthzError (or other throw) becomes a plain JSON error the page can show. */
export async function respond(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json(await fn())
  } catch (e) {
    const { error, status } = authzErrorResponse(e)
    if (status >= 500) console.error('[docs]', e)
    return NextResponse.json({ error: status >= 500 ? 'Something went wrong. Try again.' : error }, { status })
  }
}
