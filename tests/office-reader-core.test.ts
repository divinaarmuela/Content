import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  OFFICE_ALIVE, OFFICE_REQ, isAgeRestricted, mayAsk, officeCap, officeDayKey, officeRequest, officeRes, officeState, parseStored, profileFrom, reelPlaysFrom,
  reelPlaysKey, shortcodeOf,
} from '../app/lib/office-reader-core'

/* ── our own office Instagram reader, asked from this app (the owner, 4 Dec 2026: "build the office reader") ── */

describe('the protocol is the auto project\'s, word for word', () => {
  it('the same list, heartbeat, answer key and day count the reader and unlk.ai use', () => {
    expect(OFFICE_REQ).toBe('ig:office:req')
    expect(OFFICE_ALIVE).toBe('ig:office:alive')
    expect(officeRes('abc')).toBe('ig:office:res:abc')
    // by the UTC date, as auto/lib/scrape/fallback.ts dayKey has it
    expect(officeDayKey(new Date('2026-12-04T23:30:00+11:00'))).toBe('ig:office:day:2026-12-04')
  })
  it('a request is what the reader expects: an id, the op, its arguments and when it was asked', () => {
    const r = officeRequest('clips', ['12345', null], 1_800_000_000_000, () => 0.5)
    expect(r).toMatchObject({ op: 'clips', args: ['12345', null], at: 1_800_000_000_000 })
    expect(r.id).toMatch(/^[a-z0-9]{8,}$/)
  })
  it('a stored answer is read whether the client wrote JSON text or the REST call already parsed it', () => {
    expect(parseStored('{"ok":true,"value":{"plays":[]}}')).toEqual({ ok: true, value: { plays: [] } })
    expect(parseStored({ ok: false, cls: 'blocked', message: 'x' })).toEqual({ ok: false, cls: 'blocked', message: 'x' })
    expect(parseStored('2026-12-04T01:00:00.000Z')).toBe('2026-12-04T01:00:00.000Z')
    expect(parseStored(null)).toBeNull()
  })
})

describe('the account is kept safe: the same ceiling, with room left for unlk.ai', () => {
  it('50 reads a day until 11 Dec 2026, 100 after, unless the override says otherwise', () => {
    expect(officeCap(new Date('2026-12-04T00:00:00Z'))).toBe(50)
    expect(officeCap(new Date('2026-12-11T00:00:00Z'))).toBe(100)
    expect(officeCap(new Date('2026-12-04T00:00:00Z'), '20')).toBe(20)
  })
  it('this app stops asking with a tenth of the day unused', () => {
    expect(mayAsk(44, 50)).toBe(true)
    expect(mayAsk(45, 50)).toBe(false)
    expect(mayAsk(89, 100)).toBe(true)
    expect(mayAsk(90, 100)).toBe(false)
  })
  it('says why it cannot be asked, in the order that matters', () => {
    const base = { configured: true, alive: '2026-12-04T01:00:00Z', stopped: null, block: null, usedToday: 3, cap: 50 }
    expect(officeState({ ...base, configured: false }).state).toBe('not_set_up')
    expect(officeState({ ...base, alive: null }).state).toBe('off')
    expect(officeState({ ...base, stopped: { reason: 'checkpoint' } }).state).toBe('stopped')
    expect(officeState({ ...base, block: { kind: 'slowed' } }).state).toBe('parked')
    expect(officeState({ ...base, usedToday: 45 }).state).toBe('at_limit')
    expect(officeState(base)).toEqual({ state: 'ready', words: 'The office reader is running (3 of 50 reads used today)' })
  })
})

describe('reading its answers', () => {
  it('a post link gives its shortcode', () => {
    expect(shortcodeOf('https://www.instagram.com/reel/DgJn5ubTymj/')).toBe('DgJn5ubTymj')
    expect(shortcodeOf('https://www.instagram.com/p/DgOxfORiIAe/?img_index=1')).toBe('DgOxfORiIAe')
    expect(shortcodeOf('https://www.instagram.com/luxelaserskinsolutions/reel/Df_G-I_AaCf/')).toBe('Df_G-I_AaCf')
    expect(shortcodeOf('https://www.instagram.com/luxelaserskinsolutions/')).toBeNull()
    expect(shortcodeOf(null)).toBeNull()
  })
  it('the Reels tab answer becomes shortcode → plays; a reel with no count is left out, never a 0', () => {
    expect(reelPlaysFrom({ plays: [{ shortcode: 'DgJn5ubTymj', plays: 1840 }, { shortcode: 'x', plays: 0 }, { shortcode: '', plays: 9 }, { plays: 4 }], next: null }))
      .toEqual({ DgJn5ubTymj: 1840 })
    expect(reelPlaysFrom(null)).toEqual({})
  })
  it('the profile answer gives the account\'s id and followers', () => {
    expect(profileFrom({ id: '4567', username: 'luxe', followers: 8044 })).toEqual({ id: '4567', followers: 8044 })
    expect(profileFrom({ username: 'luxe' })).toBeNull()
  })
  it('knows the scraper\'s age-restricted refusal (ScrapeCreators\' own words, 4 Dec 2026)', () => {
    expect(isAgeRestricted('ScrapeCreators 403: Shoot it looks like the post is age restricted :( We only scrape public data')).toBe(true)
    expect(isAgeRestricted('ScrapeCreators 404: Post not found')).toBe(false)
  })
  it('one account\'s reel plays are kept under one key', () => {
    expect(reelPlaysKey('LuxeLaserSkinSolutions')).toBe('mdm:ig:clips:luxelaserskinsolutions')
  })
})

describe('where it is wired', () => {
  const lib = readFileSync('app/lib/office-reader.ts', 'utf8')
  it('every ask is counted against the shared day before it is sent', () => {
    expect(lib).toContain("await countRead(now)\n  await kv('RPUSH', OFFICE_REQ, JSON.stringify(req))".replace(/\n/g, lib.includes('\r\n') ? '\r\n' : '\n'))
    expect(lib).toContain("const n = await kv<number>('INCR', key)")
  })
  it('it is asked for the Reels tab, never post by post, and only when it is ready', () => {
    expect(lib).toContain("await ask('clips', [String(userId), null], until)")
    expect(lib).not.toContain("ask('post'")
    expect(lib).toContain("if (status.state !== 'ready') return { ok: false, why: status.words, state: status.state }")
  })
  it('the report sends it only the reels a scraper was refused as age restricted', () => {
    const stats = readFileSync('app/lib/scrape-stats.ts', 'utf8')
    expect(stats).toContain('if (isAgeRestricted(a.error)) restricted.push(p)')
    expect(readFileSync('app/lib/report-v2/read.ts', 'utf8')).toContain("if (raw.account.platform === 'instagram' && t.restricted.length) {")
  })
})
