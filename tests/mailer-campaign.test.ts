import { describe, it, expect, vi, afterEach } from 'vitest'
import { sendCampaignEmail } from '../app/lib/mailer'

describe('sendCampaignEmail (client emails)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('refuses a real address under EMAIL_TEST_ONLY before any request', async () => {
    vi.stubEnv('EMAIL_TEST_ONLY', '1')
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    await expect(sendCampaignEmail({ to: 'someone@example.com', subject: 's', html: '<p>x</p>', unsubscribeUrl: 'https://x/u' })).rejects.toThrow(/EMAIL_TEST_ONLY/)
    expect(f).not.toHaveBeenCalled()
  })
  it('sends one recipient with Reply-To and the one-click unsubscribe headers', async () => {
    vi.stubEnv('EMAIL_TEST_ONLY', '1')
    vi.stubEnv('SMTP2GO_API_KEY', 'k')
    vi.stubEnv('GMAIL_USER', '')
    const f = vi.fn(async () => new Response(JSON.stringify({ data: { succeeded: 1 } }), { status: 200 }))
    vi.stubGlobal('fetch', f)
    await sendCampaignEmail({ to: 'a@x.invalid', subject: 'Hi', html: '<p>x</p>', unsubscribeUrl: 'https://x/u?e=a' })
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body.to).toEqual(['a@x.invalid'])
    expect(body.cc).toBeUndefined()
    const h = Object.fromEntries(body.custom_headers.map((x: { header: string; value: string }) => [x.header, x.value]))
    expect(h['List-Unsubscribe']).toContain('<https://x/u?e=a>')
    expect(h['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    expect(h['Reply-To']).toMatch(/@/)
    expect(body.text_body).toContain('x')
  })
})
