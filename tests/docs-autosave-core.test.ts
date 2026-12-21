import { describe, expect, it } from 'vitest'
import { SaveQueue, KeyedSaveQueues, acceptSave, type Timers } from '../app/lib/docs-autosave-core'

function fakeTimers() {
  let now = 0
  const list: { at: number; fn: () => void; id: number }[] = []
  let next = 1
  const t: Timers = {
    set: (fn, ms) => { const id = next++; list.push({ at: now + ms, fn, id }); return id },
    clear: h => { const i = list.findIndex(x => x.id === h); if (i >= 0) list.splice(i, 1) },
  }
  const advance = async (ms: number) => {
    now += ms
    for (;;) {
      list.sort((a, b) => a.at - b.at)
      const due = list[0]
      if (!due || due.at > now) break
      list.shift(); due.fn()
      await Promise.resolve()
    }
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  return { t, advance }
}

function deferred() {
  let resolve!: () => void, reject!: (e: Error) => void
  const p = new Promise<void>((r, j) => { resolve = r; reject = j })
  return { p, resolve, reject }
}

describe('SaveQueue', () => {
  it('waits for typing to stop, then saves the newest value once', async () => {
    const { t, advance } = fakeTimers()
    const sent: [string, number][] = []
    const statuses: string[] = []
    const q = new SaveQueue<string>({ delay: 600, timers: t, send: async (v, s) => { sent.push([v, s]) }, onStatus: s => statuses.push(s) })
    q.change('a'); await advance(300)
    q.change('ab'); await advance(300)
    expect(sent).toEqual([])
    await advance(300)
    expect(sent).toEqual([['ab', 1]])
    expect(q.state).toBe('saved')
    expect(statuses).toContain('saving')
  })

  it('only one save in flight; edits made meanwhile go as one newer save', async () => {
    const { t, advance } = fakeTimers()
    const sent: [string, number][] = []
    const gates: ReturnType<typeof deferred>[] = []
    const q = new SaveQueue<string>({ delay: 100, timers: t, send: (v, s) => { sent.push([v, s]); const d = deferred(); gates.push(d); return d.p } })
    q.change('1'); await advance(100)
    expect(sent.length).toBe(1)
    q.change('12'); await advance(100)
    q.change('123'); await advance(100)
    expect(sent.length).toBe(1) // still waiting on the first
    gates[0].resolve(); await advance(0)
    expect(sent).toEqual([['1', 1], ['123', 2]])
    gates[1].resolve(); await advance(0)
    expect(q.state).toBe('saved')
    expect(q.dirty).toBe(false)
  })

  it('flush sends at once and resolves after everything is stored', async () => {
    const { t } = fakeTimers()
    const sent: string[] = []
    const q = new SaveQueue<string>({ delay: 10_000, timers: t, send: async v => { sent.push(v) } })
    q.change('x')
    await q.flush()
    expect(sent).toEqual(['x'])
    expect(q.dirty).toBe(false)
  })

  it('a failed save is kept and tried again; a newer edit replaces it', async () => {
    const { t, advance } = fakeTimers()
    const sent: string[] = []
    let fail = true
    const q = new SaveQueue<string>({ delay: 100, retryMs: 1000, timers: t, send: async v => { sent.push(v); if (fail) throw new Error('offline') } })
    q.change('a'); await advance(100)
    expect(q.state).toBe('error')
    expect(q.dirty).toBe(true)
    fail = false
    await advance(1000)
    expect(sent).toEqual(['a', 'a'])
    expect(q.state).toBe('saved')
  })
})

describe('acceptSave — an older save from the same tab never wins', () => {
  it('rules', () => {
    expect(acceptSave(null, { session: 's', seq: 1 })).toBe(true)
    expect(acceptSave({ last_session: 's', last_seq: 4 }, { session: 's', seq: 5 })).toBe(true)
    expect(acceptSave({ last_session: 's', last_seq: 5 }, { session: 's', seq: 5 })).toBe(false)
    expect(acceptSave({ last_session: 's', last_seq: 5 }, { session: 's', seq: 3 })).toBe(false)
    expect(acceptSave({ last_session: 'other', last_seq: 99 }, { session: 's', seq: 1 })).toBe(true)
  })
})

describe('KeyedSaveQueues — page titles: a newer title is never overwritten by an older one', () => {
  it('the bug: "ZZ Test " saved by the pause, "ZZ Test page" on blur while the first is still out → stored is the newest', async () => {
    const { t, advance } = fakeTimers()
    const stored: Record<string, string> = {}
    const order: string[] = []
    const first = deferred()
    let calls = 0
    const qs = new KeyedSaveQueues<string>(key => ({
      delay: 400, timers: t,
      send: async v => {
        calls++
        order.push(`start ${v}`)
        if (calls === 1) await first.p // the first save is slow (a cold server)
        stored[key] = v
        order.push(`end ${v}`)
      },
    }))
    qs.change('p1', 'ZZ Test ')
    await advance(400) // the pause sends it
    qs.change('p1', 'ZZ Test page')
    const blur = qs.flush('p1') // clicking into the body
    await advance(0)
    expect(order).toEqual(['start ZZ Test ']) // the newer one waits; it is not sent alongside
    expect(qs.dirty).toBe(true)
    first.resolve()
    await blur
    expect(order).toEqual(['start ZZ Test ', 'end ZZ Test ', 'start ZZ Test page', 'end ZZ Test page'])
    expect(stored.p1).toBe('ZZ Test page')
    expect(qs.dirty).toBe(false)
  })

  it('keeps pages apart and flushAll sends every page at once', async () => {
    const { t } = fakeTimers()
    const stored: Record<string, string> = {}
    const qs = new KeyedSaveQueues<string>(key => ({ delay: 400, timers: t, send: async v => { stored[key] = v } }))
    qs.change('a', 'A1'); qs.change('b', 'B1'); qs.change('a', 'A2')
    expect(stored).toEqual({})
    await qs.flushAll()
    expect(stored).toEqual({ a: 'A2', b: 'B1' })
  })
})
