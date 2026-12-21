'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { PORTAL_TABS, onePortalPath, type PortalTab } from '../../lib/one-portal-core'

/**
 * THE ONE PORTAL'S TABS (docs/ONE_PORTAL_SPEC.md §3): Shoot brief · Editing · Designing · Scheduling, as plain
 * links so every email can open one (`?tab=`), with a count of what is waiting on the client in each.
 * Sits in the sticky strip; scrolls sideways on a phone rather than wrapping.
 *
 * A PRESS ANSWERS AT ONCE (the owner, 4 Dec 2026: "why is the tab so slow to respond when clicked"). A tab is a
 * page the server draws, one to three seconds away (timed that day), and until it arrived nothing on the screen
 * moved: the old tab stayed lit and the press looked ignored. The pressed tab now lights the moment it is pressed,
 * with a line under the strip while its page is on the way; the page itself arrives as before.
 */
export default function OnePortalTabs({ token, active, waiting, docs = 0 }: {
  token: string
  active: PortalTab
  waiting: Record<PortalTab, number>
  /** Docs pages the team shared with them (Docs stage 3): a Documents pill when there are any */
  docs?: number
}) {
  const [pressed, setPressed] = useState<PortalTab | null>(null)
  // the page for the pressed tab has arrived (or another one has): the press is answered
  useEffect(() => { setPressed(null) }, [active])
  // …and a press that never gets its page (the connection dropped) does not leave the wrong tab lit for good
  useEffect(() => {
    if (!pressed) return
    const t = setTimeout(() => setPressed(null), 15_000)
    return () => clearTimeout(t)
  }, [pressed])
  const lit = pressed ?? active
  const onWay = pressed !== null && pressed !== active

  return (
    // ONE ROW, SWIPED, EDGE TO EDGE ON A PHONE (the owner, 2 Oct 2026: "the horizontal scroll of the pills is weird"): no
    // scrollbar drawn, the row runs to the screen's edge, and a fade at the right says there are more tabs to swipe to
    <div className="relative -mx-5 sm:mx-0">
    <nav aria-label="Your portal" aria-busy={onWay || undefined} className="flex gap-1.5 overflow-x-auto overscroll-x-contain scroll-px-5 px-5 py-2 [scrollbar-width:none] sm:px-0 [&::-webkit-scrollbar]:hidden" data-one-portal-tabs>
      {PORTAL_TABS.map(t => {
        const on = t.key === lit
        const n = waiting[t.key] ?? 0
        return (
          <Link
            key={t.key}
            href={onePortalPath(token, t.key)}
            aria-current={t.key === active ? 'page' : undefined}
            data-pressed={onWay && t.key === pressed ? '' : undefined}
            onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; if (t.key !== active) setPressed(t.key) }}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors ${
              on ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'
            }`}
          >
            {t.label}
            {n > 0 && (
              <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] tabular-nums ${on ? 'bg-background text-foreground' : 'bg-foreground text-background'}`}
                aria-label={`${n} waiting on you`}>
                {n}
              </span>
            )}
          </Link>
        )
      })}
      {docs > 0 && (
        <Link href={`/portal/${encodeURIComponent(token)}/docs`} prefetch
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-border px-4 text-[13px] font-semibold transition-colors hover:bg-muted">
          Documents
        </Link>
      )}
      {/* the last tab clears the fade */}
      <span aria-hidden className="w-6 shrink-0 sm:hidden" />
    </nav>
    <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent sm:hidden" />
    {/* its page is on the way */}
    {onWay && (
      <div role="status" aria-label="Opening" data-tab-loading className="absolute inset-x-5 bottom-0 h-0.5 overflow-hidden rounded-full bg-foreground/10 sm:inset-x-0">
        <div className="h-full w-1/3 animate-[portal-tab-slide_1s_ease-in-out_infinite] rounded-full bg-foreground" />
        <style>{'@keyframes portal-tab-slide { 0% { transform: translateX(-100%) } 100% { transform: translateX(300%) } }'}</style>
      </div>
    )}
    </div>
  )
}
