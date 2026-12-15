import { NextResponse } from 'next/server'
import { AuthzError, authzErrorResponse, requireRole } from '@/app/lib/authz'
import { accessibleClientIds } from '@/app/lib/production-access'
import { TikTokError } from '@/app/lib/tiktok'

/** the client must be one this person works on — the same rule as the Meta connect */
export async function requireClient(clientId: string, role: Parameters<typeof requireRole>[0] = 'account_manager') {
  const me = await requireRole(role)
  const ids = await accessibleClientIds(me)
  if (ids !== null && !ids.includes(clientId)) throw new AuthzError('That client is not one of yours', 403)
  return me
}

export const fail = (e: unknown) => {
  if (e instanceof TikTokError) {
    const status = e.status && [400, 409, 503].includes(e.status) ? e.status : 502
    return NextResponse.json({ error: e.message }, { status })
  }
  const { error, status } = authzErrorResponse(e)
  return NextResponse.json({ error }, { status })
}

export const clientIdOf = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
