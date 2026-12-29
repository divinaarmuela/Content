# MD Media — Agency OS

Next.js app that is five things at once: the public marketing site, a CMS for that
site, an internal production-workflow dashboard, a client portal, and an automated
lead-capture pipeline.

**Read `docs/PROJECT_STATE.md` first** — it holds current status, what is live vs
demo data, the Clerk auth plan, and the deployment checklist. This file covers how
the codebase works and the traps in it.

## Stack

| | |
|---|---|
| Framework | Next.js 16 App Router, React 19, TypeScript strict |
| Styling | **Tailwind v3.4** — NOT v4 |
| Components | shadcn/ui **classic (Radix-based)** |
| Data | Firebase Realtime Database under /mdm — server via REST (lib/db.ts), browser live via firebase/database (lib/db-client.ts) |
| Auth | Clerk 7 |
| Scheduling | Inngest v4 |
| AI | `@anthropic-ai/sdk`, `claude-haiku-4-5` for email classification |
| PDF | pdfkit |
| Tests | vitest |

## Commands

```bash
npm run dev        # dev server
npm run build      # production build
npm test           # vitest run — all tests must pass
npx tsc --noEmit   # type check
node scripts/gen-db-types.mjs  # after editing docs/schema-history/*.sql
```

Before claiming any work is done, all three of `npm test`, `npx tsc --noEmit`,
and `npm run build` must pass. Do not report completion on tests alone.

## Traps — every one of these has already cost a day

1. **Tailwind is v3.** Never install a shadcn component in the `base-nova` /
   Base UI style — it targets Tailwind v4 and compiles to nothing, silently. The
   components render but are completely unstyled and non-functional. Use classic
   Radix shadcn only.
2. **Marketing CSS vs dashboard CSS.** `app/globals.css` styles the marketing site
   globally (`nav`, cream backgrounds, mono type). The dashboard is scoped under
   `.dbx` with a preflight wrapped in `:where()` so it has zero specificity and
   does not leak back out. Adding a bare element selector to globals.css will break
   the dashboard.
3. **Dark mode needs an elevation scale.** `--popover` lighter than `--card`
   lighter than `--background`. Dialogs/sheets/dropdowns must point at
   `bg-popover`, or they vanish into the page in dark mode.
4. **Inngest v4 puts triggers inside the options object**, not as a third argument:
   ```ts
   inngest.createFunction(
     { id: 'x', triggers: [{ cron: 'TZ=Australia/Melbourne */15 6-22 * * *' }] },
     async ({ step }) => { … }
   )
   ```
5. **pdfkit needs `serverExternalPackages: ['pdfkit']`** in `next.config.ts` or it
   throws `ENOENT … Helvetica.afm` at runtime.
5b. **A NEW Inngest function does nothing until the app is re-synced.** Deploying
   it is not enough: Inngest Cloud only knows the functions it discovered at the
   last sync, so `inngest.send()` for an unknown event succeeds and is then
   dropped — no run, no error, nothing in the dashboard. Cost half an hour on the
   brand scanner. After deploying a new function:
   ```bash
   curl -X PUT https://app.mdmmarketing.com.au/api/inngest   # {"modified":true} = it registered something new
   ```
   Installing Inngest's Vercel integration makes this automatic on every deploy
   — BUT IT IS INSTALLED AND WAS STILL NOT SYNCING. Connected and "Enabled"
   is not enough: with its **Custom Production Domain** blank, Inngest calls
   the generated `*.vercel.app` URL, which Vercel's Deployment Protection
   refuses, so every deploy's sync fails and nothing says so. That field must
   read `app.mdmmarketing.com.au` (which is NOT protected — a manual
   `curl -X PUT` against it succeeds unauthenticated).

   HOW TO TELL IT IS STALE, in one request: the publish dispatcher returns a
   `synced` field. Read any of its runs and look for it:

   ```bash
   curl -H "Authorization: Bearer $INNGEST_SIGNING_KEY"      "https://api.inngest.com/v1/events?name=app/post.publish.requested&limit=1"
   # then /v1/events/<internal_id>/runs — `output.synced` missing = stale
   ```

   And the failure this caused, so it is recognised next time: NOTHING
   PUBLISHED BETWEEN 31 AUGUST AND 8 SEPTEMBER 2026. Posts sat at
   `status: 'queued'`, `attempts: 0`, looking perfectly scheduled. No error,
   no log, no failed job — a function Inngest does not know about is not
   called, and a post nobody asks about never goes.
6. **The vitest config must be `vitest.config.mts`** (`.ts` throws ERR_REQUIRE_ESM).
   `server-only` is aliased to a stub there.
7. **`lib/firebase-config.ts` reads env lazily.** `NEXT_PUBLIC_FIREBASE_DATABASE_URL`
   missing fails the *request*, not the build. And the bundler's inlining of
   `process.env.NEXT_PUBLIC_*` is TEXTUAL — it substitutes the literal
   `process.env.NEXT_PUBLIC_FOO` it can see in the source, so a dynamic lookup
   (`process.env[name]`, or a destructured `const { NEXT_PUBLIC_FOO } = process.env`
   behind a variable) yields `undefined` in the browser. Always spell the
   variable out in full.
8. **Route protection is an explicit allowlist** in `middleware.ts`. Everything not
   listed is public. `/api/submit` (the contact form) must stay public;
   `/api/leads` must not.
9. **RTDB keys cannot contain `. # $ [ ] /`.** Use `encodeKey()` (`lib/db-types.ts`)
   for any natural key built from user-supplied text (an email, a URL) before it
   becomes part of a path.
10. **No `firebase-admin`.** Server access is the RTDB REST API over plain `fetch`
    (`lib/db.ts`). Open read/write rules (`database.rules.json`) are the owner's
    decision, not a default to relax further — never write outside `/mdm`.
11. **Never check-then-write.** Use `table().claim()` or `compareAndSet()`
    (`lib/db.ts`) for anything that must have exactly one winner — the same
    discipline the old "`UPDATE … WHERE status = <expected>`" pattern enforced.
    The request cache (`withRequestCache`) serves repeated reads of the same
    table from one network call; pass `{ fresh: true }` to bypass it when a
    guard must see the network, not its own earlier answer.

12. **Some tables exist only in `scripts/gen-db-types.mjs`.** There is no SQL
    for them — they were designed after the Postgres history stopped being
    written — so the generator carries them as GHOST TABLES and
    `lib/db-types.ts` is regenerated from it. Today: `website`, `claim_locks`,
    `booking_seats`, `social_posts`, `schedule_notes`, `drive_uploads`,
    `encode_jobs`, `inbox_touches`, `meta_ig_accounts`, `meta_ig_events`, `meta_fb_pages`, `meta_fb_events`, `md_app_connections`, `md_app_assets`, `md_app_events`, `md_app_publishes`, `milanote_media`, `content_tracker`, `drive_sources`, `drive_seen`, `video_frames`, `client_reports`, `audience_snapshots`, `client_deliverable_files`,
    `portal_feeds`. Looking for their
    `CREATE TABLE` in `docs/schema-history/` and concluding they do not exist
    has already cost an afternoon. Add a column to one by editing the ghost
    definition and re-running `node scripts/gen-db-types.mjs`.

13. **THE DASHBOARD ONLY READS GOOGLE DRIVE** (`app/lib/gdrive-policy.ts`).
    No uploads, no folders, no moves, no renames, no shares, no deletes —
    from any page, hook or job. Two switches, both env-only and both off:
    `DRIVE_AUTO_FILING=1` (may the app file things nobody asked it to — every
    automatic path calls `skipAutoFiling()` first) and `DRIVE_PAGE_WRITES=1`
    (may a person file something on purpose from the Files page — those six
    routes call `readOnlyRefusal()` as their first statement and 403). The
    write code is kept behind the second switch, not deleted, so it does not
    get reinvented badly. The owner's HQ folder is the agency's real archive
    and the app is a guest in it. Adding ANY new Drive writer means guarding
    it and listing it in `tests/drive-auto-filing.test.ts`; the Files page's
    side is pinned by `tests/drive-page-writes.test.ts`, which reads the
    source so a new Upload button fails a test rather than a review.
    ONE EXCEPTION, by the owner's word (22 Oct 2026): a card's upload goes
    straight into `Clients/{Client}/{Card}/V{n}` in Drive (`app/lib/card-upload.ts`),
    behind its own switch `DRIVE_CARD_FILING` — every client since 22 Oct 2026
    (`DRIVE_CARD_FILING=test` = test clients only). It writes only inside a card's own folder, never moves; the one removal is a person's Delete on a card file (the owner, 25 Oct 2026), which puts that card's own copy in Drive's bin (`binFile`) — never a permanent delete, never outside the card's folder,
    and V1/V2 keep their names; `tests/card-upload.test.ts` pins the guard.
    Its one-off back-fill (`backfillPlan` / `backfillFile`, job `drive-card-backfill`, started only by a super
    admin's `POST /api/production/drive-backfill`) files every client's earlier card files into those folders —
    the owner's order of 22 Oct 2026; each file claims `claim_locks/card_backfill__{file id}` so it is never copied twice.

## Layout

```
app/
  page.tsx, marketing/, content/, branding/, …   public marketing site
  services/ about/ journal/ events/ work/        content pages (CMS-driven)
  dashboard/                                     internal app  (Clerk-gated)
    ui/            the shared look: Shell, PageTitle, cards, chips, tone map
    files/         Google Drive's view, READ ONLY — tree, search, previews,
                   info panel, Open in Drive, Download. No writes: see trap 13
    social/schedule/  the posting calendar: week/month/list/preview, the
                      composer, the media picker, the image editor, notes,
                      and access/ (channels, the Zernio group, who is on the
                      client).  docs/PROJECT_STATE.md "Social Schedule" first.
  client/                                        client portal, logged in
  portal/[token]/                                client portal, no login
  (auth)/                                        sign-in / sign-up
  api/
    submit/          PUBLIC — contact form
    leads/           gated — lead list, edit, delete
    website/ team/ production/ ingest/ reports/  gated
    drive/           gated — the Files page's reads; its six write routes 403
    gdrive/          gated (super_admin) — connect, and the HQ folder picker
  lib/
    workflow-core.ts   pure state machine, no I/O — test this
    workflow.ts        performTransition, optimistic concurrency
    gmail.ts           3 auth modes: delegated / refresh token / Clerk token
    email-lead.ts      inbox → Haiku → leads pipeline
    lead-enrichment.ts autoIngestLead — verified company becomes a client
    report-pdf.ts      monthly leads PDF
    clerk-gmail.ts     per-user mailbox access via Clerk
    gdrive-policy.ts   BOTH Drive switches and the reasoning — read first
    files-core.ts      the Files page's pure half: kinds, sort, filters, the
                       Drive `q`, breadcrumbs, the upload state machine
    drive-page.ts      the Files page's server half: role gate, the picked
                       root (read only), the `drive_files` join
  inngest/functions.ts scheduled jobs
docs/schema-history/*.sql   Postgres schema history — read by scripts/gen-db-types.mjs
                            to generate lib/db-types.ts; not run against anything live
docs/ZERNIO_POSTING_OPTIONS.md  network → option → Zernio field, so nobody
                            re-derives it from the composer
docs/ZERNIO_INBOX_CAPABILITIES.md  Zernio's social inbox from its OpenAPI spec (v1.17.0): every call,
                            field and webhook, and what the acquisition scanner can read from each
docs/BUILD_PLAN.md     the governing plan
docs/PROJECT_STATE.md  current status — read this
```

## Conventions

- **NEVER ASSUME. CHECK, THEN SAY.** Every claim about how this system behaves
  is read out of the code, the database, the live API or the logs BEFORE it is
  said — never from memory, never from what the comment says, never from what
  a subagent reported. Say which check was run and what came back; where a
  thing was not checked, say so plainly instead of rounding it up to certainty.
  This has already cost real quality: the encoder's `videoKbps: 1745` was taken
  as normal for two days, until the `encode_jobs` row was actually read and its
  `target_source: "fallback"` and `duration_sec: 121.92` proved a two-minute
  video had been budgeted as a fifteen-minute one. A comment in
  `link-preview-core.ts` claiming Meta's oEmbed needed no token was wrong the
  same way — one real request returned "Provide valid app ID". The code lies,
  the comments lie, memory lies; the running system does not.

- **Business logic lives in pure functions** (`workflow-core.ts` is the model:
  no I/O, fully unit-tested). Wrappers do the database work.
- **Race conditions are designed out, not retried around.** Three patterns in use:
  unique-constraint claims (`email_ingest_log.gmail_message_id`), optimistic
  concurrency (`UPDATE … WHERE status = <expected>`, zero rows means someone beat
  you), and append-only version numbers. Never "check then write".
- **Server writes go through `lib/db.ts` (REST, no `firebase-admin`); the
  browser reads live via `lib/db-client.ts` (`firebase/database`).** Rules are
  open read/write today — that is the owner's call, not something to tighten
  or loosen without asking.
- **Authorization is enforced server-side**, in the API route. Hiding a button is
  presentation, not security.
- Prefer editing an existing page over adding a parallel one. Pages still on
  sample data are badged "Demo data" — keep that honest.
