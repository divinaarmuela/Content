'use client'

import { useEffect } from 'react'

/**
 * THE EVENTS PAGE'S TEXT ENTRANCES ON EVERY PAGE (the owner, 29 Dec 2026: "event pages have nice text animations
 * but not the rest"). Mounted once by the shared nav, it gives each page's headings, paragraphs and pictures the
 * same rise into view as they scroll in, without each page wrapping its text by hand. The page's title plays on
 * arrival in CSS (site-2027.css, `.h27-bar ~ * h1`), so nothing flashes. Anything a page already animates itself
 * (inside a Reveal) is left alone, and so is everything for people who ask their device for less motion.
 */
const PICK = 'main h2, main h3, main p, main li, main blockquote, main figure, main img, main video, main summary, main dt, main dd'

export default function AutoReveal() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const vh = window.innerHeight
    const els = [...document.querySelectorAll<HTMLElement>(PICK)].filter(el =>
      !el.closest('[data-reveal], .h27-bar, [data-no-reveal], form, nav, details:not([open]) > :not(summary)')
      // an element inside one we already animate moves with it
      && !el.parentElement?.closest('.ar')
      // what is already on screen at arrival stays as it is: hiding it now would flash
      && el.getBoundingClientRect().top > vh * 0.92)
    // the outermost of nested picks only (a <li> holding a <p> animates as one)
    const mine = els.filter(el => !els.some(o => o !== el && o.contains(el)))
    for (const el of mine) el.classList.add('ar', /^H[1-3]$/.test(el.tagName) ? 'ar-h' : 'ar-b')
    let batch = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const el = e.target as HTMLElement
        io.unobserve(el)
        // things arriving together follow one another a beat apart
        el.style.transitionDelay = `${Math.min(batch++, 6) * 70}ms`
        el.classList.add('ar-in')
        // once settled the classes come off, so no clip or transform lingers on the page
        el.addEventListener('transitionend', () => { el.classList.remove('ar', 'ar-h', 'ar-b', 'ar-in'); el.style.transitionDelay = '' }, { once: true })
      }
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { batch = 0 }, 120)
    }, { rootMargin: '0px 0px -8% 0px' })
    for (const el of mine) io.observe(el)
    return () => { io.disconnect(); if (timer) clearTimeout(timer) }
  }, [])
  return null
}
