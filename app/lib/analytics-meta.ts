import 'server-only'
import { table } from '@/lib/db'
import { metaInstagramStats } from './report-v2/meta-direct'

/**
 * META'S FIGURES FOR ONE CLIENT'S INSTAGRAM POSTS BETWEEN TWO DAYS (analytics-meta-core has the why). Null when the
 * client is not connected through our own Meta app, has no Instagram account ticked, or Meta does not answer: the
 * page then shows what it showed before. READ ONLY, and it never throws.
 */
export async function metaStatsFor(clientId: string, from: string, to: string): Promise<Map<string, Record<string, number>> | null> {
  try {
    const zone = String(((await table<{ id: string; timezone?: string | null }>('clients').get(clientId).catch(() => null))?.timezone) ?? '').trim() || 'Australia/Melbourne'
    return await metaInstagramStats(clientId, from, to, zone)
  } catch { return null }
}
