'use client'

import { useEffect, useRef, useState } from 'react'
import { isVideoUrl } from '../lib/media-core'
import { useHlsSource } from './media/useHlsSource'
import { siteStream } from '../lib/site-stream-core'

/**
 * Renders a CMS media URL as a muted looping video or a plain image.
 *
 * Playback is deliberately conservative, because the files here are large and
 * the cost of moving them lands on the visitor:
 *
 * - `preload="metadata"` — one frame, never the body, until we decide otherwise.
 * - An IntersectionObserver starts playback only when the element is on screen
 *   and pauses it again on the way out, so a grid of ten videos fetches ten
 *   frames rather than a gigabyte.
 * - Data Saver and genuinely slow connections (2G/3G) get the first frame
 *   instead of the body. Phones on a normal connection still play: the video
 *   IS the work here, and a portfolio that shows stills on mobile is not
 *   showing the work.
 * - `prefers-reduced-motion` is honoured the same way.
 *
 * On shape, grids and pages want opposite things. In a grid every card must
 * line up, so the caller fixes the frame and the media fills it. On a page
 * there is no row to match, so `adapt` lets the media keep the proportions it
 * was shot in — a vertical film renders vertical.
 */

const LOADING_LABEL = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="220" height="40"><text x="110" y="25" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="12" letter-spacing="3" fill="rgba(249,244,235,0.7)">LOADING FILM…</text></svg>')
/** the shimmer behind a clip that has not started: the label in the middle, a light band sweeping across */
const LOADING: React.CSSProperties = {
  backgroundColor: '#141414',
  backgroundImage: `url("data:image/svg+xml,${LOADING_LABEL}"), linear-gradient(100deg, rgba(255,255,255,0) 30%, rgba(255,255,255,.07) 50%, rgba(255,255,255,0) 70%)`,
  backgroundRepeat: 'no-repeat, no-repeat',
  backgroundPosition: 'center, -150% 0',
  backgroundSize: 'auto, 200% 100%',
  animation: 'siteMediaLoading 1.6s ease-in-out infinite',
}

/** Should this device spend bandwidth on decorative video? */
function shouldPlayVideo(): boolean {
  if (typeof window === 'undefined') return false
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false

  // Data Saver, or a connection the browser considers slow.
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string }
  }).connection
  if (conn?.saveData) return false
  if (conn?.effectiveType && /^(slow-)?2g$|^3g$/.test(conn.effectiveType)) return false

  return true
}

export default function SiteMedia({
  src, alt, className, poster, autoPlay = true, adapt = false, fallbackRatio = 16 / 9, hls,
}: {
  src: string
  /** THE PHONE-SIZED STREAM (the owner, 17 Sep 2026: "on the phone the site
   *  takes a long time to play video"): the clip's adaptive copy on
   *  Cloudflare Stream, served from the edge in the size the screen needs.
   *  The mp4 stays as the fallback for a browser that plays neither. */
  hls?: string | null
  alt: string
  className?: string
  /** Still shown before playback. Without one the first frame is used. */
  poster?: string
  /** False keeps it paused until a person asks for it. */
  autoPlay?: boolean
  /** Take the media's own aspect ratio instead of a frame set by the caller. */
  adapt?: boolean
  /** Shape held before the real one is known. */
  fallbackRatio?: number
}) {
  const ref = useRef<HTMLVideoElement>(null)
  // every clip the site knows on Stream plays from there, whichever page
  // draws it (17 Sep 2026: the work page too) — unless the caller said otherwise
  const known = hls === undefined && isVideoUrl(src) ? siteStream(src) : null
  const stream = hls ?? known?.hls ?? null
  const still = poster ?? known?.poster
  useHlsSource(ref, stream)
  const [ratio, setRatio] = useState<number | null>(null)
  const style = adapt ? { aspectRatio: String(ratio ?? fallbackRatio) } : undefined

  // WHILE A CLIP LOADS IT SAYS SO (the owner, 28 Dec 2026: "if video is not loading don't just show a hard image, say
  // something like loading"): a soft moving shimmer and "Loading film…" until the first frame plays. A device that will
  // not play decorative video keeps the still, since nothing is coming.
  const [waiting, setWaiting] = useState(false)
  useEffect(() => { setWaiting(!!autoPlay && isVideoUrl(src) && shouldPlayVideo()) }, [autoPlay, src])

  useEffect(() => {
    const el = ref.current
    if (!el || !autoPlay || !shouldPlayVideo()) return

    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.preload = 'auto'          // only now fetch the body
          el.play().catch(() => { /* refused; the frame still shows */ })
        } else {
          el.pause()
        }
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [autoPlay, src])

  if (isVideoUrl(src)) {
    return (
      <video
        ref={ref}
        src={stream ? undefined : src}
        poster={waiting ? undefined : still}
        preload="metadata"
        loop
        muted
        // without this iOS Safari throws the video fullscreen on play
        playsInline
        aria-label={alt}
        className={className}
        style={waiting ? { ...style, ...LOADING } : style}
        onPlaying={() => setWaiting(false)}
        onLoadedMetadata={adapt ? e => {
          const v = e.currentTarget
          if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight)
        } : undefined}
      />
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      style={style}
      onLoad={adapt ? e => {
        const i = e.currentTarget
        if (i.naturalWidth && i.naturalHeight) setRatio(i.naturalWidth / i.naturalHeight)
      } : undefined}
    />
  )
}
