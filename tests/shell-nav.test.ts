import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  GROUPS, NAV_MAIN, NAV_SOCIAL_CHILDREN, NAV_TOOLS, PINNED_BOTTOM,
  activeNavHref, pageTitle, resolveNav,
} from '@/app/dashboard/ui/Shell'
import type { Role } from '@/app/lib/identity-core'

/**
 * The sidebar draws NAV_MAIN and NAV_TOOLS through GROUPS, which is a hand
 * written list of hrefs. An entry added to the nav but not to a group is
 * simply never drawn — no error, no warning, and the page is only reachable
 * by typing its URL. The first block below is the whole reason this file
 * exists; the rest pins what each role actually sees.
 */

const hrefs = (items: { href: string }[]) => items.map(i => i.href)

describe('GROUPS covers the nav', () => {
  const grouped = new Set(GROUPS.flatMap(g => g.hrefs))

  it('draws every NAV_MAIN and NAV_TOOLS entry somewhere', () => {
    const missing = [...hrefs(NAV_MAIN), ...hrefs(NAV_TOOLS)]
      .filter(h => !grouped.has(h) && h !== PINNED_BOTTOM)
    expect(missing).toEqual([])
  })

  it('lists nothing that is not in the nav', () => {
    const known = new Set([...hrefs(NAV_MAIN), ...hrefs(NAV_TOOLS)])
    const stray = [...grouped].filter(h => !known.has(h))
    expect(stray).toEqual([])
  })

  it('puts each entry in exactly one group', () => {
    const all = GROUPS.flatMap(g => g.hrefs)
    expect(all.length).toBe(new Set(all).size)
  })

  it('keeps Settings pinned and out of the groups', () => {
    expect(hrefs(NAV_TOOLS)).toContain(PINNED_BOTTOM)
    expect(grouped.has(PINNED_BOTTOM)).toBe(false)
  })

  it('leaves the Social children to Social — they are drawn nested, not grouped', () => {
    for (const child of hrefs(NAV_SOCIAL_CHILDREN)) expect(grouped.has(child)).toBe(false)
  })

  it('puts Automations right after Inbox now People is gone (the owner, 30 Sep 2026), titled', () => {
    const list = hrefs(NAV_SOCIAL_CHILDREN)
    expect(list).not.toContain('/dashboard/social/people')
    expect(list.indexOf('/dashboard/social/automations')).toBe(list.indexOf('/dashboard/social/inbox') + 1)
    expect(pageTitle('/dashboard/social/automations')).toBe('Automations')
    expect(readFileSync(join(process.cwd(), 'app/dashboard/social/automations/page.tsx'), 'utf8')).toContain('<PageTitle')
  })

  it('puts Schedule first under Social — it is where the week is planned', () => {
    expect(NAV_SOCIAL_CHILDREN[0].href).toBe('/dashboard/social/schedule')
    expect(NAV_SOCIAL_CHILDREN[0].label).toBe('Schedule')
  })
})

/* ── what each role sees ────────────────────────────────────────────────── */

const seen = (role: Role | null, granted: string[] = [], hidden: string[] = [], path = '/dashboard') =>
  [...resolveNav(role, granted, hidden, path).allowed.keys()]

/**
 * THE THREE PAGES RESET (6 Sep 2026): each role sees the one page that is
 * their job, plus the personal three. "my team is currently confused on how
 * to use it" — the nav stops offering what a role cannot act on. The API
 * routes keep their own gates; this is what the rail draws.
 */
describe('resolveNav by role', () => {
  it('gives a super admin everything except the grant-only page', () => {
    const list = seen('super_admin')
    for (const h of [...hrefs(NAV_MAIN), ...hrefs(NAV_TOOLS)]) {
      if (h === '/dashboard/bookings') continue  // grant-only: nobody holds it by role
      expect(list, h).toContain(h)
    }
    expect(list).not.toContain('/dashboard/bookings')
    // the monthly client report (26 Oct 2026): a super admin's and an account manager's
    expect(list).toContain('/dashboard/reports')
  })

  it('keeps leads and audience out of an account manager world', () => {
    const list = seen('account_manager')
    expect(list).not.toContain('/dashboard/leads')
    expect(list).not.toContain('/dashboard/audience')
    expect(list).toContain('/dashboard/clients')
    // the monthly client report is client delivery (26 Oct 2026)
    expect(list).toContain('/dashboard/reports')
    // '/dashboard/scheduler' is the manager's approval board — theirs, not a
    // scheduler's (8 Sep 2026)
    for (const h of ['/dashboard/production', '/dashboard/editor', '/dashboard/scheduler', '/dashboard/social']) {
      expect(list, h).toContain(h)
    }
  })

  it('gives an editor the Editor page and the Designer page beside it (17 Sep 2026), nothing else', () => {
    expect(seen('editor').sort()).toEqual([
      '/dashboard',
      '/dashboard/designer',
      '/dashboard/editor',
      '/dashboard/notifications',
      '/dashboard/settings',
      '/dashboard/todos', // everyone's own list (17 Sep 2026)
      '/dashboard/team-boards', // the team's own canvases (21 Sep 2026)
      '/dashboard/production', // Shoots, every client's (5 Nov 2026)
      '/dashboard/docs', // the team's own pages, every team role (21 Dec 2026)
      '/dashboard/forms', // forms and their answers, every team role (22 Dec 2026)
    ].sort())
  })

  it('gives a scheduler the Schedule page, drawn without Social', () => {
    // A scheduler's rail is Overview, Schedule, Notifications, Settings — the
    // Scheduler BOARD is the manager's, where they answer what a scheduler
    // sent. Schedule is a Social CHILD, so it is not in `allowed`; it is
    // drawn in Social's place.
    expect(seen('scheduler').sort()).toEqual([
      '/dashboard',
      '/dashboard/notifications',
      '/dashboard/production', // Shoots (5 Nov 2026)
      '/dashboard/scheduler',
      '/dashboard/settings',
      '/dashboard/team-boards',
      '/dashboard/todos',
      '/dashboard/docs', // every team role (21 Dec 2026)
      '/dashboard/forms',
    ].sort())
    const nav = resolveNav('scheduler', [], [], '/dashboard/social/schedule')
    // Schedule (Posts left the sidebar on 20 Oct 2026), and nothing else of Social (the owner, 11 Sep
    // 2026: "scheduler should see posts page")
    // …and Automations, to look at (29 Sep 2026: "schedulers may view"; the routes keep setting one up
    // an account manager's)
    expect(nav.children.map(c => c.href)).toEqual(['/dashboard/social/schedule', '/dashboard/social/automations'])
    expect(nav.allowed.has('/dashboard/social')).toBe(false)
    // and the rail knows where they are
    expect(nav.current).toBe('/dashboard/social/schedule')
  })

  it('keeps a scheduler off the pages that are not theirs to act on', () => {
    const list = seen('scheduler')
    for (const h of [
      // Shoots is theirs since 5 Nov 2026
      '/dashboard/social', '/dashboard/editor',
      '/dashboard/clients', '/dashboard/team', '/dashboard/calendar', '/dashboard/files',
    ]) {
      expect(list, h).not.toContain(h)
    }
  })

  it('keeps Files off every rail for now (9 Sep 2026)', () => {
    for (const role of ['account_manager', 'super_admin', 'editor', 'scheduler', 'client'] as const) {
      expect(seen(role), role).not.toContain('/dashboard/files')
    }
  })

  it('Files is off the rail for now, but its page still has a title (9 Sep 2026)', () => {
    const general = GROUPS.find(g => g.label === 'General')!.hrefs
    expect(general).not.toContain('/dashboard/files')
    expect(pageTitle('/dashboard/files')).toBe('Files')
  })

  it('gives a client nothing — the portal is a different app', () => {
    expect(seen('client')).toEqual([])
    // and a grant cannot smuggle a team page to them
    expect(seen('client', ['/dashboard/leads'])).toEqual([])
  })

  it('shows nothing at all until the identity is known', () => {
    expect(seen(null)).toEqual([])
  })

  it('adds a granted page to one person, in its usual place', () => {
    const list = seen('editor', ['/dashboard/leads'])
    expect(list).toContain('/dashboard/leads')
    // order is the nav order, not "appended at the end"
    expect(list.indexOf('/dashboard/leads')).toBeLessThan(list.indexOf('/dashboard/editor'))
  })

  it('lets someone hide a page they hold, even a super admin', () => {
    expect(seen('super_admin', [], ['/dashboard/website'])).not.toContain('/dashboard/website')
    // hiding also removes it from an editor short list
    expect(seen('editor', [], ['/dashboard/editor'])).not.toContain('/dashboard/editor')
  })

  it('opens all the Social children when Social itself is visible, and none to an editor', () => {
    expect(resolveNav('super_admin', [], [], '/dashboard').children).toHaveLength(5)
    expect(resolveNav('account_manager', [], [], '/dashboard').children).toHaveLength(5)
    expect(resolveNav('editor', [], [], '/dashboard').children).toEqual([])
    // hiding Social hides what rides on it
    expect(resolveNav('super_admin', [], ['/dashboard/social'], '/dashboard').children).toEqual([])
    // a grant of Social opens all of it
    expect(resolveNav('editor', ['/dashboard/social'], [], '/dashboard').children).toHaveLength(5)
  })
})

/* ── where the sidebar thinks you are ───────────────────────────────────── */

describe('activeNavHref', () => {
  const all = [...hrefs(NAV_MAIN), ...hrefs(NAV_SOCIAL_CHILDREN), ...hrefs(NAV_TOOLS)]

  it('prefers an exact match', () => {
    expect(activeNavHref('/dashboard/team', all)).toBe('/dashboard/team')
  })

  it('keeps a detail page highlighted under its section', () => {
    expect(activeNavHref('/dashboard/clients/abc-123/brand', all)).toBe('/dashboard/clients')
    expect(activeNavHref('/dashboard/production/shoots/xyz', all)).toBe('/dashboard/production')
  })

  it('lets the longest prefix win, so Team activity is not swallowed by Team', () => {
    expect(activeNavHref('/dashboard/team/activity/anything', all)).toBe('/dashboard/team/activity')
  })

  it('never lets bare /dashboard swallow the pages under it', () => {
    expect(activeNavHref('/dashboard/social/inbox', all)).toBe('/dashboard/social/inbox')
    expect(activeNavHref('/dashboard/social/schedule', all)).toBe('/dashboard/social/schedule')
    expect(activeNavHref('/dashboard', all)).toBe('/dashboard')
  })

  it('highlights nothing for a page that is not in the nav at all', () => {
    expect(activeNavHref('/somewhere/else', all)).toBeNull()
  })

  it('only offers entries the person can see', () => {
    // a super admin opening a client lands on Clients
    expect(resolveNav('super_admin', [], [], '/dashboard/clients/abc-123').current)
      .toBe('/dashboard/clients')
    // an editor cannot see Clients at all, so the only prefix left that they
    // hold is the Overview — the rail falls back to it rather than going blank
    expect(resolveNav('editor', [], [], '/dashboard/clients/abc-123').current)
      .toBe('/dashboard')
    // an editor holds Shoots since 5 Nov 2026, so a shoot's page lights Shoots
    expect(resolveNav('editor', [], [], '/dashboard/production/abc-123').current)
      .toBe('/dashboard/production')
  })
})

describe('pageTitle', () => {
  it('names every nav entry', () => {
    for (const h of [...hrefs(NAV_MAIN), ...hrefs(NAV_SOCIAL_CHILDREN), ...hrefs(NAV_TOOLS)]) {
      expect(pageTitle(h), h).not.toBe('Dashboard')
    }
  })

  it('falls back to the section for a page underneath one', () => {
    expect(pageTitle('/dashboard/clients/abc-123')).toBe('Clients')
    expect(pageTitle('/dashboard/production/shoots/xyz')).toBe('Shoots')
    // the longest prefix wins here too
    expect(pageTitle('/dashboard/team/activity/x')).toBe('Team activity')
    expect(pageTitle('/dashboard/production/proposals')).toBe('Proposals')
  })

  it('falls back to the Overview for an unknown page under /dashboard', () => {
    // '/dashboard' is itself a prefix of everything below it, so an unnamed
    // page reads "Overview" rather than going blank
    expect(pageTitle('/dashboard/nothing-like-this')).toBe('Overview')
  })

  it('says "Dashboard" only when the path is not the dashboard at all', () => {
    expect(pageTitle('/somewhere/else')).toBe('Dashboard')
  })
})

describe('the rail does not prefetch (9 Sep 2026)', () => {
  it('every nav link is prefetch={false}', () => {
    const src = readFileSync(join(process.cwd(), 'app/dashboard/ui/Shell.tsx'), 'utf8')
    expect(src).toMatch(/prefetch=\{false\}/)
  })
})

describe('the CRM takes the place of five Leads sub-links (the owner, 8 Dec 2026: "why are these pages still here")', () => {
  const subs = (role: Role, hidden: string[] = []) => resolveNav(role, [], hidden, '/dashboard').leadsChildren.map(i => i.label)
  it('somebody with the CRM keeps Reporting under Leads and nothing else', () => {
    expect(subs('super_admin')).toEqual(['Reporting'])
    expect([...resolveNav('super_admin', [], [], '/dashboard').allowed.keys()]).toContain('/dashboard/crm')
  })
  it('a super admin the CRM is closed to keeps all six, as before', () => {
    expect(subs('super_admin', ['/dashboard/crm'])).toEqual(['My queue', 'Targets', 'Pipeline', 'Contacts', 'Reporting', 'Scanning'])
    expect([...resolveNav('super_admin', [], ['/dashboard/crm'], '/dashboard').allowed.keys()]).not.toContain('/dashboard/crm')
  })
  it('nobody but a super admin has the CRM', () => {
    for (const role of ['account_manager', 'editor', 'scheduler', 'general', 'quality_checker'] as Role[]) {
      expect([...resolveNav(role, [], [], '/dashboard').allowed.keys()]).not.toContain('/dashboard/crm')
    }
  })
})
