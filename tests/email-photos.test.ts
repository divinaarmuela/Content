import { describe, it, expect, vi, afterEach } from 'vitest'

const put = vi.fn(async (name: string) => ({ publicUrl: `https://files.example/${name}`, key: name }))
vi.mock('@/app/lib/storage', () => ({ putObject: put, r2Configured: () => true }))

const { keepStockPhoto, searchStock } = await import('@/app/lib/email-photos')

describe('Pixabay search and the R2 copy (network mocked)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); put.mockClear() })

  it('needs the key', async () => {
    vi.stubEnv('PIXABAY_API_KEY', '')
    await expect(searchStock('snow')).rejects.toThrow(/PIXABAY_API_KEY/)
  })
  it('searches once per query (cached) with safe search on', async () => {
    vi.stubEnv('PIXABAY_API_KEY', 'test-key')
    const f = vi.fn(async () => new Response(JSON.stringify({ hits: [{ id: 1, pageURL: 'https://pixabay.com/photos/1/', webformatURL: 'https://pixabay.com/get/1_640.jpg', largeImageURL: 'https://pixabay.com/get/1_1280.jpg', user: 'u' }] })))
    vi.stubGlobal('fetch', f)
    const a = await searchStock('Gold  Baubles')
    const b = await searchStock('gold baubles')
    expect(a).toHaveLength(1)
    expect(b).toBe(a)
    expect(f).toHaveBeenCalledOnce()
    const url = new URL(String((f.mock.calls[0] as unknown[])[0]))
    expect(url.hostname).toBe('pixabay.com')
    expect(url.searchParams.get('safesearch')).toBe('true')
    expect(url.searchParams.get('q')).toBe('gold baubles')
  })
  it('copies a chosen photo into our storage and returns our address', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })))
    const url = await keepStockPhoto({ source: 'https://pixabay.com/get/1_1280.jpg' })
    expect(url).toMatch(/^https:\/\/files\.example\/email-stock-[0-9a-f]{24}\.jpg$/)
    expect(put).toHaveBeenCalledOnce()
  })
  it('refuses anything that is not a Pixabay file, or not a picture', async () => {
    await expect(keepStockPhoto({ source: 'https://evil.example/a.jpg' })).rejects.toThrow()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })))
    await expect(keepStockPhoto({ source: 'https://pixabay.com/get/x.jpg' })).rejects.toThrow()
    expect(put).not.toHaveBeenCalled()
  })
})
