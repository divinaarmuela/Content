'use client'

import { useEffect, useState, type ComponentType } from 'react'
import { usePathname } from 'next/navigation'
import { showsSiteAgent } from '../lib/site-agent-core'

/**
 * THE CHAT COMES AFTER THE PAGE (2 Jan 2027). Its code is as big as the rest of a page's, and on a slow phone it was
 * downloading before the headline could show. Now it is fetched once the page itself has loaded, and only on the pages
 * that have it, so the dashboard never downloads it.
 */
export default function SiteAgentLater() {
  const shows = showsSiteAgent(usePathname())
  const [Agent, setAgent] = useState<ComponentType | null>(null)
  useEffect(() => {
    if (!shows || Agent) return
    let off = false
    const get = () => { import('./SiteAgent').then(m => { if (!off) setAgent(() => m.default) }, () => { /* no chat this visit: /book-call is still there */ }) }
    if (document.readyState === 'complete') get()
    else window.addEventListener('load', get, { once: true })
    return () => { off = true; window.removeEventListener('load', get) }
  }, [shows, Agent])
  return shows && Agent ? <Agent /> : null
}
