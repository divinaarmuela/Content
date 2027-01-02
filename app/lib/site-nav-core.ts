/**
 * THE SITE'S NAVBAR, AS DATA. One list, read by the navbar itself (components/md-nav/MdNav.tsx) and by the website's
 * agent (site-agent-core), so the chat's links can never drift from the bar at the top of the page.
 *
 * Moved here on 3 Dec 2026: the agent had been given the links of an OLDER navbar (SiteNav.tsx — "Services" pointing
 * at /services), and the owner said so: "look at this navbar … Services ▾, Work, Journal, Events, About, Contact,
 * Book a call". This is that navbar.
 */
export const MD_NAV_SERVICES = [
  ['Strategy & Consulting', '/services/strategy'],
  ['Branding Suite', '/services/branding-suite'],
  ['Custom Websites', '/services/custom-websites'],
  ['Content & Visibility', '/services/content-visibility'],
  ['Campaign Shoots', '/campaign-shoots'],
  ['Hospitality', '/services/hospitality'], // the venue-owner landing page (owner, 11 Nov 2026: "add services like hospitality")
  ['Attribution Tracking', '/services/attribution-tracking'], // owner, 17 Dec 2026: "a new page on the site as a service"
  ['AI Agents', '/ai-agents'], // the five demo agents (owner, 8 Dec 2026: "add this in services navbar and footer")
] as const

export const MD_NAV_LINKS = [
  ['Work', '/work'],
  ['Journal', '/journal'],
  ['Events', '/events'],
  ['About', '/about'],
  ['Contact', '/#contact'],
] as const

/** the studio's contact details, as the menu, every footer and /book-call show them (mobile audit, 2 Jan 2027) */
export const SITE_PHONE = { label: '0447 764 477', href: 'tel:+61447764477' } as const
export const SITE_ADDRESS = ['27 Ascot Vale Rd', 'Flemington VIC 3031'] as const

/** the navbar's last button, in its words */
export const MD_NAV_CTA = 'Book a call'
