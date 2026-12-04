import 'server-only'
import { table } from '@/lib/db'
import type { Client } from '@/lib/db-types'
import { previousMonth } from '../client-report-core'
import { runChecks } from './checks'
import { readAccountMonth } from './fetch'
import { normaliseAccount } from './normalise'
import { V2_PLATFORMS, type RawAccountMonth, type V2Account, type V2Platform, type V2PlatformId, type V2Report, type ZernioFetch } from './types'
import { liveZernio } from './zernio'

/**
 * REPORT V2 — one client's month, read LIVE and READ ONLY (the preview page, 5 Nov 2026): the database is only read
 * (the client and its accounts), Zernio only asked, and nothing is saved anywhere.
 */
export async function accountsOfClient(clientId: string): Promise<V2Account[]> {
  const rows = await table<{ id: string; client_id: string | null; platform: string; provider_account_id: string | null; username: string | null; name: string | null; active?: boolean | null }>('social_accounts')
    .list({ where: a => a.client_id === clientId && a.active !== false && (V2_PLATFORMS as readonly string[]).includes(a.platform) && !!a.provider_account_id })
  const seen = new Set<string>()
  return rows.filter(a => !seen.has(a.platform) && seen.add(a.platform))
    .map(a => ({ id: String(a.provider_account_id), platform: a.platform as V2PlatformId, handle: a.username ?? a.name ?? null, rowId: a.id }))
    .sort((a, b) => V2_PLATFORMS.indexOf(a.platform) - V2_PLATFORMS.indexOf(b.platform))
}

export async function readReportV2(clientId: string, month: string, opts: { z?: ZernioFetch; today?: string; compareWithLastMonth?: boolean } = {}): Promise<V2Report> {
  const z = opts.z ?? liveZernio
  const client = await table<Client>('clients').get(clientId)
  if (!client) throw new Error('No such client')
  const accounts = await accountsOfClient(clientId)
  const profileId = String((client as { social_profile_id?: string | null }).social_profile_id ?? '') || null
  const today = opts.today ?? new Date().toISOString().slice(0, 10)
  // the live app reads our own numbers over Zernio's; a test that hands in recorded Zernio answers reads those alone
  return readFromAccounts(z, { clientId, clientName: client.name, profileId, accounts }, month, today, !!opts.compareWithLastMonth, opts.z ? undefined : ourNumbers)
}

/**
 * OUR OWN NUMBERS OVER ZERNIO'S (the owner, 4 Dec 2026; scrape-stats-core.ts): before a month is worked out, the
 * account's follower days get our own daily counts laid over Zernio's, and (the month being reported only) each
 * post's views, likes and comments are read live from its public page. Returns what to say on the report about it.
 */
export type OwnNumbers = (raw: RawAccountMonth, posts: boolean) => Promise<string[]>
/** FROM NOVEMBER 2026 (the owner, 4 Dec 2026: "starting November is ScrapeCreators, October is Zernio"): a month before
 *  it is reported from Zernio alone, as it was read at the time, so November is compared with October as October stood */
export const OWN_NUMBERS_FROM = '2026-11'
const ourNumbers: OwnNumbers = async (raw, posts) => {
  const notes: string[] = []
  try {
    const { withOurFollowerDays, liveNumbersOnto } = await import('../scrape-stats')
    if (raw.followerStats.ok) {
      raw.followerStats = { ok: true, data: await withOurFollowerDays(raw.followerStats.data, raw.account.id, raw.account.rowId, [previousMonth(raw.month), raw.month]) as never }
    }
    if (posts && raw.month >= OWN_NUMBERS_FROM) {
      const t = await liveNumbersOnto(raw.account.platform, raw.posts, { deadlineMs: 15_000 })
      if (t.asked) notes.push(`${t.asked - t.failed} of this month's posts had their views, likes and comments read live from the platform when this report was opened${t.failed ? ` (${t.failed} could not be read live and show Zernio's last count)` : ''}; reach and saves are Zernio's last count`)
    }
  } catch (e) { console.error('[report] our own numbers could not be read', e instanceof Error ? e.message : e) }
  return notes
}

/** the same, from accounts already known (the fixture tests call this) */
export async function readFromAccounts(z: ZernioFetch, c: { clientId: string; clientName: string; profileId: string | null; accounts: V2Account[] }, month: string, today: string, compareWithLastMonth = false, own?: OwnNumbers): Promise<V2Report> {
  const gaps: string[] = []
  if (!c.accounts.length) gaps.push('This client has no account connected in Zernio')
  const platforms: V2Platform[] = []
  // one account at a time: Zernio allows about 10 calls per 2 seconds
  for (const a of c.accounts) {
    const raw = await readAccountMonth(z, a, c.profileId, month, today)
    const said = own ? await own(raw, true) : []
    const p = normaliseAccount(raw)
    p.notes.push(...said)
    platforms.push(p)
  }
  let previous: { platforms: V2Platform[] } | null = null
  if (compareWithLastMonth) {
    const pm = previousMonth(month)
    previous = { platforms: [] }
    for (const a of c.accounts) {
      const raw = await readAccountMonth(z, a, c.profileId, pm, today)
      if (own) await own(raw, false)
      previous.platforms.push(normaliseAccount(raw))
    }
  }
  return {
    clientId: c.clientId, clientName: c.clientName, month, readAt: new Date().toISOString(),
    platforms, gaps, checks: runChecks(platforms, gaps, previous),
  }
}
