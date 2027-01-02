'use client'
import { useEffect, useRef, useState } from 'react'
import { SHOWREEL } from './media-2027'

/**
 * THE HERO FILM, NO STILL FIRST (the owner, 29 Dec 2026: "when first load the static image is not nice … I just
 * don't like it"). The page opens on the dark hero; the film fades in the moment it is actually playing. It is a
 * light copy of the showreel (1280 wide, no sound, 8 MB, starts streaming at once) served from the site itself.
 *
 * THE FILM'S OWN FIRST FRAME SITS BEHIND IT (mobile audit, 2 Jan 2027: a slow phone showed an empty dark hero for
 * seconds). Not a separate still: it is the frame the film opens on, so nothing changes picture when it starts.
 * Autoplay can start before React hydrates, so the effect checks for a film already under way, not just the event.
 */
export default function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const show = () => setOn(true)
    if (!v.paused && v.currentTime > 0) show()
    v.addEventListener('playing', show)
    v.addEventListener('timeupdate', show, { once: true })
    return () => { v.removeEventListener('playing', show); v.removeEventListener('timeupdate', show) }
  }, [])
  return (
    <>
    <picture>
      <source media={SHOWREEL.phoneMedia} srcSet={SHOWREEL.phoneFirst} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={SHOWREEL.first} alt="" fetchPriority="high" />
    </picture>
    <video ref={ref} autoPlay muted loop playsInline preload="metadata" aria-label="MD Media showreel: our films and campaign shoots"
      style={{ opacity: on ? 1 : 0, transition: 'opacity .9s ease' }}>
      <source media={SHOWREEL.phoneMedia} src={SHOWREEL.phone} type="video/mp4" />
      <source src={SHOWREEL.src} type="video/mp4" />
    </video>
    </>
  )
}
