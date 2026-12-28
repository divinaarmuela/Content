'use client'
import { useRef, useState } from 'react'
import { FILMS, type FilmKey } from './media-2027'

/**
 * A FILM ON THE PAGE: a silent loop of it plays in the frame; "Play film" swaps in the whole film with sound and
 * controls. Nothing loads with sound, nothing plays the full film until a person asks.
 */
export default function Film2027({ film, label = 'Play film' }: { film: FilmKey; label?: string }) {
  const f = FILMS[film]
  const [full, setFull] = useState(false)
  const ref = useRef<HTMLVideoElement>(null)
  if (full) {
    return (
      <div className="film film-full">
        <video ref={ref} src={f.film} poster={f.poster} controls autoPlay playsInline preload="auto" aria-label={f.title} />
        <button type="button" className="film-close" onClick={() => setFull(false)} aria-label="Close the film">×</button>
      </div>
    )
  }
  return (
    <div className="film">
      <video src={f.preview} poster={f.poster} autoPlay muted loop playsInline preload="metadata" aria-hidden />
      <button type="button" className="film-play" onClick={() => setFull(true)}><span className="play" aria-hidden />{label}</button>
    </div>
  )
}
