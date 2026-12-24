import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Releeph's ads are read, never written, and never another client's account (24 Dec 2026). */
const RELEEPH = 'bf5bd2fe-7e0a-4d1a-9ff2-54e6a0571a91'
const row = { id: RELEEPH, client_id: RELEEPH, token_encrypted: 'x', ad_account_id: 'act_999', test_campaign_ids: ['5'], all_accounts: false }
vi.mock('@/lib/db', () => ({ table: () => ({ get: async () => row, claim: async () => { throw new Error('wrote') } }) }))
vi.mock('../app/lib/secret-box', () => ({ decryptSecret: () => 'tok', encryptSecret: () => 'enc' }))
vi.mock('../app/lib/md-app', () => {
  class MdAppError extends Error { constructor(m: string, public status?: number) { super(m) } }
  return { MdAppError, mdAppReady: () => ({ ok: true, env: { appSecret: 's' } }), saveConnection: vi.fn() }
})
const calls: { path: string; method: string }[] = []
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
    const url = new URL(u); calls.push({ path: url.pathname, method: init?.method ?? 'GET' })
    const body = url.pathname.endsWith('/act_1119670301783249') ? { id: 'act_1119670301783249', name: 'releeph', currency: 'AUD' }
      : url.searchParams.get('level') === 'account' ? { data: [{ reach: '70', impressions: '100', spend: '9.5', clicks: '4' }] }
      : url.searchParams.get('level') === 'campaign' ? { data: [{ campaign_id: '1', campaign_name: 'A', reach: '50' }, { campaign_id: '2', campaign_name: 'B', reach: '50' }] }
      : { data: [] }
    return new Response(JSON.stringify(body))
  })
})

describe('a view-only client', () => {
  it('shows only its own account, whatever the row says', async () => {
    const { adsStatus } = await import('../app/lib/md-app-ads')
    const s = await adsStatus(RELEEPH)
    expect(s).toMatchObject({ viewOnly: true, error: null, accounts: [{ id: 'act_1119670301783249', name: 'releeph' }] })
    expect(s.connection?.ad_account_id).toBe('act_1119670301783249')
    expect(JSON.stringify(s)).not.toContain('token_encrypted')
    expect(calls.some(c => c.path.endsWith('/me/adaccounts'))).toBe(false)
  })
  it('reads the month from its own account, with reach from Meta and not a sum', async () => {
    const { adsResults } = await import('../app/lib/md-app-ads')
    const r = await adsResults(RELEEPH, '2026-11')
    expect(r.totals.reach).toBe(70)
    expect(r.rows).toHaveLength(2)
    expect(calls.every(c => c.method === 'GET' && c.path.includes('/act_1119670301783249/'))).toBe(true)
  })
  it('refuses every write before asking Meta anything', async () => {
    const m = await import('../app/lib/md-app-ads')
    await expect(m.pickAccount(RELEEPH, 'act_999')).rejects.toMatchObject({ status: 403 })
    await expect(m.createTestCampaign(RELEEPH)).rejects.toMatchObject({ status: 403 })
    await expect(m.deleteTestCampaign(RELEEPH, '5')).rejects.toMatchObject({ status: 403 })
    expect(calls).toEqual([])
  })
})
