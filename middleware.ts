import { NextResponse } from 'next/server'
import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { REVIEWER_HOME, isReviewer, reviewerVerdict } from './app/lib/reviewer-lock-core'

// The public marketing site (/, /content, /marketing, /podcast-studio, /branding,
// /personal-brand, /work …) must stay open to everyone. Only the authenticated app
// shell and admin endpoints are gated, so we protect a small explicit list and treat
// everything else as public.
const isProtectedRoute = createRouteMatcher([
  '/dashboard(.*)',
  '/client(.*)',
  '/api/audience(.*)',
  '/api/db-tables(.*)',
  '/api/website(.*)',
  '/api/leads(.*)',
  '/api/team(.*)',
  '/api/todos(.*)',
  // the upsell tracker (25 Nov 2026): signed-in only; the route then asks page access (super admins and the people it is opened to)
  '/api/upsells(.*)',
  // client emails (21 Dec 2026): super admins only (the route checks). /api/email-unsubscribe stays PUBLIC: its signed link is the authority
  '/api/client-email(.*)',
  // creator campaigns (25 Nov 2026): signed-in only; each route then asks the per-campaign rule. The client side is /api/portal/creators (token)
  '/api/creators(.*)',
  // Docs (21 Dec 2026): the team's own pages — every route then refuses a client (app/lib/docs.ts requireDocsUser)
  '/api/docs(.*)',
  // Forms (22 Dec 2026): the team's builder and answers; the public link is /api/f/<token>, not listed
  '/api/forms(.*)',
  '/api/todo-comments(.*)',
  '/api/todo-sections(.*)',
  '/api/todo-fields(.*)',
  '/api/content-tracker(.*)',
  '/api/editor-preview(.*)',
  '/api/todo-project-sections(.*)',
  '/api/production(.*)',
  '/api/overview(.*)',
  '/api/assistant(.*)',
  // the website agent itself (/api/site-agent) is PUBLIC; only its read-only Calendly check is a signed-in super admin's
  '/api/site-agent/check(.*)',
  '/api/boards(.*)',
  // the one route that moves a post (the posting rebuild, 29 Sep 2026) — the
  // route checks the person's hats on the post itself as well
  '/api/posts(.*)',
  // "act as this person" — signed-in only; the route itself then refuses
  // every address but tech@
  '/api/act-as(.*)',
  // the agency's own Instagram Login (1 Oct 2026): starting a connect and
  // listing the direct connections are signed-in only. NOT the whole of
  // /api/meta — /api/meta/instagram/callback (the redirect URI Meta sends the
  // person back to; its signed state is the authority) and /api/meta/webhook
  // (Meta calls it; its signature is the authority) must stay public.
  '/api/meta/instagram/connect(.*)',
  '/api/meta/instagram/accounts(.*)',
  '/api/meta/instagram/subscribe(.*)',
  '/api/meta/instagram/inbox(.*)',
  // the Facebook Page twin (6 Nov 2026): /api/meta/facebook/callback stays public, like Instagram's
  '/api/meta/facebook/connect(.*)',
  '/api/meta/facebook/pages(.*)',
  '/api/meta/facebook/inbox(.*)',
  // MD App (Unified Login, 6 Nov 2026): connect, status/pick/switch, test buttons. Its callback reuses
  // /api/meta/facebook/callback (public) and its webhook is /api/meta/webhook (public).
  '/api/meta/md-app(.*)',
  // TikTok, direct (15 Dec 2026): /api/tiktok/callback (its signed state is the authority) and /api/tiktok/webhook
  // (its signature is) stay public; everything a person presses is gated
  '/api/tiktok',
  '/api/tiktok/connect(.*)',
  '/api/tiktok/publish(.*)',
  '/api/tiktok/insights(.*)',
  '/api/tiktok/comments(.*)',
])

/**
 * The host the signed-in app lives on, e.g. `app.mdmmarketing.com.au`.
 *
 * One Vercel project serves both the marketing site and the app, so every
 * authenticated route is reachable on BOTH hosts. Clerk's session cookie is
 * bound to one of them. Reaching /dashboard on the other host therefore means
 * a session that cannot be read — Clerk bounces to sign-in, sign-in succeeds,
 * the cookie lands on the app host, and the redirect back to the marketing
 * host cannot see it. That is the sign-in loop, and it repeats forever.
 *
 * So: if this is set, authenticated routes only exist on that host, and any
 * other host redirects there. Unset, nothing changes — which is the state
 * until the production Clerk instance is live.
 */
const APP_HOST = process.env.NEXT_PUBLIC_APP_HOST?.trim().toLowerCase()

export default clerkMiddleware(async (auth, req) => {
  if (APP_HOST) {
    const host = req.headers.get('host')?.toLowerCase().split(':')[0]
    // localhost and preview deployments are left alone: a preview URL is not
    // the app host and never will be, and redirecting it would make every
    // preview unusable
    const isLocal = host === 'localhost' || host?.endsWith('.vercel.app')
    // the portal lives on the PUBLIC host by design (its links go to clients),
    // and a fetch POST cannot follow a cross-host redirect — so its API must
    // answer wherever the portal page is. Token-authed, no Clerk cookie needed.
    const isPortalApi = req.nextUrl.pathname.startsWith('/api/portal')
      // the client's board asks for Instagram videos from the public host too
      || req.nextUrl.pathname.startsWith('/api/instagram-video')
    if (host && host !== APP_HOST && !isLocal && !isPortalApi) {
      const url = new URL(req.url)
      url.host = APP_HOST
      url.protocol = 'https:'
      url.port = ''
      return NextResponse.redirect(url, 308)
    }
  }

  // THE CREW'S ONE PRESS (13 Sep 2026): "I've read the plan" from the email
  // is a signed per-person token on a GET — no login, the token is the
  // authority (verified in the route), exactly as the portal's links are
  const isAckLink = req.method === 'GET'
    && /^\/api\/production\/batches\/[^/]+\/acknowledge$/.test(req.nextUrl.pathname)
    && req.nextUrl.searchParams.has('token')

  if (isProtectedRoute(req) && !isAckLink) {
    // auth.protect() answers a signed-out request with a hard 404, so the page
    // never admits it exists. Correct for an API, wrong for a page someone
    // sends a colleague: the link preview reads "404: This page could not be
    // found", and clicking it signed out shows the same. Pages redirect to
    // sign-in and come back afterwards; API routes keep the 404, since a
    // fetch has nowhere to send a person.
    const { userId, redirectToSignIn } = await auth()
    if (!userId) {
      if (req.nextUrl.pathname.startsWith('/api/')) { await auth.protect(); return }
      return redirectToSignIn({ returnBackUrl: req.url })
    }
  }

  // THE META REVIEWER'S LOGIN sees the test client only (reviewer-lock-core.ts, 9 Nov 2026)
  const { userId: who } = await auth()
  if (isReviewer(who)) {
    const verdict = reviewerVerdict(req.nextUrl.pathname, req.nextUrl.search)
    if (verdict === 'refuse') return NextResponse.json({ error: 'Not available on this account' }, { status: 403 })
    if (verdict === 'home') return NextResponse.redirect(new URL(REVIEWER_HOME, req.url))
  }
})

// The matcher used to be a catch-all that ran clerkMiddleware on every page,
// including the marketing homepage. Clerk syncs the session by bouncing the
// request through its Frontend API, so on the development instance visitors
// saw `…clerk.accounts.dev` flash in the address bar on `/` — on a site that
// never mounts ClerkProvider at all.
//
// So middleware now runs only where Clerk is actually needed. That is a
// superset of `isProtectedRoute`: routes like /api/social and /api/ingest are
// not force-protected here because they authorise per-handler via
// `app/lib/authz`, but `auth()` still requires the middleware to have run —
// omitting them would throw at runtime. Anything absent is genuinely
// Clerk-free: /api/submit, /api/inngest, the portal token pages, and the whole
// marketing site.
export const config = {
  matcher: [
    '/dashboard/:path*',
    '/client/:path*',
    '/sign-in/:path*',
    '/sign-up/:path*',
    '/api/assistant/:path*',
    // the website agent's read-only Calendly check asks who is calling; the chat itself (/api/site-agent) does not
    '/api/site-agent/check',
    // "act as this person": its handlers call auth(), which throws unless
    // the middleware ran (live: "Clerk can't detect usage of
    // clerkMiddleware()", 10 Sep 2026)
    '/api/act-as/:path*',
    '/api/calendly/connect',
    '/api/calendly/bookings',
    '/api/calendly/test-bookings',
    '/api/asana/:path*',
    '/api/assets/:path*',
    '/api/audience/:path*',
    '/api/boards/:path*',
    // the ADMIN half of bookings only: it calls auth() through requireRole,
    // which throws unless middleware ran. /api/booking/public stays absent on
    // purpose — a stranger booking a time has no Clerk session and must be
    // able to POST from the marketing host, exactly like the portal.
    '/api/booking/admin/:path*',
    '/api/clients/:path*',
    '/api/db-tables/:path*',
    // the Files page's own routes. Like /api/gdrive they are not in the
    // force-protected list above — every handler calls requireFilesAccess
    // itself — but auth() throws unless the middleware has run.
    '/api/drive/:path*',
    // like /api/gcal: not force-protected above, because every handler calls
    // requireRole itself — but auth() needs the middleware to have run, and
    // the OAuth callback must be able to identify who came back
    '/api/gdrive/:path*',
    '/api/gcal/:path*',
    '/api/inbox/:path*',
    '/api/intake-templates/:path*',
    '/api/ingest/:path*',
    // token-authed for the portal, requireRole for the team — auth() needs
    // the middleware to have run either way
    '/api/instagram-video',
    '/api/instagram-video/:path*',
    '/api/leads/:path*',
    // the board's link previews (a post link on a mockup card): requireRole
    // calls auth(), which throws unless the middleware ran — every preview
    // was a 500 in production until this line (the owner, 9 Sep 2026: "does
    // the post linking work?"). tests/middleware-matcher.test.ts now pins that
    // every route calling auth() is matched.
    '/api/link-preview',
    '/api/link-preview/:path*',
    // the two Instagram Login routes that ask who is calling. The callback
    // and the webhook are absent on purpose: Meta calls them, Clerk-free.
    '/api/meta/instagram/connect',
    '/api/meta/instagram/accounts',
    '/api/meta/instagram/subscribe',
    '/api/meta/instagram/inbox',
    '/api/meta/facebook/connect',
    '/api/meta/facebook/pages',
    '/api/meta/facebook/inbox',
    '/api/meta/md-app',
    '/api/meta/md-app/:path*',
    '/api/tiktok',
    '/api/tiktok/connect',
    '/api/tiktok/publish',
    '/api/tiktok/insights',
    '/api/tiktok/comments',
    '/api/portal/:path*',
    '/api/overview/:path*',
    '/api/posts/:path*',
    '/api/production/:path*',
    '/api/reports/:path*',
    '/api/shoots/:path*',
    '/api/social/:path*',
    '/api/team/:path*',
    '/api/todos/:path*',
    '/api/upsells/:path*',
    '/api/client-email',
    '/api/client-email/:path*',
    '/api/docs',
    '/api/docs/:path*',
    '/api/forms',
    '/api/forms/:path*',
    '/api/creators/:path*',
    '/api/todo-comments/:path*',
    '/api/todo-sections/:path*',
    '/api/todo-fields/:path*',
    '/api/content-tracker/:path*',
    '/api/editor-preview/:path*',
    '/api/todo-project-sections/:path*',
    '/api/tracker/:path*',
    '/api/website/:path*',
    '/__clerk/:path*',
  ],
}
