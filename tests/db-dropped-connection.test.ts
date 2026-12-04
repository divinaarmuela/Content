import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fetchAnswering } from '../lib/db'

/* ── one dropped connection is not a failure (Renée, 4 Dec 2026: a hand-in of 41 pictures failed on the 39th with
 *    "Database unreachable: fetch failed", and none went on the card) ── */

describe('a database call that got no answer is asked again', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('a drop, then an answer: the caller never hears of the drop', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', f)
    const res = await fetchAnswering('https://db.example/x.json', {})
    expect(res.status).toBe(200)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('three drops in a row is a real outage, said in the same words as before', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    vi.stubGlobal('fetch', f)
    await expect(fetchAnswering('https://db.example/x.json', {})).rejects.toThrow('Database unreachable: fetch failed')
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('an answer of any kind is an answer: a refusal or a server error is never repeated here', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', f)
    expect((await fetchAnswering('https://db.example/x.json', {})).status).toBe(500)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('a write that claims a unique key is not repeated: its second try would be refused by its own first', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    vi.stubGlobal('fetch', f)
    await expect(fetchAnswering('https://db.example/x.json', { method: 'PATCH' }, false)).rejects.toThrow('Database unreachable')
    expect(f).toHaveBeenCalledTimes(1)
    const src = readFileSync('lib/db.ts', 'utf8')
    expect(src).toContain("!rest.method || rest.method.toUpperCase() === 'GET' || !touchesUniq(path, rest.body))")
  })

  it('every call in the database layer goes through it', () => {
    const src = readFileSync('lib/db.ts', 'utf8')
    expect(src.match(/await fetch\(/g)?.length).toBe(1)
  })
})

describe('Delete is under each picture on a card (the owner, 4 Dec 2026)', () => {
  it('the picture grid draws it, asks once, and the card decides which files may go', () => {
    const grid = readFileSync('app/dashboard/board/DriveFolderFiles.tsx', 'utf8')
    expect(grid).toContain('data-tile-delete')
    expect(grid).toContain('data-tile-delete-ask')
    const card = readFileSync('app/dashboard/board/FilesToWorkFrom.tsx', 'utf8')
    expect(card).toContain('deleteRefusal(item as never, t.id, viewer) === null} onDelete={deleteCardFile}')
    expect(card).toContain("body: JSON.stringify({ action: 'delete', file_id: t.id })")
  })
})
