'use client'
import { useEffect, useRef, useState } from 'react'

/**
 * MELBOURNE LASER & SKIN CLINIC, THE RESULTS AS FOUR CARDS (the owner, 29 Dec 2026:
 * "how to showcase it because page is starting to get long"). One compact grid
 * replaces the long list, on the homepage and on /work. Meta-reported numbers.
 * The figures count up once the cards come into view ("add counter", 29 Dec 2026);
 * the final figure is in the page from the start, so it reads without script too.
 */
const CARDS: [string, number, string, string][] = [
  ['Purchase volume', 89.7, '+', '388 → 736'],
  ['Acquisition cost', 15.8, '−', 'A$11.14 → A$9.39'],
  ['Conversion value', 99.5, '+', 'A$14,625 → A$29,174'],
  ['Return on ad spend', 24.8, '+', '3.38x → 4.22x'],
]

function useCountUp(target: number, run: boolean, ms = 1400) {
  const [v, setV] = useState(target)
  useEffect(() => {
    if (!run) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(target); return }
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      setV(target * (1 - Math.pow(1 - t, 3)))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    setV(0)
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [run, target, ms])
  return v
}

function Figure({ value, sign, run }: { value: number; sign: string; run: boolean }) {
  const v = useCountUp(value, run)
  return <b className="cr-d">{sign}{v.toFixed(1)}%</b>
}

export default function ClinicResults() {
  const ref = useRef<HTMLDivElement>(null)
  const [run, setRun] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setRun(true); io.disconnect() } }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div className="cr" ref={ref}>
      {CARDS.map(([label, value, sign, range]) => (
        <div className="cr-card" key={label}>
          <span className="cr-l">{label}</span>
          <Figure value={value} sign={sign} run={run} />
          <span className="cr-r">{range}</span>
        </div>
      ))}
    </div>
  )
}
