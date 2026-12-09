import 'server-only'
import { table } from '@/lib/db'
import { metaChannelRange, metaInstagramStats } from './report-v2/meta-direct'
import type { MetaRange } from './analytics-meta-core'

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

const zoneOf = async (clientId: string) =>
  String(((await table<{ id: string; timezone?: string | null }>('clients').get(clientId).catch(() => null))?.timezone) ?? '').trim() || 'Australia/Melbourne'

/**
 * META'S OWN TOTALS FOR EACH OF A CLIENT'S CONNECTED INSTAGRAM AND FACEBOOK CHANNELS, for the days picked, by the
 * channel's provider account id. A channel Meta does not answer for is simply absent. READ ONLY, never throws.
 */
export async function metaTotalsFor(clientId: string, channels: readonly { platform: string; provider_account_id: string; username?: string | null; name?: string | null }[], from: string, to: string): Promise<Record<string, MetaRange>> {
  const out: Record<string, MetaRange> = {}
  try {
    const zone = await zoneOf(clientId)
    await Promise.all(channels.filter(c => c.platform === 'instagram' || c.platform === 'facebook').map(async c => {
      const sameKind = channels.filter(x => x.platform === c.platform).length
      const r = await metaChannelRange(clientId, c, sameKind, from, to, zone).catch(() => null)
      if (r) out[c.provider_account_id] = r
    }))
  } catch { /* the page shows what it showed before */ }
  return out
}
