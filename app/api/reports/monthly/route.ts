import { NextResponse } from 'next/server'
import { readReportV2 } from '@/app/lib/report-v2/read'
import { shareBlockers } from '@/app/lib/report-v2/checks'
import { table, withRequestCache } from '@/lib/db'
import type { Client, ClientReport } from '@/lib/db-types'
import { AuthzError, authzErrorResponse, requireRole, type TeamUser } from '@/app/lib/authz'
import { accessibleClientIds } from '@/app/lib/production-access'
import { isMonthKey, mayDeleteReport, mayOpenReports, reportId, REVIEW_CHECKS, type MonthKey, keepVersion, REPORT_DATA_VERSION, REPORT_PLATFORMS, writtenFromOldFigures } from '@/app/lib/client-report-core'
import { generateReport, loadReportData } from '@/app/lib/client-report'
import { explainMonth } from '@/app/lib/post-breakdown'
import { logActivity } from '@/app/lib/workflow'
import { onePortalPath } from '@/app/lib/one-portal-core'
import { readDoc } from '@/app/lib/report-doc'
import { cleanDraft, readDraft, type ReportDraft } from '@/app/lib/report-draft-core'

/**
 * THE MONTHLY CLIENT REPORT (client-report-core.ts has the why).
 *
 *   GET    ?client_id&month[&refresh=1]   the clients this person may report on; the month's figures (read from
 *                                         Zernio when there are none yet, or on refresh) and the saved report
 *   POST   { client_id, month, action: 'generate', objective, notes }   the AI writes the report from the figures
 *   POST   { client_id, month, action: 'explain' }   the month's posts scored and explained, UNLK.AI's way
 *   PATCH  { client_id, month, body?, notes?, objective?, checks? }     the team's edits and ticks
 *   DELETE ?client_id&month                                            a super admin removes the saved report
 *
 * WHO: super admins, and account managers for their own clients only. Deleting is a super admin's alone.
 */
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function who(): Promise<TeamUser> {
  const user = await requireRole('account_manager')
  if (!mayOpenReports(user.role)) throw new AuthzError('Reports are for super admins and account managers', 403)
  return user
}
async function mayReportOn(user: TeamUser, clientId: string): Promise<void> {
  const ids = await accessibleClientIds(user)
  if (ids !== null && !ids.includes(clientId)) throw new AuthzError('That client is not one of yours', 403)
}
function pick(url: string): { clientId: string; month: MonthKey } {
  const q = new URL(url).searchParams
  const clientId = q.get('client_id') ?? ''
  const month = q.get('month') ?? ''
  if (!clientId || !isMonthKey(month)) throw new AuthzError('Pick a client and a month', 400)
  return { clientId, month }
}

/** where a report's unsaved edits are kept: one small row beside the locks, keyed by the report (report-draft-core) */
const draftRows = () => table<ReportDraft & { id: string }>('claim_locks' as never)
const draftKey = (reportIdOf: string) => `report_draft__${reportIdOf}`
/** the report as the page reads it: with the draft that is waiting on it, if any */
async function withDraft<T extends { id: string } | null | undefined>(report: T): Promise<T> {
  if (!report) return report
  const row = await draftRows().get(draftKey(report.id), { fresh: true }).catch(() => null)
  return { ...report, draft: readDraft({ draft: row }) }
}

export async function GET(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await who()
      const ids = await accessibleClientIds(user)
      const clients = (await table<Client>('clients').list({ where: c => (ids === null || ids.includes(c.id)) && String(c.status ?? '') !== 'archived' }))
        .map(c => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name))
      const q = new URL(req.url).searchParams
      if (!q.get('client_id')) return NextResponse.json({ clients, mayDelete: mayDeleteReport(user.role) })
      const { clientId, month } = pick(req.url)
      await mayReportOn(user, clientId)
      let report = await table<ClientReport>('client_reports').get(reportId(clientId, month))
      // figures read under an older way of reading are read again (REPORT_DATA_VERSION)
      const stale = (report?.data as { v?: number } | null | undefined)?.v !== REPORT_DATA_VERSION
      // keep=1 (the Reports page, 5 Nov 2026): viewing writes nothing — the figures shown are read live by report v2;
      // the saved ones are read again only when Build report asks (refresh=1)
      if (q.get('refresh') === '1' || (q.get('keep') !== '1' && (!report?.data || stale))) {
        await loadReportData(clientId, month)
        report = await table<ClientReport>('client_reports').get(reportId(clientId, month))
      }
      // names for "written by", "edited by", "explained by" and the earlier versions
      const team = await table<TeamUser>('team_users').list()
      const people = Object.fromEntries(team.map(u => [u.id, String(u.name || u.email || 'Someone')]))
      // where the client reads it: their one portal's Reports tab
      const client = await table<Client>('clients').get(clientId)
      const token = typeof client?.share_token === 'string' ? client.share_token.trim() : ''
      const portalLink = token && client?.portal_one ? onePortalPath(token, 'reports', month) : null
      return NextResponse.json({ clients, mayDelete: mayDeleteReport(user.role), report: await withDraft(report), people, portalLink })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function POST(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await who()
      const body = await req.json().catch(() => ({})) as { client_id?: string; month?: string; action?: string; objective?: string; notes?: string }
      if (!body.client_id || !isMonthKey(body.month) || (body.action !== 'generate' && body.action !== 'explain')) return NextResponse.json({ error: 'Pick a client and a month' }, { status: 400 })
      await mayReportOn(user, body.client_id)
      if (body.action === 'explain') {
        const x = await explainMonth(body.client_id, body.month)
        const report = await table<ClientReport>('client_reports').get(reportId(body.client_id, body.month))
        if (!x.ok) return NextResponse.json({ error: x.error, report }, { status: 502 })
        await logActivity({ actor: user, clientId: body.client_id, entityType: 'client_report', entityId: reportId(body.client_id, body.month), action: 'report_posts_explained', newValue: body.month }).catch(() => undefined)
        // who explained them, beside the when the explanation carries
        await table<ClientReport>('client_reports').update(reportId(body.client_id, body.month), { explained_by: user.id } as never).catch(() => undefined)
        return NextResponse.json({ ok: true, report: await table<ClientReport>('client_reports').get(reportId(body.client_id, body.month)) })
      }
      const r = await generateReport(body.client_id, body.month, user.id, { objective: String(body.objective ?? '').slice(0, 300), notes: String(body.notes ?? '').slice(0, 6000) })
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })
      // a newly built report replaces the text; unsaved edits to the old one are not brought back over it
      await draftRows().remove(draftKey(reportId(body.client_id, body.month))).catch(() => undefined)
      await logActivity({ actor: user, clientId: body.client_id, entityType: 'client_report', entityId: reportId(body.client_id, body.month), action: 'report_generated', newValue: body.month }).catch(() => undefined)
      return NextResponse.json({ ok: true, report: await table<ClientReport>('client_reports').get(reportId(body.client_id, body.month)) })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function PATCH(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await who()
      const body = await req.json().catch(() => ({})) as { client_id?: string; month?: string; body?: unknown; body_doc?: unknown; notes?: unknown; objective?: unknown; checks?: unknown; included_post_ids?: unknown; share?: unknown; included_platforms?: unknown }
      if (!body.client_id || !isMonthKey(body.month)) return NextResponse.json({ error: 'Pick a client and a month' }, { status: 400 })
      await mayReportOn(user, body.client_id)
      const id = reportId(body.client_id, body.month)
      const now = new Date().toISOString()
      // SHARE IS REFUSED, WITH THE REASONS (5 Nov 2026) — not silently ignored: no text yet, text from old figures, or
      // a failed automatic check on the figures read now
      if (body.share === true) {
        const cur = await table<ClientReport>('client_reports').get(id)
        const reasons: string[] = []
        if (!cur?.body) reasons.push('Build the report first — there is no text to share')
        else if (writtenFromOldFigures(cur)) reasons.push('The text was written from old figures — press Build report again')
        try { reasons.push(...shareBlockers((await readReportV2(body.client_id, body.month)).checks)) }
        catch (e) { reasons.push(`The figures could not be read to check them (${e instanceof Error ? e.message : 'try again'})`) }
        if (reasons.length) return NextResponse.json({ error: 'Not shared', blockers: reasons }, { status: 409 })
      }
      // only a document report-doc.ts can read, and not an endless one
      const doc = typeof body.body_doc === 'string' && body.body_doc.length <= 900_000 && readDoc(body.body_doc) ? body.body_doc : null
      const checks = body.checks && typeof body.checks === 'object'
        ? Object.fromEntries(REVIEW_CHECKS.map(c => [c.key, (body.checks as Record<string, unknown>)[c.key] === true])) : undefined
      // THE DRAFT (report-draft-core, 3 Dec 2026): what is on an editor's screen. It is kept in a row OF ITS OWN
      // (`draftRows`), not on the report: every write to a report moves its saved time (lib/db stamps updated_at),
      // and a draft every few seconds would have made "last edited" mean "last typed in". A draft alone therefore
      // never touches the report row; a real save of the text clears the draft.
      const draftSent = 'draft' in (body as object)
      const realChange = typeof body.body === 'string' || typeof body.notes === 'string' || typeof body.objective === 'string' || !!checks
        || body.share !== undefined || Array.isArray(body.included_platforms) || Array.isArray(body.included_post_ids)
      if (draftSent && !realChange) {
        const cur = await table<ClientReport>('client_reports').get(id)
        if (!cur) return NextResponse.json({ error: 'Load the month first' }, { status: 404 })
        const draft = cleanDraft((body as { draft?: unknown }).draft, user.id, now)
        if (draft) await draftRows().claim(draftKey(id), () => ({ id: draftKey(id), ...draft }) as never)
        else await draftRows().remove(draftKey(id)).catch(() => undefined)
        return NextResponse.json({ ok: true, report: { ...cur, draft } })
      }
      if (typeof body.body === 'string') await draftRows().remove(draftKey(id)).catch(() => undefined)
      const put = await table<ClientReport>('client_reports').claim(id, cur => (cur ? {
        ...cur,
        // an edit to the text keeps what it replaced (4 Nov 2026: "don't overwrite current reports")
        ...(typeof body.body === 'string' && (body.body !== (cur.body ?? '') || (doc ?? '') !== (cur.body_doc ?? '')) ? { history: keepVersion(cur, user.id, now) as never } : {}),
        // THE EDITOR'S DOCUMENT goes in beside the Markdown (19 Nov 2026, report-doc.ts); a save without one clears it,
        // so the page never draws a document older than its words
        ...(typeof body.body === 'string' ? { body: body.body.slice(0, 200000), body_doc: doc } : {}),
        ...(typeof body.notes === 'string' ? { notes: body.notes.slice(0, 6000) } : {}),
        ...(typeof body.objective === 'string' ? { objective: body.objective.slice(0, 300) } : {}),
        ...(checks ? { checks: checks as never } : {}),
        // the posts in this report: the team's ticks (5 Nov 2026)
        // SHARE WITH THE CLIENT (5 Nov 2026): onto their portal's Reports tab, or off it — a written report only
        ...(body.share === true && cur.body && !writtenFromOldFigures(cur) ? { shared_at: now, shared_by: user.id } : {}),
        ...(body.share === false ? { shared_at: null, shared_by: null } : {}),
        ...(Array.isArray(body.included_platforms) ? { included_platforms: body.included_platforms.map(String).filter(p => (REPORT_PLATFORMS as readonly string[]).includes(p)) as never } : {}),
        ...(Array.isArray(body.included_post_ids) ? { included_post_ids: body.included_post_ids.map(String).slice(0, 500) as never } : {}),
        updated_by: user.id, updated_at: now,
      } : null))
      if (!put.claimed) return NextResponse.json({ error: 'Load the month first' }, { status: 404 })
      return NextResponse.json({ ok: true, report: await withDraft(put.row) })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}

export async function DELETE(req: Request) {
  return withRequestCache(async () => {
    try {
      const user = await who()
      if (!mayDeleteReport(user.role)) throw new AuthzError('Only a super admin can delete a report', 403)
      const { clientId, month } = pick(req.url)
      await table<ClientReport>('client_reports').remove(reportId(clientId, month))
      await logActivity({ actor: user, clientId, entityType: 'client_report', entityId: reportId(clientId, month), action: 'report_deleted', oldValue: month }).catch(() => undefined)
      return NextResponse.json({ ok: true })
    } catch (e) {
      const { error, status } = authzErrorResponse(e)
      return NextResponse.json({ error }, { status })
    }
  })
}
