import { describe, it, expect } from 'vitest'
import {
  TABLE_COLUMNS, NULLABLE_COLUMNS, UPDATED_AT_TABLES, NATURAL_KEYS,
  JSON_COLUMNS, JSON_ARRAY_COLUMNS,
} from '@/lib/db-types'
import type {
  Batch, ScheduleEntry, WebhookDelivery, ScanMailbox, ContentItem, TeamUser,
  SocialPost, ScheduleNote, EncodeJob, Board, BoardItem, BoardComment,
} from '@/lib/db-types'

// Compile-time guard: these interface names must exist and be PascalCase
// singular. If a name regresses (e.g. back to `Batche`/`ScanMailboxe`), this
// file fails to type-check under `npx tsc --noEmit` and this test file fails
// to even load under vitest.
const _batch: Pick<Batch, 'id'> = { id: 'x' }
const _entry: Pick<ScheduleEntry, 'id'> = { id: 'x' }
const _delivery: Pick<WebhookDelivery, 'id'> = { id: 'x' }
const _mailbox: Pick<ScanMailbox, 'id'> = { id: 'x' }
const _item: Pick<ContentItem, 'id'> = { id: 'x' }
const _user: Pick<TeamUser, 'id'> = { id: 'x' }
const _post: Pick<SocialPost, 'id'> = { id: 'x' }
const _note: Pick<ScheduleNote, 'id'> = { id: 'x' }
const _encode: Pick<EncodeJob, 'id'> = { id: 'x' }
const _board: Pick<Board, 'id'> = { id: 'x' }
const _boardItem: Pick<BoardItem, 'id'> = { id: 'x' }
const _boardComment: Pick<BoardComment, 'id'> = { id: 'x' }
void _batch, _entry, _delivery, _mailbox, _item, _user, _post, _note, _encode, _board, _boardItem, _boardComment

describe('db-types (generated)', () => {
  it('knows the core tables and their columns', () => {
    expect(TABLE_COLUMNS.content_items).toContain('client_id')
    expect(TABLE_COLUMNS.team_users).toContain('email')
    expect(TABLE_COLUMNS.clients).toContain('name')
  })
  // Where the filing cabinet is, and whose it is. `root_origin` is the flag
  // every Drive write consults before it changes anything: on 'picked' — a
  // folder of the agency's own, handed over through the Google Picker — the
  // app adds files and folders and does nothing else. `drive_folder_origin`
  // is the same question one level down, per client: a folder the app made is
  // its own to share, a folder it adopted is the owner's.
  it('records where the Drive folders came from', () => {
    for (const c of ['root_origin', 'root_folder_name', 'root_owner_email', 'clients_folder_id']) {
      expect(TABLE_COLUMNS.drive_connection).toContain(c)
      expect(NULLABLE_COLUMNS.drive_connection).toContain(c)
    }
    for (const c of ['drive_folder_id', 'drive_folder_origin']) {
      expect(TABLE_COLUMNS.clients).toContain(c)
      expect(NULLABLE_COLUMNS.clients).toContain(c)
    }
  })
  it('marks nullable columns', () => {
    expect(NULLABLE_COLUMNS.content_items).toContain('due_date')
    expect(NULLABLE_COLUMNS.content_items).not.toContain('id')
  })
  // A CARD CARRIES A LINK (the three pages reset). Where the work lives —
  // a Drive or Dropbox URL, labelled by host — and what the manager last
  // said needs changing. All ghost columns, all nullable: every card made
  // before this had neither, and a card with no link is still a card.
  it('knows what a card carries: its link, and the words sent back with it', () => {
    for (const c of ['link_url', 'link_kind', 'change_note', 'change_note_by', 'change_note_at']) {
      expect(TABLE_COLUMNS.content_items).toContain(c)
      expect(NULLABLE_COLUMNS.content_items).toContain(c)
    }
    const _link: ContentItem['link_kind'] = 'drive'
    const _note: ContentItem['change_note'] = null
    void _link, _note
  })
  // What the image editor saves for a VIDEO. No SQL ever created these, so
  // the generator is the only place their shape is written down — and all
  // three are nullable because the overwhelming majority of versions are
  // pictures, or clips nobody has picked a cover for.
  it('knows what a video version can carry', () => {
    for (const c of ['cover_url', 'trim_start', 'trim_end']) {
      expect(TABLE_COLUMNS.asset_versions).toContain(c)
      expect(NULLABLE_COLUMNS.asset_versions).toContain(c)
    }
  })
  // Where the files on a version came from. 'drive' means somebody picked
  // them in the composer's Google Drive tab, so the originals are already in
  // the agency's Drive and are never copied back into it — the owner's ruling
  // that automatic filing is off, written down as a column. Nullable: an
  // ordinary upload has neither, and so does every version made before the
  // picker existed.
  it('remembers a version picked out of Drive', () => {
    for (const c of ['source', 'source_drive_file_id']) {
      expect(TABLE_COLUMNS.asset_versions).toContain(c)
      expect(NULLABLE_COLUMNS.asset_versions).toContain(c)
    }
  })
  // The client's group of accounts at the posting service is
  // `social_profile_id` and has been since the connect flow was written. The
  // Schedule access page writes THAT column: a second one meaning the same
  // thing would be two answers to "which group does this client post from".
  it('has exactly one column for the client’s provider group', () => {
    expect(TABLE_COLUMNS.clients).toContain('social_profile_id')
    expect(TABLE_COLUMNS.clients).not.toContain('zernio_profile_id')
  })
  it('lists the tables that had an updated_at trigger', () => {
    for (const t of ['content_items','batches','team_users','projects','journal_posts','client_contacts','client_notes','client_credentials','agency_credentials','report_settings','client_agreements']) {
      expect(UPDATED_AT_TABLES.has(t as any)).toBe(true)
    }
  })
  // The two ghost tables behind the Schedule calendar: no SQL ever created
  // them, so the generator is the only place their shape is written down.
  it('knows the planned post table', () => {
    expect(TABLE_COLUMNS.social_posts).toEqual([
      'id', 'client_id', 'item_id', 'version_id', 'version_number', 'slides',
      'caption', 'per_channel', 'channels', 'scheduled_for', 'timezone',
      'status', 'publish_job_ids', 'created_by', 'created_at', 'updated_at',
      'sent_at', 'approved_at', 'approved_by', 'approval_mode', 'note',
      // the posting rebuild's stage fields (29 Sep 2026; app/lib/post-stage-core.ts)
      'stage', 'rev', 'stage_at', 'draft_version', 'sent_version', 'approval_steps',
      'approval', 'qc_pass', 'changes_asked', 'client_send', 'last_client_send', 'booking',
      'outcomes', 'problem', 'cancelled', 'assigned_to', 'source_item_id', 'source_deleted',
      // a send to the client in flight — claimed before the email goes (review fix, 29 Sep 2026)
      'sending',
      // the comment-to-DM automation set up while scheduling, frozen with the caption (29 Sep 2026)
      'automation',
      // one of a card's posts, made by the hand-over — the card itself, as a batch (1 Oct 2026)
      'batch',
      // the one portal: the team's choice, the client's word on a booked post, the ask, the history (2 Oct 2026)
      'if_no_answer', 'client_review', 'review_asked', 'client_reviews',
      // one answer per platform: the platforms approved one by one, and the post a split post left (1 Dec 2026)
      'client_review_by', 'split_from',
    ])
    // a post always belongs to a client and an item; a draft may not have
    // picked its version, its time or its words yet
    expect(NULLABLE_COLUMNS.social_posts).not.toContain('client_id')
    expect(NULLABLE_COLUMNS.social_posts).not.toContain('item_id')
    expect(NULLABLE_COLUMNS.social_posts).not.toContain('status')
    // how the post was cleared — 'client' through the approval, 'self' when
    // an account manager cleared it at send time — and null until it is sent
    for (const c of ['version_id', 'version_number', 'scheduled_for', 'caption', 'note',
      'approval_mode', 'approved_by']) {
      expect(NULLABLE_COLUMNS.social_posts).toContain(c)
    }
    // the jsonb columns lib/db.ts has to put back when they read empty
    expect(JSON_COLUMNS.social_posts)
      .toEqual(['slides', 'per_channel', 'channels', 'publish_job_ids',
        'approval', 'qc_pass', 'changes_asked', 'client_send', 'last_client_send', 'booking', 'outcomes', 'cancelled', 'sending', 'automation', 'batch',
        'client_review', 'review_asked', 'client_reviews', 'client_review_by'])
    expect(JSON_ARRAY_COLUMNS.social_posts)
      .toEqual(['slides', 'channels', 'publish_job_ids', 'client_reviews'])
    expect(JSON_ARRAY_COLUMNS.social_posts).not.toContain('per_channel')
    expect(UPDATED_AT_TABLES.has('social_posts')).toBe(true)
  })

  // The three ghost tables behind the board canvas. A board is one of three
  // things — a client's own, a board inside a board, or the sub-page behind
  // a piece of work — and the two nullable parents are how it says which.
  it('knows the canvas: boards, what is on them, and the comments pinned to one item', () => {
    expect(TABLE_COLUMNS.boards).toEqual([
      'id', 'client_id', 'parent_board_id', 'item_id', 'name', 'icon', 'colour',
      'created_by', 'created_at', 'updated_at',
    ])
    expect(NULLABLE_COLUMNS.boards).toContain('parent_board_id')
    expect(NULLABLE_COLUMNS.boards).toContain('item_id')
    for (const c of ['client_id', 'name', 'icon', 'colour']) expect(NULLABLE_COLUMNS.boards).not.toContain(c)
    expect(UPDATED_AT_TABLES.has('boards')).toBe(true)

    // position, size and depth are never null; the per-kind fields all are,
    // because a note has no url and a link has no column title
    expect(TABLE_COLUMNS.board_items).toEqual([
      'id', 'board_id', 'kind', 'x', 'y', 'w', 'h', 'z', 'colour', 'text', 'url', 'label',
      'child_board_id', 'column_title', 'parent_item_id', 'created_by', 'created_at', 'updated_at',
    ])
    for (const c of ['board_id', 'kind', 'x', 'y', 'w', 'h', 'z']) expect(NULLABLE_COLUMNS.board_items).not.toContain(c)
    for (const c of ['colour', 'text', 'url', 'label', 'child_board_id', 'column_title', 'parent_item_id']) {
      expect(NULLABLE_COLUMNS.board_items).toContain(c)
    }
    expect(UPDATED_AT_TABLES.has('board_items')).toBe(true)

    // a comment belongs to ONE item, says who wrote it (and as what, since
    // that decides who may read it) and when, and is resolved or not
    expect(TABLE_COLUMNS.board_comments).toEqual([
      'id', 'board_id', 'item_id', 'author_id', 'author_name', 'author_role', 'body', 'created_at', 'resolved_at',
    ])
    expect(NULLABLE_COLUMNS.board_comments).not.toContain('item_id')
    expect(NULLABLE_COLUMNS.board_comments).not.toContain('author_role')
    expect(NULLABLE_COLUMNS.board_comments).toContain('resolved_at')
    expect(UPDATED_AT_TABLES.has('board_comments')).toBe(false)
  })

  // A ghost COLUMN, not a ghost table: the client row is real SQL, and this
  // one field was added by the generator because Instagram's location is a
  // Facebook Page id nobody can look up at post time.
  it('knows where a client keeps the places it tags posts at', () => {
    expect(TABLE_COLUMNS.clients).toContain('instagram_locations')
    // it is a list, always — an empty one reads back as [] rather than null,
    // so no caller has to guard for both
    expect(NULLABLE_COLUMNS.clients).not.toContain('instagram_locations')
    expect(JSON_COLUMNS.clients).toContain('instagram_locations')
    expect(JSON_ARRAY_COLUMNS.clients).toContain('instagram_locations')
  })

  it('knows the calendar note table', () => {
    expect(TABLE_COLUMNS.schedule_notes).toEqual([
      'id', 'client_id', 'at', 'text', 'created_by', 'created_at', 'updated_at',
    ])
    expect(NULLABLE_COLUMNS.schedule_notes).toEqual(['created_by'])
    expect(JSON_COLUMNS.schedule_notes).toEqual([])
    expect(UPDATED_AT_TABLES.has('schedule_notes')).toBe(true)
  })

  // One request to the encoder for one publish-grade copy. No SQL ever
  // created it, so the generator is the only place its shape is written
  // down. The id IS the claim (`<hash of source url>__<platform>`), which is
  // what makes two people asking for the same copy one encode rather than two
  // — an encode being minutes of a machine's time, not just a row.
  it('knows the copy-job table', () => {
    expect(TABLE_COLUMNS.encode_jobs).toEqual([
      'id', 'source_url', 'platform', 'kind', 'asset_id', 'version_id',
      'slide_index', 'status', 'attempts', 'output_key', 'target_source',
      'bytes', 'width', 'height', 'duration_sec', 'video_kbps', 'stills', 'error',
      'created_at', 'updated_at',
    ])
    // a job always knows what it is copying, for which channel, how many
    // times it has been asked for and where it has got to; everything a
    // finished encode measures is null until it is
    for (const c of ['source_url', 'platform', 'status', 'attempts', 'target_source']) {
      expect(NULLABLE_COLUMNS.encode_jobs).not.toContain(c)
    }
    for (const c of ['asset_id', 'version_id', 'slide_index', 'output_key',
      'bytes', 'width', 'height', 'duration_sec', 'video_kbps', 'error']) {
      expect(NULLABLE_COLUMNS.encode_jobs).toContain(c)
    }
    expect(JSON_COLUMNS.encode_jobs).toEqual([])
    expect(UPDATED_AT_TABLES.has('encode_jobs')).toBe(true)
  })

  // `attempts` is what stops a transient blip — an R2 500, a download that
  // timed out on a slow morning — permanently poisoning every future post of
  // that clip: the stale sweep re-asks three times before giving up. And
  // `target_source` is how a copy quietly made at 2 Mbps instead of 10 can be
  // FOUND, rather than guessed at, when somebody says the video looks soft.
  it('remembers how many tries a copy has had, and what shaped its bitrate', () => {
    const _attempts: EncodeJob['attempts'] = 1
    const _source: EncodeJob['target_source'] = 'measured'
    void _attempts, _source
    expect(TABLE_COLUMNS.encode_jobs).toContain('attempts')
    expect(TABLE_COLUMNS.encode_jobs).toContain('target_source')
    // and what the copy was asked FOR, so a retry asks for the same one: a
    // sweep that forgot the kind and the length rebuilt a measured 10 Mbps
    // job at the 2 Mbps blind fallback while the row still said 'measured'
    expect(TABLE_COLUMNS.encode_jobs).toContain('kind')
    expect(TABLE_COLUMNS.encode_jobs).toContain('duration_sec')
    for (const c of ['kind', 'duration_sec']) {
      expect(NULLABLE_COLUMNS.encode_jobs).toContain(c)
    }
  })

  it('derives natural keys for composite tables', () => {
    expect(NATURAL_KEYS.team_user_clients!({ team_user_id: 'u1', client_id: 'c1' })).toBe('u1__c1')
    expect(NATURAL_KEYS.user_page_access!({ team_user_id: 'u1', href: '/dashboard/x' })).toBe('u1__%2Fdashboard%2Fx')
    expect(NATURAL_KEYS.scan_mailboxes!({ email: 'a.b@x.com' })).toBe('a%2Eb@x%2Ecom')
    expect(NATURAL_KEYS.asana_tasks!({ gid: '123' })).toBe('123')
    expect(NATURAL_KEYS.scan_settings!({})).toBe('singleton')
  })
})
