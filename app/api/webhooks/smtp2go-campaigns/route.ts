import { NextResponse } from 'next/server'
import { handleWebhook } from '@/app/lib/client-email-events-core'
import { webhookDeps } from '@/app/lib/client-email'

/**
 * PUBLIC: SMTP2GO posts delivered / opened / clicked / bounced / rejected / spam / unsubscribe here for client
 * emails (client-email-events-core.ts). Its authority is the secret CLIENT_EMAIL_WEBHOOK_SECRET, given as ?key= or
 * `Authorization: Bearer` — SMTP2GO does not sign hooks. The hook also hears about the app's notification mail (same
 * SMTP2GO user): those match no email_sends row and are skipped with a 200.
 */
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  const url = new URL(req.url)
  const r = await handleWebhook({
    secret: process.env.CLIENT_EMAIL_WEBHOOK_SECRET?.trim(),
    key: url.searchParams.get('key'),
    authorization: req.headers.get('authorization'),
    contentType: req.headers.get('content-type') ?? '',
    body: await req.text().catch(() => ''),
  }, webhookDeps)
  return NextResponse.json(r.body, { status: r.status })
}
