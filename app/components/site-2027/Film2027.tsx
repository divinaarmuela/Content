import { FILMS, type FilmKey } from './media-2027'

/**
 * A FILM IN A FRAME: it just plays (the owner, 28 Dec 2026: "why? just play the video"). The film itself, muted and
 * looping, with the browser's own controls for sound and full screen. No button, no second step.
 */
export default function Film2027({ film }: { film: FilmKey }) {
  const f = FILMS[film]
  return (
    <div className="film">
      <video src={f.film} poster={f.poster} autoPlay muted loop playsInline controls preload="metadata" aria-label={f.title} />
    </div>
  )
}
