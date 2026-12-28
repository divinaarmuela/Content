/** THE 2027 SITE'S FILMS (the owner, 28 Dec 2026: "hero section and any section or page with RC use this video";
 *  "this is Longines"). Encoded from the owner's masters and served from public/2027/films. */
const BASE = '/2027/films'
/** THE HERO: the old site's showreel, now in colour (the owner, 28 Dec 2026: "the old site hero, guy walking, non grey") */
export const SHOWREEL = { src: 'https://pub-e66dd091eb38427e8eaca82bde7082ef.r2.dev/hero-spec-ad.mp4', poster: '/2027/films/showreel-poster.jpg' }
export const FILMS = {
  rc: { film: `${BASE}/rc-film.mp4`, preview: `${BASE}/rc-preview.mp4`, hero: `${BASE}/rc-hero.mp4`, poster: `${BASE}/rc-hero.jpg`, title: 'Raffaele Ciuca · 70th Anniversary Film Premiere' },
  // the 12-second clip already on the site (28 Dec 2026: "use Park Noire for videos too"); no full film yet
  park: { film: '/videos/content-visibility/park-noire.mp4', preview: '/videos/content-visibility/park-noire.mp4', poster: '/videos/content-visibility/park-noire.jpg', title: 'Park Noire · Campaign' },
  longines: { film: `${BASE}/longines-film.mp4`, preview: `${BASE}/longines-preview.mp4`, poster: `${BASE}/longines-poster.jpg`, title: 'Longines · Melbourne' },
} as const
export type FilmKey = keyof typeof FILMS
