import type { NextConfig } from 'next'
import { mediaRewrite } from './app/lib/media-fallback-core'

const nextConfig: NextConfig = {
  // THE TYPE CHECK RUNS ONCE, BEFORE THE PUSH (the owner, 28 Dec 2026: "why is the push taking 5 minutes"): `npx tsc
  // --noEmit` gates every push, so the build does not repeat it; that repeat was most of Vercel's build time
  typescript: { ignoreBuildErrors: true },
  // pdfkit ships its font metrics (.afm) as data files and resolves them via
  // runtime paths. Bundling rewrites those paths (producing errors like
  // "ENOENT ... C:\ROOT\...\Helvetica.afm"), so keep it external and let it
  // load from node_modules normally.
  serverExternalPackages: ['pdfkit', 'ffmpeg-static', '@sparticuz/chromium', 'puppeteer-core'],
  // THE EDITOR PREVIEW'S AI SCAN runs ffmpeg (app/lib/scan-measure.ts): its binary is a data file the tracer can't
  // see from a require of a path, so the route that runs it (the background jobs) carries it explicitly
  outputFileTracingIncludes: {
    '/api/inngest': ['./node_modules/ffmpeg-static/ffmpeg'],
    // THE REPORT'S PDF is drawn by a browser the server carries (app/api/reports/pdf): its packed binary is a data file
    '/api/reports/pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
  },

  // content.mdmmarketing.com.au is a legacy alias of this same project (the
  // Linktree still points at it) — send it to the canonical site instead of
  // serving a duplicate homepage
  // A SECOND WAY TO EVERY STORED FILE (27 Nov 2026, media-fallback-core): /media/<file> on our own site is passed on
  // to storage, for the browser whose internet will not look up storage's own address
  async rewrites() {
    const media = mediaRewrite(process.env.R2_PUBLIC_BASE_URL)
    return media ? [media] : []
  },

  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'content.mdmmarketing.com.au' }],
        destination: 'https://www.mdmmarketing.com.au/:path*',
        permanent: true,
      },
      // people and old links try /contact, which was a bare 404 (mobile audit, 2 Jan 2027)
      { source: '/contact', destination: '/book-call', permanent: true },
      // /marketing was taken down (the owner, 30 Dec 2026); its visitors land on the services page
      { source: '/marketing', destination: '/services', permanent: true },
      // the old Wix blog (/post/<slug>) — recovered into the Journal (app/journal/recoveredPosts.ts, 21 Dec 2026);
      // permanent so the rankings those URLs earned carry over. Pattons already has its case study under /work.
      { source: '/post/pattons-award-winning-case-study', destination: '/work/pattons', permanent: true },
      // CMS projects that are case studies live in the case study section (app/lib/case-studies-core.ts WORK_CASE_STUDIES)
      { source: '/work/park-noire', destination: '/case-studies/park-noire', permanent: true },
      { source: '/work/real-deal', destination: '/case-studies/real-deal', permanent: true },
      { source: '/work/pmi', destination: '/case-studies/pmi-australia-project-management-awards', permanent: true },
      { source: '/work/raffaele-ciuca', destination: '/case-studies/raffaele-ciuca-70-years', permanent: true },
      { source: '/work/pattons', destination: '/case-studies/pattons-australian-open-grand-prix', permanent: true },
      { source: '/website', destination: '/services/custom-websites', permanent: true },
      ...[
        'build-personal-brand-attract-clients',
        'content-strategies-visionary-content',
        'founders-are-new-content-creators',
        'how-to-build-a-brand-that-sells',
        'personal-branding-strategy-creator-economy-influencer-creator',
        'signal-vs-noise-in-personal-branding',
        'top-personal-branding-agency-altona-north',
        'bas-foods-mediterranean-grocery-case-study-melbourne',
      ].map(slug => ({ source: `/post/${slug}`, destination: `/journal/${slug}`, permanent: true })),
      // the hospitality landing page moved under services (owner, 11 Nov 2026: "should be services/hospitality")
      { source: '/hospitality', destination: '/services/hospitality', permanent: true },
      // the studio pitch now lives with events
      { source: '/podcast-studio', destination: '/events', permanent: true },
      // the footer's "Podcast bookings" (owner, 6 Nov 2026) — the bookings live at /book
      { source: '/podcast-bookings', destination: '/book', permanent: false },
      // the personal-brand pitch now lives on the work page
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'personalbrand.mdmmarketing.com.au' }],
        destination: 'https://www.mdmmarketing.com.au/work',
        permanent: true,
      },
      // the Post approval page, as it is typed from memory (the owner, 9 Sep
      // 2026: "/dashboard/schedular — this page showing an error"). A plain
      // 404 for one letter is a bad answer to somebody who knows the page.
      { source: '/dashboard/schedular', destination: '/dashboard/scheduler', permanent: false },
      { source: '/dashboard/schedular/:path*', destination: '/dashboard/scheduler/:path*', permanent: false },
    ]
  },
}

export default nextConfig
