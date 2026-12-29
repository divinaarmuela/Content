/**
 * Pure page-visibility logic — no imports beyond a type, no I/O, fully
 * unit-testable.
 *
 * A person's role decides which dashboard pages they see by default. A super
 * admin can additionally open a page to an INDIVIDUAL — "let Manal see Leads"
 * is the real request, and granting it to every account manager to reach one
 * of them is how permissions sprawl.
 *
 * One rule holds the whole thing safe: a grant only ever ADDS. Nothing here
 * can take a page away from someone who has it by default, so a mistyped
 * setting cannot lock the team out of its own work.
 */

import type { Role } from './identity-core'

/** Pages granted to one person, as hrefs. */
export type GrantedPages = string[]

/**
 * Every page a super admin may hand out, in sidebar order.
 *
 * `parent` marks a SUBPAGE — a tab inside another page. A subpage is only
 * ever reachable when its parent is, which keeps "can see Clients but not
 * their credentials" expressible without inventing a second permission model.
 */
export const GRANTABLE_PAGES: { href: string; label: string; parent?: string }[] = [
  { href: '/dashboard', label: 'Overview' },
  { href: '/dashboard/leads', label: 'Leads' },
  { href: '/dashboard/clients', label: 'Clients' },
  { href: '/dashboard/clients/:id/contacts', label: 'Contacts', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/notes', label: 'Notes', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/credentials', label: 'Credentials', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/social', label: 'Social', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/intake', label: 'Intake', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/brand', label: 'Brand', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/agreement', label: 'Agreement', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/onboarding', label: 'Onboarding', parent: '/dashboard/clients' },
  { href: '/dashboard/clients/:id/deliverables', label: 'Deliverables', parent: '/dashboard/clients' },
  { href: '/dashboard/files', label: 'Files' },
  { href: '/dashboard/audience', label: 'Audience' },
  { href: '/dashboard/social', label: 'Social channels' },
  // Analytics on its own (the owner, 9 Dec 2026: "give Raven and Daniella access to analytics page"): it rides on
  // Social channels for whoever has that, and can be opened by name to someone who should not have the rest of Social
  { href: '/dashboard/social/analytics', label: 'Analytics' },
  { href: '/dashboard/website', label: 'Website' },
  { href: '/dashboard/production', label: 'Shoots' },
  { href: '/dashboard/editor', label: 'Editor' },
  { href: '/dashboard/designer', label: 'Designer' },
  { href: '/dashboard/bookings', label: 'Bookings' },
  { href: '/dashboard/scheduler', label: 'Post approval' },
  { href: '/dashboard/calendar', label: 'Calendar' },
  { href: '/dashboard/activity', label: 'Asana activity' },
  // creator campaigns (25 Nov 2026): super admins and account managers; anyone else is opened to it by name
  { href: '/dashboard/creators', label: 'Creator campaigns' },
  { href: '/dashboard/reports', label: 'Reports' },
  // the upsell tracker (25 Nov 2026): a super admin's, and opened by name to the people pitching add-ons
  { href: '/dashboard/upsells', label: 'Upsells' },
  { href: '/dashboard/team', label: 'Team' },
  // NOT a subpage of Team: it is the workload board, and someone can
  // reasonably be given one without the other (an editor who runs the
  // week's schedule does not need everybody's email address)
  { href: '/dashboard/team/activity', label: 'Team activity' },
  { href: '/dashboard/ai', label: 'AI Assistant' },
  { href: '/dashboard/todos', label: 'To-dos' },
  { href: '/dashboard/docs', label: 'Docs' },
  { href: '/dashboard/forms', label: 'Forms' },
  { href: '/dashboard/team-boards', label: 'Boards' },
  { href: '/dashboard/notifications', label: 'Notifications' },
  { href: '/dashboard/settings', label: 'Settings' },
]

const GRANTABLE_HREFS = new Set(GRANTABLE_PAGES.map(p => p.href))

/**
 * Pages nobody holds by role — not even a super admin.
 *
 * The ladder answers "what does this ROLE do". Some pages instead belong to
 * a named handful of people (bookings is the shared mailboxes: contact@,
 * tech@, hello@, plus Martin), and squeezing that into a role would either
 * hand it to every super admin or invent a role for four people. So it is
 * granted per person, and the default for everyone is no.
 */
// Reports was hidden (the owner, 14 Sep 2026: "hide reports page for now") until the monthly client report was built
// (26 Oct 2026): super admins and account managers by default (client-report-core.mayOpenReports), nobody else
export const GRANT_ONLY_PAGES = new Set<string>(['/dashboard/bookings'])

/**
 * The Schedule page — the posting calendar under Social. It is a CHILD of
 * Social in the nav (whoever may see Social may see all of it), but it is
 * also the one Social page a scheduler holds on its own, so it has a key of
 * its own here.
 */
export const SCHEDULE_PAGE = '/dashboard/social/schedule'
/** The Posts page — what went out and what did not, channel by channel.
 *  A scheduler's second Social page (the owner, 11 Sep 2026: "scheduler
 *  should see posts page … so they can know what's posted and what's not"). */
export const POSTS_PAGE = '/dashboard/social/activity'
/** The comment-to-DM automations, one post each (29 Sep 2026). A scheduler may LOOK
 *  (what is running on the posts they booked); setting one up is an account manager's,
 *  and the API routes enforce that, not this list. */
export const AUTOMATIONS_PAGE = '/dashboard/social/automations'
/** the Social children a scheduler holds without holding Social */
const SCHEDULER_SOCIAL_PAGES = [SCHEDULE_PAGE, POSTS_PAGE, AUTOMATIONS_PAGE]
const SOCIAL_PAGE = '/dashboard/social'

/** The Social page a child href rides on, or null for anything else. */
export function socialParentOf(href: string): string | null {
  return href.startsWith(`${SOCIAL_PAGE}/`) ? SOCIAL_PAGE : null
}

/** Every team role gets the Overview, their own Notifications feed, and
 *  Settings (their profile and notification preferences live there). */
// …and Boards: the team's own canvases are everyone's on the team (the owner, 21 Sep 2026)
const PERSONAL_PAGES = ['/dashboard', '/dashboard/start', '/dashboard/todos', '/dashboard/team-boards', '/dashboard/notifications', '/dashboard/settings']

/**
 * The default ladder — THE THREE PAGES RESET (6 Sep 2026).
 *
 * The owner's words: "my team is currently confused on how to use it". Each
 * role now sees the one page that is their job and nothing beside it:
 *
 *   editor          → Editor
 *   scheduler       → Scheduler, Schedule, Posts
 *   account_manager → their clients' pages (everything but business
 *                     development: Leads and Audience stay grantable)
 *   super_admin     → everything, plus Leads
 *
 * …plus the personal three (Overview, Notifications, Settings) for every
 * team role. A super admin can still open any page to one person by grant.
 *
 * This is the NAV's answer. The API routes keep their own gates: what a
 * person may DO on a card is decided per card by their assignment, in
 * workflow-core, and the item page opens for any team member who is sent a
 * link to it.
 */
/** the Onboarding tab on a client: the welcome email an account manager writes after the agreement is signed */
export const ONBOARDING_SUBPAGE = '/dashboard/clients/:id/onboarding'

/** THE CRM (the owner, 8 Dec 2026: "only super admins can see, except Yusuf"): Inbox, Contacts, Companies, Deals.
 *  A super admin's and nobody else's, and never handed out by name; the one super admin it is closed to is turned
 *  away by the routes (crm.ts requireCrm) and has it put on their hidden list (api/team/page-access). */
export const CRM_PAGE = '/dashboard/crm'
export const isCrmPage = (href: string): boolean => href === CRM_PAGE || href.startsWith(`${CRM_PAGE}/`)

/** Docs — the team's own pages (docs-core.ts). Every team role; never a client. */
export const DOCS_PAGE = '/dashboard/docs'

export const isAcquisitionPage = (href: string): boolean => href === '/dashboard/leads/acquisition' || href.startsWith('/dashboard/leads/acquisition/')

export function defaultAllows(role: Role | null, href: string): boolean {
  if (role === null) return false             // unknown identity — show nothing yet
  if (role === 'client') return false
  // a grant-only page is never default, however senior the role
  if (GRANT_ONLY_PAGES.has(href)) return false
  // THE ACQUISITION VIEWS ARE THEIR WORKERS' OWN (21 Sep 2026). They sit under Leads in the sidebar, but
  // the blueprint's four are Manal (an account manager), Joy (the quality checker), Divina and Martin — and
  // the first two do not hold Leads, so step 1 and step 3 had nobody who could open them. Acquisition work
  // is not the inbound leads inbox: these roles get the four views, and still not Leads itself.
  // NOT AN ACCOUNT MANAGER'S ANY MORE (the owner, 3 Dec 2026: "why can AM see the leads page … hide page and the
  // sublinks"). Every account manager had these six views, and through "Bring an inbound lead" on them, every lead
  // in the business. They are a super admin's and the quality checker's; an editor and a scheduler never had them.
  // Anyone else is opened to Leads by name, which brings these with it.
  if (isAcquisitionPage(href)) return ['super_admin', 'quality_checker'].includes(role)
  if (isCrmPage(href)) return role === 'super_admin'
  // a Social child is nobody's default but the scheduler's Schedule and
  // Posts: everyone else reaches the children THROUGH Social (canSeePage
  // falls back to the parent), so hiding Social hides all of it in one move
  // Analytics can be opened by name (9 Dec 2026), so it answers for itself: whoever has Social by default has it
  if (href === '/dashboard/social/analytics') return defaultAllows(role, SOCIAL_PAGE)
  if (socialParentOf(href)) return (role === 'scheduler' || role === 'general') && SCHEDULER_SOCIAL_PAGES.includes(href)
  // the monthly client report: a super admin's and an account manager's, nobody else's by default
  if (href === '/dashboard/reports') return role === 'super_admin' || role === 'account_manager'
  // THE UPSELL TRACKER (Divina, 25 Nov 2026: "shared only between Manal, Karly, Yusuf, Renee" — and the owner: "super
  // admins can log or these people can log"). It holds prices and commission, so no role has it but a super admin;
  // everyone else is opened to it by name. An account manager's blanket default below must not reach it.
  if (href === '/dashboard/upsells') return role === 'super_admin'
  // CLIENT EMAILS (the owner, 21 Dec 2026): a bulk email to every client — a super admin's, nobody else's
  if (href === '/dashboard/email') return role === 'super_admin'
  // DOCS (the owner, 21 Dec 2026: "for the whole team"): every team role's pages; a client was turned away above
  if (href === DOCS_PAGE) return true
  // Forms (22 Dec 2026): every team role, like Docs
  if (href === '/dashboard/forms' || href.startsWith('/dashboard/forms/')) return true
  // CREATOR CAMPAIGNS (the owner, 25 Nov 2026: "super admins can create for any client and AM can join in"). A
  // manager's page; `general` and the rest do not inherit it — they are opened to it by name, and then see only the
  // campaigns they were added to (the routes decide that, not this).
  if (href === '/dashboard/creators') return role === 'super_admin' || role === 'account_manager'
  // the client's welcome email (the owner, 13 Nov 2026: "ensure AM or super admins can access and create that")
  if (href === ONBOARDING_SUBPAGE) return role === 'super_admin' || role === 'account_manager'
  if (role === 'editor') {
    // + Shoots (the owner, 5 Nov 2026: "allow schedulers and editors to be on the shoots page and view everything, edit")
    return [...PERSONAL_PAGES, '/dashboard/production', '/dashboard/editor', '/dashboard/designer'].includes(href)
  }
  if (role === 'quality_checker') {
    // the owner, 13 Sep 2026: "quality check is a role" — the Quality check
    // column on Post approval is their desk; the Editor page shows the
    // cards as the editor sees them
    // …and Shoots, since the plan review happens on the shoot page (13 Sep
    // 2026, "why can the quality checker only see Editor and Post approval")
    return [...PERSONAL_PAGES, '/dashboard/production', '/dashboard/scheduler', '/dashboard/editor', '/dashboard/designer'].includes(href)
  }
  if (role === 'scheduler') {
    // all three: the Scheduler board is their own five columns ("where is
    // my page, the columns one"), Schedule is where they upload and send,
    // Posts is where they see what went out
    return [...PERSONAL_PAGES, '/dashboard/production', '/dashboard/scheduler', ...SCHEDULER_SOCIAL_PAGES].includes(href)
  }
  if (role === 'general') {
    // the owner, 9 Sep 2026: "Overview, Clients, Production, Editor, Post
    // approval and Schedule" — the whole making-and-posting run, none of the
    // managing. The client subpages ride on Clients, except credentials.
    if (href === '/dashboard/clients' || (href.startsWith('/dashboard/clients/:id/') && href !== '/dashboard/clients/:id/credentials')) return true
    return [...PERSONAL_PAGES, '/dashboard/production', '/dashboard/editor', '/dashboard/designer', '/dashboard/scheduler', ...SCHEDULER_SOCIAL_PAGES].includes(href)
  }
  // account managers run client delivery, not business development — the lead
  // funnel and the audience lists stay out of their default world (grantable
  // per person when someone wears both hats). Reports ARE client delivery.
  if (role === 'account_manager') return !['/dashboard/leads', '/dashboard/audience'].includes(href)
  return true                                  // super_admin
}

/** The subpage key for a real path: /dashboard/clients/abc-123/brand →
 *  /dashboard/clients/:id/brand. Ids vary; permissions do not. */
export function subpageKey(path: string): string | null {
  const m = path.match(/^\/dashboard\/clients\/[^/]+\/([^/]+)$/)
  return m ? `/dashboard/clients/:id/${m[1]}` : null
}

/** A subpage needs BOTH its parent and itself. */
export function canSeeSubpage(
  role: Role | null, key: string, granted: GrantedPages, hidden: GrantedPages = [],
): boolean {
  const page = GRANTABLE_PAGES.find(p => p.href === key)
  if (!page?.parent) return canSeePage(role, key, granted, hidden)
  if (!canSeePage(role, page.parent, granted, hidden)) return false
  return canSeePage(role, key, granted, hidden)
}

/** May this person see this page — by role, or because they were granted it?
 *  `hidden` is the person's OWN mute list: a preference that wins over
 *  everything, including a super admin's blanket access. It never touches
 *  server-side permissions — an API they may call, they may still call. */
export function canSeePage(role: Role | null, href: string, granted: GrantedPages, hidden: GrantedPages = []): boolean {
  if (role === null) return false
  if (hidden.includes(href)) return false
  // Analytics has Social's default, so hiding Social still hides it (unless it was opened to the person by name)
  if (href === '/dashboard/social/analytics' && hidden.includes(SOCIAL_PAGE) && !granted.includes(href)) return false
  if (defaultAllows(role, href)) return true
  // a grant is for a team member; a client is a different axis entirely
  if (role === 'client') return false
  if (granted.includes(href)) return true
  // a Social child rides on Social itself: whoever may see the channels may
  // see the schedule, the inbox and the rest — one permission, not six
  // …and a Leads sub-page — the acquisition views — rides on Leads the same way (21 Sep 2026)
  const parent = socialParentOf(href) ?? (href.startsWith('/dashboard/leads/') ? '/dashboard/leads' : null)
  return parent !== null && canSeePage(role, parent, granted, hidden)
}

/** Filter a nav list. Order is preserved — a granted page appears where it
 *  always sits, not appended somewhere surprising. */
export function visiblePages<T extends { href: string }>(
  role: Role | null, items: T[], granted: GrantedPages, hidden: GrantedPages = [],
): T[] {
  return items.filter(i => canSeePage(role, i.href, granted, hidden))
}

/** Can this page be handed out at all? Guards the write path against a typo'd
 *  or invented href being stored and later matched. */
export function isGrantablePage(href: string): boolean {
  return GRANTABLE_HREFS.has(href)
}

/** Clean a list of hrefs arriving from a browser: known pages only, deduped,
 *  and never a page the person already has by default (storing those would
 *  make a later role change silently keep access it should have lost). */
export function normaliseGrantedPages(raw: unknown, role: Role | null): string[] {
  const list = Array.isArray(raw) ? raw : []
  const out: string[] = []
  for (const item of list) {
    const href = String(item ?? '').trim()
    if (!isGrantablePage(href)) continue
    if (defaultAllows(role, href)) continue
    if (!out.includes(href)) out.push(href)
  }
  return out
}
