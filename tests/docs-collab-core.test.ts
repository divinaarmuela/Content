import { describe, expect, it } from 'vitest'
import {
  LOOK_BACK_MS, fromB64, liveOn, liveRoot, newEpoch, personColour, plainSaveVerdict, pushKeyPrefix, pushKeyTime, readFrom, toB64,
} from '../app/lib/docs-collab-core'

describe('docs live editing: the pure half', () => {
  it('reads a push key’s time, and makes the prefix that sorts before every later key', () => {
    const t = Date.UTC(2026, 11, 29, 3, 0, 0)
    const key = pushKeyPrefix(t) + 'abcdefghijkl'
    expect(pushKeyTime(key)).toBe(t)
    expect(pushKeyPrefix(t + 1) > key).toBe(true)
    expect(pushKeyPrefix(t - 1) < key).toBe(true)
    expect(pushKeyTime('short')).toBeNull()
    expect(pushKeyTime('!!!!!!!!xx')).toBeNull()
  })

  it('opening a page reads from a minute before the snapshot, so a late-stored change is never skipped', () => {
    const t = Date.UTC(2026, 11, 29)
    const upto = pushKeyPrefix(t) + 'zzzzzzzzzzzz'
    const from = readFrom(upto)!
    expect(pushKeyTime(from)).toBe(t - LOOK_BACK_MS)
    const lateButOlder = pushKeyPrefix(t - 5000) + 'aaaaaaaaaaaa'
    expect(lateButOlder > from).toBe(true)
    expect(readFrom(null)).toBeNull()
  })

  it('base64 round-trips any bytes, large ones too', () => {
    const big = new Uint8Array(200_000).map((_, i) => (i * 7) % 256)
    expect(fromB64(toB64(big))).toEqual(big)
    expect(fromB64(toB64(new Uint8Array()))).toEqual(new Uint8Array())
  })

  it('the switch: all pages, listed pages, or off', () => {
    expect(liveOn(true, 'p')).toBe(true)
    expect(liveOn({ pages: { p: true } }, 'p')).toBe(true)
    expect(liveOn({ pages: { p: true } }, 'q')).toBe(false)
    expect(liveOn(false, 'p')).toBe(false)
    expect(liveOn(null, 'p')).toBe(false)
  })

  it('an old tab’s whole-page save cannot overwrite a live page; when live is off it resets the live state', () => {
    expect(plainSaveVerdict({ live: true, switchOn: true, liveStateExists: true })).toBe('save')
    expect(plainSaveVerdict({ live: false, switchOn: true, liveStateExists: true })).toBe('refuse')
    expect(plainSaveVerdict({ live: false, switchOn: true, liveStateExists: false })).toBe('save')
    expect(plainSaveVerdict({ live: false, switchOn: false, liveStateExists: true })).toBe('save-and-reset')
    expect(plainSaveVerdict({ live: false, switchOn: false, liveStateExists: false })).toBe('save')
  })

  it('paths are only ever under /mdm/live/docs_edit, and a colour is steady per person', () => {
    expect(liveRoot('abc-1', 'e1')).toBe('/mdm/live/docs_edit/abc-1/e/e1')
    expect(() => liveRoot('../x', 'e1')).toThrow()
    expect(() => liveRoot('a', 'e/1')).toThrow()
    expect(personColour('u1')).toBe(personColour('u1'))
    expect(newEpoch(1).length).toBeGreaterThan(2)
  })
})
