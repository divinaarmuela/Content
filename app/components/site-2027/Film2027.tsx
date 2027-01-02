'use client'
import { useEffect, useRef } from 'react'
import { FILMS, type FilmKey } from './media-2027'

/**
 * A FILM IN A FRAME: it just plays (the owner, 28 Dec 2026: "why? just play the video"). The film itself, muted and
 * looping, with the browser's own controls for sound and full screen. No button, no second step.
 *
 * It loads and plays once it is near the screen (2 Jan 2027): three full films started at once made the page slow.
 */
export default function Film2027({ film }: { film: FilmKey }) {
  const f = FILMS[film]
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause() }, { rootMargin: '200px 0px' })
    io.observe(v)
    return () => io.disconnect()
  }, [])
  return (
    <div className="film">
      <video ref={ref} src={f.film} poster={f.poster} muted loop playsInline controls preload="none" aria-label={f.title} />
    </div>
  )
}
