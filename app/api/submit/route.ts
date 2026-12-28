import { adFieldsFromUtm, cleanFirstVisit } from '@/app/lib/utm-core'
import { logLeadEvent } from '@/app/lib/lead-events'
import { NextRequest, NextResponse } from 'next/server'
import { table, withRequestCache } from '@/lib/db'
import { sendSystemEmail } from '../../lib/mailer'
import { autoIngestLead } from '../../lib/lead-enrichment'
import { announceAfter } from '@/lib/live'
import { q1Answers } from '@/app/lib/lead-page-core'

export async function POST(req: NextRequest) {
 return withRequestCache(async () => {
  let body: Record<string, any>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { fname, lname, email, phone, biz, model, need, budget, timeline } = body
  // /book-call step 1 (11 Nov 2026): they are picking a time right now, so the reply email doesn't ask them to book
  const bookingNow = body.via === 'book-call'

  if (!fname || !lname || !email || !phone || !biz) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: 'Invalid email address' }, { status: 400 })
  }

  const row = (label: string, value?: string) =>
    value
      ? `<tr style="border-bottom:1px solid #C9C4BA;">
           <td style="padding:12px 0;color:#5A5A55;font-family:monospace;font-size:11px;letter-spacing:0.1em;width:160px;">${label}</td>
           <td style="padding:12px 0;">${value}</td>
         </tr>`
      : ''

  // A Q1 2027 APPLICATION SAYS SO, QUESTION BY QUESTION (the owner, 28 Dec 2026: "what email do hello and contact get
  // for Q1"): its four answers by name, not folded into Needs and Budget
  const q1 = q1Answers({ need, budget, timeline })
  const answerRows = q1
    ? q1.map(r => row(r.q.toUpperCase(), r.a)).join('')
    : [row('SERVICE', model), row('NEEDS', need), row('BUDGET', budget), row('TIMING', timeline)].join('')

  const teamHtml = `
    <div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F0E6;color:#0A0A0A;">
      <div style="background:#0A0A0A;padding:20px 32px;border-bottom:3px solid #0057FF;">
        <p style="font-family:monospace;font-size:11px;letter-spacing:0.15em;color:#8A8A85;margin:0;">// ${q1 ? 'Q1 2027 APPLICATION' : 'NEW LEAD'} &middot; MD MEDIA MARKETING</p>
      </div>
      <div style="padding:32px;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          ${row('NAME',     `${fname} ${lname}`)}
          ${row('EMAIL',    `<a href="mailto:${email}" style="color:#0057FF;">${email}</a>`)}
          ${row('PHONE',    phone)}
          ${row('BUSINESS', biz)}
          ${answerRows}
        </table>
      </div>
      <div style="background:#0A0A0A;padding:16px 32px;">
        <p style="font-family:monospace;font-size:10px;letter-spacing:0.15em;color:#5A5A55;margin:0;">// STATUS: QUEUED FOR REVIEW &middot; mdmmarketing.com.au</p>
      </div>
    </div>
  `

  const contactHtml = `
    <div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background:#F4F0E6;color:#0A0A0A;">
      <div style="background:#0A0A0A;padding:28px 32px;border-bottom:3px solid #0057FF;">
        <img src="https://www.mdmmarketing.com.au/MDLogo-trim.png" alt="MD Media Marketing" width="169" height="28" style="height:28px;width:169px;display:block;border:0;" />
      </div>
      <div style="padding:40px 32px;">
        <p style="font-family:monospace;font-size:11px;letter-spacing:0.15em;color:#8A8A85;margin:0 0 24px;">// BRIEF RECEIVED</p>
        <h1 style="font-size:32px;font-weight:500;letter-spacing:-0.025em;line-height:1.1;margin:0 0 20px;">
          Thanks ${fname}.<br/>Brief <span style="color:#0057FF;">received.</span>
        </h1>
        <p style="font-size:16px;line-height:1.7;color:#5A5A55;margin:0 0 32px;">
          We've got your enquiry and someone from the team will be in touch shortly.
        </p>
        ${bookingNow ? '' : `<p style="font-size:16px;line-height:1.7;color:#5A5A55;margin:0 0 32px;">
          Want to lock in a time now? Grab a spot below and we'll come prepared.
        </p>`}
        ${bookingNow ? '' : `        <a href="https://calendly.com/mdmmarketing-info/10-minute-content-subscription-discovery-call-m-clone?utm_source=lead-email&utm_medium=email&utm_campaign=form-confirmation"
          style="display:inline-block;background:#0057FF;color:#F4F0E6;font-family:monospace;font-size:12px;font-weight:600;letter-spacing:0.15em;text-decoration:none;padding:16px 28px;margin-bottom:40px;">
          Book a 10-min call →
        </a>`}
        <div style="border-top:1px solid #C9C4BA;padding-top:24px;">
          <p style="font-family:monospace;font-size:11px;color:#8A8A85;letter-spacing:0.08em;margin:0;">
            MD Media Marketing &middot; Melbourne, AU &middot;
            <a href="mailto:hello@mdmmarketing.com.au" style="color:#0057FF;text-decoration:none;">hello@mdmmarketing.com.au</a>
          </p>
        </div>
      </div>
    </div>
  `

  // The database is the source of truth for leads — persist FIRST, so an email
  // outage can never lose an enquiry. Email is the notification layer.
  const leadInput = {
    fname, lname, email, phone, biz,
    // WHERE IT CAME FROM (23 Sep 2026): the website form — the Leads page and the acquisition side say so
    source: 'web_form',
    model: model ?? null,
    need:  need ?? null,
    budget: budget ?? null,
    timeline: timeline ?? null,
    // the ad that brought them (9 Nov 2026) — campaign, ad set, ad, placement; nothing when no ad did
    ...adFieldsFromUtm(body.utm),
    // the page they came from (11 Nov 2026, /book-call step 1): "Booked from" on Leads before the booking lands too
    ...(typeof body.page === 'string' && body.page.startsWith('/') && body.page !== '/book-call' ? { booked_from: body.page.slice(0, 200) } : {}),
  }
  let savedLead: (typeof leadInput & { id: string }) | null = null
  let dbError: unknown = null
  try {
    savedLead = await table('leads').insert(leadInput) as typeof leadInput & { id: string }
    // the lead's timeline (9 Nov 2026): their first visit, if this browser remembered one, then this form fill
    const first = cleanFirstVisit(body.first_visit)
    const u = (body.utm ?? {}) as Record<string, unknown>
    const pageSent = typeof body.page === 'string' && body.page.startsWith('/') ? body.page.slice(0, 200) : null
    if (first) await logLeadEvent({ leadId: savedLead.id, kind: 'first_visit', title: 'First visit to the website', at: first.at, key: `first|${savedLead.id}`, meta: { ...first.utm, landing: first.landing, referrer: first.referrer } })
    await logLeadEvent({ leadId: savedLead.id, kind: 'form', title: 'Filled in the website form', detail: [model, need].filter(Boolean).join(' · ') || null, key: `form|${savedLead.id}`, meta: { ...u, page: pageSent } })
  } catch (e) {
    dbError = e
    console.error('lead insert error:', e)
  }

  // Auto-ingest: verified companies become prospect clients automatically.
  // Fire-and-forget — never delays or fails the visitor's submission.
  if (savedLead) {
    void autoIngestLead(savedLead).catch(e => console.error('auto-ingest error:', e))

    // A form lead is the one kind that is genuinely instant — it exists the
    // moment they press submit, with no scanner cron in between. Announce it.
    // Fire-and-forget, so the receiver treats it as a hint and refetches
    // rather than trusting it.
    announceAfter('leads', {
      id: savedLead.id,
      label: biz || `${fname} ${lname}`.trim() || email,
      source: 'web_form',
    })
  }

  let emailOk = true
  try {
    await sendSystemEmail({
      // EVERY WEBSITE LEAD AND Q1 APPLICATION TO BOTH (the owner, 28 Dec 2026: "make sure the Q1 goes to hello and
      // contact"): named here, not read from GMAIL_USER, which is the sending account and may be neither
      to: 'hello@mdmmarketing.com.au',
      cc: 'contact@mdmmarketing.com.au',
      subject: `${q1 ? 'Q1 2027 application' : 'New Lead'} — ${fname} ${lname} · ${biz}`,
      html: teamHtml,
      replyTo: email,
    })
  } catch (err) {
    emailOk = false
    console.error('Team email error:', err)
  }

  // Only fail the visitor if the lead was captured NOWHERE.
  if (dbError && !emailOk) {
    return NextResponse.json(
      { error: "Sorry — we couldn't submit your brief right now. Please try again in a moment." },
      { status: 502 },
    )
  }

  // NO EMAIL TO THE PERSON WHO ENQUIRED (the owner, 3 Dec 2026: "remove the brief notification to clients"). The
  // "We've received your brief" auto-reply went to everyone who filled the form, booked a call or used the website
  // chat. It is switched off here, not deleted: the team's "New Lead" email above is untouched, and someone booking
  // a call still gets Calendly's own confirmation. Set this back to true to send it again.
  const SEND_CONFIRMATION_TO_LEAD: boolean = false
  if (SEND_CONFIRMATION_TO_LEAD) try {
    await sendSystemEmail({
      to: email,
      subject: `We've received your brief, ${fname}`,
      html: contactHtml,
    })
  } catch (err) {
    console.error('Confirmation email error:', err)
  }

  return NextResponse.json({ success: true })
 })
}
