import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'
import { brandList } from '../app/lib/brand-list-core'
import { roleSatisfies, type Role } from '../app/lib/identity-core'

/** THE BRAND TAB on Editor and Designer (23 Dec 2026): the list, and what an editor may and may not do through it. */

const BASE = 'https://files.example.invalid'
let role: Role = 'editor'
class AuthzError extends Error { constructor(m: string, public status: number) { super(m) } }
vi.mock('../app/lib/authz', async () => {
  const core = await import('../app/lib/identity-core')
  return {
    requireRole: async (required: Role) => {
      if (!core.roleSatisfies(role, required)) throw new AuthzError('Insufficient permissions', 403)
      return { id: 'u1', role, email: 'ed@example.invalid' }
    },
    roleSatisfies: core.roleSatisfies,
    authzErrorResponse: (e: unknown) => e instanceof AuthzError ? { error: e.message, status: e.status } : { error: String(e), status: 500 },
  }
})
const stored = vi.fn(async (_url: string): Promise<{ bytes: number } | null> => ({ bytes: 10 }))
vi.mock('@/app/lib/storage', () => ({
  publicBase: () => BASE, headStoredObject: (u: string) => stored(u),
  signUpload: async (n: string) => ({ signedUrl: `${BASE}/put/${n}`, publicUrl: `${BASE}/${n}` }),
}))
const send = vi.fn(async (_e: unknown) => ({}))
vi.mock('../app/inngest/client', () => ({ inngest: { send: (e: unknown) => send(e) } }))
vi.mock('../app/lib/gdrive-mirror', () => ({ mirrorBrandDoc: () => undefined }))
vi.mock('../app/lib/mailer', () => ({ notify: vi.fn(), renderEmail: vi.fn(), escapeHtml: (s: string) => s }))

const { POST, DELETE } = await import('../app/api/clients/[id]/brand/route')
const { PATCH } = await import('../app/api/clients/[id]/brand/profile/route')
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const req = (body: unknown) => new Request('https://x.test/', { method: 'POST', body: JSON.stringify(body) })
let fake: ReturnType<typeof seedDb>
const profile = () => (fake.rows('clients')[0] as unknown as { brand_profile: { rev: number; notes: string; logo_files: { name: string; url: string; from?: string }[] } }).brand_profile

beforeEach(() => {
  role = 'editor'; send.mockClear(); stored.mockClear()
  fake = seedDb({ clients: [{ id: 'c1', name: 'ZZ TEST', brand_profile: { rev: 2, notes: 'Keep me', logo_files: [{ name: 'a.svg', url: `${BASE}/a.svg` }] } }] as unknown as Row[] })
})
afterEach(() => fake.restore())

describe('an editor on the Brand tab', () => {
  it('adds a file: everything already there stays, and it is the team’s file, not the client’s', async () => {
    const res = await POST(req({ action: 'add_files', files: [{ name: 'b.png', url: `${BASE}/b.png` }] }), ctx)
    expect(res.status).toBe(200)
    expect(profile()).toMatchObject({ rev: 3, notes: 'Keep me' })
    expect(profile().logo_files).toEqual([{ name: 'a.svg', url: `${BASE}/a.svg` }, { name: 'b.png', url: `${BASE}/b.png` }])
  })
  it('sends a guidelines PDF to the same AI scan', async () => {
    const res = await POST(req({ action: 'scan', url: `${BASE}/guide.pdf`, filename: 'guide.pdf' }), ctx)
    expect(res.status).toBe(202)
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ name: 'app/brand.scan.requested' }))
  })
  it('cannot add or scan an address that is not our storage, or a file that never arrived', async () => {
    expect((await POST(req({ action: 'add_files', files: [{ name: 'b.png', url: 'https://evil.invalid/b.png' }] }), ctx)).status).toBe(400)
    expect((await POST(req({ action: 'scan', url: 'https://evil.invalid/g.pdf' }), ctx)).status).toBe(400)
    stored.mockResolvedValueOnce(null)
    expect((await POST(req({ action: 'add_files', files: [{ name: 'b.png', url: `${BASE}/b.png` }] }), ctx)).status).toBe(409)
    expect(send).not.toHaveBeenCalled()
    expect(profile().rev).toBe(2)
  })
  it('still cannot rewrite the profile or clear it', async () => {
    expect((await PATCH(req({ profile: { rev: 2 } }), ctx)).status).toBe(403)
    expect((await DELETE(req({}), ctx)).status).toBe(403)
  })
  it('a client’s login can do none of it', async () => {
    role = 'client'
    expect((await POST(req({ action: 'sign_asset', name: 'b.png', size: 1 }), ctx)).status).toBe(403)
    expect(roleSatisfies('editor', 'scheduler')).toBe(true)
  })
})

describe('the list of clients', () => {
  it('every active client by name; None where there is nothing', () => {
    const rows = brandList([
      { id: '2', name: 'Zed', status: 'active' },
      { id: '1', name: 'Alia', brand_profile: { colours: [{ name: 'Ink', hex: '#000000', role: 'text' }], logo_files: [{ name: 'l.svg', url: 'https://x.test/l.svg' }] } },
      { id: '3', name: 'Gone', status: 'inactive' },
      { id: '4', name: 'Scanned', status: 'active' },
    ], [{ client_id: '1', docs: [{ url: 'x' }] }, { client_id: '4', profile: { colors: [{ hex: '#fff' }] } }])
    expect(rows).toEqual([
      { id: '1', name: 'Alia', colours: ['#000000'], files: 2, none: false },
      { id: '4', name: 'Scanned', colours: [], files: 0, none: false },
      { id: '2', name: 'Zed', colours: [], files: 0, none: true },
    ])
    expect(brandList([{ id: '1', name: 'Alia' }, { id: '2', name: 'Zed' }], [], 'ze').map(r => r.id)).toEqual(['2'])
  })
  it('both pages carry the tab', () => {
    for (const p of ['editor', 'designer']) expect(readFileSync(`app/dashboard/${p}/page.tsx`, 'utf8')).toContain('<BrandTab brand={brand} />')
  })
})
