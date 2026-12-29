'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { MD_NAV_SERVICES } from '../../lib/site-nav-core'

/**
 * The 2027 nav (the owner's handoff, 28 Dec 2026) with every link the old bar had — Services and its pages, Work,
 * Journal, Events, About — so no page loses its way in from the top of the site ("make sure navbar all links are
 * there"). The services list is the shared one in site-nav-core, the same list the site agent reads.
 */
export default function Nav2027({ active = null }: { active?: 'home' | 'work' | null }) {
  // the page you are on is underlined in the bar (the owner, 29 Dec 2026), worked out from the address
  const path = usePathname() ?? ''
  const on = (href: string) => path === href || path.startsWith(href + '/')
  const here = (href: string) => (on(href) ? 'active' : '')
  const inServices = on('/services') || MD_NAV_SERVICES.some(([, href]) => on(href))
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <nav className={`nav${scrolled || open ? ' scrolled' : ''}${open ? ' open' : ''}`} aria-label="Main">
      <div className="wrap">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <a href="/" className="wordmark" aria-label="MD Media home"><img src="/2027/MDLogo-trim.png" alt="MD Media" /></a>
        <button type="button" className="menu-btn" aria-expanded={open} aria-controls="h27-links" onClick={() => setOpen(o => !o)}>{open ? 'Close' : 'Menu'}</button>
        {/* any link tapped closes the phone menu, or it covers the page it just scrolled (the owner, 28 Dec 2026: "How We Operate does not do anything") */}
        <div className="navlinks" id="h27-links" onClick={e => { if ((e.target as HTMLElement).closest("a[href]")) setOpen(false) }}>
          <a href="/" className={active === 'home' || path === '/' ? 'active' : ''}>Overview</a>
          <div className="drop">
            <a href="/#services" aria-haspopup="true" className={inServices ? 'active' : ''}>Services ▾</a>
            <div className="drop-menu">
              {MD_NAV_SERVICES.map(([name, href]) => <a key={href} href={href} className={here(href)}>{name}</a>)}
            </div>
          </div>
          <a href="/work" className={active === 'work' || on('/work') ? 'active' : ''}>Work</a>
          <a href="/case-studies" className={here('/case-studies')}>Case Studies</a>
          <a href="/#operate">How We Operate</a>
          <a href="/journal" className={here('/journal')}>Journal</a>
          <a href="/events" className={here('/events')}>Events</a>
          <a href="/about" className={here('/about')}>About</a>
          <a href="/#apply" className="cta">Apply for Q1 2027 →</a>
        </div>
      </div>
    </nav>
  )
}
