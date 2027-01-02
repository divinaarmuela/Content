'use client'
import { useState } from 'react'
import LazyLoop from '../lazy-loop/LazyLoop'

/**
 * The 9NEWS segment as one of the homepage's work cards (the owner, 30 Dec 2026: no bare player, no big play
 * button, "be creative while maintaining our current design"): a silent loop from the segment behind the words,
 * like the Raffaele Ciuca and Longines cards, and the site's own buttons. Watch plays the full segment, with sound,
 * in the same card.
 */
export default function PressClip(p: { loop: string; loopPhone: string; loopPoster: string; full: string; poster: string; title: string; text: string; caseStudy: string }) {
  const [full, setFull] = useState(false)
  return (
    <div className={`sel-card press-card${full ? ' is-full' : ''}`}>
      {full ? (
        <video className="card-video" src={p.full} poster={p.poster} controls autoPlay playsInline aria-label="9NEWS segment: Raffaele Ciuca, a family affair, 70 years of a Melbourne bridal house" />
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.loopPoster} alt="Model in a Raffaele Ciuca bridal gown on the runway at the 70th anniversary show, from the 9NEWS segment" loading="lazy" />
          <LazyLoop className="card-video" video={p.loop} phoneVideo={p.loopPhone} label="Silent loop from the 9NEWS segment: models in Raffaele Ciuca bridal gowns on the 70th anniversary runway" />
          <h3>{p.title}</h3>
          <p>{p.text}</p>
          <div className="press-card-btns">
            <button type="button" className="btn btn-light" onClick={() => setFull(true)}>Watch the segment <span>→</span></button>
            <a href={p.caseStudy} className="btn btn-ghost">Read the case study</a>
          </div>
        </>
      )}
    </div>
  )
}
