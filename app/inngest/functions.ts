import { inngest } from './client'
import { table, withRequestCache } from '@/lib/db'
import { scanSingleMailbox } from '../lib/email-lead'
import { getScanSettings, enabledMailboxEmails } from '../lib/scan-settings'
import {
  dueJobIds, heldUntilOf, runPublishJob, reclaimStalePublishing, reconcilePublishedJobs,
} from '../lib/publish'
import { META_SLEEP_MAX_MS } from '../lib/meta-route-core'
import { runLeadsReportTick } from '../lib/report-send'
import { reconcileAll } from '../lib/asana-sync'

/**
 * Background jobs. Each is a thin wrapper around a plain function that the
 * dashboard buttons also call — one code path, two triggers.
 *
 * Why Inngest over Vercel Cron: any schedule on the free tier, automatic
 * retries with backoff, and a run history you can inspect and replay.
 * (Inngest v4 API: triggers live inside the options object.)
 *
 * Fan-out, not a loop: the scheduler dispatches one event per mailbox and
 * each mailbox is scanned by its own invocation. That keeps a single slow or
 * broken mailbox from consuming the whole function's time budget, gives each
 * one independent retries, and means adding the tenth mailbox costs no more
 * wall-clock than the first.
 */

/** Every 5 minutes during the day, decide which mailboxes are due and
 *  dispatch one scan event each. Times are Melbourne local.
 *
 *  Frequency does not multiply Anthropic spend: scanSingleMailbox claims each
 *  Gmail message id via a unique constraint *before* classifying, so a message
 *  is sent to the model exactly once no matter how often we look. */
export const scanInboxScheduled = inngest.createFunction(
  {
    id: 'scan-inbox-scheduled',
    name: 'Dispatch inbox scans',
    // Every five minutes, around the clock. The 6am-10:45pm window meant an
    // enquiry arriving at 11pm sat unseen until the morning — and enquiries
    // do not keep office hours. Frequency does not multiply Anthropic spend:
    // each message id is claimed once in email_ingest_log, so only genuinely
    // new mail is ever classified.
    triggers: [{ cron: '*/5 * * * *' }],
    retries: 2,
    // the dispatcher is cheap; one at a time is plenty and avoids double-sends
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    // One step, not three. Inngest bills the run plus every step inside it, and
    // at a 5-minute cadence three cheap lookups cost as much as the work. They
    // are all reads with no side effects, so collapsing them loses nothing on
    // retry.
    const prep = await step.run('prepare-tick', async () => {
      const settings = await getScanSettings()
      if (!settings.schedule_enabled) return { enabled: false, mailboxes: [] as string[], bucket: 0 }
      return {
        enabled: true,
        mailboxes: await enabledMailboxEmails(),
        bucket: Math.floor(Date.now() / (5 * 60 * 1000)),
      }
    })

    if (!prep.enabled) return { skipped: 'scheduled scanning is switched off in settings' }
    const { mailboxes, bucket } = prep
    if (mailboxes.length === 0) return { skipped: 'no mailboxes enabled' }

    // The dedupe key must change every tick. Inngest's function-level
    // idempotency window is 24 HOURS, so keying on the mailbox alone would
    // have collapsed every scan after the first into a no-op — the schedule
    // would have run once a day regardless of the cron. Bucketing by the
    // 5-minute tick keeps the intended protection (a manual scan landing on
    // top of a scheduled one is still collapsed) without disabling the
    // schedule itself.
    //
    // The bucket is computed inside the step above so a retry reuses it
    // instead of minting a new one and re-dispatching.
    await step.sendEvent(
      'dispatch-mailbox-scans',
      mailboxes.map(email => ({
        name: 'app/inbox.mailbox.scan.requested',
        data: { email, trigger: 'scheduled' as const, dedupe: `${email}:${bucket}` },
      }))
    )
    return { dispatched: mailboxes.length, mailboxes }
  })
)

/** Scan one mailbox. The unit of work, of retry, and of failure.
 *
 *  `concurrency` caps how many mailboxes are in flight at once so a large team
 *  cannot stampede the Anthropic API; `idempotency` collapses duplicate events
 *  for the same mailbox inside one tick, which matters when a manual scan
 *  lands on top of a scheduled one.
 *
 *  The key is `event.data.dedupe`, which senders build as mailbox + tick (or
 *  mailbox + event id for on-demand). It must NOT be `event.data.email`:
 *  Inngest's idempotency window is 24 hours, so that would allow one scan per
 *  mailbox per day and silently defeat the schedule. */
export const scanMailbox = inngest.createFunction(
  {
    id: 'scan-mailbox',
    name: 'Scan one mailbox',
    triggers: [{ event: 'app/inbox.mailbox.scan.requested' }],
    retries: 2,
    concurrency: { limit: 3, key: 'event.data.email' },
    idempotency: 'event.data.dedupe',
  },
  async ({ event, step }) => withRequestCache(async () => {
    const email = String(event.data?.email ?? '')
    if (!email) return { skipped: 'no mailbox on event' }
    const trigger = (event.data?.trigger ?? 'event') as 'manual' | 'scheduled' | 'event'

    return step.run('scan', async () => scanSingleMailbox(email, trigger))
  })
)

/** Daily tick that sends the monthly leads report on the configured day.
 *  No-ops on every other day; the period claim makes double-sends impossible. */
export const leadsReportScheduled = inngest.createFunction(
  {
    id: 'leads-report-scheduled',
    name: 'Monthly leads report',
    triggers: [{ cron: 'TZ=Australia/Melbourne 0 8 * * *' }],
    retries: 3,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('report-tick', async () => runLeadsReportTick())
  })
)

/** DOCS HISTORY RETENTION (docs-history-core retentionDrops): every snapshot for 30 days, then one a day per page for
 *  a year, then none. Daily at 3:30am Melbourne. NEW FUNCTION: re-sync Inngest after deploying (CLAUDE.md trap 5b). */
export const docsHistoryPrune = inngest.createFunction(
  {
    id: 'docs-history-prune',
    name: 'Docs: prune old page history',
    triggers: [{ cron: 'TZ=Australia/Melbourne 30 3 * * *' }],
    retries: 2,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('prune', async () => ({ removed: await (await import('../lib/docs-history')).pruneVersions() }))
  })
)

/** Out-of-band trigger: `app/inbox.scan.requested` fans out over every enabled
 *  mailbox, the same way the schedule does. */
export const scanInboxOnDemand = inngest.createFunction(
  {
    id: 'scan-inbox-on-demand',
    name: 'Scan inbox (on demand)',
    triggers: [{ event: 'app/inbox.scan.requested' }],
    retries: 2,
    concurrency: { limit: 1 },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const mailboxes = await step.run('list-mailboxes', async () => enabledMailboxEmails())
    if (mailboxes.length === 0) return { skipped: 'no mailboxes enabled' }

    // Keyed on the triggering event id: an explicit request is never collapsed
    // into an earlier one, but its own retries still are.
    await step.sendEvent(
      'dispatch-mailbox-scans',
      mailboxes.map(email => ({
        name: 'app/inbox.mailbox.scan.requested',
        data: { email, trigger: 'event' as const, dedupe: `${email}:${event.id}` },
      }))
    )
    return { dispatched: mailboxes.length, mailboxes }
  })
)

/** Every minute, dispatch any publish job whose time has come.
 *
 *  The dispatcher never publishes — it only fans out — so a slow provider call
 *  cannot delay the next tick. Each job is claimed by exactly one worker via a
 *  conditional update, so overlapping ticks are harmless. */
export const publishDispatcher = inngest.createFunction(
  {
    id: 'publish-dispatcher',
    name: 'Dispatch due posts',
    // Every 10 minutes, not every minute. Publish *timing* is Zernio's — jobs
    // are handed over immediately with `scheduledFor` and their scheduler
    // fires them — so this loop only needs to pass new jobs along and do
    // housekeeping. At one run a minute it consumed roughly three quarters of
    // the Inngest execution budget and would have starved the inbox scanner.
    triggers: [{ cron: '*/10 * * * *' }],
    retries: 1,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    // Three reads collapsed into one step for the same billing reason as the
    // scan dispatcher. Each is independently idempotent, so a retry replaying
    // all three is safe.
    const { reclaimed, corrected, recorded, reminded, ids } = await step.run('sweep', async () => ({
      // rescue anything a dead worker left claimed, before looking for new work
      reclaimed: await reclaimStalePublishing(),
      // and correct anything the provider later reported as failed
      corrected: await reconcilePublishedJobs(),
      // THE PUBLISH RECORDER'S BACKSTOP (the posting rebuild, 29 Sep 2026):
      // every post still Booked in is recorded again from its jobs, so a
      // webhook that never came, or a job that settled before its booking
      // was written down, still reaches the post. Part of this existing
      // function — no new function, so no re-sync (CLAUDE.md trap 5b).
      // Never fails the sweep: -1 in the output means it could not run.
      recorded: await (async () => {
        try {
          const { recordBookedOutcomes } = await import('../lib/production-publish')
          return await recordBookedOutcomes()
        } catch (e) {
          console.error('[publish dispatcher] could not record booked posts:', e instanceof Error ? e.message : e)
          return -1
        }
      })(),
      // THE 24h AND 1h REMINDERS before a post's approve-by time (decision 11):
      // the client's account managers are emailed, each reminder once (keyed on
      // post, version and approve-by). Nothing moves. Same function, no re-sync.
      reminded: await (async () => {
        try {
          const { sendApprovalReminders } = await import('../lib/post-notify')
          return (await sendApprovalReminders()).sent
        } catch (e) {
          console.error('[publish dispatcher] could not send approval reminders:', e instanceof Error ? e.message : e)
          return -1
        }
      })(),
      // A POST THAT DID NOT GO OUT: one email, one hour after, and that is it (the owner, 25 Dec 2026). Same
      // function, no re-sync (CLAUDE.md trap 5b).
      failed_told: await (async () => {
        try {
          const { sendFailedPostEmails } = await import('../lib/post-notify')
          return (await sendFailedPostEmails()).sent
        } catch (e) {
          console.error('[publish dispatcher] could not send failed-post emails:', e instanceof Error ? e.message : e)
          return -1
        }
      })(),
      // ONE PORTAL (docs/ONE_PORTAL_SPEC.md R7): a "Wait for the client" post the client has not approved comes
      // off 15 minutes before its time. Reads only clients on the one portal; nobody else is touched.
      // ONE PORTAL (R6): a booked post the client was asked about and has not answered — the client's account
      // managers are told 24 h before (or at once when asked later). The CLIENT is never emailed by this sweep
      // (the owner, 2 Oct 2026): only a person pressing Send the preview emails a client.
      client_reminders: await (async () => {
        try {
          const { sendOnePortalReminders } = await import('../lib/one-portal-send')
          return (await sendOnePortalReminders()).sent
        } catch (e) {
          console.error('[publish dispatcher] one portal reminders failed:', e instanceof Error ? e.message : e)
          return -1
        }
      })(),
      held_for_client: await (async () => {
        try {
          const { sweepOnePortal } = await import('../lib/one-portal-sweep')
          return (await sweepOnePortal()).held
        } catch (e) {
          console.error('[publish dispatcher] one portal sweep failed:', e instanceof Error ? e.message : e)
          return -1
        }
      })(),
      ids: await dueJobIds(),
    }))
    // `synced` is a deliberate canary: it appears in a run's output only once
    // Inngest is running a definition from a deploy AFTER 8 Sep 2026. If a
    // dispatcher run's output lacks it, Inngest is serving a stale definition
    // and the Vercel integration is not syncing — the exact silent failure
    // that stopped every scheduled post between 31 Aug and 8 Sep. Cheap to
    // read (`/v1/events/<id>/runs`), and it costs one word per run.
    if (ids.length === 0) return { due: 0, reclaimed, corrected, recorded, reminded, synced: '2026-09-08' }

    await step.sendEvent(
      'dispatch-publish',
      ids.map(id => ({ name: 'app/post.publish.requested', data: { jobId: id } }))
    )
    return { due: ids.length, reclaimed, corrected, recorded, reminded, synced: '2026-09-08' }
  })
)

/** Publish one job. Retries are safe: the claim, the stored x-request-id and
 *  the provider's content hash each independently prevent a double post. */
export const publishPost = inngest.createFunction(
  {
    id: 'publish-post',
    name: 'Publish one post',
    triggers: [{ event: 'app/post.publish.requested' }],
    retries: 3,
    concurrency: { limit: 5 },
    /* NO `idempotency` KEY HERE, AND IT MUST NOT COME BACK.
     *
     * It used to read `idempotency: 'event.data.jobId'`, which looks like
     * sensible protection against posting twice and is in fact the reason
     * nothing published between 31 August and 8 September 2026.
     *
     * Inngest drops a repeat of an idempotency key for TWENTY-FOUR HOURS.
     * A job whose video is still encoding is not a failure — `runPublishJob`
     * returns 'queued' and the job goes back on the queue to be tried again,
     * which is the design. But the retry arrives as another
     * `app/post.publish.requested` for the same jobId, so Inngest threw it
     * away. Every post with a video big enough to need a copy therefore got
     * exactly ONE chance, a few seconds after it was made, before the encoder
     * had finished — and then became unreachable for a day. It sat at
     * `status: 'queued'`, `attempts: 0`, looking scheduled, and never went.
     *
     * Read off the live run history on 8 Sep 2026: the 08:29:42 event ran and
     * returned {"status":"queued"}; the dispatcher's events at 08:30:01 and
     * the encoder's at 08:32:45 — same jobId — produced NO RUNS AT ALL.
     *
     * Posting twice is already prevented three times over, none of which
     * depends on the event being unique: the queued → publishing claim below
     * (one conditional write, one winner), the stored x-request-id replayed to
     * the provider, and the provider's own content hash. A duplicate event
     * loses the claim and does nothing. */
  },
  async ({ event, step }) => withRequestCache(async () => {
    const jobId = String(event.data?.jobId ?? '')
    if (!jobId) return { skipped: 'no jobId' }
    const first = await step.run('publish', async () => {
      const status = await runPublishJob(jobId)
      return { status, until: status === 'held' ? await heldUntilOf(jobId) : null }
    })
    /* INSTAGRAM THROUGH OUR OWN META APP (1 Oct 2026, branch meta-publish): Instagram's API cannot
     * schedule, so a Meta job is 'held' until its time (meta-route-core.metaHold). Close to it — the
     * dispatcher hands it over within META_DISPATCH_LEAD_MS — this run sleeps until the minute and
     * publishes then. Further out it simply ends, and the dispatcher brings it back later. Steps inside
     * THIS function: no new function, so no re-sync (CLAUDE.md trap 5b). A Zernio job never gets here. */
    if (first.status !== 'held' || !first.until) return { status: first.status }
    if (Date.parse(first.until) - Date.now() > META_SLEEP_MAX_MS) return { status: 'held', until: first.until }
    // two seconds past it, so a clock a hair behind Inngest's does not find the job still held
    await step.sleepUntil('until-its-time', new Date(Date.parse(first.until) + 2000))
    return step.run('publish-at-its-time', async () => ({ status: await runPublishJob(jobId) }))
  })
)

/**
 * Refresh the per-post numbers every half hour.
 *
 * Per post, never the list: `/analytics` with no postId is a cached roll-up
 * that lags the platform by an hour or more, so a client opening their portal
 * would read yesterday's figures about this morning's Reel. Asking about ONE
 * post answers live.
 *
 * Ninety days because a Reel keeps accumulating for weeks — a client looking
 * back at last month should see what the work actually did, not what it had
 * done by the second day. It also back-fills permalinks: the platform assigns
 * a post's URL some time after our job flips to published, and
 * reconcilePublishedJobs only looks back fourteen days. Without this pass a
 * post whose link was null at flip time would never get one.
 *
 * Idempotent by construction: every write is an upsert on provider_post_id or
 * a null-guarded back-fill, so a retry re-reads the same numbers and writes
 * the same row.
 */
export const postAnalyticsRefresh = inngest.createFunction(
  {
    id: 'post-analytics-refresh',
    name: 'Refresh per-post analytics',
    triggers: [{ cron: 'TZ=Australia/Melbourne */30 * * * *' }],
    retries: 1,
    // one sweep at a time: two would ask the provider about the same posts
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    const analytics = await step.run('refresh', async () => {
      const { refreshRecentPostAnalytics } = await import('../lib/post-analytics')
      return refreshRecentPostAnalytics()
    })

    // …and while we are here every half hour, heal the Drive mirror.
    //
    // A file whose queue call never left the request left no trace to retry
    // from — no event, no row, no error — so the only way to find it is to
    // recompute what should be in Drive and ask for the difference. It rides
    // this cron rather than a function of its own precisely BECAUSE a new
    // Inngest function does nothing until the app is re-synced (CLAUDE.md
    // trap 5b), and a self-healing job that itself silently did nothing would
    // be the same bug wearing a different hat. Its own step, so a failure here
    // never re-runs the analytics refresh above.
    const mirrors = await step.run('sweep-drive-mirror', async () => {
      const { sweepMissingMirrors } = await import('../lib/gdrive-mirror')
      return sweepMissingMirrors()
    })

    // …and heal the video previews the same way, for the same reason.
    //
    // Two jobs in one step, because they are the same job: find video that
    // ought to have a browser-playable copy and does not, and chase the rows
    // whose `ready` webhook never arrived. The webhook is the live path and
    // answers in seconds; this is what makes a video that will not play a
    // delay rather than a dead end — including for every file uploaded before
    // Cloudflare Stream was wired up.
    //
    // It rides this cron for the same reason the Drive sweep does: a NEW
    // Inngest function does nothing until the app is re-synced (CLAUDE.md
    // trap 5b), and a self-healing job that silently did nothing would be the
    // bug wearing a hat. Its own step, so a Cloudflare outage never re-runs
    // the analytics refresh or the Drive sweep above.
    const previews = await step.run('sweep-video-previews', async () => {
      const { sweepMissingPreviews } = await import('../lib/stream')
      return sweepMissingPreviews()
    })

    // …and keep the database path warm. The first board load of the morning
    // paid ~870ms for its opening read against ~180ms warm — a cold
    // connection, not a slow query. Three trivial reads against the tables
    // every dashboard page opens with keep that path exercised between real
    // requests, riding this cron for the same reason the sweeps do (a NEW
    // function does nothing until re-synced — CLAUDE.md trap 5b).
    // Best-effort: a failed warm-up must never fail the run it rides.
    const warm = await step.run('keep-db-warm', async () => {
      try {
        const started = Date.now()
        await Promise.all([
          table('content_items').list({ limit: 1 }),
          table('team_users').list({ limit: 1 }),
          table('batches').list({ limit: 1 }),
        ])
        return { ok: true, ms: Date.now() - started }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    })

    return { analytics, mirrors, previews, warm }
  })
)

/**
 * Fetch a post's first numbers ten minutes after it goes live.
 *
 * The `post.published` webhook says the exact moment a post landed, but the
 * platforms do not have insights ready at that moment — Meta and TikTok both
 * return zeroes for the first few minutes, and caching a row of zeroes is worse
 * than having no row, because the portal then shows "0 views" about a Reel that
 * is doing fine. Ten minutes is late enough for real figures and early enough
 * that a client opening the portal after a morning post sees them.
 *
 * `step.sleep` is why this is an Inngest function rather than a `setTimeout`:
 * the wait survives the deploy that lands in the middle of it.
 *
 * Idempotent twice over — `idempotency` collapses duplicate deliveries of the
 * same post, and `refreshPostById` upserts on `provider_post_id`, so a replay
 * re-reads the same numbers and writes the same row. The half-hourly sweep
 * remains the backstop; this only shortens the first wait.
 */
export const postAnalyticsFirstFetch = inngest.createFunction(
  {
    id: 'post-analytics-first-fetch',
    name: 'First analytics fetch after publish',
    triggers: [{ event: 'app/social.post.published' }],
    retries: 2,
    concurrency: { limit: 5 },
    idempotency: 'event.data.providerPostId',
  },
  async ({ event, step }) => withRequestCache(async () => {
    const providerPostId = String(event.data?.providerPostId ?? '')
    if (!providerPostId) return { skipped: 'no providerPostId' }

    // the platform needs a few minutes before its insights mean anything
    await step.sleep('let-the-platform-catch-up', '10m')

    return step.run('fetch', async () => {
      const { refreshPostById } = await import('../lib/post-analytics')
      return { providerPostId, ...(await refreshPostById(providerPostId)) }
    })
  })
)

/**
 * Backfill anything the Asana webhooks missed.
 *
 * Asana delivery is at-most-once and its /events history is only 24 hours, so
 * this is not an optimisation — without it, gaps are permanent. It also
 * detects webhooks Asana has self-deleted (24h of failed delivery) so they can
 * be re-registered.
 *
 * The same `reconcileAll` runs behind the dashboard's "Sync now" button — one
 * code path, two triggers, as above.
 */
export const asanaReconcile = inngest.createFunction(
  {
    id: 'asana-reconcile',
    name: 'Reconcile Asana activity',
    // Every 15 minutes: the webhook carries the live path, so this poll is
    // only the gap-filler for Asana's at-most-once delivery. Spending budget
    // here would come straight out of the inbox scanner's.
    triggers: [{ cron: 'TZ=Australia/Melbourne */15 * * * *' }],
    retries: 2,
    // No LLM calls here — this is Asana REST plus upserts, and the paid Asana
    // plan allows 1,500 req/min, so a 5-minute cadence over a dozen projects
    // is a rounding error against that budget.
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => step.run('reconcile', () => reconcileAll()))
)

/**
 * Scan one brand-guidelines document into a client's profile.
 *
 * A background job because a 60-page design document is chunked into several
 * model calls and runs for minutes — a request would be killed long before.
 * Retries are safe: a re-run re-reads the same PDF and merges into the same
 * profile, and merging is idempotent by construction (fonts by family,
 * colours by hex, rules by text).
 */
export const brandScan = inngest.createFunction(
  {
    id: 'brand-scan',
    name: 'Scan brand guidelines',
    triggers: [{ event: 'app/brand.scan.requested' }],
    retries: 1,
    // one document at a time: each is many sequential model calls, and two
    // scans of the same client would race on the stored profile
    concurrency: { limit: 2, key: 'event.data.clientId' },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const { clientId, url, filename, by } = (event.data ?? {}) as Record<string, string>
    if (!clientId || !url) return { skipped: 'missing clientId or url' }

    return step.run('scan', async () => {
      const { runBrandScan } = await import('../lib/brand-scan')
      return runBrandScan({ clientId, url, filename: filename ?? 'brand.pdf', by: by ?? '' })
    })
  })
)

/**
 * Enrich a client from a submitted intake form.
 *
 * A background job, not inline in the submit route: the route already runs at
 * its 60s ceiling building the PDF and packing attachments, and this may make a
 * Haiku call — work that must never delay or fail a client's submission. Fired
 * best-effort by `app/intake.enrich.requested` after submit succeeds.
 *
 * Retries are safe by construction: every write is gated on a field being
 * EMPTY (the contact is inserted only if none matches; each brand field is
 * filled only if blank), so a re-run fills nothing already filled and never
 * overwrites a hand edit — the same idempotency a re-submit relies on.
 */
export const intakeEnrich = inngest.createFunction(
  {
    id: 'intake-enrich',
    name: 'Enrich client from intake',
    triggers: [{ event: 'app/intake.enrich.requested' }],
    retries: 1,
    // one enrichment per client at a time: two would race on the stored brand
    // profile, the same reason the brand scan is keyed on the client
    concurrency: { limit: 2, key: 'event.data.client_id' },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const data = (event.data ?? {}) as Record<string, unknown>
    const form_id = String(data.form_id ?? '')
    const client_id = String(data.client_id ?? '')
    // a manual "Fill contacts & brand" click sets force → re-run the brand scan
    // even if a prior one finished empty
    const force = data.force === true || data.force === 'true'
    if (!form_id || !client_id) return { skipped: 'missing form_id or client_id' }

    return step.run('enrich', async () => {
      const { enrichFromIntake } = await import('../lib/intake-enrich')
      return enrichFromIntake({ formId: form_id, clientId: client_id, force })
    })
  })
)

/**
 * Due-date reminders — every weekday morning (Melbourne), whoever owns the
 * next move on an item that is due tomorrow, due today, or overdue gets one
 * email for it:
 *   - pre-approval statuses → the owner editor + the client's managers
 *   - approved_for_scheduling → every scheduler
 * The notification dedupe key includes today's date, so an overdue item
 * reminds once per day, never more.
 */
export const dueReminders = inngest.createFunction(
  {
    id: 'due-reminders',
    name: 'Production due-date reminders',
    triggers: [{ cron: 'TZ=Australia/Melbourne 0 8 * * 1-5' }],
    retries: 1,
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('remind', async () => {
      const { runDueReminders } = await import('../lib/due-reminders')
      return runDueReminders()
    })
  })
)

/**
 * Overdue to-do reminders (the owner, 17 Nov 2026) — every weekday at 10:00
 * Melbourne, the person a to-do is assigned to gets one email a day after it
 * was due and one three days after (todo-overdue-core). 10:00 because the
 * team is in Australia and the Philippines: that is 7 am in Manila in the
 * Australian summer and 8 am in winter, so it is waiting at the start of the
 * Philippine day and lands mid-morning in Melbourne.
 *
 * (CLAUDE.md trap 5b: a NEW function does nothing until Inngest is re-synced.)
 */
export const todoOverdueReminders = inngest.createFunction(
  {
    id: 'todo-overdue-reminders',
    name: 'To-dos: overdue reminders to the assignee',
    triggers: [{ cron: 'TZ=Australia/Melbourne 0 10 * * 1-5' }],
    retries: 1,
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('remind', async () => {
      const { runTodoOverdueReminders } = await import('../lib/todo-overdue')
      return runTodoOverdueReminders()
    })
  })
)

/**
 * Copy one file into Google Drive.
 *
 * A background job because the file can be gigabytes and the transfer can
 * fail halfway — the two things a request handler is worst at. The step body
 * throws on a transient failure and Inngest retries it, which is the whole
 * reason this is here rather than behind `after()` like the folder hooks.
 *
 * Retries are safe by construction: `drive_files` has
 * `unique (source_url, target)` and the row is claimed BEFORE the bytes move,
 * so a retry either finds the job finished or finds its own unfinished claim
 * to take back. It never uploads the same file twice.
 *
 * Concurrency is keyed on the ITEM, not globally: a shoot drop is two hundred
 * files that should mirror in parallel across items, while two files on the
 * same item racing to create the same missing folder is exactly how a
 * duplicate folder appears (Drive has no unique-name constraint).
 */
export const driveMirrorFile = inngest.createFunction(
  {
    id: 'drive-mirror-file',
    name: 'Mirror a file into Google Drive',
    triggers: [{ event: 'drive/mirror.file' }],
    retries: 3,
    concurrency: { limit: 3, key: 'event.data.scope' },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const data = (event.data ?? {}) as Record<string, unknown>
    const { isMirrorTarget } = await import('../lib/gdrive-mirror-core')
    const target = data.target
    if (!data.source_url || !isMirrorTarget(target)) {
      return { skipped: 'malformed event' }
    }
    if (!data.item_id && !data.client_id) return { skipped: 'malformed event' }
    return step.run('mirror', async () => {
      const { mirrorFileNow } = await import('../lib/gdrive-mirror')
      return mirrorFileNow({
        item_id: data.item_id ? String(data.item_id) : null,
        client_id: data.client_id ? String(data.client_id) : null,
        source_url: String(data.source_url),
        name: String(data.name ?? ''),
        target,
        received_at: data.received_at ? String(data.received_at) : null,
      })
    })
  })
)

/**
 * Make one publish-grade copy of one video, for one channel.
 *
 * A background job because everything about it is slow or unreliable in a
 * request: presigning an upload, waking a Fly machine that may be asleep, and
 * then a wait of minutes while ffmpeg runs. The request that wants the copy
 * (`smallerCopyOf`) only sends this event and says "a few minutes".
 *
 * Retries are safe by construction. The row is CLAIMED on
 * `<hash of the source url>__<platform>` before the encoder is asked
 * anything, so a duplicate event, a retry, or two schedulers opening the same
 * post are one encode between them — the same discipline as `video_previews`
 * and `drive_files`, and for the same reason: an encode is minutes of a
 * machine's time, so a duplicate is a real cost.
 *
 * (CLAUDE.md trap 5b: a NEW Inngest function does nothing until the app is
 * re-synced. `curl -X PUT https://app.mdmmarketing.com.au/api/inngest`.)
 */
export const mediaEncode = inngest.createFunction(
  {
    id: 'media-encode',
    name: 'Make a publish-grade copy',
    triggers: [{ event: 'media/encode' }],
    // a transient refusal (the machine is busy) is asked again every 45 seconds, up to 15 minutes: the encoder
    // takes about three at a time and a card's worth of masters is a queue, not a fault (22 Nov 2026). A real
    // refusal settles the row and never comes back here
    retries: 20,
    // Three at once, unkeyed. What stops two events for the same copy becoming
    // two encodes is NOT this number — it is the claim on the row id
    // (`<hash of source url>__<platform>`), which is atomic and holds however
    // many runs land together. This is only a cap on how much of the encoder's
    // (one-job-at-a-time) attention the app asks for at once.
    concurrency: { limit: 3 },
  },
  async ({ event, step, attempt }) => withRequestCache(async () => {
    const data = (event.data ?? {}) as Record<string, unknown>
    const sourceUrl = String(data.sourceUrl ?? '')
    const platform = String(data.platform ?? '')
    if (!sourceUrl || !platform) return { skipped: 'missing sourceUrl or platform' }

    return step.run('encode', async () => {
      const { runEncodeRequest } = await import('../lib/encode-run')
      const { RetryAfterError } = await import('inngest')
      return runEncodeRequest({
        retry: attempt > 0,
        sourceUrl,
        platform,
        kind: data.kind ? String(data.kind) : null,
        seconds: typeof data.seconds === 'number' ? data.seconds : null,
        assetId: data.assetId ? String(data.assetId) : null,
        versionId: data.versionId ? String(data.versionId) : null,
        slideIndex: typeof data.slideIndex === 'number' ? data.slideIndex : null,
        // only the attach path asks for this: a copy that gave up may be
        // asked for again when the clip is put on a post afresh
        reopen: data.reopen === true,
      }).catch(e => { throw new RetryAfterError(e instanceof Error ? e.message : 'the encoder could not be asked', '45s') })
    })
  })
)

/**
 * A copy has landed — hand back every post that was waiting on it.
 *
 * This is the wake-up, and the reason nothing polls. The callback route has
 * already written the row (it must: the composer is watching it, and an
 * unverified body must never become an event); what is left is the follow-on
 * work, which is to dispatch the publish jobs that stopped short because the
 * copy was not ready. `runPublishJob` claims each one, so dispatching a job
 * that was already picked up is harmless.
 *
 * The ten-minute publish dispatcher remains the backstop: if this event is
 * ever missed, the post is late, not lost.
 */
export const mediaEncodeFinished = inngest.createFunction(
  {
    id: 'media-encode-finished',
    name: 'Release posts waiting on a copy',
    triggers: [{ event: 'media/encode.finished' }],
    retries: 2,
    concurrency: { limit: 5 },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const data = (event.data ?? {}) as Record<string, unknown>
    const sourceUrl = String(data.sourceUrl ?? '')
    if (!sourceUrl) return { skipped: 'no sourceUrl on the event' }

    const ids = await step.run('find-waiting-jobs', async () => {
      const { jobsWaitingOnCopy } = await import('../lib/publish')
      return jobsWaitingOnCopy(sourceUrl)
    })
    if (ids.length === 0) return { released: 0 }

    await step.sendEvent(
      'release-waiting-jobs',
      ids.map(id => ({ name: 'app/post.publish.requested', data: { jobId: id } }))
    )
    return { released: ids.length }
  })
)

/**
 * Settle every copy nobody is ever going to finish.
 *
 * This is the guarantee, not the housekeeping. Without it a machine killed
 * mid-encode — or a callback lost across a deploy — leaves the row `running`
 * for ever: the publish dispatcher hands the waiting post back every ten
 * minutes, the post never goes out, and NO row anywhere says "failed". That
 * is the one outcome the whole design promises not to have.
 *
 * Three tries with a growing wait (90 minutes, then 180, then 270) so a
 * transient blip does not permanently poison every future post of that clip,
 * and then a plain sentence — at which point the waiting publish job takes
 * the `failed` branch it already has and tells somebody.
 *
 * Every re-ask re-signs the SAME R2 key the row already holds, so a copy can
 * never be recorded against an object it was not written to.
 *
 * (CLAUDE.md trap 5b: a NEW Inngest function does nothing until the app is
 * re-synced. `curl -X PUT https://app.mdmmarketing.com.au/api/inngest`.)
 */
export const encodeSweep = inngest.createFunction(
  {
    id: 'encode-sweep',
    name: 'Settle stale copies',
    triggers: [{ cron: '*/15 * * * *' }],
    retries: 1,
    // one sweep at a time: two would race to re-ask the same rows, and the
    // claim would make one of them a no-op anyway
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => step.run('sweep', async () => {
    const { sweepStaleEncodes } = await import('../lib/encode-run')
    return sweepStaleEncodes()
  }))
)

/**
 * IS EVERY ACCOUNT STILL CONNECTED? — once a morning, before the day's
 * posts. Writes the verdict on each account (the Schedule page's icons read
 * it) and tells the scheduler, the managers and tech@ about any that needs
 * reconnecting (the owner, 9 Sep 2026). One provider call for the lot.
 */
export const accountHealthDaily = inngest.createFunction(
  {
    id: 'account-health-daily',
    name: 'Accounts: still connected?',
    triggers: [{ cron: 'TZ=Australia/Melbourne 0 7 * * *' }],
    retries: 1,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    const health = await step.run('check-accounts', async () => {
      const { checkAllAccountsHealth } = await import('../lib/account-health')
      return checkAllAccountsHealth(new Date())
    })
    // …AND TODAY'S FOLLOWER COUNT FOR EVERY ACCOUNT (the owner, 4 Dec 2026: "from now on let's track daily follower
    // count"). It rides this daily job rather than a function of its own, because a NEW Inngest function does nothing
    // until the app is re-synced (CLAUDE.md trap 5b). Its own step, so a failure here never re-runs the check above.
    const followers = await step.run('record-followers', async () => {
      const { recordFollowersToday } = await import('../lib/scrape-stats')
      const r = await recordFollowersToday(new Date())
      return { accounts: r.accounts, fromMeta: r.fromMeta, scraped: r.scraped, fromZernio: r.fromZernio, missed: r.missed }
    })
    return { health, followers }
  })
)

/**
 * THE AGENCY'S OWN INSTAGRAM TOKENS (1 Oct 2026, branch meta-instagram-login):
 * once a day, every directly connected account whose long-lived token is over
 * 24 hours old and inside 15 days of expiry is refreshed; a refresh Meta
 * refuses, or a token already past expiry, marks the row 'expired' so a person
 * reconnects. A no-op while META_IG_APP_SECRET is unset. A NEW function —
 * after deploying, `curl -X PUT https://app.mdmmarketing.com.au/api/inngest`
 * (CLAUDE.md trap 5b) or it never runs.
 */
export const metaIgTokenRefresh = inngest.createFunction(
  {
    id: 'meta-ig-token-refresh',
    name: 'Instagram (direct): refresh tokens',
    triggers: [{ cron: 'TZ=Australia/Melbourne 15 4 * * *' }],
    retries: 1,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('refresh', async () => {
      const { refreshDueTokens } = await import('../lib/meta-ig')
      return refreshDueTokens(Date.now())
    })
  })
)

/**
 * The Shoot Brief SOP's 7-day rule, every morning: a shoot inside seven
 * days whose brief is still being written is late, and the AM and Ops are
 * told once (the stamp is claimed before the mail goes). A NEW function —
 * after deploying, `curl -X PUT https://app.mdmmarketing.com.au/api/inngest`
 * (CLAUDE.md trap 5b) or it never runs.
 */
export const shootBriefLate = inngest.createFunction(
  {
    id: 'shoot-brief-late',
    name: 'Shoot brief 7-day rule',
    triggers: [{ cron: 'TZ=Australia/Melbourne 30 8 * * *' }],
    retries: 1,
  },
  async ({ step }) => withRequestCache(async () => {
    const late = await step.run('nudge', async () => {
      const { runBriefLateNudge } = await import('../lib/shoot-sop-notify')
      return runBriefLateNudge()
    })
    // THE MORNING AFTER A SHOOT the footage is handed to the editor by itself
    // and they are told to start (11 Sep 2026) — the same function, one more
    // step, so no re-sync is needed
    const footage = await step.run('footage-due', async () => {
      const { runFootageDueSweep } = await import('../lib/shoot-handover')
      return runFootageDueSweep()
    })
    return { ...late, ...footage }
  })
)

/**
 * THE VIDEO EDITORS SOP'S CLOCKS (11 Sep 2026): the 24-hour blocker rule's
 * two escalations — Ops copied at 12 hours, leadership told at 24 — and the
 * morning-after nudge for a card nobody acknowledged. Hourly, each stamp
 * claimed before its email goes, so nothing is sent twice. A NEW function:
 * re-sync after deploy (CLAUDE.md trap 5b).
 */
export const editorSopNudges = inngest.createFunction(
  {
    id: 'editor-sop-nudges',
    name: 'Editor SOP: blocker escalations and acknowledge nudges',
    triggers: [{ cron: 'TZ=Australia/Melbourne 5 * * * *' }],
    retries: 1,
  },
  async ({ step }) => withRequestCache(async () => {
    return step.run('nudge', async () => {
      const { runEditorSopNudges } = await import('../lib/editor-sop-notify')
      return runEditorSopNudges()
    })
  })
)


/**
 * A DRIVE FOLDER, PULLED INTO OUR OWN STORAGE (the owner, 16 Sep 2026: "I
 * want a Drive link to be uploaded and it downloads it"; "have Inngest
 * download it"). One step lists the folder; then, file by file, a step
 * moves a few 128 MB slices from Drive into R2 and hands on — so a 20 GB
 * camera file is many short steps, never one long request. The row the page
 * watches is updated after every slice. One run per folder at a time.
 *
 * (CLAUDE.md trap 5b: a NEW Inngest function does nothing until the app is
 * re-synced: `curl -X PUT https://app.mdmmarketing.com.au/api/inngest`.)
 */
export const drivePullFolder = inngest.createFunction(
  {
    id: 'drive-pull-folder',
    name: 'Pull a Drive folder into storage',
    triggers: [{ event: 'drive/pull.folder' }],
    retries: 2,
    // ONE RUN PER FOLDER: two runs on the same row would race each other's
    // slices (seen on the first live pull, 16 Sep 2026)
    concurrency: { limit: 1, key: 'event.data.pull_id' },
  },
  async ({ event, step }) => withRequestCache(async () => {
    const data = (event.data ?? {}) as Record<string, unknown>
    const id = String(data.pull_id ?? '')
    if (!id) return { skipped: 'no pull_id' }
    const version = typeof data.version === 'number' ? data.version : null
    const listed = await step.run('list', async () => {
      const { runPullList } = await import('../lib/drive-pull')
      return runPullList(id, version)
    })
    if (listed.note) return listed
    const ids = await step.run('files', async () => {
      const { filesOf } = await import('../lib/drive-pull-core')
      const row = await table('drive_pulls').get(id)
      return filesOf(row as never).filter(f => f.status !== 'done').map(f => f.id)
    })
    // THREE FILES AT A TIME (the owner, 16 Sep 2026: "why does it take some
    // time to pull the files?"): a folder of 35 clips was one clip after
    // another; three side by side is three times quicker, and still gentle
    // on Drive. Each file's slices stay in order within its own lane.
    const LANES = 3
    const copyOne = async (fileId: string): Promise<'done' | 'cancelled'> => {
      // a slice-group per step, until the file is complete
      for (let n = 0; n < 4000; n++) {
        const r = await step.run(`copy:${fileId}:${n}`, async () => {
          const { runPullSlices } = await import('../lib/drive-pull')
          return runPullSlices(id, fileId)
        })
        if (r.cancelled) return 'cancelled'
        if (r.done) return 'done'
      }
      return 'done'
    }
    for (let i = 0; i < ids.length; i += LANES) {
      const outcomes = await Promise.all(ids.slice(i, i + LANES).map(copyOne))
      if (outcomes.includes('cancelled')) return { cancelled: true }
    }
    return step.run('finish', async () => {
      const { finishPull } = await import('../lib/drive-pull')
      return { status: await finishPull(id) }
    })
  })
)

/**
 * THE ACQUISITION AGENT (21 Sep 2026; app/lib/acq-agent.ts). Every 30 minutes
 * through the working day, and whenever a look is asked for: the inboxes and
 * MD Media's own DM threads are read once, then each prospect due a look is
 * one step — so one prospect's failure is retried alone and never the pass.
 * NEW FUNCTION: it does nothing until the app is re-synced (CLAUDE.md, 5b).
 */
export const acquisitionAgent = inngest.createFunction(
  {
    id: 'acquisition-agent',
    name: 'Acquisition agent',
    retries: 1,
    concurrency: 1,
    triggers: [{ cron: 'TZ=Australia/Melbourne */30 6-22 * * *' }, { event: 'app/acquisition.agent.requested' }],
  },
  async ({ step }) => {
    const { agentContext, prospectsDue, runAgentForProspect } = await import('../lib/acq-agent')
    const due = await step.run('prospects-due', async () => (await prospectsDue()).map(p => p.id))
    if (due.length === 0) return { synced: true, looked_at: 0 }
    const runs = []
    for (const id of due) {
      runs.push(await step.run(`prospect-${id}`, async () => {
        const { table } = await import('@/lib/db')
        const p = await table('prospects').get(id)
        if (!p) return null
        // read per step: a step is its own request, and nothing survives between them
        return runAgentForProspect(p as never, await agentContext())
      }))
    }
    return { synced: true, looked_at: due.length, runs }
  },
)

/**
 * AN INCOMING DM ON MD MEDIA'S OWN ACCOUNT (21 Sep 2026; the Zernio webhook
 * sends the event). Someone on the board → the agent's pass for them, now. A
 * stranger → the model reads the thread and a potential client becomes a lead
 * (acq-agent-core.ts, "a stranger in the DMs"). One at a time per handle.
 * NEW FUNCTION: it does nothing until the app is re-synced (CLAUDE.md, 5b).
 */
export const acquisitionDm = inngest.createFunction(
  {
    id: 'acquisition-dm',
    name: 'Acquisition: a DM arrived',
    retries: 1,
    concurrency: { limit: 1, key: 'event.data.username' },
    triggers: [{ event: 'app/acquisition.dm.received' }],
  },
  async ({ event, step }) => {
    const d = event.data as { account_id?: string; conversation_id?: string | null; username?: string; name?: string | null }
    if (!d.account_id || !d.username) return { synced: true, skipped: 'no account or handle' }
    // Instagram's own read of a new message lags the webhook by a moment
    await step.sleep('let-the-thread-settle', '20s')
    const outcome = await step.run('look', async () => {
      const { onOwnDm } = await import('../lib/acq-agent')
      return onOwnDm({ accountId: d.account_id!, conversationId: d.conversation_id ?? null, username: d.username!, name: d.name ?? null })
    })
    return { synced: true, outcome }
  },
)

/**
 * THE AGENT RESEARCHES A BUSINESS (21 Sep 2026; acq-agent.ts researchProspect):
 * when it makes a lead from a DM, and when a person adds a target. Once per
 * prospect per request. NEW FUNCTION: re-sync after deploy (CLAUDE.md, 5b).
 */
export const acquisitionResearch = inngest.createFunction(
  {
    id: 'acquisition-research',
    name: 'Acquisition: research a business',
    retries: 1,
    concurrency: { limit: 2 },
    triggers: [{ event: 'app/acquisition.research.requested' }],
  },
  async ({ event, step }) => {
    const id = String((event.data as { prospect_id?: string }).prospect_id ?? '')
    if (!id) return { synced: true, skipped: 'no prospect' }
    const run = await step.run('research', async () => {
      const { table } = await import('@/lib/db')
      const { researchProspect } = await import('../lib/acq-agent')
      const p = await table('prospects').get(id)
      return p ? researchProspect(p as never) : null
    })
    return { synced: true, run }
  },
)

/**
 * MILANOTE'S IMAGES AND FILES, COPIED INTO OUR STORAGE (20 Oct 2026, docs/MILANOTE_MERGE.md). Started once by the
 * super admin's route; works through `milanote_media` a few files a step until nothing is left, so a 2.2 GB copy
 * needs no browser and survives any one failure (each file claimed, retried up to three times).
 * CLAUDE.md trap 5b: a NEW function — re-sync Inngest after deploying it.
 */
export const milanoteMediaCopy = inngest.createFunction(
  {
    id: 'milanote-media-copy',
    name: 'Copy Milanote images and files into storage',
    triggers: [{ event: 'milanote/media.copy' }],
    retries: 2,
    concurrency: { limit: 1 },
  },
  async ({ step }) => withRequestCache(async () => {
    let copied = 0, failed = 0
    for (let i = 0; i < 400; i++) {
      const batch = await step.run(`batch-${i}`, async () => {
        const { copyMilanoteBatch } = await import('../lib/milanote-media')
        return copyMilanoteBatch(6)
      })
      copied += batch.copied
      failed += batch.failed
      if (batch.tried === 0) return { copied, failed, finished: true }
    }
    // a very long list: hand on to a fresh run rather than one endless one
    await step.sendEvent('carry-on', { name: 'milanote/media.copy', data: {} })
    return { copied, failed, finished: false }
  }),
)

/**
 * THE EDITOR PREVIEW'S DRIVE INBOX — every minute, each link a card being made was given is read again (READ ONLY,
 * trap 13) and every file not yet seen at its content is recorded once in `drive_seen` (app/lib/drive-scan.ts; the
 * owner, 21 Oct 2026: "we need ai everytime a file is modified and crosschecks with the current submitted files").
 * It writes the inbox's own tables and never a card. Live 21–22 Oct 2026; OFF since 22 Oct (no more AI) — DRIVE_SCAN=1 starts it again. A NEW function — re-sync after
 * deploying it (trap 5b).
 */
export const driveScanWatch = inngest.createFunction(
  { id: 'drive-scan-watch', name: 'Editor preview: read card Drive links for new files', triggers: [{ cron: '* * * * *' }], retries: 0, concurrency: { limit: 1 } },
  async ({ step }) => withRequestCache(async () => step.run('watch', async () => {
    // OFF unless DRIVE_SCAN=1 (the owner, 22 Oct 2026: "i can still see drive links being check every 2 mins why" —
    // the editors upload into the card's own Drive folder now, and "we are not using ai anymore")
    if (process.env.DRIVE_SCAN !== '1') return { off: true }
    const { watchSources } = await import('../lib/drive-scan')
    return watchSources()
  }).then(async r => {
    // every new file goes to the AI scan, one event each
    const ids = (r as { toScan?: string[] }).toScan ?? []
    if (ids.length) await step.sendEvent('scan', ids.map(id => ({ name: 'drive/scan.file', data: { seen_id: id, item_id: id.split('~')[0] } })))
    // a few videos without a storyboard each minute (new ones, and the ones measured before storyboards existed)
    const boards = await step.run('storyboards-due', async () => {
      const { table } = await import('@/lib/db')
      const rows = await table<{ id: string; source: string; duration_ms: number | null; storyboard?: { w?: number } | null; frames?: unknown }>('video_frames').list()
      // only from our own stored copies: a storyboard reads the whole file, and reading Drive files over and over gets
      // them blocked by Google (live, 22 Oct 2026: "Drive stopped handing the file out" on a hand-in Ryan confirmed)
      return rows.filter(x => x.source.startsWith('r2:') && x.duration_ms && (x.storyboard?.w ?? 0) < 180 && Array.isArray(x.frames) && x.frames.length >= 12).slice(0, 4).map(x => x.source)
    })
    if (boards.length) await step.sendEvent('storyboards', boards.map(key => ({ name: 'video/storyboard', data: { key } })))
    return r
  })),
)

/**
 * THE AI SCAN OF ONE NEW FILE (app/lib/drive-scan-ai.ts): measured (length, frames, colour, sound — ffmpeg over HTTP
 * ranges, no download), compared with every video on its card, and judged by the AI. Writes only `drive_seen` and the
 * `video_frames` cache. Three at a time. A NEW function — re-sync after deploying it (trap 5b).
 */
/**
 * A VIDEO'S STORYBOARD (scan-measure.makeStoryboard): one small frame a second, made once, so the Editor card's
 * timeline shows the picture under the cursor wherever it is. The minute check asks for the videos that have none.
 */
export const videoStoryboard = inngest.createFunction(
  { id: 'video-storyboard', name: 'Editor: video storyboard', triggers: [{ event: 'video/storyboard' }], retries: 1, concurrency: { limit: 2 } },
  async ({ event, step }) => {
    const key = String((event.data as { key?: unknown })?.key ?? '')
    if (!key) return { skipped: 'no key' }
    return step.run('storyboard', async () => (await import('../lib/scan-measure')).makeStoryboard(key))
  },
)

/**
 * EVERY CARD VIDEO'S PICTURES, MADE ONCE (card-frames.ts; the owner, 25 Oct 2026: "every hover is quick and instant once
 * its uploaded"): its frames, then its storyboard — ffmpeg on our own stored copy, no AI. Sent when a file lands on a
 * card; `video-frames-due` sends the ones missed. NEW functions — re-sync after deploying them (trap 5b).
 */
export const videoFrames = inngest.createFunction(
  { id: 'video-frames', name: 'Editor: card video pictures', triggers: [{ event: 'video/frames' }], retries: 1, concurrency: { limit: 3 } },
  async ({ event, step }) => {
    const url = String((event.data as { url?: unknown })?.url ?? '')
    if (!/^https:\/\//.test(url)) return { skipped: 'no video' }
    const frames = await step.run('frames', async () => (await import('../lib/card-frames')).measureCardVideo(url))
    if (!frames.ok) return { frames }
    const board = await step.run('storyboard', async () => (await import('../lib/card-frames')).storyboardCardVideo(url))
    return { frames, board }
  },
)

/**
 * THE MONTH'S AUDIENCE, KEPT (client-report.ts snapshotAllAudiences; the monthly client report): Instagram gives the age,
 * gender and location breakdown for the current month only, so each night it is saved as this month's — the last night
 * of a month is the one its report shows. Read only. A NEW function — re-sync after deploying it (trap 5b).
 */
export const audienceSnapshot = inngest.createFunction(
  { id: 'audience-snapshot', name: 'Reports: keep each client’s Instagram audience', triggers: [{ cron: 'TZ=Australia/Melbourne 30 23 * * *' }, { event: 'reports/audience.snapshot' }], retries: 1 },
  async ({ step }) => step.run('snapshot', async () => withRequestCache(async () => (await import('../lib/client-report')).snapshotAllAudiences())),
)

export const videoFramesDue = inngest.createFunction(
  { id: 'video-frames-due', name: 'Editor: card videos still without pictures', triggers: [{ cron: 'TZ=Australia/Melbourne */5 * * * *' }], retries: 0 },
  async ({ step }) => {
    const urls = await step.run('due', async () => withRequestCache(async () => (await import('../lib/card-frames')).framesDue(12)))
    if (urls.length) await step.sendEvent('frames', urls.map(url => ({ name: 'video/frames', data: { url } })))
    return { sent: urls.length }
  },
)

/**
 * THE CARDS' FILES BEFORE THEIR FOLDERS, FILED (card-upload.ts backfillPlan / backfillFile; the owner, 22 Oct 2026:
 * "merge all existing ones to the folders correctly"). One card per run, the folders made first, then one file per
 * step — a step is one file streamed from our storage into V{n}, so a retry repeats one file, never the card. A NEW
 * function — re-sync after deploying it (trap 5b).
 */
export const driveCardBackfill = inngest.createFunction(
  { id: 'drive-card-backfill', name: 'Editor: file existing card files into their Drive folders', triggers: [{ event: 'drive/card.backfill' }], retries: 2, concurrency: { limit: 2 } },
  async ({ event, step }) => {
    const itemId = String((event.data as { item_id?: unknown })?.item_id ?? '')
    if (!itemId) return { skipped: 'no card' }
    const plan = await step.run('folders', async () => {
      const { backfillPlan } = await import('../lib/card-upload')
      const r = await backfillPlan(itemId)
      if (!r.ok) throw new Error(r.error)
      return { files: r.files, pulls: r.pulls }
    })
    const out: { file: string; drive_id: string | null; skipped?: string; error?: string }[] = []
    // the videos the card's Drive link held too, into V{n}/{the folders they sat in}
    for (const key of plan.pulls) {
      out.push(await step.run(`pull-${key}`, async () => {
        const { backfillPullFile } = await import('../lib/card-upload')
        const r = await backfillPullFile(itemId, key)
        if (!r.ok) throw new Error(r.error)
        return { file: key, drive_id: r.drive_id, ...(r.skipped ? { skipped: r.skipped } : {}) }
      }))
    }
    for (const fileId of plan.files) {
      out.push(await step.run(`file-${fileId}`, async () => {
        const { backfillFile } = await import('../lib/card-upload')
        const r = await backfillFile(itemId, fileId)
        if (!r.ok) throw new Error(r.error)
        return { file: fileId, drive_id: r.drive_id, ...(r.skipped ? { skipped: r.skipped } : {}) }
      }))
    }
    return { card: itemId, files: out.length, filed: out.filter(x => x.drive_id && !x.skipped).length }
  },
)

export const driveScanFile = inngest.createFunction(
  // three at a time, but one at a time per card: the first scan measures the card's videos, the rest reuse them
  { id: 'drive-scan-file', name: 'Editor preview: AI scan of a new Drive file', triggers: [{ event: 'drive/scan.file' }], retries: 1, concurrency: [{ limit: 3 }, { limit: 1, key: 'event.data.item_id' }] },
  async ({ event, step }) => {
    const id = String((event.data as { seen_id?: unknown })?.seen_id ?? '')
    if (!id) return { skipped: 'no seen_id' }
    const started = await step.run('start', async () => (await import('../lib/drive-scan-ai')).startScan(id))
    if (!started.go || !started.itemId) return started
    const itemId = started.itemId
    // each measure is its own step: a 4K video read over the network can take a minute, and five of them never fit
    // in one (live, 21 Oct 2026)
    const fresh = await step.run('measure-new', async () => withRequestCache(async () => (await import('../lib/drive-scan-ai')).measureNewFile(id)))
    if (!fresh.ok) return { failed: 'the new file could not be measured' }
    const urls = await step.run('card-videos', async () => (await import('../lib/drive-scan-ai')).cardVideoUrls(itemId, id))
    for (let i = 0; i < urls.length; i++) {
      await step.run(`measure-card-${i}`, async () => withRequestCache(async () => (await import('../lib/drive-scan-ai')).measureCardVideo(urls[i].url, urls[i].key)))
    }
    const decided = await step.run('decide', async () => withRequestCache(async () => (await import('../lib/drive-scan-ai')).decideScan(id)))
    // the last scan on a card: any file scanned before its siblings were measured is scanned again, so every file on
    // the card is judged against the same set (the owner, 21 Oct 2026: "why are the comparison inconsistent?")
    const again = await step.run('again', async () => withRequestCache(async () => (await import('../lib/drive-scan-ai')).staleScans(itemId)))
    if (again.length) await step.sendEvent('scan-again', again.map(seen_id => ({ name: 'drive/scan.file', data: { seen_id, item_id: itemId } })))
    return { ...decided, again: again.length }
  },
)

/**
 * THE INBOX RE-CHECK (the owner, 6 Nov 2026: "not a stale copy"). Every 10 minutes, for clients someone had open in
 * the last 3 hours only: each account's newest conversations, and the saved comments of posts that are behind,
 * read from Zernio and laid over the copy. Catches what no webhook says (a Facebook unsend, a deleted comment, a
 * missed delivery). Gentle on Zernio: one call at a time, ~3 a second, at most 8 clients a run.
 */
export const inboxRecheck = inngest.createFunction(
  {
    id: 'inbox-recheck',
    name: 'Re-check the Inbox copy',
    triggers: [{ cron: '*/10 * * * *' }],
    retries: 0,
    concurrency: { limit: 1 },
  },
  async ({ step }) => step.run('recheck', async () => withRequestCache(async () => {
    const { recheckRecentClients } = await import('../lib/inbox-copy')
    return recheckRecentClients()
  }))
)

export const functions = [
  docsHistoryPrune,
  inboxRecheck,
  milanoteMediaCopy,
  acquisitionAgent,
  acquisitionDm,
  acquisitionResearch,
  dueReminders,
  todoOverdueReminders,
  shootBriefLate,
  editorSopNudges,
  accountHealthDaily,
  driveMirrorFile,
  scanInboxScheduled,
  scanMailbox,
  leadsReportScheduled,
  scanInboxOnDemand,
  publishDispatcher,
  publishPost,
  postAnalyticsRefresh,
  postAnalyticsFirstFetch,
  asanaReconcile,
  brandScan,
  intakeEnrich,
  mediaEncode,
  mediaEncodeFinished,
  encodeSweep,
  drivePullFolder,
  driveScanWatch,
  driveScanFile,
  driveCardBackfill,
  videoStoryboard,
  videoFrames,
  videoFramesDue,
  audienceSnapshot,
  metaIgTokenRefresh,
]

