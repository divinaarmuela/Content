import { NextResponse } from 'next/server'
import { formByToken, submit } from '@/app/lib/forms'

/**
 * PUBLIC: a form's own link (22 Dec 2026) — anyone with it may answer; no login. The token is the authority.
 *   POST { answers } → { ok } | { errors }
 */
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    const form = await formByToken(token)
    if (!form) return NextResponse.json({ error: 'This form was not found' }, { status: 404 })
    if (form.status !== 'open') return NextResponse.json({ error: 'This form is not taking answers any more' }, { status: 410 })
    const text = await req.text()
    if (text.length > 200_000) return NextResponse.json({ error: 'That is too much text to send' }, { status: 413 })
    let body: { answers?: unknown } = {}
    try { body = JSON.parse(text) } catch { /* empty */ }
    const r = await submit(form, body.answers)
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ errors: r.errors }, { status: 400 })
  } catch (e) {
    console.error('[forms] submit failed', e)
    return NextResponse.json({ error: 'Your answers could not be sent. Try again.' }, { status: 500 })
  }
}
