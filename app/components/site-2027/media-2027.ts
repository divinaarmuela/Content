/** THE 2027 SITE'S FILMS (the owner, 28 Dec 2026: "hero section and any section or page with RC use this video";
 *  "this is Longines"). Encoded from the owner's masters and served from public/2027/films. */
const BASE = '/2027/films'
/** THE HERO: the old site's showreel, now in colour (the owner, 28 Dec 2026: "the old site hero, guy walking, non grey") */
export const SHOWREEL = {
  src: '/2027/films/showreel-hero.mp4', first: '/2027/films/showreel-first.jpg',
  // phones held upright: the same film cropped to the middle, a quarter of the size (2 Jan 2027)
  phone: '/2027/films/showreel-hero-m.mp4', phoneFirst: '/2027/films/showreel-first-m.jpg',
  phoneMedia: '(max-width: 520px) and (orientation: portrait)',
}
export const FILMS = {
  rc: { film: `${BASE}/rc-film.mp4`, preview: `${BASE}/rc-preview.mp4`, phone: `${BASE}/rc-preview-m.mp4`, hero: `${BASE}/rc-hero.mp4`, poster: `${BASE}/rc-hero.jpg`, title: 'Raffaele Ciuca · 70th Anniversary Film Premiere' },
  // the 12-second clip already on the site (28 Dec 2026: "use Park Noire for videos too"); no full film yet
  park: { film: '/case-studies/park-noire/film.mp4', preview: '/case-studies/park-noire/hero.mp4', poster: '/case-studies/park-noire/hero.jpg', title: 'Park Noire · November campaign' },
  longines: { film: `${BASE}/longines-film.mp4`, preview: `${BASE}/longines-preview.mp4`, phone: `${BASE}/longines-preview-m.mp4`, poster: `${BASE}/longines-poster.jpg`, title: 'Longines · Melbourne' },
} as const
export type FilmKey = keyof typeof FILMS
