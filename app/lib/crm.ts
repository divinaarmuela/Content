import 'server-only'
import { rtdbFetch, table } from '@/lib/db'
import type { EmailIngestLog, Lead, LeadEvent, Prospect, ProspectEvent, TeamUser as TeamUserRow } from '@/lib/db-types'
import { AuthzError, requireRole } from './authz'
import type { TeamUser } from './authz'
import { crmCompanies, crmDeals, crmPeople, crmTimeline, mayUseCrm, type CrmEntry, type CrmPerson } from './crm-core'

/**
 * THE CRM, the server half (crm-core.ts has the rules and the reasons). Reads the rows that already exist — leads,
 * prospects, their events, the email scanner's log — and hands the four pages one answer. Nothing is written here.
 */

/**
 * WHO MAY NOT OPEN IT THOUGH A SUPER ADMIN (the owner, 8 Dec 2026: "only super admins can see, except Yusuf"):
 * team_users ids. Yusuf MD Media. `CRM_BLOCKED_IDS` (comma-separated ids) adds to it without a deploy.
 */
const BLOCKED = ['9de65fda-eeaf-4d99-9c78-45b69f057680']
export function crmBlockedIds(): string[] {
  const extra = String(process.env.CRM_BLOCKED_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return [...BLOCKED, ...extra]
}

/** the gate every CRM route passes first: a super admin who is not on the list above */
export async function requireCrm(): Promise<TeamUser> {
  const user = await requireRole('super_admin')
  if (!mayUseCrm(user, crmBlockedIds())) throw new AuthzError('This page is not open to you', 403)
  return user
}

export type CrmAnswer = {
  people: (CrmPerson & { owner: string | null; timeline: CrmEntry[] })[]
  companies: { id: string; name: string; personIds: string[]; value: number | null; stage: string; lastAt: string | null }[]
  deals: { key: string; label: string; personIds: string[]; value: number }[]
  /** the newest email the scanner has read, so a scan that has stopped is seen on the page */
  lastScanAt: string | null
}

export async function loadCrm(): Promise<CrmAnswer> {
  const [prospects, leads, prospectEvents, leadEvents, team] = await Promise.all([
    table<Prospect>('prospects').list({ limit: 5000 }),
    table<Lead>('leads').list({ limit: 5000 }),
    table<ProspectEvent>('prospect_events').list({ limit: 20000 }).catch(() => [] as ProspectEvent[]),
    table<LeadEvent>('lead_events').list({ limit: 20000 }).catch(() => [] as LeadEvent[]),
    table<TeamUserRow>('team_users').list().catch(() => [] as TeamUserRow[]),
  ])
  // the scanner's log is every email it ever read; a person's are those filed on their lead or sent from their address
  const leadIds = new Set(leads.map(l => l.id))
  const addresses = new Set([...leads.map(l => l.email), ...prospects.map(p => p.email)].map(e => String(e ?? '').trim().toLowerCase()).filter(Boolean))
  // THE SCANNER'S LOG IS EVERY EMAIL IT EVER READ (11,000 rows, 5 MB: read whole it took six seconds, seen 8 Dec 2026).
  // Only the emails it actually judged are a person's — filed on a lead, made a lead, or "not a NEW lead" from somebody
  // already known — and each of those is one indexed read by status. The ones it set aside unread (our own staff,
  // no-reply senders, newsletters) are never asked for: a test lead on a staff address had every calendar invite the
  // team ever sent on its timeline.
  const log = table<EmailIngestLog>('email_ingest_log')
  const judged = (await Promise.all(['attached', 'lead_created', 'not_a_lead', 'needs_review'].map(status =>
    log.list({ by: { status } as never }).catch(() => [] as EmailIngestLog[])))).flat()
  const emails = judged.filter(m => (!!m.lead_id && leadIds.has(m.lead_id)) || addresses.has(String(m.from_email ?? '').trim().toLowerCase()))

  // the scanner's heartbeat: the newest email it has read, of any kind — one row, by the index on created_at
  const newest = await rtdbFetch('/mdm/tables/email_ingest_log', { query: { orderBy: '"created_at"', limitToLast: '1' } }).catch(() => null) as Record<string, { created_at?: string }> | null
  const lastScanAt = (newest && Object.values(newest)[0]?.created_at) || null

  const src = { prospects, leads, prospectEvents, leadEvents, emails } as never
  const people = crmPeople(src)
  const nameOf = new Map(team.map(t => [t.id, String(t.name ?? '')]))
  return {
    people: people.map(p => ({ ...p, owner: (p.ownerId && nameOf.get(p.ownerId)) || null, timeline: crmTimeline(p, src) })),
    companies: crmCompanies(people).map(c => ({ id: c.id, name: c.name, personIds: c.people.map(p => p.id), value: c.value, stage: c.stage, lastAt: c.lastAt })),
    deals: crmDeals(people).map(d => ({ key: d.key, label: d.label, personIds: d.people.map(p => p.id), value: d.value })),
    lastScanAt,
  }
}
