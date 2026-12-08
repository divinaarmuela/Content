/**
 * THE CRM, the pure half — no I/O (the owner, 8 Dec 2026: "I just want CRM … AI scan to work robustly across emails,
 * move into one contact timeline … one channel where all socials are connected").
 *
 * WHY. The Leads section was six pages over two separate lists: the inbound leads (website form, email, Calendly) and
 * the acquisition prospects (outreach, Instagram DMs). A person who DM'd us and then emailed was two rows on two
 * pages, with two timelines, and an email from somebody already in talks was thrown away as "not a new lead".
 *
 * WHAT THIS IS. One PERSON however they reached us; one TIMELINE of everything said, on every channel, oldest first;
 * and the four pages every CRM has, drawn from those two: Inbox, Contacts, Companies, Deals. Nothing is copied or
 * migrated: a person is read off the `leads` and `prospects` rows that already exist, so the old pages and the new
 * ones show the same people while both are there.
 */

/* ── who may open it ─────────────────────────────────────────────────────── */

/**
 * THE OWNER'S RULE (8 Dec 2026): "only super admins can see, except Yusuf". A super admin's role opens every page in
 * the app, so the exception cannot be a role: it is the people named in CRM_BLOCKED_IDS (crm.ts), checked here.
 */
export function mayUseCrm(
  user: { id: string; role: string | null; active_status?: boolean | null } | null | undefined,
  blockedIds: readonly string[],
): boolean {
  if (!user || user.active_status === false) return false
  return user.role === 'super_admin' && !blockedIds.includes(user.id)
}

/* ── the four stages ─────────────────────────────────────────────────────── */

export type CrmStageKey = 'new' | 'talks' | 'proposal' | 'won' | 'lost'
/** the board's columns, in order. `lost` (set aside, "not now") is a stage a person can be in, and no column. */
export const CRM_STAGES: readonly { key: Exclude<CrmStageKey, 'lost'>; label: string }[] = [
  { key: 'new', label: 'New' },
  { key: 'talks', label: 'In talks' },
  { key: 'proposal', label: 'Proposal sent' },
  { key: 'won', label: 'Won' },
]
export const crmStageLabel = (key: CrmStageKey): string => (key === 'lost' ? 'Not now' : CRM_STAGES.find(s => s.key === key)!.label)

/** the acquisition board's eleven stages (acquisition-core ACQ_STAGES), and the leads pipeline's seven (pipeline-core) */
const PROSPECT_STAGE: Record<string, CrmStageKey> = {
  target: 'new', content: 'new',
  outreach: 'talks', engaged: 'talks', qualified: 'talks', discovery: 'talks',
  proposal: 'proposal', deposit_sent: 'proposal',
  deposit_paid: 'won', signed: 'won', handoff: 'won',
}
const LEAD_STAGE: Record<string, CrmStageKey> = {
  new: 'new', qualified: 'talks', discovery: 'talks', proposal: 'proposal', walkthrough: 'proposal', signed: 'won', delivered: 'won',
}

export function crmStageOf(row: { kind: 'prospect' | 'lead'; stage?: string | null; notNow?: boolean }): CrmStageKey {
  if (row.notNow) return 'lost'
  const map = row.kind === 'prospect' ? PROSPECT_STAGE : LEAD_STAGE
  return map[String(row.stage ?? '')] ?? 'new'
}

/* ── the rows this reads (only the columns it uses) ──────────────────────── */

export type CrmProspectRow = {
  id: string; business?: string | null; contact_name?: string | null; email?: string | null; phone?: string | null
  instagram?: string | null; website?: string | null; stage?: string | null; owner_id?: string | null
  deal_value?: number | null; lead_id?: string | null; client_id?: string | null; not_now_at?: string | null
  created_at?: string | null; updated_at?: string | null; source?: string | null
}
export type CrmLeadRow = {
  id: string; fname?: string | null; lname?: string | null; email?: string | null; phone?: string | null; biz?: string | null
  stage?: string | null; owner_id?: string | null; deal_value?: number | null; source?: string | null
  created_at?: string | null; need?: string | null; not_now_at?: string | null
}
export type CrmProspectEvent = {
  id: string; prospect_id: string; kind: string; at: string; source?: string | null; detail?: string | null
  confidence?: number | null; confirmed?: boolean | null; dismissed_at?: string | null
}
export type CrmLeadEvent = { id: string; lead_id: string; at: string; kind: string; title?: string | null; detail?: string | null }
export type CrmEmailRow = {
  id: string; lead_id?: string | null; from_email?: string | null; subject?: string | null
  received_at?: string | null; created_at?: string | null; mailbox?: string | null
}

/* ── a person ────────────────────────────────────────────────────────────── */

export type CrmChannel = 'Email' | 'Instagram' | 'Facebook' | 'Call' | 'Booking' | 'Form' | 'Note'
export type CrmDirection = 'in' | 'out' | 'none'

export type CrmPerson = {
  /** `p_<prospect id>` when there is a prospect row, else `l_<lead id>` */
  id: string
  name: string
  company: string | null
  email: string | null
  phone: string | null
  instagram: string | null
  website: string | null
  stage: CrmStageKey
  stageLabel: string
  dealValue: number | null
  ownerId: string | null
  prospectId: string | null
  leadId: string | null
  clientId: string | null
  /** what they came about, in a few words (a lead's need) */
  about: string | null
  lastAt: string | null
  lastChannel: CrmChannel | null
  lastText: string | null
  /** the last message either way was theirs */
  needsReply: boolean
}

const clean = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const emailKey = (v: unknown): string | null => clean(v)?.toLowerCase() ?? null
const companyKey = (v: unknown): string | null => clean(v)?.toLowerCase().replace(/\s+/g, ' ') ?? null

export type CrmSources = {
  prospects: readonly CrmProspectRow[]
  leads: readonly CrmLeadRow[]
  prospectEvents?: readonly CrmProspectEvent[]
  leadEvents?: readonly CrmLeadEvent[]
  emails?: readonly CrmEmailRow[]
}

/**
 * EVERY PERSON, newest activity first. A prospect that was brought from a lead (`prospects.lead_id`), or that carries
 * the same email address, is the same person as that lead: one row, with both ids.
 */
export function crmPeople(src: CrmSources): CrmPerson[] {
  const leadById = new Map(src.leads.map(l => [l.id, l]))
  const leadByEmail = new Map<string, CrmLeadRow>()
  for (const l of src.leads) { const k = emailKey(l.email); if (k && !leadByEmail.has(k)) leadByEmail.set(k, l) }
  const taken = new Set<string>()
  const out: CrmPerson[] = []

  for (const p of src.prospects) {
    const lead = (p.lead_id ? leadById.get(p.lead_id) : undefined) ?? (emailKey(p.email) ? leadByEmail.get(emailKey(p.email)!) : undefined)
    const mine = lead && !taken.has(lead.id) ? lead : undefined
    if (mine) taken.add(mine.id)
    const leadName = mine ? clean([mine.fname, mine.lname].map(x => clean(x) ?? '').join(' ')) : null
    const stage = crmStageOf({ kind: 'prospect', stage: p.stage, notNow: !!p.not_now_at })
    out.push(withActivity({
      id: `p_${p.id}`,
      name: clean(p.contact_name) ?? leadName ?? clean(p.business) ?? clean(p.instagram) ?? 'No name',
      // a one-person prospect is filed with their own name as the business: that is not a company
      company: [clean(p.business), clean(mine?.biz)].find(c => !!c && companyKey(c) !== companyKey(clean(p.contact_name) ?? leadName)) ?? null,
      email: emailKey(p.email) ?? emailKey(mine?.email),
      phone: clean(p.phone) ?? clean(mine?.phone),
      instagram: clean(p.instagram),
      website: clean(p.website),
      stage, stageLabel: crmStageLabel(stage),
      dealValue: typeof p.deal_value === 'number' ? p.deal_value : typeof mine?.deal_value === 'number' ? mine.deal_value : null,
      ownerId: clean(p.owner_id) ?? clean(mine?.owner_id),
      prospectId: p.id, leadId: mine?.id ?? null, clientId: clean(p.client_id),
      about: clean(mine?.need),
      lastAt: clean(p.updated_at) ?? clean(p.created_at), lastChannel: null, lastText: null, needsReply: false,
    }, src))
  }
  for (const l of src.leads) {
    if (taken.has(l.id)) continue
    const stage = crmStageOf({ kind: 'lead', stage: l.stage, notNow: !!l.not_now_at })
    out.push(withActivity({
      id: `l_${l.id}`,
      name: clean([l.fname, l.lname].map(x => clean(x) ?? '').join(' ')) ?? emailKey(l.email) ?? clean(l.biz) ?? 'No name',
      company: clean(l.biz),
      email: emailKey(l.email), phone: clean(l.phone), instagram: null, website: null,
      stage, stageLabel: crmStageLabel(stage),
      dealValue: typeof l.deal_value === 'number' ? l.deal_value : null,
      ownerId: clean(l.owner_id),
      prospectId: null, leadId: l.id, clientId: null,
      about: clean(l.need),
      lastAt: clean(l.created_at), lastChannel: null, lastText: null, needsReply: false,
    }, src))
  }
  return out.map((p, i) => ({ p, i })).sort((a, b) => {
    const x = a.p.lastAt ?? '', y = b.p.lastAt ?? ''
    return x === y ? a.i - b.i : x < y ? 1 : -1
  }).map(x => x.p)
}

/** a person with their last activity read off their timeline */
function withActivity(person: CrmPerson, src: CrmSources): CrmPerson {
  const tl = crmTimeline(person, src)
  const last = tl[tl.length - 1]
  const said = [...tl].reverse().find(e => e.direction !== 'none')
  // WHO SPOKE LAST is asked only of what records both sides (the agent's reading of DMs and emails, the form). The
  // scanner's log holds their emails and none of ours: counting it flagged all 24 people as waiting (seen 8 Dec 2026).
  const exchange = [...tl].reverse().find(e => e.direction !== 'none' && !e.logOnly)
  return {
    ...person,
    // the row's own updated_at moves every time the agent looks at it: what was last SAID is the timeline's
    lastAt: last ? last.at : person.lastAt,
    lastChannel: (said ?? last)?.channel ?? null,
    lastText: (said ?? last)?.text ?? null,
    needsReply: exchange?.direction === 'in' && person.stage !== 'lost',
  }
}

/* ── the timeline ────────────────────────────────────────────────────────── */

export type CrmEntry = {
  id: string
  at: string
  channel: CrmChannel
  direction: CrmDirection
  /** "They wrote", "We replied", "Booked a call" */
  who: string
  text: string
  /** said only for what a scanner put here: "Filed by the AI scan · 85% sure" */
  filedBy: string | null
  /** an agent's finding still waiting on a person's Confirm */
  unconfirmed: boolean
  /** a line of the email scanner's log: it saw their email, but never sees ours, so it cannot say who spoke last */
  logOnly?: boolean
}

const OUT_KINDS = new Set(['outreach_sent', 'follow_up', 'proposal_sent', 'deposit_sent'])
const WHO: Record<string, string> = {
  added: 'Added', reply: 'They wrote', outreach_sent: 'We reached out', follow_up: 'We followed up', call_booked: 'Call booked',
  call_held: 'Call held', proposal_sent: 'We sent the proposal', deposit_sent: 'We sent the deposit request', deposit_paid: 'Deposit paid',
  signed: 'Signed', handoff: 'Handed to delivery', link_click: 'Opened our link', asset_engaged: 'Watched what we sent',
  not_interested: 'Not interested', note: 'Note', stage: 'Stage changed', fit: 'Fit', weak_presence: 'What looks weak',
}
const LEAD_WHO: Record<string, string> = {
  first_visit: 'First visit to the site', form: 'Filled in the form', booked: 'Booked a call', rebooked: 'Moved their call',
  cancelled: 'Cancelled their call', no_show: 'Did not show', showed: 'Came to the call', discovery: 'Discovery form',
}

/** which channel an acquisition event was on: its own kind first, else what its evidence line says */
function channelOfEvent(kind: string, detail: string, usual: CrmChannel): CrmChannel {
  if (kind === 'call_held') return 'Call'
  if (kind === 'call_booked') return 'Booking'
  if (/from an? instagram dm|instagram dms? of|on instagram/i.test(detail)) return 'Instagram'
  if (/from an? (facebook|messenger)/i.test(detail)) return 'Facebook'
  if (/from an? email|by email|emailed/i.test(detail)) return 'Email'
  // a message whose line does not say: the channel this person is reached on (a DM-only prospect has no email)
  return kind === 'reply' || OUT_KINDS.has(kind) ? usual : 'Note'
}

/**
 * ONE PERSON'S TIMELINE, oldest first: what the acquisition agent and the email scanner recorded on their prospect row,
 * what the app logged on their lead row (the form, the bookings), and every email the scanner read from their address.
 */
export function crmTimeline(
  person: Pick<CrmPerson, 'prospectId' | 'leadId' | 'email'> & { instagram?: string | null },
  src: Pick<CrmSources, 'prospectEvents' | 'leadEvents' | 'emails'>,
): CrmEntry[] {
  const out: CrmEntry[] = []
  for (const e of src.prospectEvents ?? []) {
    if (!person.prospectId || e.prospect_id !== person.prospectId || e.dismissed_at || !e.at) continue
    const detail = String(e.detail ?? '').trim()
    const scanned = e.source === 'agent' || e.source === 'scanner'
    const channel = channelOfEvent(e.kind, detail, person.instagram && !person.email ? 'Instagram' : 'Email')
    const direction: CrmDirection = e.kind === 'reply' ? 'in' : OUT_KINDS.has(e.kind) ? 'out' : 'none'
    out.push({
      id: `pe_${e.id}`, at: e.at, channel, direction,
      who: WHO[e.kind] ?? 'Note', text: detail,
      filedBy: scanned ? `Filed by the AI scan${typeof e.confidence === 'number' ? ` · ${Math.round(e.confidence * 100)}% sure` : ''}` : null,
      unconfirmed: e.confirmed === false,
    })
  }
  for (const e of src.leadEvents ?? []) {
    if (!person.leadId || e.lead_id !== person.leadId || !e.at) continue
    const booking = ['booked', 'rebooked', 'cancelled', 'no_show', 'showed'].includes(e.kind)
    out.push({
      id: `le_${e.id}`, at: e.at, channel: booking ? 'Booking' : 'Form', direction: booking ? 'none' : e.kind === 'first_visit' ? 'none' : 'in',
      who: LEAD_WHO[e.kind] ?? clean(e.title) ?? 'Activity', text: clean(e.detail) ?? clean(e.title) ?? '',
      filedBy: null, unconfirmed: false,
    })
  }
  const mine = emailKey(person.email)
  for (const m of src.emails ?? []) {
    const at = clean(m.received_at) ?? clean(m.created_at)
    if (!at) continue
    if (!((person.leadId && m.lead_id === person.leadId) || (mine && emailKey(m.from_email) === mine))) continue
    out.push({
      id: `em_${m.id}`, at, channel: 'Email', direction: 'in', who: 'They emailed',
      text: clean(m.subject) ?? '(no subject)', filedBy: null, unconfirmed: false, logOnly: true,
    })
  }
  return out.map((e, i) => ({ e, i })).sort((a, b) => (a.e.at === b.e.at ? a.i - b.i : a.e.at < b.e.at ? -1 : 1)).map(x => x.e)
}

/* ── companies and deals ─────────────────────────────────────────────────── */

export type CrmCompany = { id: string; name: string; people: CrmPerson[]; value: number | null; stage: CrmStageKey; lastAt: string | null }

const STAGE_RANK: Record<CrmStageKey, number> = { lost: 0, new: 1, talks: 2, proposal: 3, won: 4 }

/** the businesses, each with its people — in the order of their newest activity. A person with no business is on none. */
export function crmCompanies(people: readonly CrmPerson[]): CrmCompany[] {
  const by = new Map<string, CrmCompany>()
  for (const p of people) {
    const key = companyKey(p.company)
    if (!key) continue
    const c = by.get(key) ?? { id: key, name: p.company!, people: [], value: null, stage: 'lost' as CrmStageKey, lastAt: null }
    c.people.push(p)
    if (p.dealValue != null) c.value = (c.value ?? 0) + p.dealValue
    if (STAGE_RANK[p.stage] > STAGE_RANK[c.stage]) c.stage = p.stage
    if (p.lastAt && (!c.lastAt || p.lastAt > c.lastAt)) c.lastAt = p.lastAt
    by.set(key, c)
  }
  return [...by.values()]
}

/** the board: the four stages, each with its people. Somebody set aside ("not now") is on none of them. */
export function crmDeals(people: readonly CrmPerson[]): { key: CrmStageKey; label: string; people: CrmPerson[]; value: number }[] {
  return CRM_STAGES.map(s => {
    const mine = people.filter(p => p.stage === s.key)
    return { key: s.key, label: s.label, people: mine, value: mine.reduce((n, p) => n + (p.dealValue ?? 0), 0) }
  })
}
