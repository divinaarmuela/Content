import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  FILE_MAX_BYTES, FILES_PER_CLIENT, NAME_MAX, cleanFileName, fileKind, fileProblem, isOurUpload, sizeLabel, sortFiles,
} from '../app/lib/deliverable-files-core'

describe('client deliverable files', () => {
  it('takes documents, sheets, slides, pictures, videos and zips; refuses the rest', () => {
    expect(fileKind('Final Deliverables.PDF')).toBe('pdf')
    expect(fileKind('scope.docx')).toBe('doc')
    expect(fileKind('posts.xlsx')).toBe('sheet')
    expect(fileKind('deck.key')).toBe('slides')
    expect(fileKind('still.jpg')).toBe('image')
    expect(fileKind('cut.mov')).toBe('video')
    expect(fileKind('stills.zip')).toBe('zip')
    expect(fileKind('setup.exe')).toBeNull()
    expect(fileKind('noextension')).toBeNull()
  })

  it('cleans names: no path, no control characters, long ones keep their extension', () => {
    expect(cleanFileName('C:\\Users\\x\\Brief.pdf')).toBe('Brief.pdf')
    expect(cleanFileName('a/b/../Brief.pdf')).toBe('Brief.pdf')
    expect(cleanFileName('  Final\u0000  brief .pdf ')).toBe('Final brief .pdf')
    expect(cleanFileName('   ')).toBeNull()
    expect(cleanFileName(42)).toBeNull()
    const long = cleanFileName(`${'x'.repeat(400)}.pdf`)!
    expect(long.length).toBeLessThanOrEqual(NAME_MAX)
    expect(long.endsWith('.pdf')).toBe(true)
  })

  it('says why a file cannot be added', () => {
    expect(fileProblem('Brief.pdf', 1000)).toBeNull()
    expect(fileProblem('', 1000)).toMatch(/no name/)
    expect(fileProblem('virus.exe', 1000)).toMatch(/PDF/)
    expect(fileProblem('Brief.pdf', 0)).toMatch(/empty/)
    expect(fileProblem('Brief.pdf', FILE_MAX_BYTES + 1)).toMatch(/200 MB/)
    expect(fileProblem('Brief.pdf', 1000, FILES_PER_CLIENT)).toMatch(/at most/)
  })

  it('a saved URL must be one of our uploads, one key on our base', () => {
    const base = 'https://pub-x.r2.dev/'
    expect(isOurUpload('https://pub-x.r2.dev/123-ab-deliverable-Brief.pdf', base)).toBe(true)
    expect(isOurUpload('https://evil.example/123-Brief.pdf', base)).toBe(false)
    expect(isOurUpload('https://pub-x.r2.dev/a/b.pdf', base)).toBe(false)
    expect(isOurUpload('https://pub-x.r2.dev/..%2Fb.pdf'.replace('%2F', '/'), base)).toBe(false)
    expect(isOurUpload('https://pub-x.r2.dev/', base)).toBe(false)
    expect(isOurUpload('https://pub-x.r2.dev/x.pdf', null)).toBe(false)
    expect(isOurUpload(5, base)).toBe(false)
  })

  it('sizes in words; newest first, ties by name', () => {
    expect(sizeLabel(12)).toBe('12 bytes')
    expect(sizeLabel(820 * 1024)).toBe('820 KB')
    expect(sizeLabel(1.4 * 1024 * 1024)).toBe('1.4 MB')
    expect(sizeLabel(null)).toBe('')
    const s = sortFiles([
      { name: 'b', uploaded_at: '2026-12-01T00:00:00Z' },
      { name: 'c', uploaded_at: '2026-12-29T00:00:00Z' },
      { name: 'a', uploaded_at: '2026-12-01T00:00:00Z' },
    ])
    expect(s.map(x => x.name)).toEqual(['c', 'a', 'b'])
  })

  it('the route checks who may add and remove on the server, and the tab is on the client page', () => {
    const route = readFileSync('app/api/website/clients/[id]/deliverable-files/route.ts', 'utf8')
    expect(route).toMatch(/requireRole\('scheduler'\)/)
    expect(route).toMatch(/edit: me\.role === 'super_admin' \|\| me\.role === 'account_manager'/)
    expect(route.match(/if \(!edit\) return NextResponse\.json/g)?.length).toBe(2)
    expect(route).toMatch(/row\.client_id !== id/)
    expect(route).toMatch(/headStoredObject/)
    const layout = readFileSync('app/dashboard/clients/[id]/layout.tsx', 'utf8')
    expect(layout).toMatch(/label: 'Deliverables'/)
  })
})
