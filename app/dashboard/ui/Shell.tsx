'use client'

import Link from 'next/link'
import GlobalSearch from './GlobalSearch'
import { isTodosPage } from '../../lib/pager-core'
import { useMemo, useState, type CSSProperties, useRef } from 'react'
import { UserButton, useUser } from '@clerk/nextjs'
import { isReviewer } from '@/app/lib/reviewer-lock-core'
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet'
import {
  LayoutGrid, Inbox, Users, Globe, Kanban, Activity, Camera, CalendarCheck,
  BarChart3, Sparkles, Bell, Settings, Menu, Sun, Moon, Share2, Megaphone, TrendingUp, UsersRound,
  CalendarClock, CalendarDays, Search, ListChecks, StickyNote, Radar, GalleryHorizontalEnd, Contact, Mail, FileText, ClipboardList } from 'lucide-react'
import NotificationBell from '../NotificationBell'
import { ActAsButton, ActingBar, useActAs } from './ActAs'
import { canSeePage, CRM_PAGE, visiblePages } from '@/app/lib/page-access-core'
import { techMailto } from '@/app/lib/support-core'
import { roleLabel, type Role } from '@/app/lib/identity-core'

/**
 * The dashboard shell: ink sidebar, cream canvas, top bar.
 *
 * Everything here is presentation. The nav data, the role filtering, the
 * active-entry rule and the mobile sheet moved across from
 * `app/dashboard/layout.tsx` unchanged — the layout still owns the hooks, the
 * access decision and what actually renders inside <main>.
 */

export type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }

/* ─────────────────────────────────────────────────────────────────────────
   Nav data.

   NAV_MAIN and NAV_TOOLS keep their original membership and ORDER: the
   layout's section lookup and its "go to the first page you can see"
   fallback both read them, so reordering them would quietly change who
   lands where. The sidebar's four visible groups below are a presentation
   layer over the same items — no item is added, removed or re-permissioned.
   ───────────────────────────────────────────────────────────────────────── */

export const NAV_MAIN: NavItem[] = [
  { href: '/dashboard',            label: 'Overview',         icon: LayoutGrid },
  { href: '/dashboard/leads',      label: 'Leads',            icon: Inbox },
  // the CRM (8 Dec 2026): Inbox, Contacts, Companies, Deals — super admins only (page-access-core CRM_PAGE)
  { href: '/dashboard/crm',        label: 'CRM',              icon: Contact },
  { href: '/dashboard/clients',    label: 'Clients',          icon: Users },
  // a client's event or content push with creators (25 Nov 2026) — super admins and account managers
  { href: '/dashboard/creators',   label: 'Creator campaigns', icon: UsersRound },
  // the agency's filing cabinet, as Google Drive holds it — HIDDEN from the
  // rail for now (the owner, 9 Sep 2026: "can you hide the files page for
  // now"); the page and its routes stay, reachable by address
  { href: '/dashboard/audience',   label: 'Audience',         icon: Megaphone },
  { href: '/dashboard/social',     label: 'Social channels',  icon: Share2 },
  { href: '/dashboard/website',    label: 'Website',          icon: Globe },
  // one board became three pages, each answering one question: which shoots
  // am I planning, what is mine to edit, what is mine to post
  { href: '/dashboard/production', label: 'Shoots',           icon: Camera },
  // the inspo boards — the shoot brief's canvas, one per client, through the
  // quality check (team-board-core, 21–22 Sep 2026: "place the boards page up
  // higher, near the Shoots link")
  { href: '/dashboard/team-boards',   label: 'Boards',        icon: StickyNote },
  { href: '/dashboard/editor',     label: 'Editor',           icon: Kanban },
  { href: '/dashboard/designer',   label: 'Designer',         icon: Kanban },
  // THE SCHEDULER PAGE IS THE MANAGER'S APPROVAL BOARD: what schedulers have
  // sent, waiting on a yes. It is on a manager's sidebar and NOT on a
  // scheduler's — theirs is Schedule, where they upload and send, and Posts,
  // where they see what went out (page-access-core decides who sees it).
  { href: '/dashboard/scheduler',  label: 'Post approval',    icon: CalendarCheck },
  { href: '/dashboard/bookings',   label: 'Bookings',         icon: CalendarClock },
  { href: '/dashboard/activity',   label: 'Asana activity',   icon: Activity },
]

/**
 * Social's own pages. Inbox, Analytics and Automations existed only as three
 * outline buttons in the header of the channels list — so someone sent a direct
 * link to the Inbox, who then navigated away, could never find it again.
 *
 * They are children of Social rather than entries in GRANTABLE_PAGES: whoever
 * may see Social may see all of it, and inventing three more permissions for
 * one page's tabs is a permission model nobody would maintain.
 */
/**
 * LEADS' OWN SUB-LINKS (the owner, 21 Sep 2026: "you need to use the
 * acquisition phase through the sublink"): the acquisition system's views sit
 * under Leads, on Leads' own permission — whoever may see Leads sees them.
 */
export const NAV_LEADS_CHILDREN: NavItem[] = [
  { href: '/dashboard/leads/acquisition/queue',     label: 'My queue',  icon: ListChecks },
  { href: '/dashboard/leads/acquisition/targets',   label: 'Targets',   icon: Search },
  { href: '/dashboard/leads/acquisition',           label: 'Pipeline',  icon: Kanban },
  { href: '/dashboard/leads/acquisition/contacts',  label: 'Contacts',  icon: Users },
  { href: '/dashboard/leads/acquisition/reporting', label: 'Reporting', icon: BarChart3 },
  { href: '/dashboard/leads/acquisition/scanning',  label: 'Scanning',  icon: Radar },
]

/** the one Leads sub-link somebody with the CRM still has */
const CRM_KEEPS = '/dashboard/leads/acquisition/reporting'

export const NAV_SOCIAL_CHILDREN: NavItem[] = [
  // first, because it is where the week is planned — the page people open to
  // decide what goes out and when, and the one the rest of Social feeds
  { href: '/dashboard/social/schedule',    label: 'Schedule',    icon: CalendarDays },
  // then "did it go out?", the question people come to Social with next
  // (Posts was here until 20 Oct 2026 — the owner took it off the sidebar for the Content tracker; the page stays
  //  for the links that open it)
  // every post that went live, per client and month, from Zernio (the owner, 20 Oct 2026)
  { href: '/dashboard/social/content-tracker', label: 'Content tracker', icon: GalleryHorizontalEnd },
  { href: '/dashboard/social/inbox',       label: 'Inbox',       icon: Inbox },
  // (People was here until 30 Sep 2026 — the owner took it out with the follower scan it was built on)
  // a comment-to-DM automation on ONE post turns commenters into people in a conversation (the owner, 29 Sep 2026)
  { href: '/dashboard/social/automations', label: 'Automations', icon: Sparkles },
  { href: '/dashboard/social/analytics',   label: 'Analytics',   icon: BarChart3 },
]

export const NAV_TOOLS: NavItem[] = [
  { href: '/dashboard/reports',       label: 'Reports',       icon: BarChart3 },
  // pitched versus won, and the commission on it (25 Nov 2026) — a super admin's, and opened by name
  { href: '/dashboard/upsells',       label: 'Upsells',       icon: TrendingUp },
  // a bulk email to MD Media's own clients, written with AI (21 Dec 2026) — super admins only
  { href: '/dashboard/email',         label: 'Client emails', icon: Mail },
  { href: '/dashboard/team',          label: 'Team',          icon: Users },
  // the directory says who exists; this says what each of them is holding
  { href: '/dashboard/team/activity', label: 'Team activity', icon: Activity },
  { href: '/dashboard/ai',            label: 'AI Assistant',  icon: Sparkles },
  // everyone's own list — what they hold and what they wrote (todo-core, 17 Sep 2026)
  { href: '/dashboard/todos',         label: 'To-dos',        icon: ListChecks },
  // the team's own pages, Notion-style (docs-core, 21 Dec 2026) — every team role
  { href: '/dashboard/docs',          label: 'Docs',          icon: FileText },
  // forms anyone can answer from a link, and their answers (22 Dec 2026)
  { href: '/dashboard/forms',         label: 'Forms',         icon: ClipboardList },
  { href: '/dashboard/notifications', label: 'Notifications', icon: Bell },
  { href: '/dashboard/settings',      label: 'Settings',      icon: Settings },
]

/** Which group each nav entry is shown under. Settings is pinned to the
 *  bottom of the sidebar rather than sitting in a group.
 *
 *  Exported so a test can prove the sidebar covers every nav entry: an item
 *  in NAV_MAIN or NAV_TOOLS that is in no group and is not the pinned one is
 *  simply never drawn, and nothing else would notice. */
export const GROUPS: { label: string; hrefs: string[] }[] = [
  { label: 'General', hrefs: ['/dashboard', '/dashboard/leads', '/dashboard/crm', '/dashboard/clients', '/dashboard/creators', '/dashboard/audience'] },
  { label: 'Content', hrefs: ['/dashboard/todos', '/dashboard/docs', '/dashboard/production', '/dashboard/team-boards', '/dashboard/editor', '/dashboard/designer', '/dashboard/scheduler', '/dashboard/bookings', '/dashboard/website', '/dashboard/activity'] },
  { label: 'Social',  hrefs: ['/dashboard/social'] },
  { label: 'Team',    hrefs: ['/dashboard/team', '/dashboard/team/activity', '/dashboard/reports', '/dashboard/forms', '/dashboard/upsells', '/dashboard/email', '/dashboard/ai', '/dashboard/notifications'] },
]
export const PINNED_BOTTOM = '/dashboard/settings'

export const PAGE_TITLES: Record<string, string> = {
  '/dashboard':               'Overview',
  '/dashboard/start':         'How this works',
  '/dashboard/leads':         'Leads',
  '/dashboard/crm':           'CRM',
  '/dashboard/docs':          'Docs',
  '/dashboard/forms':         'Forms',
  '/dashboard/clients':       'Clients',
  '/dashboard/creators':      'Creator campaigns',
  '/dashboard/files':         'Files',
  '/dashboard/boards':        'Boards',
  '/dashboard/audience':      'Audience',
  '/dashboard/social':        'Social channels',
  '/dashboard/social/schedule': 'Schedule',
  '/dashboard/social/activity': 'Posts',
  '/dashboard/social/content-tracker': 'Content tracker',
  '/dashboard/social/inbox':  'Inbox',
  '/dashboard/social/analytics': 'Analytics',
  '/dashboard/social/automations': 'Automations',
  '/dashboard/website':       'Website',
  '/dashboard/production':    'Shoots',
  '/dashboard/editor':        'Editor',
  '/dashboard/designer':      'Designer',
  '/dashboard/bookings':      'Bookings',
  '/dashboard/production/availability': 'Availability',
  '/dashboard/production/proposals': 'Proposals',
  '/dashboard/scheduler':     'Post approval',
  // "Calendar" meant three different things; each one now says which
  '/dashboard/scheduler/calendar': 'Posting calendar',
  '/dashboard/calendar':      'Posting calendar',
  '/dashboard/activity':      'Asana activity',
  '/dashboard/reports':       'Reports',
  '/dashboard/upsells':       'Upsells',
  '/dashboard/email':         'Client emails',
  '/dashboard/team':          'Team',
  '/dashboard/team/activity': 'Team activity',
  '/dashboard/ai':            'AI Assistant',
  '/dashboard/todos':         'To-dos',
  '/dashboard/team-boards':   'Boards',
  '/dashboard/notifications': 'Notifications',
  '/dashboard/settings':      'Settings',
}

export function pageTitle(path: string): string {
  const exact = PAGE_TITLES[path]
  if (exact) return exact
  const prefix = Object.keys(PAGE_TITLES)
    .sort((a, b) => b.length - a.length)
    .find(k => path.startsWith(`${k}/`))
  return (prefix && PAGE_TITLES[prefix]) || 'Dashboard'
}

/**
 * How much of the window the dashboard chrome takes: the 72px header, the
 * 8px above a page and the 64px below it. Exposed as a CSS variable on the
 * shell so a page that has to fill the screen — the Schedule calendar —
 * subtracts THIS rather than a copied-out `9rem` that stops being true the
 * day the header changes.
 */
// ACCEPTED LIMITATION: this is arithmetic (72 + 8 + 64 px) that nothing
// checks against the classes below — change the header's height or <main>'s
// padding and this has to change with it, by hand.
export const CHROME_HEIGHT = '9rem'

/**
 * Which nav entry the current page belongs to.
 *
 * An exact match only used to count, so opening a client, a shoot or a
 * settings tab un-highlighted the whole sidebar and the person lost track of
 * where they were. Longest prefix wins, so /dashboard/team/activity highlights
 * Team activity rather than Team, and bare '/dashboard' never swallows
 * everything below it.
 */
export function activeNavHref(path: string, hrefs: string[]): string | null {
  const exact = hrefs.find(h => h === path)
  if (exact) return exact
  return hrefs
    .filter(h => path.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0] ?? null
}

/** What this person may see, and where they are — worked out once per render
 *  of the shell rather than once per place the nav is drawn (the rail and the
 *  mobile sheet are both mounted at once, and the rail draws twice: the
 *  scrolling groups and the pinned footer). */
export type ResolvedNav = {
  /** every entry this person may see, by href */
  allowed: Map<string, NavItem>
  /** Social's children, empty when Social itself is not visible */
  children: NavItem[]
  /** Leads' sub-links — the acquisition views — empty when Leads is not visible */
  leadsChildren: NavItem[]
  /** the entry the current page belongs to */
  current: string | null
}

export function resolveNav(
  role: Role | null, granted: string[], hidden: string[], path: string,
): ResolvedNav {
  // the role ladder decides by default; a super admin's grants can only add
  const main = visiblePages(role, NAV_MAIN, granted, hidden)
  const tools = visiblePages(role, NAV_TOOLS, granted, hidden)
  // Social's children ride on Social's own permission — and a child a role
  // holds ON ITS OWN (a scheduler's Schedule page) is drawn even when Social
  // itself is not. `canSeePage` answers both: it falls back to the parent.
  const children = visiblePages(role, NAV_SOCIAL_CHILDREN, granted, hidden)
  // THE CRM REPLACES FIVE OF THEM (the owner, 8 Dec 2026: "why are these pages still here"): whoever has the CRM
  // keeps Reporting under Leads and loses My queue, Targets, Pipeline, Contacts and Scanning from the sidebar — the
  // CRM's Inbox, Contacts and Deals are those pages now. The pages themselves stay (the CRM links to them where a
  // reply is sent or a target is added), and anyone WITHOUT the CRM keeps all six links as before.
  const hasCrm = canSeePage(role, CRM_PAGE, granted, hidden)
  const leadsChildren = visiblePages(role, NAV_LEADS_CHILDREN, granted, hidden)
    .filter(i => !hasCrm || i.href === CRM_KEEPS)
  return {
    allowed: new Map([...main, ...tools].map(i => [i.href, i] as const)),
    children,
    leadsChildren,
    current: activeNavHref(path, [...main, ...children, ...leadsChildren, ...tools].map(i => i.href)),
  }
}

/**
 * The rail's links.
 *
 * Rendered in two halves so Settings can sit at the foot of the sidebar
 * whatever the height of the list above it: `groups` is the scrolling part,
 * `pinned` is the fixed footer. Fifteen 44px rows do not fit a laptop screen,
 * so the list has to scroll — and a Settings link that scrolls out of sight is
 * exactly the one people hunt for.
 */
function NavLinks({ nav, onNavigate, part }: {
  nav: ResolvedNav
  onNavigate?: () => void
  part: 'groups' | 'pinned'
}) {
  const { allowed, children, leadsChildren, current } = nav

  const link = (item: NavItem, nested = false) => {
    const active = current === item.href
    const Icon = item.icon
    return (
      <Link
        key={item.href}
        href={item.href}
        // the walkthrough's last step points here: "what went out, and what
        // did not" is a different page from the one the week is planned on
        data-tour={item.href === '/dashboard/social/activity' ? 'nav-posts' : undefined}
        // NO PREFETCH (9 Sep 2026). With it on, every page load fetched the
        // RSC payload of every page in the rail — 100+ requests, three per
        // route — and the main thread stalled for seconds parsing them:
        // the Schedule page could not even be screenshotted. The owner: "it
        // is currently laggy". A page is fetched when it is pressed.
        prefetch={false}
        aria-current={active ? 'page' : undefined}
        onClick={onNavigate}
        // 44px tall: a nav row is a thumb target on a tablet, not a word
        className={`group flex min-h-11 items-center gap-3 rounded-inner py-2.5 text-[15px] transition-colors duration-150 ${
          nested ? 'ml-4 pl-4 pr-3' : 'px-3'
        } ${
          active
            ? 'bg-cream/[0.12] font-medium text-cream'
            : 'text-cream/[0.72] hover:bg-cream/[0.07] hover:text-cream'
        }`}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
        <span className="truncate">{item.label}</span>
      </Link>
    )
  }

  const groupLabel = (text: string) => (
    <p className="px-3 pb-1.5 pt-5 text-[11px] font-semibold uppercase tracking-[0.14em] text-cream/[0.38]">
      {text}
    </p>
  )

  if (part === 'pinned') {
    const settings = allowed.get(PINNED_BOTTOM)
    return settings ? <div className="px-3">{link(settings)}</div> : null
  }

  return (
    <nav className="flex flex-col gap-0.5 px-3 pb-4">
      {GROUPS.map(group => {
        const items = group.hrefs.map(h => allowed.get(h)).filter((i): i is NavItem => !!i)
        // a Social child held without Social itself (a scheduler's Schedule
        // page) is drawn in Social's place, un-nested — a page someone may
        // open has to be somewhere they can find it
        if (items.length === 0 && group.label === 'Social' && children.length > 0) {
          return (
            <div key={group.label} className="contents">
              {groupLabel(group.label)}
              {children.map(c => link(c))}
            </div>
          )
        }
        if (items.length === 0) return null
        // the acquisition views held WITHOUT Leads (an account manager, the quality checker) are drawn
        // under their own heading — a page someone may open has to be somewhere they can find it
        const looseAcquisition = group.label === 'General' && !allowed.get('/dashboard/leads') && leadsChildren.length > 0
        return (
          <div key={group.label} className="contents">
            {groupLabel(group.label)}
            {items.map(item => (
              <div key={item.href} className="contents">
                {link(item)}
                {item.href === '/dashboard/social' && children.map(c => link(c, true))}
                {item.href === '/dashboard/leads' && leadsChildren.map(c => link(c, true))}
              </div>
            ))}
            {/* under their own small heading, not "Acquisition · " on every link (the owner, 20 Oct 2026: "why are the dashes
                on acquisition links … remove that") */}
            {looseAcquisition && <div className="contents" data-nav="acquisition">{groupLabel('Acquisition')}{leadsChildren.map(c => link(c))}</div>}
          </div>
        )
      })}
    </nav>
  )
}

function SidebarHeader() {
  return (
    <div className="flex h-[72px] shrink-0 items-center px-5">
      {/* the wordmark is already white with the blue slash — used as is, never
          inverted and never re-coloured */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/MDLogo-trim.png" alt="MD Media" className="h-[26px] w-auto" />
    </div>
  )
}

/* the search bar is GlobalSearch.tsx: tasks, people and messages as you type, the assistant on Enter (27 Oct 2026) */

/** name + initials, from the viewer Clerk already gives the shell */
function AvatarPill() {
  const { user } = useUser()
  const name = user?.firstName || user?.emailAddresses[0]?.emailAddress || ''
  return (
    <div className="flex h-11 items-center gap-2 rounded-full border border-border bg-surface pl-3 pr-1.5">
      {name && <span className="hidden max-w-[10rem] truncate text-[13px] font-medium sm:block">{name}</span>}
      {/* Signing out defaults to "/" on the CURRENT host, and this host also
          serves the marketing site — so the default drops a staff member on
          the homepage as if they had wandered onto the public site. The
          ClerkProvider in layout.tsx sends them to sign-in instead. */}
      <UserButton
        appearance={{ elements: { avatarBox: { width: 32, height: 32, borderRadius: 999 } } }}
      />
    </div>
  )
}

export default function Shell({
  role, granted, hidden, path, dark, onToggleTheme, children,
}: {
  role: Role | null
  granted: string[]
  hidden: string[]
  path: string
  dark: boolean
  onToggleTheme: () => void
  children: React.ReactNode
}) {
  const [mobileOpen, setMobileOpen] = useState(false)
  // one pass over the nav for the rail, its pinned footer and the mobile sheet
  const nav = useMemo(() => resolveNav(role, granted, hidden, path), [role, granted, hidden, path])
  // "act as this person": the server decides whether this exists at all —
  // `allowed` is false for every account but the one address, and the API
  // refuses regardless of what is rendered here
  const actAs = useActAs()
  // Meta's reviewer (9 Nov 2026): no sidebar links, search or notifications — one page, the test client's Social tab
  // ONCE A REVIEWER, A REVIEWER UNTIL THE PAGE GOES (the owner, 13 Nov 2026: "when meta review is logging out i can
  // see briefly all the existing sidebar menus"): signing out empties Clerk's user a moment before the page leaves,
  // and in that moment the check said "not the reviewer" and the whole sidebar drew. The answer now sticks.
  const reviewerSeen = useRef(false)
  if (isReviewer(useUser().user?.id)) reviewerSeen.current = true
  const reviewer = reviewerSeen.current

  return (
    // `--dbx-chrome` is what the header and <main>'s own padding take out of
    // the window: 72px of header, 8px above the page and 64px below it. A
    // full-height page (the Schedule calendar) subtracts it instead of
    // repeating the arithmetic as a magic number that goes stale the first
    // time this header changes height.
    <div
      className="dbx min-h-screen bg-background text-foreground antialiased"
      style={{ '--dbx-chrome': CHROME_HEIGHT } as CSSProperties}
    >
      {/* Desktop sidebar from `md`, not `lg`: at the old 1024px breakpoint an
          iPad in portrait — a real device on this team — lost the whole
          navigation and had to work through one hamburger. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col bg-ink text-cream md:flex dark:bg-surface">
        <SidebarHeader />
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!reviewer && <NavLinks nav={nav} part="groups" />}
        </div>
        <div className="shrink-0 border-t border-cream/10 pb-2 pt-2">
          {!reviewer && <NavLinks nav={nav} part="pinned" />}
          <a
            href="https://www.mdmmarketing.com.au"
            target="_blank"
            rel="noreferrer noopener"
            className="flex min-h-11 items-center gap-2 px-6 text-[13px] text-cream/40 transition-colors hover:text-cream/80"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-green" />
            mdmmarketing.com.au
          </a>
        </div>
      </aside>

      {/* Main column */}
      <div className="md:pl-[232px]">
        {actAs.acting && (
          <ActingBar
            acting={actAs.acting}
            realName={actAs.realName}
            busy={actAs.busy}
            onStop={() => void actAs.stop()}
          />
        )}
        <header className="sticky top-0 z-20 flex h-[72px] items-center gap-3 bg-background/85 px-4 backdrop-blur sm:px-8">
          {/* Mobile nav — same nav, same filtering, 44px rows */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground md:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" strokeWidth={1.8} />
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-[280px] flex-col border-0 bg-ink p-0 text-cream dark:border-r dark:border-cream/10 dark:bg-surface">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SidebarHeader />
              <div className="min-h-0 flex-1 overflow-y-auto">
                {!reviewer && <NavLinks nav={nav} part="groups" onNavigate={() => setMobileOpen(false)} />}
              </div>
              <div className="shrink-0 border-t border-cream/10 py-2">
                {!reviewer && <NavLinks nav={nav} part="pinned" onNavigate={() => setMobileOpen(false)} />}
              </div>
            </SheetContent>
          </Sheet>

          {/* Kept from the old header so no page loses its name before the
              per-page titles land. */}
          <h1 className="min-w-0 truncate text-[15px] font-semibold tracking-tight md:hidden">{pageTitle(path)}</h1>

          {/* "search tasks, people, messages" is the To-dos page's own; on every other page it was a box nobody
              could make sense of (the owner, 13 Nov 2026), so it is drawn there and nowhere else */}
          {!reviewer && isTodosPage(path) && <GlobalSearch />}

          <div className="ml-auto flex items-center gap-2">
            {/* Beta: this is in daily use while still being built, so the state
                is stated rather than left to be discovered on a rough edge.
                The badge is the way to tell us about a rough edge — which is
                why it shows on a phone too. It used to be `sm:` and up, so the
                people most likely to hit a rough edge had no way to report it.
                The search pill is the phone's spare width, and it is hidden. */}
            <a
              href={techMailto({ subject: 'Feedback on the dashboard', page: path })}
              className="inline-flex min-h-11 items-center rounded-full border border-accent-amber/40 bg-tint-amber px-3 text-[12px] font-semibold uppercase tracking-wider text-foreground transition-opacity hover:opacity-80"
            >
              Beta
            </a>
            {role && role !== 'super_admin' && (
              <span className="hidden min-h-11 items-center rounded-full border border-border bg-surface px-3 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground lg:inline-flex">
                {roleLabel(role)}
              </span>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-foreground transition-colors hover:bg-muted"
            >
              {dark ? <Sun className="h-[18px] w-[18px]" strokeWidth={1.8} /> : <Moon className="h-[18px] w-[18px]" strokeWidth={1.8} />}
            </button>
            {actAs.allowed && (
              <ActAsButton
                people={actAs.people}
                busy={actAs.busy}
                onPick={id => void actAs.start(id)}
              />
            )}
            {!reviewer && <NotificationBell />}
            <AvatarPill />
          </div>
        </header>

        <main className="w-full px-4 pb-16 pt-2 sm:px-8">{children}</main>
      </div>
    </div>
  )
}
