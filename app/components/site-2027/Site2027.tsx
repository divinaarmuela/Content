import type { ReactNode } from 'react'
import { archivo, sometype, interTight } from '../lama/fonts'
import Nav2027 from './Nav2027'
import { MD_NAV_SERVICES, SITE_ADDRESS, SITE_PHONE } from '../../lib/site-nav-core'
import './site-2027.css'

/** The 2027 site's frame (the owner's handoff, 28 Dec 2026): fonts, the sticky nav, the page, the footer. */
export default function Site2027({ active, children }: { active: 'home' | 'work'; children: ReactNode }) {
  return (
    <div className={`h27 ${archivo.variable} ${sometype.variable} ${interTight.variable}`}>
      <Nav2027 active={active} />
      {children}
    </div>
  )
}

export function Footer2027({ heading }: { heading?: string }) {
  return (
    <footer>
      <div className="wrap">
        {heading && <div className="foot-cta">
          <div>
            <h2>{heading}</h2>
            <p>Limited Q1 2027 partnerships · From $4,500+ ex GST / month</p>
          </div>
          <div className="foot-btns">
            <a href="/#apply" className="btn btn-light">Apply for a Q1 2027 spot →</a>
            <a href="/book-call" className="btn btn-ghost">Book a call →</a>
          </div>
        </div>}
        <div className="foot-cols">
          <div><div className="lbl">Studio</div><a href="/">Overview</a><a href="/work">Work</a><a href="/#operate">How We Operate</a><a href="/about">About</a><a href="/journal">Journal</a><a href="/events">Events</a></div>
          <div><div className="lbl">Services</div>{MD_NAV_SERVICES.map(([n, h]) => <a key={h} href={h}>{n}</a>)}<a href="/content">Content</a><a href="/podcast-bookings">Podcast bookings</a></div>
          <div className="foot-contact"><div className="lbl">Contact</div><a href="mailto:hello@mdmmarketing.com.au" className="foot-mail">hello@mdmmarketing.com.au</a><a href={SITE_PHONE.href}>{SITE_PHONE.label}</a><address>{SITE_ADDRESS[0]}<br />{SITE_ADDRESS[1]}</address><a href="/#apply">Apply for Q1 2027</a><a href="/book-call">Book a call</a></div>
          <div><div className="lbl">Follow</div><a href="https://www.instagram.com/mdmedia._" target="_blank" rel="noreferrer noopener">Instagram</a><a href="https://www.linkedin.com/company/mdmedia-marketing/" target="_blank" rel="noreferrer noopener">LinkedIn</a><a href="https://www.tiktok.com/@mdmedia._" target="_blank" rel="noreferrer noopener">TikTok</a></div>
        </div>
        <div className="foot-bottom">
          <span style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="foot-logo" src="/2027/MDLogo-trim.png" alt="MD Media" />© MD Media · Content-led growth for established brands
          </span>
          <div className="links"><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a><a href="/data-deletion">Data deletion</a></div>
        </div>
      </div>
    </footer>
  )
}
