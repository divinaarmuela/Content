// Parses every `create table` in docs/schema-history/*.sql and writes
// lib/db-types.ts. Later `alter table … add column` statements are folded
// in. The SQL is history now — Postgres/Supabase is gone and RTDB tables are
// created on first write — but the column shapes it recorded are still the
// source these generated interfaces come from. Run:
//   node scripts/gen-db-types.mjs
import fs from 'node:fs'
import path from 'node:path'

const SQL_DIR = 'docs/schema-history'
const OUT = 'lib/db-types.ts'
const SKIP = new Set(['public']) // false positive from "create table public.x" forms

const PG_TO_TS = [
  [/^(uuid|text|varchar|character varying|citext|date|timestamptz|timestamp|time|inet)/i, 'string'],
  [/^(int|integer|bigint|smallint|numeric|decimal|real|double|float|serial)/i, 'number'],
  [/^(bool|boolean)/i, 'boolean'],
  [/^(jsonb|json)/i, 'unknown'],
  [/^text\[\]/i, 'string[]'],
  [/^uuid\[\]/i, 'string[]'],
]
function tsType(pg) {
  if (/\[\]\s*$/.test(pg)) return 'string[]'
  for (const [re, t] of PG_TO_TS) if (re.test(pg)) return t
  // Anything else unrecognised (e.g. a custom enum like item_status) is text
  // on the wire — only json/jsonb (handled above) should stay `unknown`.
  return 'string'
}
// json/jsonb columns need naming separately: the Realtime Database stores no
// empty object, so a column written as `{}` reads back missing. lib/db.ts and
// lib/db-client.ts put it back (null if nullable, else {}) using this list.
const isJson = pg => /^(jsonb|json)\b/i.test(pg.trim()) && !/\[\]\s*$/.test(pg)
// …and which of those held a JSON ARRAY (`default '[]'::jsonb`). Restoring one
// as `{}` would be worse than leaving it missing: `[...(row.docs ?? [])]`
// throws on a plain object, where it coped with undefined.
const isJsonArrayDefault = decl => /default\s*'\s*\[/i.test(decl)

const tables = new Map() // name -> Map(col -> {type, nullable})
const updatedAt = new Set()

for (const f of fs.readdirSync(SQL_DIR).filter(f => f.endsWith('.sql'))) {
  const sql = fs.readFileSync(path.join(SQL_DIR, f), 'utf8').replace(/--[^\n]*/g, '')
  for (const m of sql.matchAll(/create table(?: if not exists)?\s+(?:public\.)?([a-z_]+)\s*\(([\s\S]*?)\);/gi)) {
    const [, name, body] = m
    if (SKIP.has(name)) continue
    const cols = tables.get(name) ?? new Map()
    for (const line of splitTopLevel(body)) {
      const t = line.trim()
      if (!t || /^(primary key|unique|constraint|check|foreign key)/i.test(t)) continue
      const cm = t.match(/^"?([a-z_]+)"?\s+([a-z_ \[\]]+(?:\([^)]*\))?)/i)
      if (!cm) continue
      const [, col, type] = cm
      const nullable = !/not null/i.test(t) && !/primary key/i.test(t)
      cols.set(col, { type: tsType(type.trim()), nullable, json: isJson(type), jsonArray: isJson(type) && isJsonArrayDefault(t) })
    }
    tables.set(name, cols)
  }
  for (const m of sql.matchAll(/alter table(?: if exists)?\s+(?:public\.)?([a-z_]+)\s+add column(?: if not exists)?\s+"?([a-z0-9_]+)"?\s+([a-z_ \[\]]+(?:\([^)]*\))?)([^;]*);/gi)) {
    const [, name, col, type, rest] = m
    const cols = tables.get(name) ?? new Map()
    cols.set(col, { type: tsType(type.trim()), nullable: !/not null/i.test(rest), json: isJson(type), jsonArray: isJson(type) && isJsonArrayDefault(type + rest) })
    tables.set(name, cols)
  }
  for (const m of sql.matchAll(/create trigger\s+[a-z_]+_updated_at\s+before update on\s+(?:public\.)?([a-z_]+)/gi)) updatedAt.add(m[1])
}

// Tables the code queries but no SQL ever created.
//   website        — the CMS singleton node
//   meta_ig_accounts, meta_ig_events — the agency's own Instagram Login (see below)
//   meta_fb_pages — the agency's own Facebook Page connection (see below)
//   portal_feeds — the one portal's copy of each account's posted feed (see below)
//   claim_locks    — one row per "exactly one winner" rule that spans rows
//                    (id = `<rule>__<key>`), compare-and-set by lib/db.ts's
//                    claim(). Never migrated: it holds no history.
//   booking_seats  — one row per (space, seat) holding the time ranges that
//                    seat is spoken for, so no-overlap is one atomic write.
//   social_posts   — ONE POST, and its own stage (the posting rebuild, 29 Sep
//                    2026: docs/posting-rebuild/SPEC.md §2.1 and
//                    OWNER_DECISIONS.md). `stage` is the only source of truth
//                    for where a post is; it is written only by
//                    app/lib/post-stage.ts, and its rules are
//                    app/lib/post-stage-core.ts. The edit card it came from
//                    (`source_item_id`) is a source of media and nothing
//                    more: the post never reads the card's status, and the
//                    card's approval never moves the post.
//   comment_automations — our record of each comment-to-DM automation, bound
//                    to ONE post (see its definition below).
//   post_versions  — a FROZEN copy of a post, append-only, id `<post>_v<n>`.
//   post_events    — every stage change, append-only, id `<post>_r<rev>`.
//   post_comments  — notes on a post: per file/slide or on the whole post,
//                    in the Team thread (default) or the Client thread.
//   schedule_notes — a short note pinned to a day and time on the Schedule
//                    calendar. Team-only; it never reaches a client or a
//                    provider.
const col = (type, nullable, json = false, jsonArray = false) => ({ type, nullable, json, jsonArray })
const GHOST_TABLES = {
  // DOCS (the owner, 21 Dec 2026: "a Notion-style workspace … exactly like Notion"), app/lib/docs-core.ts.
  // docs_pages — one row per page WITHOUT its content, so the sidebar tree is one small read; docs_bodies — the same
  // id: the BlockNote blocks, their plain-text copy for search, and the per-tab save counters (docs-autosave-core
  // acceptSave); docs_favourites — `<team user>__<page>`, a person's starred pages.
  docs_pages: [
    ['id', col('string', false)],
    ['parent_id', col('string', true)],
    ['sort_key', col('string', false)],
    ['title', col('string', false)],
    ['icon', col('string', true)],
    ['cover', col('string', true)],
    ['cover_y', col('number', true)],
    ['client_id', col('string', true)],
    ['full_width', col('boolean', false)],
    ['small_text', col('boolean', false)],
    ['created_by', col('string', false)],
    ['created_by_name', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_by', col('string', true)],
    ['updated_by_name', col('string', true)],
    ['updated_at', col('string', false)],
    ['archived_at', col('string', true)],
    // 'database' for a database page (stage 2, app/lib/docs-db-core.ts); null/missing = a normal page
    ['kind', col('string', true)],
  ],
  // docs_databases — one per database page, same id: its properties and saved views as ONE JSON string (RTDB drops
  // empty arrays/objects), changed one operation at a time inside claim() (docs-db-core applySchemaOp).
  docs_databases: [
    ['id', col('string', false)],
    ['schema_json', col('string', false)],
    ['rev', col('number', false)],
    ['updated_at', col('string', false)],
  ],
  // docs_rows — one per database row (every row is a page: its body is docs_bodies under the row id). values_json is
  // the property values; cell_seqs_json the per-cell save counters (docs-db-core mergeRowPatch), both JSON strings.
  docs_rows: [
    ['id', col('string', false)],
    ['database_id', col('string', false)],
    ['sort_key', col('string', false)],
    ['title', col('string', false)],
    ['icon', col('string', true)],
    ['values_json', col('string', false)],
    // the first picture in the row's body, for the gallery card (set when the body saves)
    ['cover', col('string', true)],
    ['cell_seqs_json', col('string', true)],
    ['created_by', col('string', false)],
    ['created_by_name', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_by', col('string', true)],
    ['updated_by_name', col('string', true)],
    ['updated_at', col('string', false)],
    ['archived_at', col('string', true)],
  ],
  docs_bodies: [
    ['id', col('string', false)],
    // the blocks as a JSON STRING: the Realtime Database drops empty arrays and objects (`children: []`,
    // `styles: {}`), and BlockNote needs them back exactly as written
    ['content_json', col('string', false)],
    ['plain_text', col('string', false)],
    ['links', col('string[]', true)],
    ['last_session', col('string', true)],
    ['last_seq', col('number', true)],
    ['saved_at', col('string', false)],
  ],
  docs_favourites: [
    ['id', col('string', false)],
    ['team_user_id', col('string', false)],
    ['page_id', col('string', false)],
    ['created_at', col('string', false)],
  ],
  // DOCS SHARED TO THE CLIENT PORTAL (stage 3, 21 Dec 2026, app/lib/docs-share-core.ts). docs_shares — id = the page id;
  // access 'view' | 'comment'; include_subpages lets the page's sub-pages through too. No row = not shared.
  // docs_comments — page-level (block_id null) or on words of one block (block_id + quote); parent_id null = a thread.
  // author_kind 'team' | 'client'; internal = a team-only note the client never sees.
  // FORMS (22 Dec 2026, the owner: "create this on the dashboard called forms … ready to share to anyone for submission …
  // there should be a database of answers"; app/lib/forms-core.ts). forms — one row per form; questions = Question[].
  forms: [
    ['id', col('string', false)],
    ['title', col('string', false)],
    ['description', col('string', true)],
    ['questions', col('unknown', true, true)],
    // the public link's secret: /f/<token>
    ['token', col('string', false)],
    // 'open' takes answers, 'closed' does not
    ['status', col('string', false)],
    // WHO HEARS ABOUT A NEW ANSWER (22 Dec 2026, the owner: "a setting on each form to see who will get notified"):
    // team user ids; unset = the person who made it
    ['notify_ids', col('unknown', true, true)],
    ['created_by', col('string', true)],
    ['created_by_name', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // form_responses — one row per submission; answers = { [question id]: { value, comment? } }
  form_responses: [
    ['id', col('string', false)],
    ['form_id', col('string', false)],
    ['answers', col('unknown', true, true)],
    ['submitted_at', col('string', false)],
  ],
  docs_shares: [
    ['id', col('string', false)],
    ['page_id', col('string', false)],
    ['client_id', col('string', false)],
    ['access', col('string', false)],
    ['include_subpages', col('boolean', false)],
    ['shared_by', col('string', true)],
    ['shared_by_name', col('string', true)],
    ['updated_at', col('string', false)],
  ],
  // docs_versions — page history (docs-history-core): one snapshot per editing session (same person, gaps < 10 min,
  // extended in place), or per title/icon/cover change, or per restore. content_json = the BlockNote blocks then.
  docs_versions: [
    ['id', col('string', false)],
    ['page_id', col('string', false)],
    ['at', col('string', false)],
    ['started_at', col('string', false)],
    ['actor_id', col('string', true)],
    ['actor_name', col('string', false)],
    ['reason', col('string', false)],
    ['title', col('string', true)],
    ['icon', col('string', true)],
    ['content_json', col('string', false)],
  ],
  // docs_activity — one line per thing done in Docs (docs-history-core ActivityKind): who, what, on which page, when.
  docs_activity: [
    ['id', col('string', false)],
    ['at', col('string', false)],
    ['actor_id', col('string', true)],
    ['actor_name', col('string', false)],
    ['kind', col('string', false)],
    ['page_id', col('string', true)],
    ['page_title', col('string', true)],
    ['detail', col('string', true)],
  ],
  docs_comments: [
    ['id', col('string', false)],
    ['page_id', col('string', false)],
    ['parent_id', col('string', true)],
    ['block_id', col('string', true)],
    ['quote', col('string', true)],
    ['body', col('string', false)],
    ['author_kind', col('string', false)],
    ['author_id', col('string', true)],
    ['author_name', col('string', false)],
    ['client_id', col('string', true)],
    ['internal', col('boolean', false)],
    ['resolved', col('boolean', false)],
    ['resolved_by_name', col('string', true)],
    ['client_key', col('string', true)],
    ['created_at', col('string', false)],
  ],
  // CLIENT EMAILS (the owner, 21 Dec 2026, app/lib/client-email-core.ts): a bulk email to MD Media's own clients.
  // email_campaigns — one row per email written and sent; email_sends — one row per (campaign, address), id
  // `<campaign>__<encoded address>`, claimed before the send so a retry never emails anyone twice;
  // email_optouts — one row per unsubscribed address, id = the encoded address.
  email_campaigns: [
    ['id', col('string', false)],
    ['created_at', col('string', false)],
    ['subject', col('string', false)],
    ['look', col('string', false)],
    ['content', col('unknown', false, true)],
    ['html', col('string', false)],
    ['sent_by', col('string', false)],
    ['sent_by_name', col('string', true)],
    ['sent_at', col('string', false)],
    ['total', col('number', false)],
    ['sent_count', col('number', false)],
    ['failed_count', col('number', false)],
    ['skipped_count', col('number', false)],
  ],
  email_sends: [
    ['id', col('string', false)],
    ['created_at', col('string', false)],
    ['campaign_id', col('string', false)],
    ['client_id', col('string', false)],
    ['client_name', col('string', false)],
    ['email', col('string', false)],
    ['status', col('string', false)],
    ['error', col('string', true)],
    ['sent_at', col('string', true)],
    // SMTP2GO's id for the message, and what its webhook later reported (client-email-events-core.ts)
    ['provider_id', col('string', true)],
    ['delivered_at', col('string', true)],
    ['opened_at', col('string', true)],
    ['open_count', col('number', true)],
    ['clicked_at', col('string', true)],
    ['click_count', col('number', true)],
    ['bounce', col('string', true)],
    ['bounce_reason', col('string', true)],
    ['spam_at', col('string', true)],
  ],
  // email_templates — a design kept for reuse (email-design-core.ts): theme + blocks, never HTML
  email_templates: [
    ['id', col('string', false)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['name', col('string', false)],
    ['design', col('unknown', false, true)],
    ['created_by', col('string', false)],
    ['created_by_name', col('string', true)],
  ],
  email_optouts: [
    ['id', col('string', false)],
    ['created_at', col('string', false)],
    ['email', col('string', false)],
    // link | bounce | spam | unsubscribe — why the address is never sent to again
    ['source', col('string', true)],
    ['reason', col('string', true)],
  ],
  // CLIENT DELIVERABLES (the owner, 17 Dec 2026, app/lib/deliverables-core.ts): what each client gets a month, one row
  // per client, id = client_id. The Clients page's Deliverables tab; everyone on the team reads, a super admin or the
  // client's account manager writes.
  // CLIENT DELIVERABLE FILES (the owner, 29 Dec 2026: "allow them to add deliverables in clients page as a file"):
  // the documents that record what a client gets or got, such as a campaign's Final Deliverables PDF. One row per file,
  // so two people uploading at once never overwrite each other. The bytes are in R2; the client's Deliverables tab
  // lists them. Everyone on the team reads; any super admin or account manager adds and removes.
  client_deliverable_files: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['name', col('string', false)],
    ['url', col('string', false)],
    ['size', col('number', true)],
    ['content_type', col('string', true)],
    ['uploaded_by', col('string', true)],
    ['uploaded_by_name', col('string', true)],
    ['uploaded_at', col('string', false)],
  ],
  client_deliverables: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['ads', col('boolean', true)],
    ['reels', col('number', true)],
    ['graphics', col('number', true)],
    ['stories', col('number', true)],
    ['blog', col('number', true)],
    ['linkedin', col('string', true)],
    ['assigned_to', col('string', true)],
    ['scheduler', col('string', true)],
    ['notes', col('string', true)],
    ['packages', col('unknown', true, true, true)],
    ['updated_by', col('string', true)],
    ['updated_at', col('string', true)],
  ],
  // TIKTOK, DIRECT (TikTok API for Business, Accounts API — 15 Dec 2026, app/lib/tiktok*.ts). ONE connection per
  // client: id = client_id. tokens_encrypted is the access + refresh token pair as JSON, encrypted with CREDENTIALS_KEY
  // (secret-box); it never leaves the server. The access token lasts a day and is renewed with the refresh token.
  tiktok_connections: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['open_id', col('string', false)],
    ['username', col('string', true)],
    ['display_name', col('string', true)],
    ['avatar_url', col('string', true)],
    ['tokens_encrypted', col('string', false)],
    ['access_expires_at', col('string', false)],
    ['refresh_expires_at', col('string', true)],
    ['scope', col('string', true)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', false)],
    ['last_error', col('string', true)],
  ],
  // TikTok webhook deliveries (comment.update, post.publish.*). Stored once by their own key, never acted on.
  tiktok_events: [
    ['id', col('string', false)],
    ['event', col('string', false)],
    ['open_id', col('string', true)],
    ['client_id', col('string', true)],
    ['content', col('unknown', false, true, false)],
    ['occurred_at', col('string', true)],
    ['received_at', col('string', false)],
  ],
  // MD APP (Meta "MD App", Instagram API with Unified Login, 6 Nov 2026 — app/lib/md-app*.ts, docs/MD_APP_SETUP.md).
  // ONE connection per client: id = client_id. The Business Integration System User token is encrypted with
  // CREDENTIALS_KEY (secret-box) and never leaves the server. use_md_app is THE switch (default false = Zernio).
  md_app_connections: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['business_id', col('string', true)],
    ['token_encrypted', col('string', false)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', false)],
    ['active', col('boolean', false)],
    ['use_md_app', col('boolean', false)],
    ['last_error', col('string', true)],
  ],
  // MD APP ADS (9 Nov 2026 — app/lib/md-app-ads*.ts). One row per client, id = client_id. A USER access token from
  // Facebook Login for Business's ads configuration (MD_APP_ADS_CONFIG_ID), long-lived, encrypted with CREDENTIALS_KEY.
  // Before App Review only a person with a role on MD App gets ads_read / ads_management on it (Meta "Standard access").
  // test_campaign_ids: the PAUSED campaigns this app created — the only ones it will ever delete.
  md_app_ads: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['token_encrypted', col('string', false)],
    ['fb_user_name', col('string', true)],
    ['granted', col('unknown', true, true, false)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', false)],
    ['expires_at', col('string', true)],
    ['ad_account_id', col('string', true)],
    ['test_campaign_ids', col('unknown', true, true, false)],
    // true when Meta's reviewer login connected (9 Nov 2026): their own test ad accounts are listed, not only ours
    ['all_accounts', col('boolean', true)],
  ],
  // What the client's system user was assigned: id = "<client_id>__<kind>__<asset_id>" (md-app-core assetRowId).
  // picked = a super admin said it belongs to this client. Page tokens are never stored.
  md_app_assets: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['kind', col('string', false)],
    ['asset_id', col('string', false)],
    ['name', col('string', true)],
    ['picked', col('boolean', false)],
    ['seen_at', col('string', false)],
  ],
  // MD App webhook deliveries, kept apart from every Zernio/old-app table. Stored, never acted on.
  md_app_events: [
    ['id', col('string', false)],
    ['object', col('string', false)],
    ['account_id', col('string', false)],
    ['client_id', col('string', true)],
    ['field', col('string', false)],
    ['payload', col('unknown', false, true, false)],
    ['occurred_at', col('string', true)],
    ['received_at', col('string', false)],
  ],
  // One MD App publish: the never-twice guard. sending_at is written (by claim) BEFORE the one publishing call.
  md_app_publishes: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['network', col('string', false)],
    ['account_id', col('string', false)],
    ['request', col('unknown', false, true, false)],
    ['container_id', col('string', true)],
    ['sending_at', col('string', true)],
    ['post_id', col('string', true)],
    ['published_at', col('string', true)],
    ['error', col('string', true)],
    ['created_at', col('string', false)],
  ],
  website: [['id', col('string', false)]],
  claim_locks: [['id', col('string', false)]],
  booking_seats: [['id', col('string', false)]],
  social_posts: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    // LEGACY NAME for `source_item_id`, kept until the migration (P8) finishes
    ['item_id', col('string', false)],
    // a draft dragged onto the calendar before graphics are chosen has no
    // version yet; eligibility() is what refuses to SEND such a post
    ['version_id', col('string', true)],
    ['version_number', col('number', true)],
    // THE WORKING COPY: slides, per_channel (per_channel[account].slides is a
    //   network's own pictures — Instagram's ten beside LinkedIn's fourteen),
    //   channels, caption, scheduled_for. Editable only in `draft`, and its time
    //   only in `ready`. What a reviewer or the client sees is post_versions.
    ['slides', col('unknown', false, true, true)],
    ['caption', col('string', true)],
    ['per_channel', col('unknown', false, true, false)],
    ['channels', col('unknown', false, true, true)],
    ['scheduled_for', col('string', true)],
    ['timezone', col('string', false)],
    // LEGACY (marked L below) — read only by the migration (P8), and removed by its
    //   --drop-legacy pass. Nothing new reads or writes them: `status` was a second
    //   answer to where a post is, and `approval_mode` recorded a route the post often
    //   never took. Kept in their old places so the column order does not move.
    ['status', col('string', false)],                          // L
    ['publish_job_ids', col('unknown', false, true, true)],    // L → booking.job_ids
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['sent_at', col('string', true)],                          // L
    ['approved_at', col('string', true)],                      // L
    ['approved_by', col('string', true)],                      // L
    ['approval_mode', col('string', true)],                    // L
    ['note', col('string', true)],
    // ── the stage (SPEC §2.1; the rules are app/lib/post-stage-core.ts) ──
    //   stage          draft | quality_check | with_client | ready | booked | posted | cancelled.
    //                  Nullable only until the migration has run: a row without one is not shown.
    //   rev            bumped on every write; every claim checks it
    //   stage_at       when the post entered this stage — the "since" on a card
    //   draft_version  the number the working copy gets when it is next frozen (starts at 1)
    //   sent_version   the frozen version with the quality check or the client, or the one approved
    //   approval_steps 'team' | 'team_then_client' for THIS post; null = the client's default
    //                  (clients.client_approval_required: true means team then client)
    //   approval       {version, by, hat, on_behalf_of_client, agreed_via, note, at,
    //                   skipped_check?: true, without_client?: true} — the last two only on a super
    //                   admin's Schedule it (booked without the quality check, 29 Sep 2026)
    //   qc_pass        {version, by, at}
    //   changes_asked  {version, by, who: 'client'|'team', to, note, at} — `to` is a named person
    //   client_send    {version, at, to[], via: 'email'|'link', approve_by, for_time} — only once
    //                  something reached the client; cleared by any move out of with_client
    //   last_client_send  the last client_send, kept after it is cleared (the portal's history)
    //   booking        {job_ids[], pending, at, for_time}
    //   outcomes       {[platform]: {status: published|failed|duplicate|scheduled, url, at, error}}
    //   problem        a plain sentence: why it came back from booked, what did not go out
    //   cancelled      {by, at, from_stage, reason}
    //   assigned_to    the one person who has to act next, when it is one person
    //   source_item_id the edit card the media came from — informational only
    //   source_deleted that card was deleted; the post stays visible
    //   sending        {token, action, by, at} — a send to the client in flight (review fix, 29 Sep
    //                  2026). Claimed BEFORE the email goes and cleared by the claim that moves the
    //                  post, so an email only ever goes for a post that holds the send; while it is
    //                  fresh (3 minutes) every other move is refused
    ['stage', col('string', true)],
    ['rev', col('number', true)],
    ['stage_at', col('string', true)],
    ['draft_version', col('number', true)],
    ['sent_version', col('number', true)],
    ['approval_steps', col('string', true)],
    ['approval', col('unknown', true, true)],
    ['qc_pass', col('unknown', true, true)],
    ['changes_asked', col('unknown', true, true)],
    ['client_send', col('unknown', true, true)],
    ['last_client_send', col('unknown', true, true)],
    ['booking', col('unknown', true, true)],
    ['outcomes', col('unknown', true, true)],
    ['problem', col('string', true)],
    ['cancelled', col('unknown', true, true)],
    ['assigned_to', col('string', true)],
    ['source_item_id', col('string', true)],
    ['source_deleted', col('boolean', true)],
    ['sending', col('unknown', true, true)],
    //   automation     the post's comment-to-DM automation, set up WHILE SCHEDULING (the owner, 29 Sep
    //                  2026, "ManyChat-style"): {on, keywords[], dm_message, button_title, link,
    //                  comment_reply}. Part of the working copy and frozen with it, like the caption;
    //                  made at Zernio when the post is booked (app/lib/comment-automation.ts), bound to
    //                  THIS post only. Rules: app/lib/comment-automation-core.ts readPostAutomation.
    ['automation', col('unknown', true, true)],
    //   batch          ONE OF A CARD'S POSTS (the owner, 1 Oct 2026: "the posting side gets THE CARD ITSELF, as a
    //                  batch"): {key: '<item>_v<round>', item_id, round, index, total, title} — set when the
    //                  hand-over makes one draft per approved file (app/lib/post-batch.ts). Post approval groups
    //                  the posts sharing a key ("WALK TEST · 8 posts"); `title` is "WALK TEST · 1 of 8". Null on
    //                  every other post. Rules: app/lib/post-batch-core.ts.
    ['batch', col('unknown', true, true)],
    // ── ONE PORTAL (docs/ONE_PORTAL_SPEC.md, 2 Oct 2026) — read only when clients.portal_one is on ──
    //   if_no_answer   'post' | 'wait' — the team's choice for a booked post the client has not approved
    //                  (null = 'post'). 'wait' comes off the schedule 15 min before its time.
    //   client_review  {version, verdict: 'approved'|'not_approved', note, by, at} — the client's word on a
    //                  BOOKED post. Separate from `approval` (the team's pass, which booking needs).
    //   review_asked   {version, at, by} — Send the preview / Share with client asked them to look
    //   client_reviews the history of every answer (two people may answer; the latest wins)
    ['if_no_answer', col('string', true)],
    ['client_review', col('unknown', true, true)],
    ['review_asked', col('unknown', true, true)],
    ['client_reviews', col('unknown', true, true, true)],
    // ── ONE ANSWER PER PLATFORM (the owner, 1 Dec 2026; app/lib/one-portal-core.ts) ──
    //   client_review_by  {<channel id>: {version, verdict: 'approved', note, by, at}} — the platforms the client
    //                     has approved one by one. Every platform approved = `client_review` approved, as before.
    //   split_from        the post this one left, when the client's answer for some platforms made it its own post
    ['client_review_by', col('unknown', true, true)],
    ['split_from', col('string', true)],
  ],
  // post_versions — A FROZEN POST (SPEC §2.2). Written once, never changed:
  //   id `<post_id>_v<n>`, claimed against a null current so the first writer
  //   wins. A deep copy of the working copy at the moment it was sent to the
  //   quality check or the client, or re-timed. File URLs are our own stored
  //   copies, never a Drive link. `from_migration`: frozen by the migration,
  //   not at a send — the portal says "Sent before versions were kept".
  post_versions: [
    ['id', col('string', false)],
    ['post_id', col('string', false)],
    ['client_id', col('string', false)],
    ['n', col('number', false)],
    ['slides', col('unknown', false, true, true)],
    ['per_channel', col('unknown', false, true, false)],
    ['channels', col('unknown', false, true, true)],
    ['caption', col('string', true)],
    ['scheduled_for', col('string', true)],
    ['timezone', col('string', false)],
    ['frozen_for', col('string', false)],   // quality_check | client | retime | migration
    ['frozen_by', col('string', true)],
    ['frozen_at', col('string', false)],
    ['from_migration', col('boolean', true)],
    ['automation', col('unknown', true, true)],   // frozen with the rest (social_posts.automation)
  ],
  // post_events — EVERY STAGE CHANGE, append-only (SPEC §2.3). id
  //   `<post_id>_r<rev>`: one event per rev, so a retried write cannot log
  //   twice. History, "who asked" and the audit read from here, not from
  //   workflow_activity.
  post_events: [
    ['id', col('string', false)],
    ['post_id', col('string', false)],
    ['client_id', col('string', false)],
    ['rev', col('number', false)],
    ['from', col('string', true)],
    ['to', col('string', true)],
    ['action', col('string', false)],
    ['actor_id', col('string', true)],
    ['hat', col('string', true)],
    ['on_behalf_of_client', col('boolean', true)],
    ['version', col('number', true)],
    ['note', col('string', true)],
    ['at', col('string', false)],
  ],
  // post_comments — NOTES ON A POST (SPEC §2.4, the owner: "comment is per
  //   file"). Pinned to one file of one version (`file_url`, with the slide's
  //   place at the time in `slide_index`), or to the whole post when both are
  //   null. `visibility`: 'team' (the default, never shown to the client) or
  //   'client'. A change asked for names who makes it (`assigned_to`). Never
  //   read from item_comments, which belong to the edit.
  post_comments: [
    ['id', col('string', false)],
    ['post_id', col('string', false)],
    ['client_id', col('string', false)],
    ['version', col('number', true)],
    ['file_url', col('string', true)],
    ['slide_index', col('number', true)],
    ['visibility', col('string', false)],   // team | client
    ['author_id', col('string', true)],
    ['author_name', col('string', false)],
    ['author_role', col('string', false)],  // client | scheduler | general | quality_checker | account_manager | super_admin
    ['body', col('string', false)],
    ['assigned_to', col('string', true)],
    ['resolved_at', col('string', true)],
    ['resolved_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // todos — one thing for one person to do (17 Sep 2026, the owner: "a to-dos
  //   page for every role"). Who sees which row is decided in
  //   app/lib/todo-core.ts: a super admin all, everyone else what they hold
  //   (owner_id) or wrote (created_by). `files` is a list of {url, name,
  //   mime, size} in our own storage.
  // team_boards — THE TEAM'S OWN CANVASES (the owner, 21 Sep 2026: "a boards
  //   page, simply for internal, like the board in the shoot brief"). One row
  //   per board; `canvas_cards` is the same card list a shoot's plan canvas
  //   keeps on `batches.canvas_cards` (app/lib/batch-brief-core.ts), merged by
  //   per-card ops inside a claim. No client, no shoot, no approvals. Rules in
  //   app/lib/team-board-core.ts.
  team_boards: [
    ['id', col('string', false)],
    ['name', col('string', false)],
    // WHICH CLIENT THE BOARD IS FOR (the owner, 22 Sep 2026: "allow to edit /
    //   add to which client — so it will show the client's name"). Null = the
    //   team's own, internal board. Set when made, changed later; a manager's.
    ['client_id', col('string', true)],
    // THE BOARD GOES THROUGH THE QUALITY CHECK AND IS APPROVED (the owner,
    //   22 Sep 2026: "ensure it goes through the quality check stage and
    //   approved"): draft → quality_check → approved, or back with a note
    //   (changes_requested). Absent = draft. An edit to an approved board
    //   returns it to draft. Rules in app/lib/team-board-core.ts.
    ['status', col('string', true)],
    ['submitted_by', col('string', true)],
    ['submitted_at', col('string', true)],
    ['reviewed_by', col('string', true)],
    ['reviewed_at', col('string', true)],
    ['review_note', col('string', true)],
    ['canvas_cards', col('unknown', true, true)],
    // SHOWN TO THE CLIENT (the owner, 22 Sep 2026: "when we show to client,
    //   can they leave comments"): a manager's switch, on when the client link
    //   is copied. Until then the client's page for the board is not found.
    ['shared_with_client', col('boolean', true)],
    ['client_shared_at', col('string', true)],
    ['client_shared_by', col('string', true)],
    ['created_by', col('string', true)],
    ['updated_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    //   board_type  — what the board is for (docs/MILANOTE_MERGE.md, 20 Oct 2026): shoot | inspo | strategy |
    //                 monthly | other; the Boards page filters by it. Absent = other.
    //   milanote_id — the Milanote board it was brought from; the import re-runs without doubling it
    ['board_type', col('string', true)],
    ['milanote_id', col('string', true)],
    //   archived_at / archived_by — put away (20 Oct 2026, docs/schema-history/archive.sql): off the Boards list and
    //                 the client's portal, nothing deleted
    ['archived_at', col('string', true)],
    ['archived_by', col('string', true)],
    //   icon_url / hex — the board's own look, from Milanote (20 Oct 2026): its icon or cover, its colour; the
    //                 Boards page draws them on the tile
    ['icon_url', col('string', true)],
    ['hex', col('string', true)],
  ],
  // milanote_media — EVERY MILANOTE IMAGE AND FILE, COPIED INTO OUR STORAGE (20 Oct 2026, docs/MILANOTE_MERGE.md).
  //   One row per file, written by scripts/milanote-media-rows.mjs from the snapshot; the `milanote-media-copy`
  //   Inngest job takes rows still `todo`, downloads `src` from Milanote (read only), stores it in R2 with the
  //   live app's own keys and writes `url`. Milanote's links die with the account; ours do not. `id` is the Milanote element + kind.
  milanote_media: [
    ['id', col('string', false)],
    ['src', col('string', false)],
    ['name', col('string', false)],
    ['mime', col('string', true)],
    ['size', col('number', true)],
    ['url', col('string', true)],
    ['status', col('string', false)],      // todo | copying | done | failed
    ['attempts', col('number', false)],
    ['error', col('string', true)],
    ['updated_at', col('string', false)],
  ],
  // team_board_comments — COMMENTS ON A TEAM BOARD'S CARDS (the owner, 22 Sep
  //   2026: "internal comments … like tagging" and the client's, "like how we
  //   do for shoot briefs"). The shape of batch_comments, on a board: every
  //   row is pinned to ONE card (card_id); a team member's "@Name" sets
  //   assigned_to and it stays open until resolved; the client writes the same
  //   rows from their portal page. Rules in app/lib/team-board-comments-core.ts.
  team_board_comments: [
    ['id', col('string', false)],
    ['board_id', col('string', false)],
    ['author_id', col('string', true)],
    ['body', col('string', false)],
    ['card_id', col('string', true)],
    // ON THE CARD'S OWN WORDS (29 Oct 2026, "same goes for boards"): `card:<id>` and the words selected, and a reply's
    // first comment — the shape batch_comments has for the shoot plan (plan-comments-core.ts)
    ['anchor_part', col('string', true)],
    ['anchor_quote', col('string', true)],
    ['parent_id', col('string', true)],
    ['assigned_to', col('string', true)],
    ['resolved', col('boolean', true)],
    ['created_at', col('string', false)],
  ],
  // prospects / prospect_events — THE ACQUISITION SYSTEM (the blueprint read
  //   21 Sep 2026; rules in app/lib/acquisition-core.ts). A prospect is one
  //   business on the road from research to handoff; an event is one thing
  //   that happened to it, with the blueprint's points — the score is their
  //   sum. Beside the live `leads` pipeline, touching none of it.
  prospects: [
    ['id', col('string', false)],
    ['business', col('string', false)],
    // FROM AN INBOUND LEAD (22 Sep 2026): the `leads` row this prospect was brought in from, so a lead
    //   enters the system once (acq-inbound-core.ts). Null for a researched target.
    ['lead_id', col('string', true)],
    ['tier', col('number', true)],
    ['industry', col('string', true)],
    ['website', col('string', true)],
    ['instagram', col('string', true)],
    ['linkedin', col('string', true)],
    ['contact_name', col('string', true)],
    ['contact_role', col('string', true)],
    ['email', col('string', true)],
    ['phone', col('string', true)],
    ['source', col('string', true)],
    ['source_detail', col('string', true)],
    ['stage', col('string', true)],
    ['stage_entered_at', col('string', true)],
    ['owner_id', col('string', true)],
    ['added_by', col('string', true)],
    ['audit_angle', col('string', true)],
    ['loom_url', col('string', true)],
    ['post_url', col('string', true)],
    ['cta_url', col('string', true)],
    ['outreach_at', col('string', true)],
    ['outreach_channel', col('string', true)],
    ['outreach_by', col('string', true)],
    ['replied_at', col('string', true)],
    ['call_at', col('string', true)],
    ['call_notes', col('string', true)],
    ['proposal_url', col('string', true)],
    ['proposal_sent_at', col('string', true)],
    ['deal_value', col('number', true)],
    ['invoice_ref', col('string', true)],
    ['deposit_amount', col('number', true)],
    ['deposit_sent_at', col('string', true)],
    ['deposit_paid_at', col('string', true)],
    ['contract_url', col('string', true)],
    ['signed_at', col('string', true)],
    ['client_id', col('string', true)],
    ['next_action', col('string', true)],
    ['next_action_at', col('string', true)],
    ['not_now_at', col('string', true)],
    ['reopen_at', col('string', true)],
    ['dormant_at', col('string', true)],
    ['notes', col('string', true)],
    ['created_at', col('string', true)],
    ['updated_at', col('string', true)],
    ['agent_checked_at', col('string', true)],
    ['weakness_tags', col('unknown', true, true)],
  ],
  prospect_events: [
    ['id', col('string', false)],
    ['prospect_id', col('string', false)],
    ['kind', col('string', false)],
    ['at', col('string', false)],
    ['by', col('string', true)],
    ['source', col('string', true)],
    ['detail', col('string', true)],
    ['points', col('number', true)],
    ['confirmed', col('boolean', true)],
    //   the agent's findings (21 Sep 2026): what it read, how sure it was, and a person's 'not this'
    ['evidence_id', col('string', true)],
    ['confidence', col('number', true)],
    ['dismissed_at', col('string', true)],
    ['dismissed_by', col('string', true)],
  ],
  todos: [
    ['id', col('string', false)],
    //   todos.prospect_id — a reminder the acquisition system made (21 Sep 2026)
    ['prospect_id', col('string', true)],
    ['title', col('string', false)],
    ['note', col('string', true)],
    ['status', col('string', false)],
    ['due_date', col('string', true)],
    //   start_date — Asana's 'Add start date' (Abby, 30 Oct 2026): from this day to the due date, a window to do it in
    ['start_date', col('string', true)],
    ['owner_id', col('string', true)],
    //   assignee_ids — everyone it is for, owner_id first (the owner, 2 Dec 2026: "assigned allow more than one")
    ['assignee_ids', col('unknown', true, true)],
    ['created_by', col('string', true)],
    ['client_id', col('string', true)],
    ['files', col('unknown', true, true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['done_at', col('string', true)],
    ['done_by', col('string', true)],
    // ASANA'S MY TASKS (the owner, 18 Oct 2026: "identical ui from asana … everything"):
    //   parent_id — a subtask's to-do; null on a top-level one
    //   followers — collaborators: people told about every comment and change
    //   likes     — who gave it a thumbs-up
    ['parent_id', col('string', true)],
    ['followers', col('unknown', true, true)],
    ['likes', col('unknown', true, true)],
    //   section_id - the holder's own section (todo_sections); null = the date sections
    //   position   - order inside a section, smaller first (drag to reorder)
    //   blocked_by - dependencies: to-dos that must be done first
    ['section_id', col('string', true)],
    ['position', col('number', true)],
    ['blocked_by', col('unknown', true, true)],
    //   asana_gid — the Asana task this was copied from (scripts/import-asana-todos.mjs, 18 Oct 2026); re-running skips it
    ['asana_gid', col('string', true)],
    //   repeat    — Asana's "Repeats" (todo-repeat-core, 20 Oct 2026): ticking it done makes the next one
    //   repeat_of — the to-do this one came after, when a repeat made it
    ['repeat', col('unknown', true, true)],
    ['repeat_of', col('string', true)],
    //   fields — its custom fields' values, { <todo_fields id>: <value> } (Asana's custom columns, 20 Oct 2026)
    //   project_section_id — its section on its client's project board (todo_project_sections; Asana's columns)
    ['fields', col('unknown', true, true)],
    ['project_section_id', col('string', true)],
  ],
  // todo_fields — CUSTOM FIELDS ON TO-DOS (the owner, 20 Oct 2026: "asana has custom names of the columns … add this
  //   as a feature"; Asana's Priority, Task Progress and Service Line, copied with their options and colours). One
  //   row per field; type select | text | number | date; options [{ id, name, colour }] for a select.
  todo_fields: [
    ['id', col('string', false)],
    ['name', col('string', false)],
    ['type', col('string', false)],
    ['options', col('unknown', true, true)],
    ['position', col('number', true)],
    ['asana_gid', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // todo_project_sections — A CLIENT PROJECT'S OWN SECTIONS (Asana's board columns: "Core Deliverables", "Editing
  //   Queu", "Done" …, copied by name and order from each Asana project, 20 Oct 2026). One row per section.
  todo_project_sections: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['name', col('string', false)],
    ['position', col('number', true)],
    ['asana_gid', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // todo_projects — THE AGENCY'S OWN PROJECTS (29 Oct 2026: Asana's "- Team Operations", "- Tech Team" … had nowhere
  //   to go — To-dos' projects were clients only). A to-do on one carries the project's id in client_id, so its
  //   sections, its board and its filter are a client project's; member_ids is who sees it (with every super admin).
  // todo_project_stars — A PERSON'S STARRED PROJECTS (Abby, 29 Oct 2026: "can we add a Star? … favorite the project board so
  //   it comes up on top"). One row per person and project, id `<team_user_id>__<project_id>`; a project id is a client's
  //   or one of the agency's own (todo_projects).
  todo_project_stars: [
    ['id', col('string', false)],
    ['team_user_id', col('string', false)],
    ['project_id', col('string', false)],
    ['created_at', col('string', false)],
  ],
  todo_projects: [
    ['id', col('string', false)],
    ['name', col('string', false)],
    ['colour', col('string', true)],
    ['member_ids', col('unknown', true, true)],
    //   private — ONLY ITS MEMBERS SEE IT (the owner, 30 Oct 2026, of "- Team Operations": "make sure it can be seen by
    //   that 3 only"): no super admin sees it for being one; whoever a task is assigned to, made it or follows it
    //   still sees that task
    ['private', col('boolean', true)],
    ['asana_gid', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // todo_sections - a person's own sections on My to-dos (Asana's "Add section",
  //   18 Oct 2026). One row per section; owner_id is whose list it is.
  todo_sections: [
    ['id', col('string', false)],
    ['owner_id', col('string', false)],
    ['name', col('string', false)],
    ['position', col('number', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // todo_comments — the comment feed under a to-do (18 Oct 2026). "@Name" in
  //   the body tags a person (mention-core); `mentions` is what the server
  //   resolved. Rules in app/lib/todo-core.ts.
  todo_comments: [
    ['id', col('string', false)],
    ['todo_id', col('string', false)],
    ['author_id', col('string', true)],
    ['body', col('string', false)],
    ['mentions', col('unknown', true, true)],
    ['likes', col('unknown', true, true)],
    // set only when its writer changes the text (a like also moves updated_at)
    ['edited_at', col('string', true)],
    // the Asana comment this was copied from, when it was (scripts/import-asana-todos.mjs)
    ['asana_gid', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // content_tracker — THE CONTENT TRACKER'S OWN COLUMNS (the owner, 20 Oct 2026, the team's Google sheet: "Client
  //   Name, Required # Graphics, Scheduled Graphics, Required Deliverable # Reels, # of Scheduled Reels, # of
  //   Scheduled Stories, Scheduled Until, LinkedIn, Status, Needed, Notes, Responsible, In Asana"). One row per
  //   client per month, id `<client_id>__<YYYY-MM>`; the scheduled counts are read live, only what a person
  //   types is kept here (app/lib/content-tracker-core.ts).
  content_tracker: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['month', col('string', false)],
    ['required_graphics', col('number', true)],
    ['required_reels', col('number', true)],
    ['notes', col('string', true)],
    ['responsible', col('string', true)],
    ['in_asana', col('boolean', true)],
    ['updated_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  schedule_notes: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['at', col('string', false)],
    ['text', col('string', false)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // drive_uploads — one in-flight upload started by a person on the Files
  //   page. The bytes are on somebody's laptop, so they arrive a slice at a
  //   time and each slice is a separate request; something has to remember the
  //   Google resumable session URI between them. It is kept HERE, on the
  //   server, and never handed to the browser: the browser holds `id` and
  //   nothing else, so a session cannot be replayed by anyone who is not
  //   signed in. The row is finished (or abandoned) the moment Drive returns a
  //   file id, and carries no bytes of its own.
  drive_uploads: [
    ['id', col('string', false)],
    ['upload_uri', col('string', false)],
    ['name', col('string', false)],
    ['parent_id', col('string', false)],
    ['mime_type', col('string', true)],
    ['size', col('number', true)],
    ['received', col('number', false)],
    ['client_id', col('string', true)],
    ['status', col('string', false)],       // open | done | failed
    ['drive_file_id', col('string', true)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    // a card upload (the owner, 22 Oct 2026: uploads go straight into the card's Drive folder): which card and version
    // it is for, and — once our playable copy is made — the file it became on the card
    ['purpose', col('string', true)],       // 'card' | null (the Files page)
    ['item_id', col('string', true)],
    ['version', col('number', true)],
    ['copied_at', col('string', true)],
    ['final_file_id', col('string', true)],
    ['error', col('string', true)],
    // the piece (asset id) on the card this file is the new version of — picked with Replace; null = a new file
    ['replaces', col('string', true)],
  ],
  // drive_pulls — A DRIVE FOLDER PULLED INTO OUR OWN STORAGE (the owner, 16
  //   Sep 2026: "I want a Drive link to be uploaded and it downloads it — a
  //   proper loading feature so we know how long it would take"). One row per
  //   folder (id = the folder id): the files it holds, how many bytes of each
  //   have landed in R2, and where the copies are. A read of Drive and a
  //   write to R2 only (trap 13). The page watches the row live for the bar.
  drive_pulls: [
    ['id', col('string', false)],
    ['folder_id', col('string', false)],
    ['folder_url', col('string', false)],
    ['kind', col('string', false)],          // batch | item
    ['scope_id', col('string', false)],
    //   purpose — WHAT THE LINK WAS: 'folder' (the footage or source working
    //     folder) or 'finished' (an edit handed in). The card page's version
    //     tabs are the 'finished' rows of the card (16 Sep 2026: "on the left
    //     there should be a Version 1 tab they can switch between — the folder
    //     to work from, and the submitted final edit"). Null on older rows.
    ['purpose', col('string', true)],
    ['status', col('string', false)],        // queued | listing | copying | done | failed | unreadable
    ['total_files', col('number', false)],
    ['total_bytes', col('number', false)],
    ['done_files', col('number', false)],
    ['done_bytes', col('number', false)],
    ['files', col('unknown', true, true)],
    ['error', col('string', true)],
    ['started_at', col('string', true)],
    ['finished_at', col('string', true)],
    ['requested_by', col('string', true)],
    //   cancelled_at — THE LINK WAS REPLACED WHILE THE FILES WERE STILL COMING
    //     (the owner, 16 Sep 2026: "when in the process I change the link, it
    //     cancels"). Stamped by drive-pull.cancelReplacedPull; every step of the
    //     job reads it and stops; cleared when the same folder is pulled again.
    ['cancelled_at', col('string', true)],
    //   only_ids / handin_id / version — A VERSION HANDED IN FROM DRIVE (30 Sep 2026, drive-handin-core.ts): the
    //     picked Drive file ids (the listing copies only these), the hand-in record on the card this copy settles
    //     (content_items.drive_handins[].id), and the card's version the copies are tagged with. Purpose 'handin'.
    ['only_ids', col('unknown', true, true)],
    ['handin_id', col('string', true)],
    ['version', col('number', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // encode_jobs — one request to the encoder (services/encoder) for a
  //   publish-grade copy of one video, for one channel. It exists so that
  //   "is a clean copy of this file being made?" has ONE answer that survives
  //   a deploy, a retry and a second person opening the composer: the row is
  //   claimed on `source_url + platform`, so two asks for the same copy are
  //   one encode, and a publish job waiting on a copy waits on this row
  //   rather than on a poll. `output_key` is the R2 key the finished copy was
  //   PUT to — the public URL is that key under the bucket's public base, so
  //   the URL is never stored twice and can never disagree with itself.
  encode_jobs: [
    ['id', col('string', false)],
    ['source_url', col('string', false)],
    ['platform', col('string', false)],
    // what the channel is posting this AS — reel, story, feed. Kept on the row
    // because a retry has to make the same copy the first ask asked for: a
    // sweep that re-asked with the kind forgotten silently rebuilt a measured
    // 10 Mbps job at the 2 Mbps blind fallback, while `target_source` still
    // said 'measured'.
    ['kind', col('string', true)],
    // where the video came from, when it came from a piece of work. All three
    // are null for a copy asked for straight off a URL in the composer.
    ['asset_id', col('string', true)],
    ['version_id', col('string', true)],
    ['slide_index', col('number', true)],
    ['status', col('string', false)],       // queued | running | done | failed
    // how many times the encoder has been ASKED for this copy. The stale
    // sweep re-asks up to three times before settling the row failed, so a
    // transient blip — an R2 500, a download that timed out on a slow
    // morning — does not permanently poison every future post of that clip.
    ['attempts', col('number', false)],
    // the R2 key the copy is written to, chosen and stored BEFORE the encoder
    // is told anything and never changed afterwards. A retry re-signs the
    // SAME key: a row whose key names an object nothing ever wrote reads back
    // as `ready` with a URL that 404s, which the publish job then attaches to
    // a client's post.
    ['output_key', col('string', true)],
    // 'measured' when the clip's real length shaped the bitrate, 'fallback'
    // when nobody knew it and the channel's whole length ceiling had to be
    // budgeted for instead — which costs most of the quality this service
    // exists to buy. Visible on the row so the gap can be found rather than
    // guessed at.
    ['target_source', col('string', false)],
    ['bytes', col('number', true)],
    ['width', col('number', true)],
    ['height', col('number', true)],
    // how long the clip runs. Written at claim time when anything measured it
    // — it is what the bitrate was budgeted for, and what a retry must budget
    // for again — and confirmed by the callback with what ffprobe actually saw.
    ['duration_sec', col('number', true)],
    ['video_kbps', col('number', true)],
    // THE COPY'S OWN POSTER AND SCRUB COPY (the owner, 22 Nov 2026): whether the encoder made a poster and a small
    // every-frame scrub copy from the copy and stored them beside it. Their keys are worked out from `output_key`
    // (playable-core stillKeys), so nothing but this flag is kept. null = never asked for; 0 = asked, and they
    // could not be made; 1 = they are there.
    ['stills', col('number', true)],
    ['error', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // source_probes — WHAT A VIDEO REALLY IS (21 Dec 2026). One row per stored video, keyed by encodeKey(url): the
  //   codecs read straight off the file's own movie header (app/lib/mp4-probe-core.ts, ranged reads — no
  //   download, no encode). The publish path judges Instagram/Facebook/Threads by it (source-safety-core): an HEVC
  //   10-bit or PCM-sound file gets our copy even when it is small. `error` set = it could not be read.
  source_probes: [
    ['id', col('string', false)],
    ['source_url', col('string', false)],
    ['container', col('string', true)],
    ['video_codec', col('string', true)],
    ['video_profile', col('string', true)],
    ['pix_fmt', col('string', true)],
    ['bit_depth', col('number', true)],
    ['audio_codec', col('string', true)],
    ['extra_streams', col('number', true)],
    ['error', col('string', true)],
    ['probed_at', col('string', false)],
  ],
  // boards — a Milanote-style canvas. One board is either a client's own
  //   (parent_board_id and item_id both null), a board INSIDE a board
  //   (parent_board_id set — the tile on the parent's canvas points here
  //   through board_items.child_board_id), or the sub-page behind one piece
  //   of work (item_id set; its id is `item-<item_id>` so exactly one can
  //   ever exist, claimed rather than checked for). `icon` and `colour` are
  //   TOKEN NAMES from board-canvas-core, never a hex — both themes resolve
  //   them, so a board cannot be made unreadable in dark mode.
  // instagram_videos — the video behind an Instagram link, cached per post
  //   shortcode because Instagram's CDN URL is signed and expires (app/lib/
  //   instagram-video-core.ts). Asked for only when a card is looked at.
  instagram_videos: [
    ['id', col('string', false)],
    ['video', col('string', true)],
    // Instagram hands out DASH: the mp4 in `video` carries the PICTURE ONLY
    // (probed 2026-09-08: one trak, handler `vide`, no `soun`, no `mp4a`),
    // and the sound is a second file. Both are kept, and the card plays them
    // together.
    ['audio', col('string', true)],
    // whether this row was written by a build that knows about `audio` at
    // all — a row cached before that has no sound and no way to say so,
    // since a null column reads back the same as a missing one
    ['audio_known', col('boolean', false)],
    ['poster', col('string', true)],
    ['caption', col('string', true)],
    ['author', col('string', true)],
    ['duration', col('number', true)],
    ['fetched_at', col('string', false)],
    ['expires_at', col('string', true)],
    ['fail_count', col('number', false)],
    ['last_error', col('string', true)],
    ['updated_at', col('string', false)],
  ],
  boards: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['parent_board_id', col('string', true)],
    ['item_id', col('string', true)],
    ['name', col('string', false)],
    ['icon', col('string', false)],
    ['colour', col('string', false)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // board_items — one thing on a canvas: a note, an image, a link, a nested
  //   board's tile, a heading strip or a column. Position and size are in
  //   canvas units (px at zoom 1), snapped by the core; `z` orders overlap.
  //   The fields each kind needs: `text` (note, heading — rich text is
  //   sanitised HTML, a small allowlist), `url` + `label` (image, link — a
  //   link is a LINK: pasted, never written to Drive, trap 13),
  //   `child_board_id` (board), `column_title` (column). `parent_item_id`
  //   is the column an item was dropped into, null when it sits free on the
  //   canvas — the seam the work board's five status columns hang off.
  board_items: [
    ['id', col('string', false)],
    ['board_id', col('string', false)],
    ['kind', col('string', false)],        // note | image | link | board | heading | column
    ['x', col('number', false)],
    ['y', col('number', false)],
    ['w', col('number', false)],
    ['h', col('number', false)],
    ['z', col('number', false)],
    ['colour', col('string', true)],
    ['text', col('string', true)],
    ['url', col('string', true)],
    ['label', col('string', true)],
    ['child_board_id', col('string', true)],
    ['column_title', col('string', true)],
    ['parent_item_id', col('string', true)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // board_comments — a comment pinned to ONE item on a canvas, never a
  //   thread for the whole board. `author_role` is kept on the row because
  //   who may read it is decided by who wrote it: a client's comment is for
  //   the account manager, and an editor or scheduler never sees it.
  //   `author_name` is copied at write time so the portal (no team_users
  //   row per person) and the team read the same shape.
  board_comments: [
    ['id', col('string', false)],
    ['board_id', col('string', false)],
    ['item_id', col('string', false)],
    ['author_id', col('string', true)],
    ['author_name', col('string', false)],
    ['author_role', col('string', false)],  // client | scheduler | editor | account_manager | super_admin
    ['body', col('string', false)],
    ['created_at', col('string', false)],
    ['resolved_at', col('string', true)],
  ],
  // inbox_touches — one row per person per account who has appeared in the
  //   Inbox: the author of a comment we loaded, or the other half of a DM
  //   thread. The Inbox reads LIVE from the publisher and stores nothing, so
  //   the People table had nothing to join "did they also reach out?" against.
  //   This is that note and nothing more: a handle, a name, which kind of
  //   contact, and when they were last seen. No message text, no comment
  //   body, no ids belonging to the provider's own inbox beyond the thread
  //   the person can be opened by. Written only from what a request had
  //   already fetched for its own reasons — nothing here fetches. Id is
  //   `<provider account id>:<encodeKey(handle lower-case)>`.
  // card_views — WHEN A PERSON LAST OPENED A CARD (the owner, 21 Sep 2026:
  //   "add a filter in the list as last edited and last viewed"). One row per
  //   person per card, id `<user id>__<card id>`, stamped when the card sheet
  //   or the card page opens. Read by the board's "Last viewed" order.
  // inbox_views — WHEN A PERSON LAST OPENED A CLIENT IN THE INBOX (the owner, 3 Nov 2026: "make it easy per
  //   client … whichever has the latest notification will go up"). One row per person per client, id
  //   `<user id>__<client id>`, stamped when they pick the client. Its "new" count is the people who commented or
  //   messaged (inbox_touches) after it.
  // inbox_post_cache — OUR COPY OF EACH ACCOUNT'S POST LIST for the Inbox's Comments tab (the owner, 3 Nov 2026: "why
  //   is it so slow"). Zernio answers one account's page in ~1 s warm but up to 23 s cold, so the page shows this copy
  //   at once and refreshes it in the background. One row per provider account id: the newest page as Zernio gave it.
  inbox_post_cache: [
    ['id', col('string', false)],
    ['rows', col('unknown', false, true, true)],
    ['fetched_at', col('string', false)],
  ],
  // INBOX COPY (the owner, 6 Nov 2026: "fast, but not a stale copy — what if they unsent"). Zernio stays the source:
  //   these rows are its answers kept, corrected by its webhooks (message.*), by every live open of one thread or one
  //   post, and by the 10-minute re-check (inboxRecheck). app/lib/inbox-copy-core.ts holds the rules.
  // inbox_conversations — one row per DM thread, id `<account id>__<encodeKey(conversation id)>`; `data` is the
  //   conversation exactly as Zernio's list gives it (preview text corrected for unsends).
  inbox_conversations: [
    ['id', col('string', false)],
    ['account_id', col('string', false)],
    ['conversation_id', col('string', false)],
    ['data', col('unknown', false, true)],
    ['updated_time', col('string', true)],
    ['last_message_id', col('string', true)],
    ['unsent_ids', col('unknown', true, true, true)], // message ids the sender unsent — never shown again
    ['fetched_at', col('string', false)],
  ],
  // inbox_account_sync — per provider account: where "Load older" continues, and when the copy was last read live
  inbox_account_sync: [
    ['id', col('string', false)],
    ['cursor', col('string', true)],
    ['fetched_at', col('string', true)],
  ],
  // inbox_comment_cache — one post's comments as Zernio last gave them, with the replied / needs-a-reply counts,
  //   id `<account id>__<encodeKey(post id)>`. Shown at once on open, then replaced by the live read.
  inbox_comment_cache: [
    ['id', col('string', false)],
    ['account_id', col('string', false)],
    ['post_id', col('string', false)],
    ['comments', col('unknown', false, true, true)],
    ['needs_reply', col('number', false)],
    ['replied', col('number', false)],
    ['fetched_at', col('string', false)],
  ],
  // inbox_reply_log — EVERY REPLY SENT FROM THIS APP, a log (the owner, 6 Nov 2026: "show WHO on the team replied").
  //   One row per send: a public comment reply or a DM. Nothing else in the app recorded these sends (checked: the
  //   comments and messages routes called Zernio and kept nothing). Replies made in Instagram / Zernio directly are
  //   not here — those are read off Zernio's comment replies (`from.isOwner`) and shown without a name.
  inbox_reply_log: [
    ['id', col('string', false)],
    ['kind', col('string', false)],               // comment | private_reply | dm
    ['team_user_id', col('string', true)],
    ['by_name', col('string', true)],
    ['at', col('string', false)],
    ['platform', col('string', true)],
    ['client_id', col('string', true)],
    ['account_id', col('string', true)],
    ['target_id', col('string', false)],          // the comment id, or the conversation id for a DM
    ['post_id', col('string', true)],
    ['text', col('string', false)],
  ],
  // inbox_client_sync — per client: when someone last looked at its Inbox, and when the re-check last ran
  inbox_client_sync: [
    ['id', col('string', false)],
    ['viewed_at', col('string', true)],
    ['checked_at', col('string', true)],
  ],
  inbox_views: [
    ['id', col('string', false)],
    ['user_id', col('string', false)],
    ['client_id', col('string', false)],
    ['seen_at', col('string', false)],
  ],
  card_views: [
    ['id', col('string', false)],
    ['user_id', col('string', false)],
    ['item_id', col('string', false)],
    ['viewed_at', col('string', false)],
  ],
  // linktree_connections — A CLIENT'S LINKTREE (the owner, 21 Sep 2026). One
  //   row per client (id = the client's id): the OAuth tokens for Linktree's
  //   own agent server, ENCRYPTED with the credentials box, when they lapse,
  //   and which profile is this client's. Rules and what was checked:
  //   app/lib/linktree-core.ts. linktree_states — one row per sign-in in
  //   flight (id = the OAuth state), claimed once by the callback.
  linktree_connections: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['access_token_enc', col('string', true)],
    ['refresh_token_enc', col('string', true)],
    ['expires_at', col('string', true)],
    ['profile_username', col('string', true)],
    ['profile_url', col('string', true)],
    ['profile_name', col('string', true)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', true)],
    ['updated_at', col('string', true)],
    ['last_error', col('string', true)],
  ],
  linktree_states: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['user_id', col('string', false)],
    ['verifier_enc', col('string', false)],
    ['used_at', col('string', true)],
    ['created_at', col('string', false)],
  ],
  // A DISCONNECTED CHANNEL'S ROW, KEPT (30 Sep 2026: Justin's Instagram was disconnected and reconnected, the reconnect
  // made a NEW social_accounts row, and every post, version and automation still named the deleted one — "a channel is
  // not connected" on a post that was booked). Disconnect copies the whole row here before removing it; the next sync
  // that brings the same account back (same provider id, or the same handle on the same network for the same client)
  // puts the row back under its OLD id. Rules: app/lib/retired-accounts-core.ts.
  social_accounts_retired: [
    ['id', col('string', false)],                  // the social_accounts id it had, and gets back
    ['client_id', col('string', true)],
    ['platform', col('string', false)],
    ['provider_account_id', col('string', false)],
    ['username', col('string', true)],
    ['row', col('unknown', false, true)],          // the whole row as it was
    ['retired_at', col('string', false)],
  ],
  // lead_events — A LEAD'S TIMELINE (owner, 9 Nov 2026: "their timeline … their first time and what they have done").
  //   Append-only, one row per thing that happened: their first visit, a form fill, a Calendly booking, a cancel.
  //   Emails come from email_ingest_log and are not copied here. app/lib/lead-timeline-core.ts builds the page.
  // md_app_hidden_comments — INSTAGRAM COMMENTS HIDDEN FROM THE DASHBOARD (10 Nov 2026, owner: "how are we supposed to
  //   unhide it when it's not showing"). Instagram leaves a hidden comment out of the post's comment list, so the Inbox
  //   keeps its own copy, taken just before hiding, and draws it marked Hidden with Show until shown again or deleted.
  //   id `<client id>__<comment id>`.
  md_app_hidden_comments: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['post_id', col('string', false)],
    ['comment', col('unknown', false, true, false)],
    ['hidden_at', col('string', false)],
  ],
  lead_events: [
    ['id', col('string', false)],
    ['lead_id', col('string', false)],
    ['at', col('string', false)],
    ['kind', col('string', false)],             // first_visit | form | booked | rebooked | cancelled
    ['title', col('string', false)],
    ['detail', col('string', true)],
    ['meta', col('unknown', true, true, false)],
  ],
  // post_media_changes — WHAT HAPPENED TO A POST'S PICTURES AND VIDEOS, AND WHO (the owner, 21 Dec 2026: "the card's
  // Log must mention if the media has been changed, and who changed it"). One row per move that changed the media,
  // id `<post>__m<rev>`, written by the engine (post-stage.ts writeMediaChange); read by the post's Log.
  post_media_changes: [
    ['id', col('string', false)],
    ['post_id', col('string', false)],
    ['rev', col('number', false)],
    ['actor_id', col('string', true)],
    ['at', col('string', false)],
    ['head', col('string', false)],
    ['what', col('string', false)],
  ],
  inbox_touches: [
    ['id', col('string', false)],
    ['account_id', col('string', false)],       // the provider's account id
    ['client_id', col('string', true)],
    ['username', col('string', false)],         // as written, lower-cased for the key only
    ['name', col('string', true)],
    ['kind', col('string', false)],             // comment | message | both
    ['first_at', col('string', false)],
    ['last_at', col('string', false)],
    ['conversation_id', col('string', true)],   // the DM thread, when it was one
    ['post_id', col('string', true)],           // the provider post, when it was a comment
    ['updated_at', col('string', false)],
  ],
  // COMMENT-TO-DM AUTOMATIONS, ONE POST EACH (the owner, 29 Sep 2026: "select account and the post name and then
  // do that"). The automation itself lives at Zernio (POST /v1/comment-automations); this row is OUR record of
  // who switched it on, for which client, account and post, and the final link with its UTM tags. The owner's
  // standing rule: nothing messages a prospect on its own except an automation a person deliberately switched on
  // for ONE post — so exactly one of platform_post_id (a live post) / zernio_post_id (a booked, not yet published
  // post, which Zernio arms on publish) was sent, never neither. Rules: app/lib/comment-automation-core.ts.
  comment_automations: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['social_account_id', col('string', false)],   // our social_accounts row
    ['provider_account_id', col('string', false)], // Zernio's account id
    ['platform', col('string', false)],            // instagram | facebook
    // null when OUR APP runs it (runner 'app', 30 Sep 2026) — then Zernio holds nothing for it
    ['zernio_automation_id', col('string', true)],
    ['runner', col('string', true)],               // 'zernio' (null = zernio, every row before 30 Sep 2026) | 'app'
    ['social_post_id', col('string', true)],       // the app's own post, when it was one
    ['platform_post_id', col('string', true)],     // bound to a live post
    ['zernio_post_id', col('string', true)],       // bound to a booked post (pending until it publishes)
    ['post_title', col('string', true)],
    ['post_thumb', col('string', true)],
    ['post_date', col('string', true)],
    ['name', col('string', false)],
    ['keywords', col('unknown', false, true, true)],
    ['match_mode', col('string', false)],
    ['dm_message', col('string', false)],
    ['button_title', col('string', true)],
    ['link', col('string', true)],                 // the final link, UTM tags included
    ['comment_reply', col('string', true)],
    ['dm_variations', col('unknown', true, true, true)],     // other DM texts (Zernio dmMessageVariations)
    ['reply_variations', col('unknown', true, true, true)],  // other public replies (commentReplyVariations)
    ['active', col('boolean', false)],
    ['paused_reason', col('string', true)],        // why the app switched it off, e.g. the post was cancelled
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // WHAT OUR APP SENT FOR ITS OWN AUTOMATIONS (runner 'app', the owner, 30 Sep 2026: "we have a comment trigger…
  // and then we send"). One row per automation and PERSON — its id is `<automation id>:<person>` and it is taken
  // with a claim, so a person who comments twice, or a webhook delivered twice, is answered once. Written before
  // the send (status 'sending'), then 'sent' | 'failed' with Instagram's reason.
  automation_sends: [
    ['id', col('string', false)],
    ['automation_id', col('string', false)],
    ['client_id', col('string', false)],
    ['account_id', col('string', false)],        // the provider's account id
    ['platform_post_id', col('string', false)],
    ['comment_id', col('string', false)],
    ['commenter', col('string', false)],         // username as the comment named it (or their id)
    ['commenter_name', col('string', true)],
    ['comment_text', col('string', true)],
    ['status', col('string', false)],            // sending | sent | failed
    ['error', col('string', true)],
    ['reply_status', col('string', true)],       // sent | failed | none — the public reply
    ['reply_error', col('string', true)],
    ['dm_text', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // THE AGENCY'S OWN INSTAGRAM CONNECTION (Instagram API with Instagram Login, 1 Oct 2026 — branch
  // meta-instagram-login; nothing in the posting flow reads it yet). One row per Instagram professional
  // account, id = Instagram's user id (`/me` user_id, the id webhooks name), so connecting the same account
  // again is the same row, written with a claim. The token is AES-GCM ciphertext (app/lib/secret-box.ts):
  // the database rules are open-read, so a plaintext token here would be readable by anyone with the URL.
  // It is never returned to a browser. status: active | expired | revoked.
  meta_ig_accounts: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['username', col('string', true)],
    ['account_type', col('string', true)],
    ['access_token_encrypted', col('string', false)],
    ['token_expires_at', col('string', true)],
    ['scopes', col('unknown', false, true, true)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', false)],
    ['refreshed_at', col('string', true)],
    ['status', col('string', false)],
    ['last_error', col('string', true)],
  ],
  // What Meta's webhook told us about a directly connected account: comments, messages and mentions ONLY,
  // stored and nothing more — nothing replies on its own (the owner's rule). id is derived from the event
  // itself (app/lib/meta-ig-core.ts webhookEventKey) and taken with a claim, so a redelivery is one row.
  // THE AGENCY'S OWN FACEBOOK PAGE CONNECTION (6 Nov 2026, Facebook Login for Business, config "Connect Facebook
  // Page"). One row per Facebook Page, id = the Page id. The connect stores EVERY Page the person manages for that
  // client as a candidate (active false); a person then picks the one Page that belongs to the client (active
  // true) and the other candidates are removed. The Page token is AES-GCM ciphertext (app/lib/secret-box.ts), the
  // same as meta_ig_accounts, and never reaches a browser. Page tokens derived from a long-lived user token do not
  // expire, so there is no refresh job. `tasks` = the person's tasks on the Page (MANAGE, CREATE_CONTENT, ...).
  meta_fb_pages: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['page_id', col('string', false)],
    ['name', col('string', true)],
    ['category', col('string', true)],
    ['picture', col('string', true)],
    ['access_token_encrypted', col('string', false)],
    ['tasks', col('unknown', false, true, true)],
    ['connected_by', col('string', true)],
    ['connected_at', col('string', false)],
    ['active', col('boolean', false)],
    ['last_error', col('string', true)],
  ],
  // What Meta's webhook told us about a connected Facebook Page (object 'page', field 'feed': posts, comments,
  // reactions on the Page). Stored and nothing more — nothing replies on its own. id derived from the event
  // (app/lib/meta-fb-core.ts pageEventKey), taken with a claim, so a redelivery is one row.
  meta_fb_events: [
    ['id', col('string', false)],
    ['page_id', col('string', false)],
    ['client_id', col('string', true)],
    ['kind', col('string', false)],
    ['item', col('string', true)],
    ['payload', col('unknown', false, true, false)],
    ['occurred_at', col('string', true)],
    ['received_at', col('string', false)],
    ['delivery_id', col('string', true)],
  ],
  // THE ONE PORTAL'S FEED COPY (docs/ONE_PORTAL_SPEC.md §3, 2 Oct 2026): each connected account's 25 newest posts
  // as Zernio lists them (GET /accounts/{id}/posts — every network, including posts made outside the app), kept so
  // the client's Scheduling tab never calls the platforms on every visit. The id IS the social_accounts id;
  // refreshed when older than 15 minutes, one writer by a claim on fetched_at. `error` keeps the last failure.
  // THE WELCOME EMAIL DRAFT (13 Nov 2026, app/lib/onboarding-email-core.ts). One row per client, id = client_id.
  // `draft` is the email's words as the account manager left them; nothing here sends anything.
  // WELCOME EMAIL TEMPLATES (13 Nov 2026): a named set of the email's words, shared across clients. id = the name,
  // lower-cased and dashed (onboarding-email-core.templateId), so saving under the same name replaces it.
  onboarding_templates: [
    ['id', col('string', false)],
    ['name', col('string', false)],
    ['draft', col('unknown', false, true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['updated_by', col('string', true)],
    ['updated_by_name', col('string', true)],
  ],
  client_onboarding: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['draft', col('unknown', false, true)],
    ['updated_by', col('string', true)],
    ['updated_by_name', col('string', true)],
    ['updated_at', col('string', false)],
  ],
  // upsells — THE UPSELL TRACKER (Divina, 25 Nov 2026; app/lib/upsell-core.ts). One row per add-on a team member
  // raises with an existing client: what, how much (AUD ex GST), where it is up to, whether the client has paid.
  // Commission is worked out from the row, never stored. `rev` is the row's own version: every change carries it.
  upsells: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['client_name', col('string', false)],
    ['service_key', col('string', true)],
    ['service_name', col('string', false)],
    ['category', col('string', false)],
    ['billing', col('string', false)],
    ['amount', col('number', false)],
    ['stage', col('string', false)],
    ['paid', col('boolean', false)],
    ['months_paid', col('number', false)],
    ['paid_at', col('string', true)],
    ['pitched_by', col('string', false)],
    ['pitched_by_name', col('string', false)],
    ['logged_at', col('string', false)],
    ['pitched_at', col('string', true)],
    ['won_at', col('string', true)],
    ['lost_at', col('string', true)],
    ['notes', col('string', true)],
    ['created_by', col('string', false)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['rev', col('number', false)],
  ],
  // CREATOR CAMPAIGNS (the owner, 25 Nov 2026; app/lib/creator-campaign-core.ts). A campaign is one client's event or
  // content push with creators; `creators` is the agency's own list, typed in once; `campaign_creators` is one
  // creator on one campaign (id `{campaign_id}__{creator_id}`), where the stage lives; `campaign_creator_events` is
  // the append-only history of every move. `rev` is a row's own version: every change carries it.
  creator_campaigns: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['title', col('string', false)],
    ['kind', col('string', false)],
    ['starts_at', col('string', true)],
    ['ends_at', col('string', true)],
    ['place', col('string', true)],
    ['seats', col('number', true)],
    ['closes_on', col('string', true)],
    ['deliverables', col('unknown', false, true, true)],
    ['usage_terms', col('string', true)],
    ['cover_url', col('string', true)],
    ['status', col('string', false)],
    ['client_visible', col('boolean', false)],
    ['member_ids', col('unknown', false, true, true)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['rev', col('number', false)],
  ],
  creators: [
    ['id', col('string', false)],
    ['name', col('string', false)],
    ['photo_url', col('string', true)],
    ['instagram', col('string', true)],
    ['instagram_followers', col('number', true)],
    ['tiktok', col('string', true)],
    ['tiktok_followers', col('number', true)],
    ['created_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  campaign_creators: [
    ['id', col('string', false)],
    ['campaign_id', col('string', false)],
    ['client_id', col('string', false)],
    ['creator_id', col('string', false)],
    ['name', col('string', false)],
    ['photo_url', col('string', true)],
    ['instagram', col('string', true)],
    ['instagram_followers', col('number', true)],
    ['tiktok', col('string', true)],
    ['tiktok_followers', col('number', true)],
    ['why', col('string', true)],
    ['terms', col('string', false)],
    ['rate', col('string', true)],
    ['samples', col('unknown', false, true, true)],
    ['sample_images', col('unknown', false, true, true)],
    ['stage', col('string', false)],
    ['client_note', col('string', true)],
    ['decided_at', col('string', true)],
    ['decided_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
    ['rev', col('number', false)],
  ],
  campaign_creator_events: [
    ['id', col('string', false)],
    ['campaign_id', col('string', false)],
    ['row_id', col('string', false)],
    ['from', col('string', false)],
    ['to', col('string', false)],
    ['actor', col('string', false)],
    ['actor_id', col('string', true)],
    ['note', col('string', true)],
    ['at', col('string', false)],
  ],
  portal_feeds: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['platform', col('string', false)],
    ['tiles', col('unknown', false, true, true)],
    ['fetched_at', col('string', false)],
    ['error', col('string', true)],
  ],
  meta_ig_events: [
    ['id', col('string', false)],
    ['ig_user_id', col('string', false)],
    ['client_id', col('string', true)],
    ['kind', col('string', false)],              // comments | mentions | messages
    ['payload', col('unknown', false, true, false)],
    ['occurred_at', col('string', true)],
    ['received_at', col('string', false)],
    ['delivery_id', col('string', true)],
  ],
  // META'S DATA DELETION REQUESTS (the Meta App Review groundwork, 30 Sep 2026). One row per request Meta's
  // Data Deletion Request Callback delivered (POST /api/meta/data-deletion). The id IS the confirmation code
  // Meta shows the person, derived from the signed request itself, and the row is taken with a claim, so a
  // callback Meta sends twice records one request. Recording is ALL the callback does: nothing is deleted
  // and nobody is emailed automatically — a super admin works the request and moves `status` by hand
  // (received → in_progress → completed | nothing_held). Rules: app/lib/meta-signed-request-core.ts.
  data_deletion_requests: [
    ['id', col('string', false)],                  // the confirmation code
    ['meta_user_id', col('string', false)],        // the app-scoped user id Meta sent
    ['received_at', col('string', false)],
    ['status', col('string', false)],              // received | in_progress | completed | nothing_held
    ['note', col('string', true)],
    ['updated_at', col('string', false)],
  ],
  // drive_sources / drive_seen / video_frames — THE EDITOR PREVIEW'S DRIVE INBOX (the owner, 21 Oct 2026: "we need ai
  //   everytime a file is modified and crosschecks with the current submitted files"; app/lib/drive-scan-core.ts).
  //   Drive is the inbox and the app keeps the versions: every link a card is given (a master link, the colourist's own)
  //   is a SOURCE; every file met in one, at each content (Drive id + checksum), is SEEN once, with what Drive says of it
  //   and what the AI made of it. Nothing here is a card's files — accepting a seen file is an ordinary hand-in.
  drive_sources: [
    ['id', col('string', false)],            // item_id~drive_id
    ['item_id', col('string', false)],
    ['link', col('string', false)],
    ['drive_id', col('string', false)],
    ['kind', col('string', false)],           // folder | file
    ['added_by', col('string', true)],
    ['stage_at_add', col('string', true)],
    ['last_checked_at', col('string', true)],
    ['last_error', col('string', true)],
    ['file_count', col('number', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  drive_seen: [
    ['id', col('string', false)],            // item_id~drive_file_id~content key
    ['item_id', col('string', false)],
    ['source_id', col('string', false)],
    ['drive_file_id', col('string', false)],
    ['path', col('string', false)],
    ['name', col('string', false)],
    ['mime', col('string', false)],
    ['size', col('number', true)],
    ['md5', col('string', true)],
    ['revision', col('string', true)],
    ['modified', col('string', true)],
    ['created_time', col('string', true)],
    ['last_modifying_user', col('string', true)],
    ['duration_ms', col('number', true)],
    ['width', col('number', true)],
    ['height', col('number', true)],
    ['stage_at_seen', col('string', false)],
    // new | scanning | scanned | taken | ignored | locked | copy | footage | failed
    ['state', col('string', false)],
    ['scan', col('unknown', true, true)],
    ['decided_by', col('string', true)],
    ['decided_at', col('string', true)],
    ['first_seen_at', col('string', false)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  video_frames: [
    ['id', col('string', false)],            // a hash of the source (R2 url, or Drive id + checksum)
    ['source', col('string', false)],
    ['duration_ms', col('number', true)],
    ['frames', col('unknown', true, true)],   // [{ at_pct, url, yavg, satavg, ymin, ymax }]
    ['error', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // client_reports / audience_snapshots — THE MONTHLY CLIENT REPORT (the owner, 26 Oct 2026; client-report-core.ts).
  // One report per client per month (id `${client_id}_${YYYY-MM}`): the figures read from Zernio, the written report,
  // the team's checks. Instagram gives the audience breakdown for the current month only, so it is kept per account per
  // month (id `${zernio account id}_${YYYY-MM}`), overwritten through the month — its last write is the month's.
  client_reports: [
    ['id', col('string', false)],
    ['client_id', col('string', false)],
    ['month', col('string', false)],
    ['data', col('unknown', true, true)],
    ['body', col('string', true)],
    // the report as the editor's own document, JSON as text (19 Nov 2026, app/lib/report-doc.ts): pictures, column
    // widths, colours and folding sections live here; `body` stays beside it as the Markdown
    ['body_doc', col('string', true)],
    ['objective', col('string', true)],
    ['notes', col('string', true)],
    ['checks', col('unknown', true, true)],
    // THE POSTS IN THIS REPORT (the owner, 5 Nov 2026: "showcase these posts are included, add any more"): the post
    // ids the team ticked. Unset = the default, the posts MD Media published through the app (includedIds).
    ['included_post_ids', col('unknown', true, true)],
    // ON THE CLIENT'S PORTAL (5 Nov 2026): when and who pressed "Share with client"; unset = the team's only
    ['shared_at', col('string', true)],
    // the REPORT_DATA_VERSION the text was written from (5 Nov 2026): older = written from figures since corrected
    ['written_v', col('number', true)],
    // THE ACCOUNTS IN THIS REPORT (5 Nov 2026: "add TikTok and LinkedIn if connected, if they want to include it"):
    // the platforms ticked; unset = Instagram and Facebook. The written report, the PDF and the portal show only these.
    ['included_platforms', col('unknown', true, true)],
    ['shared_by', col('string', true)],
    // EVERY PDF MADE, KEPT (22 Dec 2026, the owner: "a file there which says when it was generated"): { url, name, at, by }
    ['saved_pdfs', col('unknown', true, true)],
    // the post breakdowns, UNLK.AI's way (27 Oct 2026; post-breakdown-core.ts): scores, ranked reasons, Claude's teardowns
    ['posts_explained', col('unknown', true, true)],
    // who last explained the posts (4 Nov 2026) — the when is posts_explained.at
    ['explained_by', col('string', true)],
    // EVERY EARLIER VERSION, never overwritten (the owner, 4 Nov 2026: "please don't overwrite current reports"):
    // { body, objective, notes, written_at, written_by, edited_at, edited_by, replaced_at, replaced_by }[], newest first
    ['history', col('unknown', true, true)],
    ['generated_at', col('string', true)],
    ['generated_by', col('string', true)],
    ['updated_by', col('string', true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // follower_months — EVERY CONNECTED ACCOUNT'S FOLLOWER COUNT, DAY BY DAY, KEPT FOR GOOD (the owner, 4 Dec 2026: "from
  // now on let's track daily follower count as well"; scrape-stats-core.ts). One row per account per month, id
  // `{social_accounts id}__{YYYY-MM}`, the days inside it (`days`: 'YYYY-MM-DD' Melbourne → count; `sources`: the same
  // days → 's' ScrapeCreators or 'z' Zernio), so a month is one read by id and the table is never read whole.
  follower_months: [
    ['id', col('string', false)],
    ['account_id', col('string', false)],
    ['provider_account_id', col('string', true)],
    ['client_id', col('string', true)],
    ['platform', col('string', false)],
    ['month', col('string', false)],
    ['days', col('unknown', false, true, false)],
    ['sources', col('unknown', true, true, false)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  // site_chats — EVERY CONVERSATION WITH THE WEBSITE'S ASSISTANT, KEPT (the owner, 3 Dec 2026: "why don't we save the
  // chat logs"; site-chat-log-core.ts). One row per chat (the id the browser gives the conversation), rewritten after
  // each reply: what was said, what the assistant did (saved a lead, offered times, booked), and how far it got.
  site_chats: [
    ['id', col('string', false)],
    ['started_at', col('string', false)],
    ['page', col('string', true)],
    ['turns', col('number', false)],
    ['outcome', col('string', false)],
    ['lead_email', col('string', true)],
    ['lead_name', col('string', true)],
    ['lead_business', col('string', true)],
    ['booked_for', col('string', true)],
    ['messages', col('unknown', false, true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
  audience_snapshots: [
    ['id', col('string', false)],
    ['account_id', col('string', false)],
    ['client_id', col('string', true)],
    ['month', col('string', false)],
    ['audience', col('unknown', true, true)],
    ['created_at', col('string', false)],
    ['updated_at', col('string', false)],
  ],
}
for (const [ghost, cols] of Object.entries(GHOST_TABLES)) {
  if (!tables.has(ghost)) tables.set(ghost, new Map(cols.map(([c, def]) => [c, { ...def }])))
}
// Ghost tables have no `create trigger` line to be read from, so the ones that
// carry updated_at say so here — lib/db.ts stamps the column from this set.
for (const ghost of ['social_posts', 'post_comments', 'todos', 'todo_comments', 'todo_sections', 'schedule_notes', 'drive_uploads', 'drive_pulls', 'encode_jobs', 'drive_sources', 'drive_seen', 'video_frames', 'boards', 'board_items', 'instagram_videos', 'inbox_touches', 'comment_automations', 'automation_sends', 'data_deletion_requests', 'client_reports', 'audience_snapshots', 'site_chats', 'follower_months', 'upsells', 'creator_campaigns', 'creators', 'campaign_creators', 'email_templates']) updatedAt.add(ghost)

// Columns the code writes but no SQL ever created.
//   notification_log.claimed_at — when a retrier last took the row. The stale
//     rule is "pending since more than 10 minutes ago", and created_at cannot
//     answer that once a row has been reclaimed: the winner's write does not
//     move it, so the next retrier would judge the row stale again and send
//     the same email twice. Staleness is judged on claimed_at ?? created_at.
//   clients.instagram_locations — the places this client tags posts at, as
//     [{ name, pageId }]. Instagram's location is a NUMERIC FACEBOOK PAGE ID
//     and neither the Graph API nor Zernio has a place search, so the ids
//     have to be looked up once by a person and kept; without this list every
//     scheduler would be retyping a 15-digit number from a Facebook page.
//   NOTE on the client's provider group: the Schedule access page maps a
//     client to ONE group of accounts at the posting service (Zernio calls a
//     group a "profile" — not an Instagram profile but a folder several
//     connected accounts sit in; the owner keeps four). That mapping is
//     `clients.social_profile_id`, which ALREADY exists and is what the
//     connect flow, the automations route and the webhook matcher all read. A
//     second column meaning the same thing would be two answers to "which
//     group does this client post from", and posts would start coming out of
//     whichever one the reader happened to consult. So the access page writes
//     that column and no new one was added.
//   asset_versions.cover_url / trim_start / trim_end — what the image editor
//     saves for a VIDEO. Neither touches the file: a video is never
//     re-encoded in the browser (we would be handing the client a worse copy
//     of their own footage), so the cover is a still taken out of the already
//     approved clip and the trim marks are an instruction that travels with
//     the post. Because the file is unchanged, the client's approval stands.
const GHOST_COLUMNS = {
  notification_log: [['claimed_at', { type: 'string', nullable: true }]],
  //   leads.* — THE ACQUISITION PIPELINE (the doc of 17 Sep 2026): the seven
  //     stages on the lead itself, with who owns it, when it entered the stage,
  //     the qualifiers, the dated milestones the exit rules and the scoreboard
  //     read, the objection, the six follow-up touches, and the not-now list.
  //     Rules in app/lib/pipeline-core.ts.
  leads: [
    ['stage', { type: 'string', nullable: true }],
    ['stage_entered_at', { type: 'string', nullable: true }],
    ['owner_id', { type: 'string', nullable: true }],
    ['tier', { type: 'number', nullable: true }],
    ['source_tag', { type: 'string', nullable: true }],
    ['partner', { type: 'string', nullable: true }],
    ['next_action', { type: 'string', nullable: true }],
    ['next_action_at', { type: 'string', nullable: true }],
    ['qualifiers', { type: 'unknown', nullable: true }],
    ['exit_ticks', { type: 'unknown', nullable: true }],
    ['call_at', { type: 'string', nullable: true }],
    ['proposal_sent_at', { type: 'string', nullable: true }],
    ['walkthrough_at', { type: 'string', nullable: true }],
    ['signed_at', { type: 'string', nullable: true }],
    ['deposit_at', { type: 'string', nullable: true }],
    ['vs_delivered_at', { type: 'string', nullable: true }],
    ['objection', { type: 'string', nullable: true }],
    ['deal_value', { type: 'number', nullable: true }],
    ['not_now_at', { type: 'string', nullable: true }],
    ['reopen_at', { type: 'string', nullable: true }],
    ['touches', { type: 'unknown', nullable: true }],
    ['pipeline_notes', { type: 'string', nullable: true }],
  ],
  //   social_accounts.health — IS IT STILL CONNECTED (9 Sep 2026). The
  //     morning check's verdict, { level: ok|watch|act, reason, can_post,
  //     expires_at, checked_at } (app/lib/account-health-core.ts), on the
  //     account's own row so the Schedule page's icons read it live.
  //   social_accounts.contact_id — WHOSE ACCOUNT IS THIS (15 Sep 2026: "sometimes
  //     we are connecting their personal account"). Null for the client's own
  //     business page; a client_contacts id when it is that person's own
  //     account (app/lib/account-owner-core.ts). A label on our row only —
  //     nothing at the posting provider changes.
  social_accounts: [['health', col('unknown', true, true)], ['contact_id', col('string', true)],
    //   social_accounts.detached_from — the client this account was taken off on the dashboard (the owner, 5 Nov 2026:
    //     "just move the connection on the dashboard … make sure the connection doesn't reset"). One login connected
    //     in a client's Zernio group brings every page it manages (TMS Logistics' pages came into Cubiic's group);
    //     the sync then skips this account for that client, so it is never put back. Nothing in Zernio is touched.
    ['detached_from', col('string', true)]],
  //   content_items.link_url / link_kind — A CARD CARRIES A LINK (the three
  //     pages reset, 6 Sep 2026). Where the work lives: a Google Drive or
  //     Dropbox URL somebody pasted, labelled by host ('drive' | 'dropbox' |
  //     'other', app/lib/card-link-core.ts). Replacing it bumps
  //     current_version_number and writes a workflow_activity line, so the
  //     approval history survives without sub-cards. The app never touches
  //     Drive because of this column — a pasted link is a link (trap 13).
  //   content_items.change_note / change_note_by / change_note_at — what the
  //     manager said needs changing, the last time the card was sent back.
  //     Editors and schedulers never see the client's own thread; this is
  //     the manager's words, on the card, for the person assigned to it.
  //   team_users.colourist — THE COLOURIST (docs/COLOUR_GRADE_SPLIT_SPEC.md C3, Martin): a tick on the Team page like
  //     quality_reviewer; told when a video edit reaches colour grade, and may hand in the graded cut there.
  //   team_users.client_scheduler — MAY BE PICKED UNDER "WHO SCHEDULES FOR THIS CLIENT" (the owner, 4 Dec 2026). Anyone
  //     on the team may be, whatever their role; false takes one person off the list (a test account).
  team_users: [['colourist', col('boolean', true)], ['client_scheduler', col('boolean', true)]],
  //   team_invites.quality_reviewer — an invite for "Super admin + quality checker" (5 Nov 2026) carries the
  //     quality check onto the person when they first sign in.
  team_invites: [['quality_reviewer', col('boolean', true)]],
  content_items: [
    //   content_items.portal_hidden — TAKEN OFF THE CLIENT'S PORTAL (the owner, 2 Oct 2026: "we can have the option to
    //     tick take it off their portal… it will not show it there"). An edit or a design reaches the one portal on
    //     its own; a manager ticks this and it stops showing in the Editing / Designing tab. Unset = shown.
    ['portal_hidden', col('boolean', true)],
    //   content_items.graded_round — THE GRADED CUT LANDED (docs/COLOUR_GRADE_SPLIT_SPEC.md C5): the version a hand-in
    //     settled on while the card was at colour grade. "Put it on the client's portal" waits for it to equal the version.
    ['graded_round', col('number', true)],
    //   content_items.split_from_id / split_round — A ROUND N CARD (C7): the card the client did not approve these videos
    //     on, and which round of that work this card is (2, 3…). Null on every card that was never split off.
    ['split_from_id', col('string', true)],
    ['split_round', col('number', true)],
    //   content_items.split_at — when this card's approved videos went to handover and the rest to a Round N card (C7),
    //     so a second press of Send my answers / Split does nothing twice.
    ['split_at', col('string', true)],
    //   content_items.split_for_round — the client round that split was for (29 Oct 2026): a card sent back to the client
    //     in a later round may split again; the same round never splits twice.
    ['split_for_round', col('number', true)],
    //   content_items.posting_to — who posts this card's videos as the client approves them (31 Dec 2026):
    //   set by Hand to… with only some approved; a video approved later is drafted for the same person
    ['posting_to', col('string', true)],
    //   content_items.adhoc_post — media uploaded straight onto the Schedule
    //     page to be posted. It still needs a card to hold the file, the
    //     versions and the numbers afterwards, but it is NOT production work,
    //     so it never appears on the Production, Editor or Scheduler boards.
    ['adhoc_post', col('boolean', true)],
    //   content_items.for_contact_id — WHOM THE POST IS FOR (15 Sep 2026: "it's
    //     either Turnkey, or a client account that's been connected"). Null for
    //     the client's business accounts; a client_contacts id when the post
    //     goes out on that person's own accounts. The Schedule window's channel
    //     picker opens on that person's channels.
    ['for_contact_id', col('string', true)],
    //   content_items.clip_approvals — WHICH CLIPS THE CLIENT APPROVED (16 Sep
    //     2026: "each video for the client portal gets an Approved button, so
    //     the team sees which files in Drive to work from"). A list of
    //     { file_id, name, at, by } — one per clip of the finished edit the
    //     client pressed Approved on (app/lib/clip-approvals-core.ts). A new
    //     round's clips are new files, so a second cut starts unapproved.
    ['clip_approvals', col('unknown', true, true)],
    //   content_items.edit_round — VERSION 1, 2, 3 (16 Sep 2026): starts at 1,
    //     goes up by one the moment the card is sent back; the Drive pull tags
    //     each new file with it (app/lib/edit-round-core.ts).
    ['edit_round', col('number', true)],
    //   content_items.include_plan — THE SHOOT'S BRIEF, PLAN AND BOARD ON A CARD
    //     MADE BY HAND (16 Sep 2026: "give the editor the option: would you like
    //     to include the original brief, plan and the board? yes shows it on the
    //     card, no leaves it out"). Null/false: the card keeps its own words.
    ['include_plan', col('boolean', true)],
    //   content_items.final_files — FINISHED WORK HANDED IN AS FILES (17 Sep
    //     2026, the Designer page): the files uploaded onto the card, each with
    //     the round it arrived in. Rules in app/lib/final-files-core.ts.
    ['final_files', col('unknown', true, true)],
    //   content_items.change_assets — WHICH ASSETS THE LAST SEND-BACK ASKED TO HAVE CHANGED (22 Sep 2026;
    //   final-files-core.ts): asset ids. Empty = the whole card. Written by every send-back.
    ['change_assets', col('unknown', true, true)],
    //   content_items.drive_handins — EVERY VERSION HANDED IN FROM GOOGLE DRIVE (30 Sep 2026; drive-handin-core.ts):
    //   [{ id, pull_id, link, drive_ids, map, round, by, status: copying|done|failed, settled_round, file_ids,
    //   carried, skipped, error }]. The files themselves are ordinary final_files, each with drive_file_id and
    //   source 'drive'; this is the record of what was asked for and what became of it.
    ['drive_handins', col('unknown', true, true)],
    //   content_items.client_round — THE VERSION THE CLIENT WAS LAST GIVEN (22 Sep 2026): stamped each time
    //   the card goes to With client. The portal never shows a newer one: a version still with the team.
    ['client_round', col('number', true)],
    //   content_items.client_rounds — EVERY ROUND THE CLIENT WAS GIVEN, in order (22 Sep 2026): the client's
    //   "Version N" is the Nth of these. A round sent back at the quality check never reaches them and is no version of theirs.
    ['client_rounds', col('unknown', true, true)],
    //   content_items.client_frozen — WHAT THE CLIENT WAS GIVEN, FROZEN (the posting rebuild, 29 Sep 2026; SPEC §2.6,
    //   audit P1): written by performTransition in the same claim as the move to With client —
    //   { round, at, files: [{ id, asset_id, version, url, name, mime }], link }. The portal's edit page reads these
    //   files, never the card's live final_files, so a file added after the send never reaches the client unasked.
    ['client_frozen', col('unknown', true, true)],
    //   content_items.share_token — THE PUBLIC SHARE LINK for the accepted
    //     version (17 Sep 2026): 32 hex characters, or null. share-link-core.
    ['share_token', col('string', true)],
    //   content_items.accepted_at / accepted_round — WHEN THE CARD WAS ACCEPTED
    //     and which round it was (17 Sep 2026): the hand-over to a scheduler
    //     sets the status back to Draft for the posting job, so the status
    //     alone cannot say "accepted". share-link-core reads these.
    ['accepted_at', col('string', true)],
    ['accepted_round', col('number', true)],
    ['link_url', col('string', true)],
    ['link_kind', col('string', true)],
    ['change_note', col('string', true)],
    ['change_note_by', col('string', true)],
    ['change_note_at', col('string', true)],
    //   content_items.posted_slides — A PIECE POSTED IN PARTS (9 Sep 2026).
    //     { urls, posted, total }: which of the card's files have gone out,
    //     by a post that published or marked posted by hand. The card is
    //     Posted only when every file has; until then it stays in Ready to
    //     post saying "2 of 4 posted" (app/lib/posted-slides-core.ts).
    ['posted_slides', col('unknown', true, true)],
    //   content_items.asked_ids / asked_at — WHO WAS ACTUALLY ASKED, and
    //     when. Whose turn it is used to be worked out from status + role
    //     alone, so a card in Internal check said "your turn" to every
    //     manager on that client and sat on all their Overviews until the
    //     status moved. Asking somebody is assigning them: the ids of the
    //     people asked go on the card (a reviewer picked on a transition, or
    //     the person a card was handed to), and while they are set THEY are
    //     the queue — nobody else sees the card as waiting on them
    //     (app/lib/asked-core.ts). Cleared in the same write as any
    //     transition, send-back or handover, so the moment one of them acts
    //     it leaves everybody's Overview, including the people who did not.
    ['asked_ids', col('unknown', true, true, true)],
    ['asked_at', col('string', true)],
  ],
  //   publish_jobs.platform_results — WHAT WENT OUT, PER CHANNEL (9 Sep 2026).
  //     [{ platform, status, kind, reason, url, at }] written at every settle
  //     (app/lib/post-outcome-core.ts). One job to Instagram and TikTok is
  //     two outcomes: the 15:45 post of 8 Sep went out on Instagram and was
  //     refused by TikTok, and the one `status` word could not say so.
  publish_jobs: [
    ['platform_results', col('unknown', true, true, true)],
    //   publish_jobs.resend_of / resent_platforms — RE-SENDING WHAT TIMED OUT (24 Sep 2026).
    //     A partial whose failures were transient is re-sent by the app, each network as its own job:
    //     the child names its parent in `resend_of` (and is never re-sent itself); the parent lists the
    //     networks already re-sent in `resent_platforms`, claimed so the sweep and the webhook cannot both
    //     queue the same one (app/lib/publish-core.ts resendPlanFor).
    ['resend_of', col('string', true)],
    ['resent_platforms', col('unknown', true, true, true)],
    //   publish_jobs.waiting_on_copy / late_slot — A LATE COPY KEEPS TRYING (20 Oct 2026). A job held for a network's
    //     clean copy is marked `waiting_on_copy` and may go up to 3 hours past its time, not 15 minutes; near its
    //     time the waiting networks are split off as their own jobs, each remembering the post's time in
    //     `late_slot` (app/lib/publish-core.ts lateSplitPlan, post-outcome-core.ts providerTiming).
    ['waiting_on_copy', col('boolean', true)],
    ['late_slot', col('string', true)],
    //   publish_jobs.source_media / safe_copy_platforms / force_copy — META COULD NOT READ THE FILE (21 Dec 2026).
    //     `source_media` is the job's media as booked (our storage), kept before the relay swaps in the provider's
    //     URLs, so a network that refused the original can be sent our converted copy of it. The parent lists in
    //     `safe_copy_platforms` the networks already re-sent that way (claimed: once each, ever); the child names the
    //     network it must copy for in `force_copy` (app/lib/safe-copy-retry-core.ts).
    ['source_media', col('unknown', true, true, true)],
    ['safe_copy_platforms', col('unknown', true, true, true)],
    ['force_copy', col('unknown', true, true, true)],
    //   publish_jobs.post_id — WHICH POST THE JOB BOOKS (25 Nov 2026). `social_posts.id`. What lets a duplicate of a
    //     post — the same card, the same file, another day — book in beside it: the one-live-job lock is per post
    //     (app/lib/publish.ts postSuffix). Null on a job queued before this, which keeps the lock it always had.
    ['post_id', col('string', true)],
    // STORIES IN ORDER (story-chain-core, 5 Nov 2026): the story job this one waited for, on the same account
    ['chained_after', col('string', true)],
    //   publish_jobs.provider / meta_ig — INSTAGRAM THROUGH OUR OWN META APP (1 Oct 2026, branch meta-publish).
    //     `provider` is null for every ordinary job (Zernio, exactly as before) and 'meta_ig' for a job booked
    //     to go to Instagram through the agency's own Meta connection (app/lib/meta-route-core.ts decides,
    //     at booking). Such a job is held in 'queued' until its time — Instagram's API has no scheduling —
    //     and `meta_ig` is its own record of the trip: { ig_user_id, creation_id, children, media_id,
    //     permalink, first_comment_id, first_comment_error }. The container id is written BEFORE
    //     media_publish, so a retry publishes the same container (which Instagram takes once) instead of
    //     making a second post (app/lib/meta-ig-publish.ts).
    ['provider', col('string', true)],
    ['meta_ig', col('unknown', true, true)],
    //   publish_jobs.meta_fb — FACEBOOK PAGE THROUGH OUR OWN META APP (6 Nov 2026): provider 'meta_fb' and its
    //     own record { page_id, page_name, sending_at, post_id, permalink, published_at, first_comment_id,
    //     first_comment_error }. `sending_at` is written BEFORE the one publishing call, so a retry that finds
    //     it set and no post_id never posts again (app/lib/meta-fb-publish.ts).
    ['meta_fb', col('unknown', true, true)],
  ],
  clients: [
    //   clients.portal_one — ONE PORTAL, ONE LINK (docs/ONE_PORTAL_SPEC.md, 2 Oct 2026): the tabbed portal and
    //     the booked-first posting order with the client's answer after. Unset/false = today's portal and
    //     posting order, untouched. On for the test clients during the build; for everyone at launch.
    ['portal_one', col('boolean', true)],
    //   clients.hide_from_social — leave this client off the Social page (the owner, 5 Nov 2026: "remove TMS
    //     Packaging" from Social only). Unset/false = listed, as always; the client stays active everywhere else.
    ['hide_from_social', col('boolean', true)],
    ['instagram_locations', col('unknown', false, true, true)],
    //   clients.instagram_via_meta — post THIS client's Instagram through the agency's own Meta app
    //     instead of Zernio (1 Oct 2026, for Meta App Review; testing). Super admin switch on the client's
    //     Social page. Unset/false = Zernio, as always. Only takes effect with an ACTIVE meta_ig_accounts
    //     row for the same Instagram account (app/lib/meta-route-core.ts).
    ['instagram_via_meta', col('boolean', true)],
    //   clients.facebook_via_meta — the same switch for the client's Facebook Page (6 Nov 2026). Only takes
    //     effect with an ACTIVE meta_fb_pages row for the client (app/lib/meta-fb-core.ts facebookRoute).
    ['facebook_via_meta', col('boolean', true)],
    //   clients.client_approval_required — does THIS CLIENT sign every post
    //     off themselves. Unset on almost everybody, and that is the point:
    //     the owner's ruling of 5 Sep 2026 is that an account manager or a
    //     super admin posts with no approval step in the way, and the one
    //     exception is a client whose contract says otherwise. The ITEM
    //     column of the same name could not answer this — it defaults to true
    //     on every piece, so reading it would have made the exception the
    //     rule. Nullable: absent means "the ordinary arrangement".
    ['client_approval_required', col('boolean', true)],
    ['drive_folder_id', col('string', true)],
    //   clients.drive_folder_origin — 'app' if this app made the folder,
    //     'adopted' if it was already in the owner's Drive and was matched to
    //     the client in Settings. It decides one thing: whether the app may
    //     change PERMISSIONS on the folder. An adopted folder is the owner's,
    //     shared however they chose to share it years ago, and a domain grant
    //     the app added "helpfully" is a change to someone else's filing that
    //     nobody asked for and nothing undoes.
    ['drive_folder_origin', col('string', true)],
  ],
  //   drive_connection.root_* — WHERE the filing cabinet is.
  //     The app can only see folders it made itself (the drive.file scope), so
  //     the owner's existing "MD Media HQ" folder is unreachable until a person
  //     hands it over through the Google Picker. That hand-over is what these
  //     columns record: root_folder_id/root_folder_name/root_owner_email are the
  //     PICKED folder, root_picked says a person chose it (so nothing ever
  //     creates a stray "Clients" folder in My Drive again), and
  //     clients_folder_id is the "Clients" subfolder inside it that every client
  //     folder hangs off.
  drive_connection: [
    ['root_folder_name', col('string', true)],
    ['root_owner_email', col('string', true)],
    //   root_origin — 'app' (the app made its own Clients folder, the original
    //     behaviour) or 'picked' (a person handed the app the agency's real HQ
    //     folder through the Google Picker). Everything that could CHANGE
    //     somebody else's Drive reads this first: on a picked root the app adds
    //     files and folders and does nothing else — no domain sharing, no
    //     member sync, and above all no permission removals. The owner manages
    //     who can see HQ, and the app is a guest there.
    ['root_origin', col('string', true)],
    ['root_picked_at', col('string', true)],
    ['root_picked_by', col('string', true)],
    ['clients_folder_id', col('string', true)],
    // set when a reconnect brought a DIFFERENT Google account than the one the
    // folder was chosen with. `drive.file` grants are per app AND per account,
    // so the picked folder is unreadable until somebody picks it again — and
    // nothing else would say so.
    ['root_account_changed', col('boolean', true)],
  ],
  //   asset_versions.source / source_drive_file_id — WHERE the files on this
  //     version came from. 'drive' means somebody picked them in the
  //     composer's Google Drive tab, so the originals are already in the
  //     agency's Drive and must never be copied back into it (the owner's
  //     ruling: no automatic filing, and a picker is not a round trip).
  //     `source_drive_file_id` is the Drive file the version was built from,
  //     so the piece can point back at the original rather than only at our
  //     copy of it; the per-slide ids live on `files`. Both nullable: an
  //     ordinary upload has neither, and so does every version written before
  //     the picker existed.
  asset_versions: [
    ['cover_url', col('string', true)],
    ['trim_start', col('number', true)],
    ['trim_end', col('number', true)],
    ['source', col('string', true)],
    ['source_drive_file_id', col('string', true)],
  ],
  //   drive_files.parent_id / name / uploaded_by / moved_at — what the Files
  //     page needs the mirror to remember. The table was written for "this
  //     source URL has been copied to this target", which never had to know
  //     WHERE in Drive the copy ended up: the target implied the folder. The
  //     Files page can move a file to any folder a person chooses, so the
  //     folder became a fact of its own — without it the page and the mirror
  //     would disagree about where a file is the moment somebody dragged one.
  //     `name` is kept for the same reason (a renamed file is still the same
  //     row), and `uploaded_by` answers "who put this here", which is the
  //     first thing anybody asks about a file they did not expect.
  drive_files: [
    ['parent_id', col('string', true)],
    ['name', col('string', true)],
    ['uploaded_by', col('string', true)],
    ['moved_at', col('string', true)],
  ],
}
for (const [t, cols] of Object.entries(GHOST_COLUMNS)) {
  const existing = tables.get(t)
  if (existing) for (const [c, def] of cols) if (!existing.has(c)) existing.set(c, def)
}
for (const t of tables.values()) if (!t.has('id')) t.set('id', { type: 'string', nullable: false })

function splitTopLevel(s) {
  const out = []; let depth = 0, cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out
}
function singularizeWord(w) {
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y'
  if (/(xes|ches|shes|sses)$/.test(w)) return w.slice(0, -2)
  if (/s$/.test(w) && !/(ss|us)$/.test(w)) return w.slice(0, -1)
  return w
}
const pascal = n => {
  const words = n.split('_')
  words[words.length - 1] = singularizeWord(words[words.length - 1])
  return words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('')
}

const names = [...tables.keys()].sort()
let out = `// GENERATED by scripts/gen-db-types.mjs from docs/schema-history/*.sql — do not edit by hand.\n\n`
out += `export type Row = { id: string }\n\n`
out += `export type TableName =\n${names.map(n => `  | '${n}'`).join('\n')}\n\n`
for (const n of names) {
  out += `export interface ${pascal(n)} {\n`
  for (const [c, { type, nullable }] of tables.get(n)) out += `  ${c}: ${type}${nullable ? ' | null' : ''}\n`
  out += `}\n\n`
}
out += `export const TABLE_COLUMNS = {\n${names.map(n => `  ${n}: [${[...tables.get(n).keys()].map(c => `'${c}'`).join(', ')}],`).join('\n')}\n} as const satisfies Record<TableName, readonly string[]>\n\n`
out += `export const NULLABLE_COLUMNS = {\n${names.map(n => `  ${n}: [${[...tables.get(n)].filter(([, v]) => v.nullable).map(([c]) => `'${c}'`).join(', ')}],`).join('\n')}\n} as const satisfies Record<TableName, readonly string[]>\n\n`
out += `/**\n * json/jsonb columns. The Realtime Database stores no empty object or array, so\n * a column written as an empty object reads back missing; normalise() (lib/db.ts)\n * and snapshotToRows() (lib/db-client.ts) restore it — null when the column is\n * nullable, {} when it is not — or [] when the column is listed in\n * JSON_ARRAY_COLUMNS below.\n */\nexport const JSON_COLUMNS = {\n${names.map(n => `  ${n}: [${[...tables.get(n)].filter(([, v]) => v.json).map(([c]) => `'${c}'`).join(', ')}],`).join('\n')}\n} as const satisfies Record<TableName, readonly string[]>\n\n`
out += `/**\n * The subset of JSON_COLUMNS whose Postgres default was a JSON ARRAY\n * (default '[]'::jsonb). Restoring one of these as {} would be worse than\n * leaving it missing — spreading a plain object into an array throws, where\n * undefined was absorbed by the callers' \\u0060?? []\\u0060.\n */\nexport const JSON_ARRAY_COLUMNS = {\n${names.map(n => `  ${n}: [${[...tables.get(n)].filter(([, v]) => v.jsonArray).map(([c]) => `'${c}'`).join(', ')}],`).join('\n')}\n} as const satisfies Record<TableName, readonly string[]>\n\n`
out += `export const UPDATED_AT_TABLES: ReadonlySet<TableName> = new Set<TableName>([${[...updatedAt].sort().map(t => `'${t}'`).join(', ')}])\n\n`
out += `export function encodeKey(s: string): string {\n  return s.replace(/[.#$\\[\\]\\/%]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))\n}\n\n`
out += `/** Tables whose Postgres key was not a uuid \`id\`. The id stored in RTDB is derived from the row. */\nexport const NATURAL_KEYS: Partial<Record<TableName, (row: any) => string>> = {
  team_user_clients: r => \`\${r.team_user_id}__\${r.client_id}\`,
  user_page_access: r => \`\${r.team_user_id}__\${encodeKey(r.href)}\`,
  asset_versions: r => \`\${r.item_id}__\${r.version_number}\`,
  client_brand: r => r.client_id,
  drive_connection: () => 'team',
  scan_settings: () => 'singleton',
  intake_settings: () => 'singleton',
  assistant_prefs: r => r.clerk_user_id,
  intake_templates: r => encodeKey(r.key),
  scan_mailboxes: r => encodeKey(r.email),
  calendar_accounts: r => encodeKey(r.email),
  asana_project_map: r => r.project_gid,
  asana_tasks: r => r.gid,
  asana_webhooks: r => r.webhook_gid ?? r.id,
}\n`
fs.writeFileSync(OUT, out)
console.log(`wrote ${OUT}: ${names.length} tables`)
