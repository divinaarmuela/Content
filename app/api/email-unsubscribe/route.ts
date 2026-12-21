import { NextResponse } from 'next/server'
import { optOut } from '@/app/lib/client-email'
import { verifyUnsubscribe } from '@/app/lib/client-email-send-core'
import { escapeHtml, normEmail } from '@/app/lib/client-email-core'

/**
 * PUBLIC: the unsubscribe link in every client email. The signature (HMAC of the address, keyed from
 * CREDENTIALS_KEY) is the authority, so nobody can unsubscribe someone else by editing the link.
 * GET shows a page with one button (link scanners follow GETs, so a GET alone must not unsubscribe);
 * POST unsubscribes — the button, and the mail apps' one-click (RFC 8058, List-Unsubscribe-Post).
 */
export const dynamic = 'force-dynamic'

const page = (title: string, body: string, status = 200) => new NextResponse(
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;background:#f3f4f8;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1f2430">
<div style="max-width:440px;margin:64px auto;background:#fff;border-radius:12px;padding:32px;text-align:center">
<img src="https://www.mdmmarketing.com.au/MDLogo-trim.png" alt="MD Media" width="110" style="margin-bottom:20px">
<h1 style="font-size:22px;margin:0 0 12px">${title}</h1>${body}</div></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
)

function read(req: Request) {
  const u = new URL(req.url)
  const email = normEmail(u.searchParams.get('e'))
  const token = u.searchParams.get('t') ?? ''
  return { email, token, ok: verifyUnsubscribe(process.env.CREDENTIALS_KEY ?? '', email, token) }
}

export async function GET(req: Request) {
  const { email, token, ok } = read(req)
  if (!ok) return page('This link does not work', '<p>Reply to any of our emails and we will take you off the list.</p>', 400)
  return page('Unsubscribe from MD Media emails?',
    `<p style="margin:0 0 20px">${escapeHtml(email)} will stop getting our client emails.</p>
<form method="post" action="/api/email-unsubscribe?e=${encodeURIComponent(email)}&amp;t=${encodeURIComponent(token)}">
<button type="submit" style="background:#1838E0;color:#fff;border:0;border-radius:8px;padding:12px 24px;font-size:16px;cursor:pointer">Unsubscribe</button></form>`)
}

export async function POST(req: Request) {
  const { email, ok } = read(req)
  if (!ok) return page('This link does not work', '<p>Reply to any of our emails and we will take you off the list.</p>', 400)
  await optOut(email, 'link')
  return page('You are unsubscribed', `<p>${escapeHtml(email)} will not get these emails again.</p>`)
}
