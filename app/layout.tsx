import type { Metadata, Viewport } from 'next'
import 'lenis/dist/lenis.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'MD Media Marketing — Melbourne Growth Agency',
  description:
    "Melbourne's end-to-end growth agency. Brand strategy, content production, and ongoing marketing built as one system.",
  robots: 'index, follow, max-image-preview:large',
  icons: {
    icon: '/favicon.svg',
    // NAMED, NOT INFERRED: declaring `icons` at all stops Next linking the app/apple-icon.tsx file convention,
    // so iOS found no apple-touch-icon and would have used a screenshot of the page as the home-screen picture
    // (checked in the served head on 23 Sep 2026 — the link was simply absent).
    apple: '/apple-icon',
  },
  // ADDED TO A HOME SCREEN (the owner, 23 Sep 2026: "how do i make this into an icon on the phone like an app"):
  // the manifest is what Android installs from; `appleWebApp` writes the meta tags iOS reads instead, and
  // app/apple-icon.tsx draws the picture it uses. See app/lib/app-icon-core.ts.
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'MD Media',
    statusBarStyle: 'default',
  },
  // `capable` now writes only the standard `mobile-web-app-capable`; iPhones before iOS 16.4 read the
  // apple-prefixed name and open the icon in Safari with an address bar without it.
  other: { 'apple-mobile-web-app-capable': 'yes' },
}

export const viewport: Viewport = {
  // the colour behind the status bar once it is installed
  themeColor: '#0A0A0A',
}

// Structured data is per page now (app/lib/schema-core.ts + components/json-ld/JsonLd.tsx): one global graph
// here used to describe every route as the same content-production page (21 Dec 2026).

import SiteShell from './components/SiteShell'
import localFont from 'next/font/local'
import { cn } from "@/lib/utils";
import Clarity from "./Clarity";
import MetaPixel from "./MetaPixel";
import UtmPassthrough from "./UtmPassthrough";
import SiteAgentLater from "./components/SiteAgentLater";
import MediaFallback from './components/MediaFallback'
import ResumeVideos from './components/ResumeVideos'

// shipped with the app, not fetched from Google at build time (30 Sep 2026 — see components/lama/fonts.ts)
const geist = localFont({ src: '../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2', weight: '100 900', variable: '--font-sans', display: 'swap', preload: false })

const GOOGLE_FONTS = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Inter+Tight:wght@400;500;600&display=swap'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
      <html lang="en" className={cn("font-sans", geist.variable)}>
        <head>
          <link rel="preconnect" href="https://static.wixstatic.com" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          {/* added by script so the page does not wait on Google before it shows anything (2 Jan 2027) */}
          <script dangerouslySetInnerHTML={{ __html: `(function(){var l=document.createElement('link');l.rel='stylesheet';l.href='${GOOGLE_FONTS}';document.head.appendChild(l)})()` }} />
          <noscript><link href={GOOGLE_FONTS} rel="stylesheet" /></noscript>
        </head>
        <body>
          <SiteShell>{children}</SiteShell>
          <Clarity />
          <MetaPixel />
          <UtmPassthrough />
          {/* the website's agent: a badge bottom right on the public marketing pages only (site-agent-core) */}
          <SiteAgentLater />
          {/* a stored picture or video that will not load from storage is asked for again through our own site */}
          <MediaFallback publicBase={process.env.R2_PUBLIC_BASE_URL ?? null} />
          {/* a silent looping film the browser paused while the tab was hidden plays again on return */}
          <ResumeVideos />
        </body>
      </html>
  )
}
