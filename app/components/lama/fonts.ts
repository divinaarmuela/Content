import localFont from 'next/font/local'

// SHIPPED WITH THE APP, not fetched from Google at build time (30 Sep 2026: Vercel's builds failed on the Google
// font download — "Module not found … internal/font/google/archivo…" — several times in one evening). Same faces,
// same weights, from the @fontsource packages.
export const archivo = localFont({
  src: [
    { path: '../../../node_modules/@fontsource/archivo/files/archivo-latin-300-normal.woff2', weight: '300', style: 'normal' },
    { path: '../../../node_modules/@fontsource/archivo/files/archivo-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../../../node_modules/@fontsource/archivo/files/archivo-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: '../../../node_modules/@fontsource/archivo/files/archivo-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-archivo',
  display: 'swap',
  preload: false, // thirteen font files queued ahead of the page's own styles on a slow phone (2 Jan 2027)
})

export const sometype = localFont({
  src: [
    { path: '../../../node_modules/@fontsource/sometype-mono/files/sometype-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../../../node_modules/@fontsource/sometype-mono/files/sometype-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-sometype',
  display: 'swap',
  preload: false, // thirteen font files queued ahead of the page's own styles on a slow phone (2 Jan 2027)
})

/** the 2027 site's body face (the owner's handoff, 28 Dec 2026) — shipped, not fetched, like the two above */
export const interTight = localFont({
  src: [
    { path: '../../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-300-normal.woff2', weight: '300', style: 'normal' },
    { path: '../../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: '../../../node_modules/@fontsource/inter-tight/files/inter-tight-latin-600-normal.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--font-inter-tight',
  display: 'swap',
  preload: false, // thirteen font files queued ahead of the page's own styles on a slow phone (2 Jan 2027)
})
