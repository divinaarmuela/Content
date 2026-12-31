'use client'

import PostLog from './PostLog'
import PostName from './PostName'
import PostFeedPreview from './PostFeedPreview'
import PostVersions, { melb, type SavedVersion } from './PostVersions'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Clock, Eye, Pencil, Plus, Trash2, Wand2, X, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AssetVersion, ClientContact, ContentItem, EncodeJob, PostComment, PostVersion, SocialAccount, SocialPost } from '@/lib/db-types'
import { useRow, useTable } from '@/lib/db-client'
import { MAY_BE_DELETED, mayBeDeleted } from '@/app/lib/post-analytics-core'
import OnePortalPostLine from './OnePortalPostLine'
import { accountSections, ownerLabel } from '../../../lib/account-owner-core'
import { copiesReadyAt, earliestSafeTime } from '@/app/lib/encode-eta-core'
import { TRIAL_CHOICES, TRIAL_SENTENCE, newestFollowerCount, postTrial, trialFollowerMonths, trialFollowersLine } from '@/app/lib/trial-reel-core'
import { coverPatchFor, currentCover } from '@/app/lib/cover-core'
import CoverPicker from './CoverPicker'
import Tour, { useTourOnce } from './Tour'
import { POST_WINDOW_TOUR } from '@/app/lib/tour-core'
import {
  clockPillLabel, composerReducer, groupOptions, initialComposer, moreOptionsFor, optionsFromExtras,
  readLocations, durationWords, mediaUsedBefore,
  type ChannelExtras, type SavedLocation,
} from '@/app/lib/schedule-compose-core'
import {
  AGREED_VIA, APPROVAL_STEPS, APPROVAL_STEPS_LABEL, approvalStepsOf, compositionProblems, defaultApproveBy,
  hatsFor, isReminderSend, lostChannels, postActions, postVersionId, readPostState, STORY_SPLIT_STAGES, storySplitPlan, storyGapAfter,
  type AccountRef, type OfferedAction, type PostAction, type PostActionList, type PostStage, type PostState,
} from '@/app/lib/post-stage-core'
import {
  AGREED_VIA_CHOICES, CLOSE_QUESTION, STAYS_OPEN, opensCreatedPost, answerProblem, applyInstagramChoice, bodyEditable, closeChoices, hasUnsavedChanges,
  defaultPostTime, footerButtons, frozenCopyOf, instagramChoices, instagramCounter,
  noteVersionOf, nowChip, pressAction, questionFor, readPostNotes, timeHint, unsavedPost, windowHeader,
  withWorkingCopy, workingBody, workingCopyOf,
  type Answers, type InstagramChoiceKey, type NoteInput, type PostWindowApi, type Question, type WorkingCopy,
} from '@/app/lib/post-window-core'
import { cardVersionGroups, type SuggestedTime, type VersionGroup } from '@/app/lib/social-schedule-core'
import { clientRecipients, defaultRecipients } from '@/app/lib/client-recipients-core'
import {
  autoKindFor, availableKinds, isPlatform, networkName,
  type MediaItem, type Platform, type PostKind,
} from '@/app/lib/publish-core'
import { quotaWords } from '@/app/lib/quota-core'
import { copiesToPrepare } from '@/app/lib/encode-ahead-core'
import { copyAheadWords } from '@/app/lib/shrink-core'
import { PLATFORM_MEDIA, type AssetProbe } from '@/app/lib/media-fit-core'
import { isMeasured, measureUrl } from '@/app/lib/measure-media-client'
import AssetCheck from '../AssetCheck'
import { usePlayable } from '../usePlayable'
import { buildPostPreview, POST_KIND_WORD, PREVIEW_INTRO } from '@/app/lib/post-preview-core'
import PostPreviewPane from '@/app/components/social/PostPreview'
import { instagramProfileGrid } from '@/app/lib/portal-core'
import type { LiveTile } from '@/app/lib/feed-preview-core'
import type { ChannelOptions } from '@/app/lib/publisher'
import { formatInZone, safeZone } from '@/app/lib/timezone-core'
import CopyDays from './CopyDays'
import type { Slide } from '@/app/lib/version-files-core'
import Chip from '../../ui/Chip'
import PlatformIcon from '../PlatformIcon'
import MetaRouteMark from './MetaRouteMark'
import { useRole } from '../../useRole'
import { useTeamMembers } from '../../production/workHooks'
import type { ImageEditorTarget } from './ImageEditor'
import MediaPicker from './MediaPicker'
import PostNotes from './PostNotes'
import ChannelCaptions from './ChannelCaptions'
import AutomationSection from './AutomationSection'
import { postAutomationProblem, type PostAutomation } from '@/app/lib/comment-automation-core'
import { approvalOnly } from '@/app/lib/approval-only-core'
import { Dropdown, ExtraRow, MenuItem } from './PostOptionRows'
import TimePicker from './TimePicker'
import { Thumb } from './tiles'
import { ShownVideoBox, useShownVideos } from './ShownVideo'
import { addPostNote, postWindowApi } from './post-window-api'

/**
 * THE POST WINDOW — one window for one post, the same wherever it opens
 * (the posting rebuild, 29 Sep 2026; SPEC §4.1 as the owner's decisions 2, 9,
 * 10 and 11 changed it). It replaces NewPostDialog.
 *
 *   TOP     the stage and what happens next — `windowHeader`, read from the
 *           post's own `stage`, never from the edit card (audit B5, W5).
 *   MIDDLE  the post: slides, caption, networks, time. Editable only while it
 *           is a draft; anywhere else it is the FROZEN version, read-only, and
 *           "Edit — makes version N" is a footer button (decision 8).
 *   BOTTOM  only the buttons `postActions` gives this person for this stage,
 *           rendered as they are. A question a button asks, and any refusal,
 *           sits right above the buttons, never below the fold (decision 2;
 *           audit W8). There is no "review only" mode and no second way to
 *           send to the client (audit W6, W10).
 *
 * After a press the window shows what the SERVER says happened, read from the
 * stage the post landed in — never "Booked in" for a booking that failed
 * (audit W4).
 */

/** What the page is told once a press has finished and the window closes. */
export type PostWindowOutcome = {
  postId: string | null
  itemId: string | null
  /** the server's own words: "Passed — now in Ready to post" */
  words: string
  stage: PostStage | 'deleted'
  /** the posting time, for "Show on calendar" */
  at: string | null
  channels: string[]
  /** a post the move made (Post the missing networks, Duplicate) — the page can open it */
  createdPostId?: string | null
  /** a client send by link: the client's page, for the person to paste */
  link?: string | null
}

/** A post that does not exist yet: the piece its files come from. */
export type PostWindowSeed = {
  itemId: string
  title: string
  /** the files it starts with */
  slides: Slide[]
  /** every file of the piece — the media picker's first tab */
  pieceFiles: Slide[]
  /** …and every version of it, newest first (the owner, 30 Sep 2026: "they can use from any version") */
  pieceVersions?: VersionGroup[]
  versionNumber: number | null
  coverUrl: string | null
  /** the time a click on the calendar meant */
  at: string | null
}

/** The client the post belongs to, as the page has already loaded it. */
export type PostWindowContext = {
  clientId: string
  tz: string
  client: {
    name?: string | null
    email?: string | null
    contact_name?: string | null
    client_approval_required?: boolean | null
    /** names the campaign on an automation's link (utm_campaign) */
    slug?: string | null
  } | null
  /** the channels that work — what a new post can be sent to */
  accounts: SocialAccount[]
  /** every channel, working or not — what the guards check a booking against */
  allAccounts?: SocialAccount[]
  contacts?: ClientContact[]
  locations?: SavedLocation[]
  suggested?: SuggestedTime[]
}

type Reply = { action: string; tone: 'ok' | 'error'; text: string; problems: string[] }

const EMPTY_LIST: PostActionList = { primary: null, secondary: [], danger: null }

export default function PostWindow({
  postId: openedId, seed = null, context, onClose, onOpenPost, onEditMedia, onDone, api = postWindowApi, openedRow = null,
}: {
  /** the post's row, when the opener has already read it: the first frame is drawn from it, not from an empty post */
  openedRow?: SocialPost | null
  /** the post to open, or null for a new one made from `seed` */
  postId: string | null
  seed?: PostWindowSeed | null
  context: PostWindowContext
  onClose: () => void
  /** a new post got its id — the page keeps it, so the live row follows */
  onOpenPost?: (postId: string) => void
  /** open the page's one image editor on a picture of this post */
  onEditMedia?: (target: ImageEditorTarget) => void
  /** a press finished and the window closes; the page says what happened */
  onDone?: (outcome: PostWindowOutcome) => void
  /** the server — the real routes unless a test hands in a fake */
  api?: PostWindowApi
}) {
  const { tz, accounts } = context
  const contacts = useMemo(() => context.contacts ?? [], [context.contacts])
  const locations = useMemo(() => context.locations ?? [], [context.locations])
  const suggested = context.suggested ?? []
  const { me } = useRole()
  const team = useTeamMembers(me?.role === 'account_manager' || me?.role === 'super_admin')

  /* ── the post, live ──────────────────────────────────────────────────── */

  const [id, setId] = useState<string | null>(openedId)
  const { row: readRow, loading: rowLoading } = useRow<SocialPost>('social_posts', id)
  // until this window's own read answers, the row its opener already holds stands in (4 Dec 2026: without it the
  // first frame took an opened post for a new one, chose the client's first channel, and dropped it a moment later)
  const row = rowLoading && openedRow && openedRow.id === id ? openedRow : readRow
  const live = useMemo(() => readPostState(row as unknown as Record<string, unknown> | null), [row])
  /** the post as the server last answered a press — drawn at once, until the live row catches up */
  const [answered, setAnswered] = useState<PostState | null>(null)
  const saved: PostState | null = useMemo(() => {
    const a = answered && answered.id === id ? answered : null
    if (live && a) return a.rev > live.rev ? a : live
    return live ?? a
  }, [live, answered, id])
  const itemId = seed?.itemId ?? saved?.source_item_id ?? null
  // taken down on the network since it went out: said where "Open" would be (the owner, 24 Dec 2026)
  const [removed, setRemoved] = useState<string[]>([])
  const posted = saved?.stage === 'posted'
  useEffect(() => {
    setRemoved([])
    if (!id || !posted) return
    let off = false
    void fetch(`/api/posts/${id}/removed`).then(r => (r.ok ? r.json() : null))
      .then((j: { removed?: string[] } | null) => { if (!off && j?.removed) setRemoved(j.removed) }).catch(() => undefined)
    return () => { off = true }
  }, [id, posted])
  const { row: itemRow } = useRow<ContentItem>('content_items', itemId)
  // THE NAME CAN BE CHANGED HERE (PostName, 27 Nov 2026): the name just saved, then the card's live one, then the
  // name the window was opened with — which used to win, and would have kept showing the old name after a rename
  const [renamed, setRenamed] = useState<{ itemId: string; title: string } | null>(null)
  const title = (renamed && renamed.itemId === itemId ? renamed.title : null)
    ?? ((itemRow as { title?: string } | null)?.title?.trim() || null) ?? seed?.title ?? 'Post'

  /* ── the working copy ────────────────────────────────────────────────── */

  // opens on the post's own working copy when the row is already here, so
  // the first frame already judges what the post holds
  const [state, dispatch] = useReducer(composerReducer, null, () => (saved
    ? initialComposer({ itemId: itemId ?? '', postId: saved.id, ...composerFieldsOf(workingCopyOf(saved)) })
    : initialComposer({
      itemId: itemId ?? '',
      postId: openedId,
      slides: seed?.slides ?? [],
      scheduledFor: seed?.at ?? null,
      channels: seed ? (accounts[0] ? [accounts[0].id] : []) : [],
    })))
  const working: WorkingCopy = useMemo(() => ({
    slides: state.slides, caption: state.caption, channels: state.channels,
    perChannel: state.perChannel, scheduledFor: state.scheduledFor,
    ...(state.automation !== undefined ? { automation: state.automation } : {}),
  }), [state.slides, state.caption, state.channels, state.perChannel, state.scheduledFor, state.automation])

  /**
   * The row is live, and the window follows it WITHOUT taking what somebody
   * is typing: a new rev is loaded only while nothing is unsaved. A change
   * that lands under unsaved work is said, not applied.
   */
  const loadedKey = useRef<string | null>(saved ? `${saved.id}:${saved.rev}` : null)
  const [movedUnder, setMovedUnder] = useState(false)
  /** a press of ours is on its way to the server */
  const savingRef = useRef(false)
  useEffect(() => {
    if (!saved) return
    const key = `${saved.id}:${saved.rev}`
    if (loadedKey.current === key) return
    const samePost = loadedKey.current?.startsWith(`${saved.id}:`) ?? false
    // OUR OWN SAVE IS NOT SOMEONE ELSE (live test, 29 Sep 2026): the live row often lands before the Save's own
    // answer, so while a press is in flight a new rev is ours — wait for the answer instead of crying conflict
    if (samePost && state.dirty && savingRef.current) return
    if (samePost && state.dirty) { setMovedUnder(true); return }
    loadedKey.current = key
    setMovedUnder(false)
    dispatch({ type: 'loaded', state: { postId: saved.id, ...composerFieldsOf(workingCopyOf(saved)) } })
  }, [saved, state.dirty])

  /**
   * THE WINDOW RELOADS FROM THE POST THE SERVER ANSWERED WITH — here, at once, never by blanking `loadedKey` and
   * waiting for the effect above (25 Nov 2026, Karly's MGMT carousel: Edit on a booked post, new pictures, booked
   * again — and the OLD pictures went back in, twice). The live row usually lands before a press's own answer; then
   * `saved` does not change when the answer arrives, the effect does not run, and a blank key sat there until the
   * person's next change — which the effect then took for a post it had never loaded and wiped.
   */
  const reloadFrom = (p: PostState) => {
    loadedKey.current = `${p.id}:${p.rev}`
    setAnswered(p)
    setMovedUnder(false)
    dispatch({ type: 'loaded', state: { postId: p.id, ...composerFieldsOf(workingCopyOf(p)) } })
  }

  /* WHOM THE POST IS FOR (15 Sep 2026): a piece made "for" one of the client's
   * people opens a NEW post on that person's channels, not the first account
   * on the list. And never the wrong account ("we might be editing for the
   * client but end up posting"): a person with no account connected starts
   * with NO channel picked, and the window says so. A saved post keeps its own. */
  const postForId = (itemRow as { for_contact_id?: string | null } | null)?.for_contact_id ?? null
  const postForPerson = postForId ? contacts.find(c => c.id === postForId) ?? null : null
  const personHasNoAccounts = !!postForId && !accounts.some(a => a.contact_id === postForId)
  const seededFor = useRef(false)
  useEffect(() => {
    if (seededFor.current || state.postId || !itemRow) return
    const who = postForId
    if (!who) { seededFor.current = true; return }
    const theirs = accounts.filter(a => a.contact_id === who).map(a => a.id)
    seededFor.current = true
    for (const a of accounts) {
      const on = theirs.includes(a.id)
      if (state.channels.includes(a.id) !== on) dispatch({ type: 'channel', id: a.id, on })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemRow, accounts])

  /* ── the clock: a missed time appears while the window is open (audit S12) ── */

  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [])

  /* ── who is looking, and what they may press ─────────────────────────── */

  const unsaved = !id
  const base: PostState | null = saved ?? (unsaved
    ? unsavedPost({ clientId: context.clientId, createdBy: me?.id ?? null, working, timezone: tz, sourceItemId: itemId })
    : null)
  const post = base ? withWorkingCopy(base, working) : null
  const editable = post ? bodyEditable(post) : false
  /** still on its way to being booked: the checks and warnings "before you schedule" only mean
   *  something here — a booked, posted or cancelled post says nothing about what WILL happen
   *  (the owner's check of 30 Sep 2026: a post live for days read "a clean copy is made",
   *  "will not post on LinkedIn" and "reconnect before this can be booked") */
  const beforeBooking = !!post && ['draft', 'quality_check', 'with_client', 'ready'].includes(post.stage)
  const hats = useMemo(() => (me && post ? hatsFor(me, post) : []), [me, post])
  const accountRefs: AccountRef[] = useMemo(
    () => (context.allAccounts ?? accounts).map(a => ({ id: a.id, platform: String(a.platform), live: a.active !== false, name: a.username ?? a.name })),
    [context.allAccounts, accounts])
  const recipients = useMemo(() => clientRecipients(context.client, contacts), [context.client, contacts])
  const list: PostActionList = useMemo(
    () => (post && hats.length > 0
      ? postActions(post, hats, nowMs, { accounts: accountRefs, client: context.client, clientHasContact: recipients.length > 0 })
      : EMPTY_LIST),
    [post, hats, nowMs, accountRefs, context.client, recipients.length])
  const buttons = footerButtons(list)
  const now = nowChip(list)
  // APPROVAL ONLY (the owner, 8 Dec 2026): an account that was connected and is not now can still be picked — the post
  // is made, checked and shown to the client, and goes out at its time once the account is connected again
  const offAccounts = useMemo(() => (context.allAccounts ?? []).filter(a => a.active === false), [context.allAccounts])
  const approval = post ? approvalOnly(post, accountRefs) : null
  /** a Story with several pictures: the Stories it becomes (storySplitPlan), offered while it can be split */
  const storyPlan = post && STORY_SPLIT_STAGES.includes(post.stage) && post.slides.length > 1 ? storySplitPlan(post) : null

  const nameOf = useCallback((who: string | null | undefined) => {
    if (!who) return null
    if (me && who === me.id) return me.name
    return team.find(t => t.id === who)?.name ?? null
  }, [me, team])

  /* ── the frozen version: what the reviewer and the client were sent ──── */

  const versionId = saved && saved.stage !== 'draft' && saved.sent_version != null ? postVersionId(saved.id, saved.sent_version) : null
  const { row: versionRow } = useRow<PostVersion>('post_versions', versionId)
  const frozen = useMemo(() => frozenCopyOf(versionRow as unknown as Record<string, unknown> | null), [versionRow])
  /** what the middle draws: the working copy while it is a draft, the frozen version after */
  const shown: WorkingCopy = editable || !saved ? working : (frozen ?? workingCopyOf(saved))
  const header = post ? windowHeader(post, nowMs, { nameOf, tz, frozenAt: frozen?.frozenAt ?? null, unsaved }) : null

  /* ── what is on screen, read as the composer reads it ────────────────── */

  const chosen = useMemo(() => accountsFor(shown.channels, context.allAccounts ?? accounts), [shown.channels, context.allAccounts, accounts])
  const platforms = useMemo(() => [...new Set(chosen.map(a => String(a.platform)))], [chosen])
  const lost = useMemo(() => (post ? lostChannels({ channels: shown.channels }, accountRefs) : []), [post, shown.channels, accountRefs])
  const [picking, setPicking] = useState(false)
  const [pane, setPane] = useState<'write' | 'preview'>('write')
  // THE WIDE WINDOW (the owner, 27 Oct 2026: "they need to scroll and it's hard to see everything — make it bigger,
  // no more scrolling in the popup"): from 1024px the window is three columns — the media, the writing, and the
  // preview with the notes — so nothing is behind a tab or below the fold. A phone keeps the one column and the tabs.
  const wide = useWideWindow()
  const showPreview = wide || pane === 'preview'
  /** the open section of the wide window's right side */
  const [section, setSection] = useState<WindowSection>('caption')
  // THE LOG'S NUMBER: moves on this post since this person last opened its Log (the owner, 2 Nov 2026). Kept in this
  // browser — a convenience, not a record; a private window simply shows every move as new
  const [logSeen, setLogSeen] = useState<number | null>(null)
  useEffect(() => {
    if (!id) return
    try { const v = Number(localStorage.getItem(`mdm.postlog.seen.${id}`)); setLogSeen(Number.isFinite(v) ? v : 0) } catch { setLogSeen(0) }
  }, [id])
  useEffect(() => {
    if (section !== 'log' || !id || !saved) return
    try { localStorage.setItem(`mdm.postlog.seen.${id}`, String(saved.rev)) } catch { /* convenience only */ }
    setLogSeen(saved.rev)
  }, [section, id, saved])
  const [chosenSlide, setChosenSlide] = useState(0)

  // measure a slide nobody measured, so the checks below can judge its shape. ALSO WHEN THE POST CANNOT BE EDITED
  // (the owner, 17 Dec 2026: Alia's carousel went out with side bars on its middle picture — the shape check exists,
  // but two of its three files had no size recorded and, the post being past Draft, nobody measured them, so the
  // check had nothing to judge). Past Draft the sizes are only remembered for the check, never written to the post.
  const [sizes, setSizes] = useState<Record<string, { width?: number; height?: number; seconds?: number }>>({})
  useEffect(() => {
    const todo = shown.slides.filter(sl => !isMeasured(sl) && !sizes[sl.url])
    if (todo.length === 0) return
    let cancelled = false
    void Promise.all(todo.map(async sl => [sl.url, await measureUrl(sl.url, sl.type)] as const)).then(found => {
      if (cancelled) return
      const by = new Map(found.filter(([, m]) => m.width && m.height))
      if (by.size === 0) return
      setSizes(cur => ({ ...cur, ...Object.fromEntries(by) }))
      if (editable) dispatch({ type: 'measured', slides: state.slides.map(sl => (by.has(sl.url) ? { ...sl, ...by.get(sl.url) } : sl)) })
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, shown.slides.map(sl => sl.url).join('|')])

  const playable = usePlayable()
  const probes = useMemo<AssetProbe[]>(() => shown.slides.map(sl => {
    const m = sl.width && sl.height ? sl : { ...sizes[sl.url], ...sl, width: sizes[sl.url]?.width, height: sizes[sl.url]?.height }
    const seconds = sl.seconds ?? sizes[sl.url]?.seconds
    return {
      url: sl.url, type: sl.type,
      ...(sl.bytes ? { bytes: sl.bytes } : {}),
      ...(m.width && m.height ? { width: m.width, height: m.height } : {}),
      ...(seconds ? { seconds } : {}),
    }
  }), [shown.slides, sizes])
  const checkPlatforms = useMemo(() => platforms.filter(isPlatform), [platforms])
  const checkKinds = useMemo(() => {
    const out: Partial<Record<Platform, PostKind>> = {}
    for (const a of chosen) {
      const p = String(a.platform)
      const k = shown.perChannel[a.id]?.kind
      if (isPlatform(p) && k) out[p] = k as PostKind
    }
    return out
  }, [chosen, shown.perChannel])

  /** the channels a clean copy of a big video is being made for */
  const copyAsks = useMemo(() => {
    const video = shown.slides.length === 1 && shown.slides[0].type === 'video' ? shown.slides[0] : null
    if (!video || typeof video.bytes !== 'number') return []
    const list: Platform[] = []
    const kindFor: Partial<Record<Platform, PostKind>> = {}
    const own: Partial<Record<Platform, MediaItem[]>> = {}
    for (const account of chosen) {
      const p = String(account.platform)
      if (!isPlatform(p)) continue
      list.push(p)
      const extras = shown.perChannel[account.id]
      if (extras?.kind) kindFor[p] = extras.kind as PostKind
      if (extras?.slides?.length) own[p] = extras.slides.map(sl => ({ url: sl.url, type: sl.type === 'video' ? 'video' as const : 'image' as const }))
    }
    // the clip's length goes in: without it every copy is budgeted for the channel's whole
    // ceiling (LinkedIn's 30 minutes), no bitrate fits, and a 2-minute video was called
    // "Will not post" on LinkedIn while the server, which knows the length, made the copy
    return copiesToPrepare({
      probes: [{ url: video.url, type: 'video', bytes: video.bytes, ...(video.seconds ? { seconds: video.seconds } : {}) }],
      platforms: list, kinds: kindFor, own,
    })
  }, [shown.slides, shown.perChannel, chosen])
  const copyPlatforms = useMemo(() => copyAsks.map(a => a.platform), [copyAsks])
  const preparingCopy = copyAsks.length > 0 ? copyAheadWords(copyAsks.map(a => PLATFORM_MEDIA[a.platform]?.label ?? a.platform)) : null

  /* the earliest time the encoder's copies can make — a draft's default time moves to it; a chosen one is never moved */
  const encodeRows = useTable<EncodeJob>('encode_jobs')
  const videoUrl = shown.slides.length === 1 && shown.slides[0].type === 'video' ? shown.slides[0].url : null
  const copiesReady = useMemo(() => {
    if (!videoUrl) return null
    return copiesReadyAt((encodeRows.rows ?? []).filter(r => r.source_url === videoUrl), chosen.map(a => String(a.platform)), Date.now())
  }, [encodeRows.rows, videoUrl, chosen])
  const safeAt = useMemo(
    () => (copiesReady === null ? null : Math.ceil(earliestSafeTime(Date.now(), copiesReady) / 60_000) * 60_000),
    [copiesReady])
  const chosenMs = shown.scheduledFor ? new Date(shown.scheduledFor).getTime() : NaN
  const beforeCopies = safeAt !== null && Number.isFinite(chosenMs) && chosenMs < safeAt
  const pickedTime = useRef(false)
  useEffect(() => {
    if (!editable || !beforeCopies || safeAt === null || pickedTime.current) return
    dispatch({ type: 'time', iso: new Date(safeAt).toISOString(), quiet: true })
  }, [editable, beforeCopies, safeAt])
  const copyNames = [...new Set(chosen.map(a => networkName(String(a.platform))))].join(', ')
  const copiesLine = safeAt === null || copiesReady === null ? null
    : `Clean copies for ${copyNames} are still being made — ready by about ${formatInZone(new Date(copiesReady).toISOString(), tz, 'time')}. ${
      beforeCopies
        ? `The time on this post is before that — the earliest safe time is ${formatInZone(new Date(safeAt).toISOString(), tz, 'time')}.`
        : `The earliest safe time is ${formatInZone(new Date(safeAt).toISOString(), tz, 'time')}.`
    }`

  /* ── the post type, the trial reel, the options ───────────────────────── */

  const lead = platforms[0]
  const media = useMemo(() => shown.slides.map(s => ({ url: s.url, type: s.type })), [shown.slides])
  const kinds: PostKind[] = lead && isPlatform(lead) ? availableKinds(lead, media) : []
  const pickedKind = (shown.perChannel[chosen[0]?.id ?? '']?.kind ?? '') as PostKind | ''
  const autoKind = lead && isPlatform(lead) ? autoKindFor(lead, media) : null
  const effectiveKind = pickedKind || autoKind || undefined
  const allStory = chosen.length > 0 && chosen.every(a => {
    const p = String(a.platform)
    const k = shown.perChannel[a.id]?.kind ?? (isPlatform(p) ? autoKindFor(p, media) : null)
    return k === 'story'
  })
  const instagramChannels = chosen.filter(a => String(a.platform) === 'instagram')
  const trial = postTrial(shown.perChannel, instagramChannels)
  const trialPossible = editable && instagramChannels.length > 0
    && media.length === 1 && media[0].type === 'video' && availableKinds('instagram', media).includes('reel')
  const setTrial = (strategy: 'MANUAL' | 'SS_PERFORMANCE' | '') => {
    for (const a of instagramChannels) dispatch({ type: 'extra', channel: a.id, patch: { kind: 'reel', trialGraduation: strategy || undefined } })
  }
  const mediaLead: 'video' | 'image' | null = shown.slides[0] ? (shown.slides[0].type === 'video' ? 'video' : 'image') : null
  const options = moreOptionsFor(platforms, effectiveKind, mediaLead)
  const groups = groupOptions(options)
  const picked = chosenSlide < shown.slides.length ? chosenSlide : 0
  const shownSlide = shown.slides[picked] ?? null
  // a .mov original: Cloudflare's preview of it, or its still and "Preview being made" — never a black
  // box. What is SHOWN only; the slides that are published are untouched (1 Oct 2026)
  const shownFor = useShownVideos(shown.slides)
  // THE CHOSEN COVER IS WHAT THE PREVIEW SHOWS before play (the owner, 2 Nov 2026: Manal changed a cover, it was saved
  // and booked, but the preview still showed the video's own first frame — "it still shows the old one")
  const chosenCover = currentCover(shown.perChannel, chosen.map(a => ({ id: a.id, platform: String(a.platform) })), null)?.url ?? null
  const videoView = (s: { url: string; type?: string; name?: string } | null, label: string, className: string, compact = false) => {
    if (!s || s.type !== 'video') return null
    const v = shownFor(s.url)
    const isThis = shown.slides[0]?.url === s.url && !!chosenCover
    if (v.kind === 'file') {
      return isThis && !compact
        ? <video src={playable(s.url)} poster={chosenCover!} controls muted playsInline preload="none" aria-label={label} className={cn('bg-ink object-contain', className)} />
        : null
    }
    return <ShownVideoBox shown={isThis ? { ...v, poster: chosenCover } : v} label={label} className={className} compact={compact} />
  }

  /* the lists only the network knows — playlists, pages, privacy levels, today's cap. Drafts only. */
  const [lists, setLists] = useState<Record<string, ChannelOptions>>({})
  const asked = useRef<Set<string>>(new Set())
  const needsList = useMemo(() => new Set([...options.filter(o => o.source).flatMap(o => o.platforms), 'instagram', 'tiktok']), [options])
  const askedKind = mediaLead === 'image' ? 'photo' : 'video'
  useEffect(() => {
    if (!editable) return
    let on = true
    for (const account of chosen) {
      if (!needsList.has(String(account.platform))) continue
      const key = `${account.id}:${askedKind}`
      if (asked.current.has(key)) continue
      asked.current.add(key)
      fetch(`/api/social/schedule/options?accountId=${encodeURIComponent(account.id)}&mediaType=${askedKind}`)
        .then(r => (r.ok ? r.json() : null))
        .then(json => {
          if (!on || !json || json.error) return
          const listed = json as ChannelOptions
          setLists(prev => ({ ...prev, [account.id]: listed }))
          // what the ACCOUNT forbids becomes the post's answer — never turning on what nobody asked for
          const seedI = listed.interactions
          if (!seedI) return
          const patch: ChannelExtras = {}
          if (!seedI.allowComment) patch.allowComment = false
          if (!seedI.allowDuet) patch.allowDuet = false
          if (!seedI.allowStitch) patch.allowStitch = false
          if (Object.keys(patch).length > 0) dispatch({ type: 'extra', channel: account.id, patch, seeded: true })
        })
        .catch(() => { /* an unreadable list is a box to type in, not a failure */ })
    }
    return () => { on = false }
  }, [editable, chosen, needsList, askedKind])
  const caps = useMemo(() => {
    const lines: { id: string; line: string }[] = []
    const stops: string[] = []
    for (const account of chosen) {
      const listed = lists[account.id]
      if (!listed) continue
      const { line, problem } = quotaWords({ platform: String(account.platform), handle: account.username ?? account.name, quota: listed.quota, canPostMore: listed.canPostMore })
      if (line) lines.push({ id: account.id, line })
      if (problem) stops.push(problem)
    }
    const soon = !shown.scheduledFor || new Date(shown.scheduledFor).getTime() - Date.now() < 24 * 3600_000
    return { lines, stops: soon ? stops : [] }
  }, [chosen, lists, shown.scheduledFor])
  const tiktokLimit = useMemo(() => {
    const account = chosen.find(a => String(a.platform) === 'tiktok')
    const seconds = account ? lists[account.id]?.maxVideoDurationSec : null
    if (!seconds || mediaLead !== 'video') return null
    return `This TikTok account takes videos up to ${durationWords(seconds)} long.`
  }, [chosen, lists, mediaLead])

  const preview = useMemo(() => buildPostPreview({
    caption: shown.caption,
    media: shown.slides.map(sl => ({ url: sl.url, type: sl.type, name: sl.name })),
    channels: chosen.map(a => {
      const extras = shown.perChannel[a.id]
      const opts = optionsFromExtras(extras)
      const place = locations.find(l => l.pageId === String(opts.locationId ?? ''))
      return {
        id: a.id, platform: String(a.platform), handle: a.username ?? null, name: a.name ?? null, avatarUrl: a.avatar_url,
        options: opts,
        media: extras?.slides?.length ? extras.slides.map(sl => ({ url: sl.url, type: sl.type, name: sl.name })) : null,
        placeName: place?.name ?? null,
      }
    }),
  }), [shown.slides, shown.caption, shown.perChannel, chosen, locations])

  /** HOW IT SITS ON THE CLIENT'S INSTAGRAM (the owner's decision 16): the same
   *  grid the client's review page shows — this post first, then the newest
   *  posts already live there. Only when Instagram is one of its channels. */
  const clientPostsKey = useMemo(() => ({ client_id: context.clientId }), [context.clientId])
  const clientPosts = useTable<SocialPost>('social_posts', { by: clientPostsKey, enabled: showPreview || picking })
  // the picker's "Used before" tab — every file on this client's other posts (26 Oct 2026)
  const usedBefore = useMemo(
    () => mediaUsedBefore(clientPosts.rows as unknown as Parameters<typeof mediaUsedBefore>[0], context.clientId, id),
    [clientPosts.rows, context.clientId, id])
  // the post's Instagram account — whose real feed sits under the booked posts, as on the portal's "Your feed"
  const igAccountId = useMemo(() => {
    const all = context.allAccounts ?? accounts
    return shown.channels.find(acc => String(all.find(a => a.id === acc)?.platform ?? '') === 'instagram') ?? null
  }, [context.allAccounts, accounts, shown.channels])
  // THE PORTAL'S FEED (the owner, 2 Nov 2026: "doesnt fetch … the current instagram posts, like client portal"):
  // the same route the Preview reads, which reads the portal's own `feedFor` (portal_feeds, Zernio's 25 newest)
  const [liveFeed, setLiveFeed] = useState<LiveTile[] | null>(null)
  useEffect(() => {
    if (!igAccountId || !showPreview) return
    let alive = true
    void fetch(`/api/social/schedule/feed?account=${encodeURIComponent(igAccountId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (alive) setLiveFeed(Array.isArray(j?.tiles) ? j.tiles : []) })
      .catch(() => { if (alive) setLiveFeed([]) })
    return () => { alive = false }
  }, [igAccountId, showPreview])
  // the client's posts, read once for the Instagram grid and the Feed preview tab
  const clientStates = useMemo(() => clientPosts.rows
    .filter(r => r.client_id === context.clientId)
    .map(r => readPostState(r as unknown as Record<string, unknown>))
    .filter((p): p is PostState => !!p), [clientPosts.rows, context.clientId])
  const grid = useMemo(() => {
    const all = context.allAccounts ?? accounts
    const platformOf = (acc: string) => all.find(a => a.id === acc)?.platform ?? null
    if (!igAccountId) return null
    const others = clientStates
    // this post among the client's BOOKED Instagram posts, latest top left, above what is already live
    return instagramProfileGrid(
      { id: id ?? '', channels: shown.channels, slides: shown.slides, per_channel: shown.perChannel, scheduled_for: shown.scheduledFor ?? null, caption: shown.caption, outcomes: saved?.outcomes ?? null },
      others, platformOf, liveFeed ?? [],
    )
  }, [context.allAccounts, accounts, igAccountId, shown.channels, shown.slides, shown.perChannel, shown.scheduledFor, shown.caption, saved?.outcomes, clientStates, id, liveFeed])
  // the Feed preview tab's post: what is on screen, as `networkFeedPreview` reads it
  const feedPost = useMemo(() => ({
    id: id ?? '', channels: shown.channels, slides: shown.slides, caption: shown.caption,
    per_channel: shown.perChannel as Parameters<typeof PostFeedPreview>[0]['post']['per_channel'], scheduled_for: shown.scheduledFor ?? null,
    client_review: saved?.client_review ?? null, if_no_answer: saved?.if_no_answer ?? null, sent_version: saved?.sent_version ?? null, outcomes: saved?.outcomes ?? null,
  }), [id, shown.channels, shown.slides, shown.caption, shown.perChannel, shown.scheduledFor, saved?.client_review, saved?.if_no_answer, saved?.sent_version, saved?.outcomes])
  const feedAccounts = useMemo(() => (context.allAccounts ?? accounts).map(a => ({ id: a.id, platform: String(a.platform), username: a.username ?? null, name: a.name ?? null })),
    [context.allAccounts, accounts])
  const feedNetworks = useMemo(() => shown.channels.some(acc => ['instagram', 'facebook', 'tiktok', 'linkedin'].includes(String(feedAccounts.find(a => a.id === acc)?.platform ?? ''))),
    [shown.channels, feedAccounts])

  /* ── what is wrong with the draft on screen — the same rule the server runs ── */

  const composition = useMemo(
    // a STORY SET is made into one Story per file on booking, so 'one item per Story' and 'no mixing' do not apply (2 Nov 2026)
    () => (post && editable ? compositionProblems(post, accountRefs, nowMs) : [])
      .filter(p => !(storyPlan?.ok && /Story takes exactly one|cannot mix photos and video/i.test(p))),
    [post, editable, accountRefs, nowMs, storyPlan])
  const igCounter = editable ? instagramCounter(working, accountRefs) : null
  const igChoices = editable ? instagramChoices(working, accountRefs) : null
  const draftTimeHint = editable ? timeHint(state.scheduledFor, nowMs, false) : null

  /* ── notes, per file ─────────────────────────────────────────────────── */

  const noteQuery = useMemo(() => ({ post_id: id ?? '' }), [id])
  const noteRows = useTable<PostComment>('post_comments', { by: noteQuery, enabled: !!id })
  const notes = useMemo(() => readPostNotes(noteRows.rows as unknown as Record<string, unknown>[]), [noteRows.rows])
  const addNote = useCallback((note: NoteInput) => (id ? addPostNote(id, note) : Promise.resolve({ ok: false as const, reason: 'Save the post first.' })), [id])

  /* ── pressing a button ───────────────────────────────────────────────── */

  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<{ q: Question; answers: Answers; problem: string | null } | null>(null)
  const [reply, setReply] = useState<Reply | null>(null)
  const [closing, setClosing] = useState(false)
  const messagesRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (reply || asking || closing) messagesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [reply, asking, closing])

  const defaultsFor = (q: Question): Answers => ({
    note: '',
    agreed_via: null,
    assign_to: post?.created_by ?? null,
    scheduled_for: q.needs.includes('time')
      ? (post?.scheduled_for && new Date(post.scheduled_for).getTime() > nowMs ? post.scheduled_for : defaultPostTime(nowMs))
      : null,
    confirm: null,
    steps: post ? approvalStepsOf(post, context.client) : null,
    send_to: defaultRecipients(recipients),
    // a reminder is always an email (there is no link to copy for it)
    via: recipients.length > 0 || isReminderSend(q.action) ? 'email' : 'link',
    // decision 11: the client's answer-by, shown with its default so the person can move it. A resend
    // picks a new posting time, so its default comes from that time on the server; a reminder keeps
    // the answer-by the client already has, so it asks for none.
    approve_by: q.needs.includes('recipients') && q.action !== 'resend_new_time' && !isReminderSend(q.action) && post
      ? defaultApproveBy(post.scheduled_for, nowMs)
      : null,
  })

  /**
   * MAKE THE STORIES: a draft is saved first (the split is of what is on screen), the server makes one Story post per
   * picture and retires this one (splitStoryPost), and an approved post's Stories are then booked in, in order. A
   * Story that cannot be booked is left on Ready to post with its reason — the others are not held back by it.
   */
  /** `schedule`: Schedule it was pressed on a draft with several Story frames — each Story is scheduled from that time, in
   *  order, spaced as storySplitPlan spaces them (a minute after a picture, longer after a video) */
  const splitStories = async (schedule?: { at: string }) => {
    if (!post || busy) return
    setReply(null)
    let pid = id
    let rev = saved?.rev ?? null
    if (unsaved || (post.stage === 'draft' && state.dirty)) {
      setBusy(true)
      const r = await pressAction(api, { post: saved, itemId, working, dirty: true, timezone: tz, action: 'save', answers: {} as Answers })
      setBusy(false)
      if (!r.ok || !r.postId || !r.post) { setReply({ action: 'save', tone: 'error', text: r.ok ? 'It could not be saved first' : r.reason, problems: [] }); return }
      pid = r.postId
      rev = r.post.rev
    }
    if (!pid) return
    setBusy(true)
    const made = await fetch(`/api/posts/${encodeURIComponent(pid)}/split-story`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expect_rev: rev }),
    }).then(r => r.json()).catch(() => ({ ok: false, reason: 'It did not reach the server — nothing has changed. Try again.' })) as
      { ok: true; postIds: string[]; words: string } | { ok: false; reason: string }
    if (!made.ok) { setBusy(false); setReply({ action: 'save', tone: 'error', text: made.reason, problems: [] }); return }
    let words = made.words
    if (post.stage === 'draft' && schedule) {
      // SCHEDULE IT ON A DRAFT WITH SEVERAL FRAMES (2 Nov 2026: Renee pressed Schedule it and was told 'A Story takes exactly
      // one image or video'): every Story is scheduled, in order, from the time picked
      const refused: string[] = []
      let at = Date.parse(schedule.at)
      for (const [i, sid] of made.postIds.entries()) {
        const b = await api.act(sid, { action: 'schedule_direct', expect_rev: 0, scheduled_for: new Date(at).toISOString(), note: `Story ${i + 1} of ${made.postIds.length}` })
        if (!b.ok) refused.push(`Story ${i + 1}: ${b.reason}`)
        at += storyGapAfter(post.slides[i] ?? { type: 'image' }) * 60_000
      }
      words = refused.length ? `${made.postIds.length} Stories made; not all scheduled — ${refused.join(' · ')}` : `${made.postIds.length} Stories scheduled in order from ${melb(schedule.at)}`
    }
    if (post.stage === 'ready') {
      // ONLY STORY 1 IS BOOKED. Each next one is posted by the app the moment the one before it is live, so the order
      // can never swap (the owner, 2 Nov 2026) — advanceStoryChain on the server
      const b = await api.act(made.postIds[0], { action: 'book', expect_rev: 0, version: 1 })
      words = b.ok
        ? `${made.postIds.length} Stories made. Story 1 is booked in; each next one goes out the moment the one before it is live`
        : `${made.postIds.length} Stories made. Story 1 was not booked: ${b.reason} — book it, and the rest follow it in order`
    }
    setBusy(false)
    const outcome: PostWindowOutcome = {
      postId: made.postIds[0] ?? null, itemId, words, stage: post.stage === 'ready' || schedule ? 'booked' : 'draft',
      at: schedule?.at ?? post.scheduled_for, channels: [...post.channels], createdPostId: null, link: null,
    }
    if (onDone) onDone(outcome)
    else setReply({ action: 'save', tone: 'ok', text: words, problems: [] })
  }

  /**
   * A NEW COVER ON A BOOKED POST, IN ONE STEP (the owner, 2 Nov 2026 — Manal's two posts came off the schedule when a
   * booked post was opened to change it): off the schedule, the cover written onto the chosen channels, and booked back
   * in for the SAME time on the SAME channels. Its approval stands. A step that is refused leaves the post as a draft
   * with the reason said here and in its Log — never silently off the schedule.
   */
  const [coverNote, setCoverNote] = useState<string | null>(null)
  /** a cover still saving: Save / Schedule wait for it, or the post goes out without it (the Alia reel, 10 Dec 2026) */
  const [coverSaving, setCoverSaving] = useState(false)
  // a draft's cover is kept once the draft is saved: the note says so then
  useEffect(() => { if (!state.dirty && coverNote?.startsWith('Cover set')) setCoverNote('Cover saved') }, [state.dirty, coverNote])
  // THE LAST 15 MINUTES: the files are being prepared, nothing on a booked post changes (said on the window, 2 Nov 2026)
  const lockedSoon = !!saved && saved.stage === 'booked' && !!saved.scheduled_for && Date.parse(saved.scheduled_for) - nowMs < 15 * 60_000
  const editsUntil = saved?.scheduled_for ? new Date(Date.parse(saved.scheduled_for) - 15 * 60_000).toISOString() : null
  const mayRecover = !!saved && saved.stage === 'booked' && !lockedSoon && !!me && ['super_admin', 'account_manager', 'scheduler', 'tester'].includes(me.role)
  /** a booked post's CAPTION changed the same way (Renee, 2 Nov 2026: 'edit time and caption without making a new version' —
   *  Manal: 'version tracked'): it stays booked for the same time, and the change is a saved version and a Log line */
  const [quickCaption, setQuickCaption] = useState<{ caption: string; per: Record<string, string> } | null>(null)
  const changeBookedCaption = async (caption: string, per: Record<string, string>) => {
    if (!saved || !id || busy) return
    const at = saved.scheduled_for
    if (!at || Date.parse(at) - Date.now() < 15 * 60_000) { setReply({ action: 'save', tone: 'error', text: 'It goes out in under 15 minutes — too close to change the caption now.', problems: [] }); return }
    setBusy(true); setReply(null)
    const off = await api.act(id, { action: 'edit_booked', expect_rev: saved.rev, confirm: true, note: 'Changing the caption' })
    if (!off.ok || !off.post) { setBusy(false); setReply({ action: 'save', tone: 'error', text: off.ok ? 'It could not be taken off to change the caption' : off.reason, problems: [] }); return }
    const p = off.post
    const perChannel = { ...p.per_channel }
    for (const [ch, words] of Object.entries(per)) perChannel[ch] = { ...(perChannel[ch] ?? {}), caption: words }
    const s1 = await api.save(id, { slides: p.slides, caption, channels: p.channels, per_channel: perChannel, scheduled_for: at,
      timezone: p.timezone ?? tz ?? 'Australia/Melbourne', ...(p.automation ? { automation: p.automation } : {}), expect_rev: p.rev } as never)
    const rev = s1.ok ? readPostState(s1.row)?.rev : null
    const back = rev == null ? null : await api.act(id, { action: 'schedule_direct', expect_rev: rev, scheduled_for: at, note: 'Caption changed — booked back in for the same time' })
    setBusy(false)
    if (!back?.ok) {
      const why = !s1.ok ? s1.reason : back && !back.ok ? back.reason : 'it could not be booked back in'
      setReply({ action: 'save', tone: 'error', text: `The caption was not changed and the post is now a draft: ${why}. Book it again from here.`, problems: [] })
      if (back && !back.ok && back.post) reloadFrom(back.post)
      return
    }
    if (back.post) reloadFrom(back.post)
    setQuickCaption(null)
    setReply({ action: 'save', tone: 'ok', text: `Caption changed — still booked for ${melb(at)}. The old caption is in Versions.`, problems: [] })
  }

  /** a booked post's AUTOMATION set the same way (the owner, 12 Nov 2026: "my team needs to do the automation … it should
   *  just be the option tab"): the Options tab stays on a booked post, the box is filled in there and Save keeps it
   *  booked for the same time. The automation is made at Zernio when the booking goes back in (armPostAutomations). */
  const [quickAuto, setQuickAuto] = useState<PostAutomation | null>(null)
  const changeBookedAutomation = async (next: PostAutomation) => {
    if (!saved || !id || busy) return
    const at = saved.scheduled_for
    if (!at || Date.parse(at) - Date.now() < 15 * 60_000) { setReply({ action: 'save', tone: 'error', text: 'It goes out in under 15 minutes — too close to change the automation now.', problems: [] }); return }
    const problem = next.on ? postAutomationProblem(next, context.client?.slug ?? null) : null
    if (problem) { setReply({ action: 'save', tone: 'error', text: problem, problems: [] }); return }
    setBusy(true); setReply(null)
    const off = await api.act(id, { action: 'edit_booked', expect_rev: saved.rev, confirm: true, note: 'Changing the automation' })
    if (!off.ok || !off.post) { setBusy(false); setReply({ action: 'save', tone: 'error', text: off.ok ? 'It could not be taken off to change the automation' : off.reason, problems: [] }); return }
    const p = off.post
    const s1 = await api.save(id, { slides: p.slides, caption: p.caption, channels: p.channels, per_channel: p.per_channel, scheduled_for: at,
      timezone: p.timezone ?? tz ?? 'Australia/Melbourne', automation: next, expect_rev: p.rev } as never)
    const rev = s1.ok ? readPostState(s1.row)?.rev : null
    const back = rev == null ? null : await api.act(id, { action: 'schedule_direct', expect_rev: rev, scheduled_for: at, note: 'Automation changed — booked back in for the same time' })
    setBusy(false)
    if (!back?.ok) {
      const why = !s1.ok ? s1.reason : back && !back.ok ? back.reason : 'it could not be booked back in'
      setReply({ action: 'save', tone: 'error', text: `The automation was not saved and the post is now a draft: ${why}. Book it again from here.`, problems: [] })
      if (back && !back.ok && back.post) reloadFrom(back.post)
      return
    }
    if (back.post) reloadFrom(back.post)
    setQuickAuto(null)
    setReply({ action: 'save', tone: 'ok', text: next.on ? `Automation saved — still booked for ${melb(at)}. It starts when the post goes out.` : `Automation turned off — still booked for ${melb(at)}.`, problems: [] })
  }

  const changeBookedCover = async (url: string | null, ids: string[] | null) => {
    if (!saved || !id || busy) return
    const at = saved.scheduled_for
    if (!at || Date.parse(at) - Date.now() < 15 * 60_000) {
      setReply({ action: 'save', tone: 'error', text: 'It goes out in under 15 minutes — too close to change the cover now.', problems: [] })
      return
    }
    setBusy(true); setReply(null)
    const off = await api.act(id, { action: 'edit_booked', expect_rev: saved.rev, confirm: true, note: 'Changing the cover' })
    if (!off.ok || !off.post) { setBusy(false); setReply({ action: 'save', tone: 'error', text: off.ok ? 'It could not be taken off to change the cover' : off.reason, problems: [] }); return }
    const p = off.post
    const per = { ...p.per_channel }
    for (const a of chosen.filter(x => !ids || ids.includes(x.id))) {
      const patch = coverPatchFor(String(a.platform), url)
      if (Object.keys(patch).length) per[a.id] = { ...(per[a.id] ?? {}), ...patch }
    }
    const savedCopy = await api.save(id, {
      slides: p.slides, caption: p.caption, channels: p.channels, per_channel: per, scheduled_for: at,
      timezone: p.timezone ?? tz ?? 'Australia/Melbourne', ...(p.automation ? { automation: p.automation } : {}), expect_rev: p.rev,
    } as never)
    const rev = savedCopy.ok ? readPostState(savedCopy.row)?.rev : null
    const back = rev == null ? null : await api.act(id, { action: 'schedule_direct', expect_rev: rev, scheduled_for: at, note: 'Cover changed — booked back in for the same time' })
    setBusy(false)
    if (!back?.ok) {
      const why = !savedCopy.ok ? savedCopy.reason : back && !back.ok ? back.reason : 'it could not be booked back in'
      setReply({ action: 'save', tone: 'error', text: `The cover was not changed and the post is now a draft: ${why}. Book it again from here.`, problems: [] })
      if (back && !back.ok && back.post) setAnswered(back.post)
      return
    }
    if (back.post) setAnswered(back.post)
    setReply({ action: 'save', tone: 'ok', text: 'Cover changed — booked back in for the same time', problems: [] })
    setCoverNote(`Cover saved — booked back in for ${melb(at)}`)
  }

  /**
   * BRING A SAVED VERSION BACK (the owner, 2 Nov 2026): the post becomes a draft holding that version — through the moves
   * a person would make (Re-book a cancelled post, Edit a booked or sent one), then the version written in as the
   * working copy. With `book`, it is then booked for that version's own time, as it was. Every step is in the Log.
   */
  const bringBack = async (v: SavedVersion, book: boolean) => {
    if (!saved || !id || busy) return
    setBusy(true); setReply(null); savingRef.current = true
    const fail = (why: string) => { setBusy(false); savingRef.current = false; setReply({ action: 'save', tone: 'error', text: why, problems: [] }) }
    let p: PostState = saved
    const step = async (action: PostAction, extra: Record<string, unknown> = {}) => {
      const r = await api.act(id, { action, expect_rev: p.rev, ...extra } as never)
      if (!r.ok || !r.post) return r.ok ? 'It did not answer' : r.reason
      p = r.post
      return null
    }
    const why = p.stage === 'cancelled' ? await step('rebook')
      : p.stage === 'booked' ? await step('edit_booked', { confirm: true, note: `Bringing back version ${v.n}` })
      : p.stage === 'draft' ? null
      : ['quality_check', 'with_client', 'ready'].includes(p.stage) ? await step('edit', { note: `Bringing back version ${v.n}` })
      : `A post that is ${p.stage} cannot be changed.`
    if (why) return fail(why)
    const s = await api.save(id, {
      slides: v.slides, caption: v.caption ?? '', channels: v.channels, per_channel: v.per_channel,
      scheduled_for: book ? v.scheduled_for : (p.scheduled_for ?? v.scheduled_for), timezone: v.timezone,
      ...(v.automation ? { automation: v.automation } : {}), expect_rev: p.rev,
    } as never)
    if (!s.ok) return fail(`Version ${v.n} could not be written in: ${s.reason}`)
    const rev = readPostState(s.row)?.rev
    if (book && rev != null) {
      if (!v.scheduled_for || Date.parse(v.scheduled_for) - Date.now() < 15 * 60_000) return fail(`Version ${v.n} is back as a draft, but its time (${melb(v.scheduled_for)}) is too close or past — pick a new time and schedule it.`)
      const b = await api.act(id, { action: 'schedule_direct', expect_rev: rev, scheduled_for: v.scheduled_for, note: `Version ${v.n} booked back in for its own time` })
      if (!b.ok) return fail(`Version ${v.n} is back as a draft, but it could not be booked: ${b.reason}`)
      if (b.post) reloadFrom(b.post)
    } else {
      const fresh = readPostState(s.row)
      if (fresh) reloadFrom(fresh)
    }
    setBusy(false); savingRef.current = false; setWasBooked(null)
    setReply({ action: 'save', tone: 'ok', text: book ? `Version ${v.n} is booked back in for ${melb(v.scheduled_for)}` : `Version ${v.n} is back as the draft — edit it, then send or schedule it`, problems: [] })
  }

  /** a new post (a draft, no time) made from a saved version — its media, channels and captions */
  const newPostFrom = async (v: SavedVersion) => {
    if (!saved || busy) return
    setBusy(true)
    const made = await api.create({ slides: v.slides, caption: v.caption ?? '', channels: v.channels, per_channel: v.per_channel, scheduled_for: null, timezone: v.timezone, item_id: saved.source_item_id ?? itemId ?? '' } as never)
    setBusy(false)
    if (!made.ok) { setReply({ action: 'save', tone: 'error', text: made.reason, problems: [] }); return }
    const nid = String(made.row.id ?? '')
    setReply({ action: 'save', tone: 'ok', text: `A new draft was made from version ${v.n}`, problems: [] })
    if (nid) onOpenPost?.(nid)
  }

  /** TAKEN OFF THE SCHEDULE AND NOT BOOKED BACK: said at the top of the window, with one press to restore it */
  const [wasBooked, setWasBooked] = useState<{ n: number; at: string | null; offBy: string | null; version: SavedVersion } | null>(null)
  useEffect(() => {
    if (!id || !saved || !['draft', 'ready', 'cancelled'].includes(saved.stage) || saved.sent_version == null) { setWasBooked(null); return }
    let live = true
    fetch(`/api/posts/${encodeURIComponent(id)}/versions`, { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (!live || !j?.wasBooked) return
      const version = (j.versions as SavedVersion[]).find(x => x.n === j.wasBooked.n)
      if (version && j.wasBooked.at && Date.parse(j.wasBooked.at) > Date.now()) setWasBooked({ ...j.wasBooked, version })
    }).catch(() => undefined)
    return () => { live = false }
  }, [id, saved?.stage, saved?.sent_version]) // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (action: PostAction, answers: Answers): Promise<boolean> => {
    // SEVERAL STORY FRAMES: booking or scheduling makes them into Stories first — whichever button is pressed, never the
    // 'A Story takes exactly one image or video' refusal (Renee, 2 Nov 2026)
    if (storyPlan?.ok && (action === 'book' || action === 'schedule_direct')) {
      if (action === 'schedule_direct' && answers.scheduled_for) await splitStories({ at: String(answers.scheduled_for) })
      else await splitStories()
      return true
    }
    if (!post || busy) return false
    setBusy(true)
    setReply(null)
    savingRef.current = true
    const r = await pressAction(api, {
      post: saved, itemId, working, dirty: state.dirty || unsaved, timezone: tz, action, answers,
    }).finally(() => { savingRef.current = false })
    setBusy(false)
    if (r.postId && r.postId !== id) {
      setId(r.postId)
      onOpenPost?.(r.postId)
    }
    if (r.post) setAnswered(r.post)
    if (r.ok) {
      setAsking(null)
      if (r.post) {
        // a plain Save keeps what is on screen (someone may still be typing);
        // any move reloads the window from the post the server answered with
        if (action === 'save' && r.post.stage === 'draft') loadedKey.current = `${r.post.id}:${r.post.rev}`
        else reloadFrom(r.post)
        // the server took it against the rev we held, so nobody else moved it under us
        setMovedUnder(false)
        dispatch({ type: 'saved', postId: r.postId })
      }
      if (STAYS_OPEN.includes(action) && r.stage !== 'deleted') {
        setReply({ action, tone: 'ok', text: r.words, problems: [] })
        return true
      }
      const outcome: PostWindowOutcome = {
        postId: r.postId, itemId, words: r.words, stage: r.stage,
        at: r.post?.scheduled_for ?? state.scheduledFor, channels: [...(r.post?.channels ?? state.channels)],
        createdPostId: opensCreatedPost(action) ? (r.createdPostId ?? null) : null, link: r.link ?? null,
      }
      if (onDone) onDone(outcome)
      else setReply({ action, tone: 'ok', text: r.link ? `${r.words}. The link: ${r.link}` : r.words, problems: [] })
      return true
    }
    if (asking && asking.q.action === action) setAsking({ ...asking, problem: r.reason })
    else setReply({ action, tone: 'error', text: r.reason, problems: r.problems.filter(p => p !== r.reason) })
    return false
  }

  const press = (offered: OfferedAction) => {
    setReply(null)
    setClosing(false)
    if (coverSaving) { setReply({ action: offered.action, tone: 'error', text: 'The cover is still saving. Wait for the tick under Cover, then press it again.', problems: [] }); return }
    if (offered.blocked) { setReply({ action: offered.action, tone: 'error', text: offered.blocked, problems: [] }); return }
    const q = questionFor(offered)
    if (!q) { setAsking(null); void go(offered.action, {}); return }
    setAsking({ q, answers: defaultsFor(q), problem: null })
  }

  const answer = () => {
    if (!asking) return
    const problem = answerProblem(asking.q, asking.answers, nowMs, { postNowOffered: now.enabled })
    if (problem) { setAsking({ ...asking, problem }); return }
    void go(asking.q.action, asking.answers)
  }

  /** "Now" in a time question is Post now — its own button, with its own question */
  const pressNow = () => {
    const offered = [list.primary, ...list.secondary].find(a => a?.action === 'post_now')
    if (offered) press(offered)
  }

  /* ── Instagram's ten (decision 10) ───────────────────────────────────── */

  const chooseInstagram = async (key: InstagramChoiceKey) => {
    const res = applyInstagramChoice(working, key, accountRefs)
    if (key === 'split' && res.splitOff) {
      if (!itemId) { setReply({ action: 'instagram', tone: 'error', text: 'This post has no piece to split from.', problems: [] }); return }
      setBusy(true)
      const perChannel: Record<string, ChannelExtras> = {}
      for (const [k, v] of Object.entries(working.perChannel)) { const { slides: _own, ...rest } = v; void _own; perChannel[k] = rest }
      const made = await api.create({
        ...workingBody({ ...working, slides: res.splitOff, perChannel, scheduledFor: null }, tz), item_id: itemId,
      }).catch(() => ({ ok: false as const, reason: 'The second post was not made — nothing has changed. Try again.' }))
      setBusy(false)
      if (!made.ok) { setReply({ action: 'instagram', tone: 'error', text: made.reason, problems: [] }); return }
    }
    dispatch({ type: 'slides', slides: res.working.slides })
    for (const [channel, extras] of Object.entries(res.working.perChannel)) {
      if (extras !== working.perChannel[channel]) dispatch({ type: 'extra', channel, patch: { slides: extras.slides } })
    }
    setReply({ action: 'instagram', tone: 'ok', text: `${res.words} Save or send it when you are ready.`, problems: [] })
  }

  /* ── media ───────────────────────────────────────────────────────────── */

  const [mediaProblems, setMediaProblems] = useState<string[]>([])
  const openPicker = () => { setMediaProblems([]); setReply(null); setPicking(true) }
  const saveMedia = (next: Slide[]) => {
    // the files are this post's own: they go into the working copy, and a
    // Save or a send writes them. Nothing makes a version of the edit card,
    // and nothing goes to the client from here (audit V7, V13).
    dispatch({ type: 'slides', slides: next })
    setMediaProblems([])
    setPicking(false)
  }
  const editSlide = (index: number) => {
    if (!shown.slides[index] || !onEditMedia || !itemId) return
    onEditMedia({
      itemId, title, versionNumber: seed?.versionNumber ?? null, slides: shown.slides, index,
      postId: editable ? id : null, clientApproved: false,
    })
  }

  /* ── closing, and the keyboard ───────────────────────────────────────── */

  /* UNSAVED CHANGES ARE NEVER LOST SILENTLY (the owner's live test, 29 Sep 2026). "Unsaved" is the
   * one rule `hasUnsavedChanges`: touched AND different from what was last saved (a new post: what it
   * opened with). The X, Escape and a click outside ask "Save your changes?" beside the footer; a
   * reload or leaving the page gets the browser's own prompt. Nothing asks when nothing changed. */
  const openedWith = useRef<WorkingCopy>(working)
  const changed = editable && hasUnsavedChanges(saved ? workingCopyOf(saved) : openedWith.current, working, state.dirty)
  const changedRef = useRef(changed)
  changedRef.current = changed
  const requestClose = useCallback(() => {
    if (changedRef.current) { setClosing(true); setAsking(null); return }
    onClose()
  }, [onClose])
  useEffect(() => {
    if (!changed) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])
  const closeWith = closeChoices(list)
  const saveAndClose = async () => {
    const ok = await go('save', {})
    if (ok) onClose()
    else setClosing(false)
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose

  const card = useRef<HTMLDivElement>(null)
  // Focus lands on the window ONCE, when it opens. It never moves after that:
  // the old window refocused itself when a first keystroke made it "unsaved",
  // and the caption lost the cursor after one letter (audit W1).
  useEffect(() => { card.current?.focus() }, [])
  // Escape closes, Tab stays inside. Depends on [picking] only — never on
  // `dirty`, never on the caption (audit W1, SPEC §8.3).
  useEffect(() => {
    const el = card.current
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (picking) return
        e.stopPropagation()
        requestCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !el) return
      const focusable = [...el.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])',
      )].filter(n => n.offsetParent !== null)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [picking])

  const { open: tourOpen, close: closeTour } = useTourOnce('post-window', { userId: me?.id ?? null, role: me?.role ?? null, ready: !!me })

  /* ── drawing ─────────────────────────────────────────────────────────── */

  const gone = !!id && !rowLoading && !row && !answered
  const notMigrated = !!id && !!row && !live
  const whenWords = (iso: string | null) => (iso ? formatInZone(iso, tz, 'full') ?? clockPillLabel(iso, tz) : 'No time yet')
  const locked = !editable

  const portalOwnChange = (phase: 'start' | 'end', after: PostState | null) => {
    savingRef.current = phase === 'start'
    if (phase === 'end' && after) {
      // the same post, one rev on: keep the screen, hold the new rev so the next Save is accepted
      loadedKey.current = `${after.id}:${after.rev}`
      setAnswered(after)
      setMovedUnder(false)
    }
  }
  const portalInline = saved && !unsaved ? <OnePortalPostLine post={saved} editable={!!saved} onOwnChange={portalOwnChange} inline /> : null
  const portalLine = saved && !unsaved ? (
    <OnePortalPostLine
      post={saved} editable={!!saved}
      // the person's own choice moves the rev: not "someone else" — and what they are typing stays
      onOwnChange={(phase, after) => {
        savingRef.current = phase === 'start'
        if (phase === 'end' && after) {
          // the same post, one rev on: keep the screen, hold the new rev so the next Save is accepted
          loadedKey.current = `${after.id}:${after.rev}`
          setAnswered(after)
          setMovedUnder(false)
        }
      }}
    />
  ) : null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={header ? `Post — ${header.label}` : 'Post'}
      onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-ink/55 p-3 sm:items-center sm:p-6 lg:p-3"
    >
      <div
        ref={card}
        tabIndex={-1}
        data-post-window
        data-window-scroll className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[760px] flex-col overflow-y-auto overscroll-contain rounded-card bg-popover text-popover-foreground shadow-xl outline-none sm:max-h-[calc(100dvh-3rem)] lg:h-[calc(100dvh-1.5rem)] lg:max-h-none lg:max-w-[1440px] lg:overflow-hidden"
      >
        {/* ── TOP: the stage, and what happens next ── */}
        <div className="sticky top-0 z-20 flex flex-col gap-1.5 border-b border-border bg-popover p-3.5 lg:gap-1 lg:px-4 lg:py-2">
          <div className="flex items-center gap-2.5">
            {header && <Chip tone={header.tone} className="shrink-0 font-semibold" ><span data-stage-chip>{header.label}</span></Chip>}
            {header?.missed && <Chip tone="red" className="shrink-0 font-semibold">{header.missed}</Chip>}
            {approval && <Chip tone="amber" className="shrink-0 font-semibold"><span data-approval-only-chip>{approval.label}</span></Chip>}
            <PostName itemId={itemId} title={title} onRenamed={t => { if (itemId) setRenamed({ itemId, title: t }) }} />
            <button
              type="button"
              onClick={requestClose}
              aria-label="Close"
              className="ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
            </button>
          </div>
          {/* THE CLOSE QUESTION SITS UNDER THE X THAT ASKED IT (29 Sep 2026: at the footer it was out of sight,
              and the X looked dead) */}
          {closing && changed && (
              <div role="alertdialog" aria-label={CLOSE_QUESTION} data-close-question className="flex flex-wrap items-center gap-3 rounded-inner border border-accent-amber/50 bg-tint-amber px-3 py-2.5">
                <span className="text-[13px] font-semibold">{CLOSE_QUESTION}</span>
                <span className="ml-auto flex flex-wrap gap-2">
                  {closeWith.map(c => (
                    <button key={c.key} type="button" data-close-choice={c.key} disabled={busy && c.key !== 'keep'}
                      onClick={() => (c.key === 'save' ? void saveAndClose() : c.key === 'discard' ? onClose() : setClosing(false))}
                      className={cn('min-h-11 rounded-full px-4 text-[13px] font-semibold disabled:opacity-60',
                        c.key === 'save' ? 'bg-foreground text-background' : 'border border-border bg-surface')}>
                      {c.key === 'save' && busy ? 'Saving…' : c.label}
                    </button>
                  ))}
                </span>
              </div>
            )}

          {header && (
            <div className="flex flex-col gap-0.5 text-[13px] lg:flex-row lg:flex-wrap lg:items-baseline lg:gap-x-3 lg:gap-y-0">
              <p className="font-medium" data-waiting-line>{header.line}</p>
              {header.checkLine && <p className="text-muted-foreground" data-check-line>{header.checkLine}</p>}
              {header.changeLine && (
                <p className="text-foreground"><span className="font-semibold">{header.changeLine}:</span> {header.changeNote ?? 'no note left'}</p>
              )}
              {header.problem && <p className="font-medium text-accent-red-deep">{header.problem}</p>}
              {header.approvalLine && <p className="text-muted-foreground">{header.approvalLine}</p>}
              {header.sendLine && <p className="text-muted-foreground">{header.sendLine}</p>}
              {header.answerByLine && <p className="font-medium" data-answer-by>{header.answerByLine}</p>}
              {header.versionLine && <p className="text-[12px] text-muted-foreground" data-version-line>{header.versionLine}</p>}
            </div>
          )}
          {/* the one portal: the client's word and "if the client hasn't approved" (docs/ONE_PORTAL_SPEC.md §5) — on a
              laptop it is the "The client: …" menu on the channel bar instead */}
          {!wide && portalLine}
          {gone && <p role="alert" className="text-[13px] font-medium">This post no longer exists.</p>}
          {notMigrated && <p role="alert" className="text-[13px] font-medium">This post has not been moved onto the new stages yet. It opens here once that is done.</p>}
          {movedUnder && (
            <p role="alert" className="text-[12px] font-medium text-accent-red-deep">
              Someone else changed this post while you were editing. Your changes are still here, but saving them will be refused — close and open it again to see theirs.
            </p>
          )}
        </div>

        {/* ── MIDDLE: the post ── */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-border px-3.5 py-2.5 lg:px-4 lg:py-2">
          <div data-tour="post-channels">
            <Dropdown
              label={(
                <>
                  {chosen[0]
                    ? <PlatformIcon platform={String(chosen[0].platform)} size={26} className="rounded-full" />
                    : <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-foreground/10"><Plus className="h-3 w-3" aria-hidden /></span>}
                  <span className="flex flex-col items-start leading-[1.1]">
                    <span>{chosen[0] ? (chosen[0].username || chosen[0].name || 'Channel') : beforeBooking ? 'Choose a channel' : 'Its channel'}</span>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {chosen.length > 1 ? `and ${chosen.length - 1} more` : chosen[0] ? networkName(String(chosen[0].platform)) : beforeBooking ? 'none yet' : 'no longer connected'}
                    </span>
                  </span>
                </>
              )}
              width={260}
              closeOnPick={false}
              disabled={locked}
            >
              {accounts.length === 0 && offAccounts.length === 0 && <p className="p-2 text-[13px] text-muted-foreground">This client has no channels connected yet.</p>}
              {accountSections(context.client?.name || 'The business', accounts, contacts).filter(s => s.accounts.length > 0).map(section => (
                <div key={section.key} className="flex flex-col" role="group" aria-label={section.title}>
                  <p className="px-2 pb-0.5 pt-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</p>
                  {section.accounts.map(a => {
                    const on = state.channels.includes(a.id)
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => dispatch({ type: 'channel', id: a.id, on: !on })}
                        className="flex min-h-11 w-full items-center gap-2 rounded-tile px-2 text-left text-[13px] hover:bg-muted"
                      >
                        <PlatformIcon platform={String(a.platform)} size={22} className="rounded-full" />
                        <span className="min-w-0 flex-1 truncate">{a.username || a.name}</span>
                        <span className={cn('flex h-4 w-4 items-center justify-center rounded-full border text-[10px]', on ? 'border-foreground bg-foreground text-background' : 'border-border')}>
                          {on ? '✓' : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ))}
              {offAccounts.length > 0 && (
                <div className="flex flex-col" role="group" aria-label="Not connected — approval only" data-off-accounts>
                  <p className="px-2 pb-0.5 pt-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Not connected — approval only</p>
                  {offAccounts.map(a => {
                    const on = state.channels.includes(a.id)
                    return (
                      <button
                        key={a.id}
                        type="button"
                        data-off-account={a.id}
                        onClick={() => dispatch({ type: 'channel', id: a.id, on: !on })}
                        className="flex min-h-11 w-full items-center gap-2 rounded-tile px-2 text-left text-[13px] hover:bg-muted"
                      >
                        <PlatformIcon platform={String(a.platform)} size={22} className="rounded-full opacity-60" />
                        <span className="flex min-w-0 flex-1 flex-col leading-tight">
                          <span className="truncate">{a.username || a.name}</span>
                          <span className="text-[11px] text-muted-foreground">Posts once it is connected again</span>
                        </span>
                        <span className={cn('flex h-4 w-4 items-center justify-center rounded-full border text-[10px]', on ? 'border-foreground bg-foreground text-background' : 'border-border')}>
                          {on ? '✓' : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </Dropdown>
          </div>

          <MetaRouteMark
            postId={id ?? null}
            hasInstagram={chosen.some(a => String(a.platform) === 'instagram')}
            refreshKey={`${saved?.rev ?? ''}|${saved?.stage ?? ''}|${shown.channels.join(',')}`}
          />

          {kinds.length > 0 && (
            <div data-tour="post-kind">
              <Dropdown
                label={<><Zap className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />{trial ? 'Trial Reel' : pickedKind ? POST_KIND_WORD[pickedKind] : 'Auto publish'}</>}
                width={trialPossible ? 300 : 220}
                disabled={locked}
              >
                <MenuItem onClick={() => { for (const a of chosen) dispatch({ type: 'extra', channel: a.id, patch: { kind: undefined, trialGraduation: undefined } }) }}>
                  Auto publish{autoKind ? ` — ${POST_KIND_WORD[autoKind].toLowerCase()}` : ''}
                </MenuItem>
                {kinds.map(k => (
                  <MenuItem key={k} onClick={() => { for (const a of chosen) dispatch({ type: 'extra', channel: a.id, patch: { kind: k, trialGraduation: undefined } }) }}>
                    {POST_KIND_WORD[k]}
                  </MenuItem>
                ))}
                {trialPossible && TRIAL_CHOICES.filter(c => c.value !== '').map(c => (
                  <MenuItem key={c.value} onClick={() => setTrial(c.value)}>
                    <span className="flex flex-col items-start leading-tight">
                      <span>Trial Reel — {c.label.replace(/^Non-followers first — /, '')}</span>
                      <span className="text-[12px] font-normal text-muted-foreground">{c.help}</span>
                    </span>
                  </MenuItem>
                ))}
                {trialPossible && (
                  <TrialFollowers accountId={instagramChannels[0].id} handle={instagramChannels[0].username ?? null} className="px-3 pb-2 pt-1" />
                )}
              </Dropdown>
            </div>
          )}

          <span data-tour="post-time" className="flex shrink-0 items-center gap-2">
            <span className="text-[13px] text-muted-foreground">on</span>
            {editable ? (
              <TimePicker
                value={state.scheduledFor}
                tz={tz}
                minLeadMs={15 * 60_000}
                onChange={iso => { pickedTime.current = true; dispatch({ type: 'time', iso }) }}
                now={{ ...now, onNow: pressNow }}
              />
            ) : mayRecover && buttons.some(b => b.offered.action === 'change_time') ? (
              // A BOOKED POST'S TIME: read only, and pressing it opens Change time — which asks for the new time and keeps it
              // booked (the owner, 2 Nov 2026: 'make sure it tells her to pick time … like click change time')
              <button type="button" data-time-change
                onClick={() => { const b = buttons.find(x => x.offered.action === 'change_time'); if (b) press(b.offered) }}
                title="Change the time — it stays booked"
                className="flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-paper px-3 text-[13px] font-semibold hover:bg-muted">
                {whenWords(shown.scheduledFor)}
                <span className="text-[12px] font-medium text-accent-blue-deep underline underline-offset-4">Change time</span>
              </button>
            ) : (
              <span className="flex min-h-11 items-center rounded-full border border-border bg-paper px-3 text-[13px] font-semibold">
                {whenWords(shown.scheduledFor)}
              </span>
            )}
          </span>

          {/* the client's choice in plain sight on a laptop (the owner, 27 Oct 2026) */}
          {wide && portalInline && <div className="ml-auto min-w-0" data-client-word>{portalInline}</div>}
        </div>

        {editable && personHasNoAccounts && (
          <p role="alert" className="mx-3.5 mt-3 text-[12px] font-medium text-accent-red-deep">
            This post is for {postForPerson?.name ?? 'a person'}, who has no account connected yet — send them their connect link from Social channels. It will not go to the business’s accounts.
          </p>
        )}
        {approval && (
          <p role="status" data-approval-only className="mx-3.5 mt-3 rounded-inner border border-accent-amber/50 bg-tint-amber px-3 py-2 text-[12px] font-medium">
            <span className="font-semibold">{approval.label}.</span> {approval.line}
          </p>
        )}
        {!approval && (beforeBooking || post?.stage === 'booked') && lost.length > 0 && (
          <p role="alert" className="mx-3.5 mt-3 rounded-inner border border-accent-red/40 bg-tint-red px-3 py-2 text-[12px] font-medium">
            {lost.join(', ')} {lost.length === 1 ? 'is' : 'are'} not connected. Reconnect on Social channels {beforeBooking ? 'before this can be booked' : 'before it goes out'}.
          </p>
        )}
        {draftTimeHint && (
          <p className="mx-3.5 mt-3 text-[12px] font-medium text-muted-foreground" data-time-hint>{draftTimeHint}</p>
        )}

        {editable && suggested.length > 0 && (
          <div className="mx-3.5 mt-3 flex flex-wrap items-center gap-2.5 rounded-inner border border-border bg-paper px-3.5 py-2.5">
            <Clock className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            <span className="flex flex-col leading-[1.15]">
              <span className="text-[13px] font-semibold">Best times to post</span>
              <span className="text-[12px] text-muted-foreground">When more of this client&rsquo;s followers are online</span>
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              {suggested.slice(0, 3).map(s => (
                <button
                  key={s.iso}
                  type="button"
                  title={s.why}
                  onClick={() => { pickedTime.current = true; dispatch({ type: 'time', iso: s.iso }) }}
                  disabled={safeAt !== null && new Date(s.iso).getTime() < safeAt}
                  className={cn('min-h-11 rounded-full px-3 text-[12px] font-semibold',
                    state.scheduledFor === s.iso ? 'bg-foreground text-background' : 'border border-border bg-surface hover:bg-muted')}
                >
                  {whenWords(s.iso)}
                </button>
              ))}
            </span>
          </div>
        )}

        {(() => {
          /* ── THE PIECES, each drawn once and placed by the layout below ── */
          const mainMedia = (sizing: string) => (
            <div className={cn('relative w-full overflow-hidden rounded-inner border border-border bg-foreground/[0.06]', sizing)}>
              {videoView(shownSlide, title, 'h-full w-full') ?? <Thumb slide={shownSlide} label={title} className="h-full w-full" />}
              {shown.slides.length > 0 && (
                <span className="absolute right-2 top-2 rounded-full bg-ink/60 px-2 py-0.5 text-[11px] font-bold text-cream">{picked + 1}/{shown.slides.length}</span>
              )}
              {!editable && (
                <span className="absolute bottom-2 left-2 rounded-full bg-ink/60 px-2 py-0.5 text-[11px] font-bold text-cream">
                  {saved?.sent_version != null ? `Version ${saved.sent_version} · read only` : 'Read only'}
                </span>
              )}
            </div>
          )
          const thumbs = shown.slides.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {shown.slides.map((s, i) => (
                <button
                  type="button"
                  key={`${s.url}-${i}`}
                  onClick={() => setChosenSlide(i)}
                  aria-label={`Show file ${i + 1}`}
                  aria-pressed={i === picked}
                  className={cn('h-[56px] w-[44px] shrink-0 overflow-hidden rounded-tile bg-foreground/[0.06]', i === picked && 'outline outline-2 outline-offset-2 outline-accent-blue')}
                >
                  {videoView(s, s.name, 'h-full w-full', true) ?? <Thumb slide={s} label={s.name} className="h-full w-full" />}
                </button>
              ))}
            </div>
          )
          const mediaTools = (
            <>
              {igCounter && (
                <p data-instagram-counter className={cn('text-[12px] font-semibold', igCounter.over ? 'text-accent-red-deep' : 'text-muted-foreground')}>
                  {igCounter.line}
                </p>
              )}
              {igChoices && (
                <div role="group" aria-label="Instagram takes ten" className="flex flex-col gap-1.5 rounded-inner border border-accent-amber/50 bg-tint-amber p-2.5">
                  <p className="text-[12px] font-semibold">
                    Instagram takes {igChoices.max} files in one post. This one has {igChoices.count}. Choose one:
                  </p>
                  {igChoices.choices.map(c => (
                    <button
                      key={c.key}
                      type="button"
                      disabled={busy}
                      onClick={() => void chooseInstagram(c.key)}
                      className="min-h-11 rounded-full border border-border bg-surface px-3 text-left text-[12px] font-semibold hover:bg-muted disabled:opacity-60"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              )}

              {editable && (
                <div className="flex flex-wrap gap-2">
                  {editable && (
                    <button type="button" onClick={openPicker} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-border px-3 text-[13px] font-semibold hover:bg-muted">
                      <Plus className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
                      Change media
                    </button>
                  )}
                  {editable && onEditMedia && (
                    <button type="button" disabled={!shownSlide} onClick={() => editSlide(picked)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-border px-3 text-[13px] font-semibold hover:bg-muted disabled:opacity-50">
                      <Wand2 className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
                      {shownSlide?.type === 'video' ? 'Edit video' : 'Edit image'}
                    </button>
                  )}
                </div>
              )}

              {shown.slides.length === 1 && shown.slides[0].type === 'video' && chosen.length > 0 && (
                <div data-tour="post-cover">
                  <CoverPicker
                    videoUrl={shown.slides[0].url}
                    playable={playable}
                    platforms={chosen.map(a => String(a.platform))}
                    current={currentCover(shown.perChannel, chosen.map(a => ({ id: a.id, platform: String(a.platform) })), seed?.coverUrl ?? null)}
                    locked={locked && !mayRecover}
                    channels={chosen.map(a => ({ id: a.id, platform: String(a.platform), name: a.username ?? a.name ?? null }))}
                    savedNote={coverNote}
                    onSaving={setCoverSaving}
                    perChannel={chosen.filter(a => ['instagram', 'tiktok', 'facebook', 'youtube'].includes(String(a.platform))).map(a => {
                      const x = shown.perChannel[a.id] as { thumbnailUrl?: string; videoCoverImageUrl?: string } | undefined
                      return { id: a.id, platform: String(a.platform), name: a.username ?? a.name ?? null, url: (String(a.platform) === 'tiktok' ? x?.videoCoverImageUrl : x?.thumbnailUrl)?.trim() || null }
                    })}
                    saveWords={mayRecover ? 'Booked: a new cover is saved and the post is booked back in for the same time, on the same channels.' : undefined}
                    onPick={(url, ids) => {
                      if (mayRecover) { void changeBookedCover(url, ids); return }
                      setCoverNote(url ? 'Cover set — it is kept when you press Save (or send / schedule)' : 'Cover removed — press Save to keep that')
                      for (const a of chosen.filter(x => !ids || ids.includes(x.id))) {
                        const patch = coverPatchFor(String(a.platform), url)
                        if (Object.keys(patch).length) dispatch({ type: 'extra', channel: a.id, patch })
                      }
                    }}
                  />
                </div>
              )}
              {editable && shown.slides.length > 1 && chosen.some(a => String(a.platform) === 'tiktok') && shownSlide && (
                <button
                  type="button"
                  onClick={() => { for (const a of chosen.filter(x => String(x.platform) === 'tiktok')) dispatch({ type: 'extra', channel: a.id, patch: { photoCoverIndex: picked } }) }}
                  className="flex min-h-9 items-center justify-center rounded-full border border-border px-3 text-[12px] font-semibold hover:bg-muted"
                >
                  {(shown.perChannel[chosen.find(x => String(x.platform) === 'tiktok')?.id ?? '']?.photoCoverIndex ?? 0) === picked
                    ? `Picture ${picked + 1} is the TikTok cover`
                    : `Use picture ${picked + 1} as the TikTok cover`}
                </button>
              )}

              {trial && (
                <p className="rounded-inner border border-accent-blue/40 bg-accent-blue/10 px-3 py-2 text-[12px] leading-snug">
                  <strong>Trial Reel.</strong>{' '}
                  {`${TRIAL_SENTENCE} ${trial === 'MANUAL' ? 'You share it to followers from the Instagram app when ready.' : 'Instagram shares it to followers if it does well.'}`}
                  {instagramChannels[0] && (
                    <TrialFollowers accountId={instagramChannels[0].id} handle={instagramChannels[0].username ?? null} className="mt-1" />
                  )}
                </p>
              )}
              {editable && (copiesLine
                ? <p className={cn('text-[12px]', beforeCopies ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{copiesLine}</p>
                : preparingCopy && <p className="text-[12px] text-muted-foreground">{preparingCopy}</p>)}
              {caps.lines.length > 0 && (
                <div className="flex flex-col gap-0.5">{caps.lines.map(l => <p key={l.id} className="text-[12px] text-muted-foreground">{l.line}</p>)}</div>
              )}
            </>
          )
          const fileCheck = beforeBooking && shown.slides.length > 0 && checkPlatforms.length > 0 && (
            <div data-tour="post-check">
              <AssetCheck
                probes={probes} platforms={checkPlatforms} kinds={checkKinds} copies={copyPlatforms} playable={playable} compact
                linkedinPersonal={chosen.some(a => String(a.platform) === 'linkedin' && !shown.perChannel[a.id]?.organizationUrn)}
              />
            </div>
          )
          const captionBox = (rows: number, grow: boolean) => allStory ? (
            <p className="rounded-inner border border-border p-3 text-[13px] text-muted-foreground" data-story-no-caption>
              A Story has no caption — put any words into the picture or video itself.
            </p>
          ) : (
            <label className={cn('flex flex-col gap-1.5 rounded-inner border border-border p-3 focus-within:border-foreground/40', grow && 'min-h-[180px] flex-1')}>
              <span className="flex items-center justify-between text-[12px] font-semibold text-muted-foreground">
                <span>Caption{chosen.length > 1 ? ' — every channel, unless one has its own' : ''}</span>
                <span className="tabular-nums font-medium">{(editable ? state.caption : shown.caption).length} characters</span>
              </span>
              <textarea
                value={editable ? state.caption : shown.caption}
                onChange={e => dispatch({ type: 'caption', caption: e.target.value })}
                readOnly={!editable}
                rows={rows}
                placeholder={editable ? 'What goes with the picture?' : ''}
                data-caption
                className={cn('w-full bg-transparent text-[14px] leading-[1.5] text-foreground outline-none placeholder:text-muted-foreground', grow ? 'min-h-0 flex-1 resize-none' : 'resize-y')}
              />
            </label>
          )
          const channelCaptions = !allStory && (
            <ChannelCaptions
              channels={chosen}
              perChannel={shown.perChannel}
              caption={editable ? state.caption : shown.caption}
              editable={editable}
              onChange={(channel, words) => dispatch({ type: 'extra', channel, patch: { caption: words } })}
              noCaption={a => {
                const p = String(a.platform)
                return (shown.perChannel[a.id]?.kind ?? (isPlatform(p) ? autoKindFor(p, media) : null)) === 'story'
              }}
            />
          )
          // a booked post that can still change (mayRecover) keeps the box open: fill it in, Save, it stays booked
          const bookedAuto = !editable && mayRecover
          const automation = chosen.some(a => ['instagram', 'facebook'].includes(String(a.platform))) && (
            <>
              <AutomationSection
                automation={editable ? state.automation : bookedAuto ? (quickAuto ?? shown.automation) : shown.automation}
                editable={editable || bookedAuto}
                onChange={next => (bookedAuto ? setQuickAuto(next) : dispatch({ type: 'automation', automation: next }))}
                clientSlug={context.client?.slug ?? null}
                postId={saved?.id ?? null}
                stage={saved?.stage ?? null}
              />
              {bookedAuto && quickAuto && (
                <div className="flex flex-wrap items-center gap-2 rounded-inner border border-accent-blue/40 bg-tint-blue p-3" data-quick-automation-box>
                  <p className="min-w-0 flex-1 text-[12px]">Save and the post stays booked for {melb(saved?.scheduled_for)}.</p>
                  <button type="button" disabled={busy} onClick={() => setQuickAuto(null)} className="rounded-full border border-border px-4 py-2 text-[12px] font-semibold disabled:opacity-60">Cancel</button>
                  <button type="button" disabled={busy} data-quick-automation-save onClick={() => void changeBookedAutomation(quickAuto)}
                    className="rounded-full bg-foreground px-4 py-2 text-[12px] font-semibold text-background disabled:opacity-60">
                    {busy ? 'Saving…' : 'Save automation — stays booked'}
                  </button>
                </div>
              )}
            </>
          )
          // A REQUIRED TICK IS NEVER TUCKED AWAY (the owner, 27 Oct 2026: "if they select tiktok the tickbox is all the
          // way in options"): on a laptop TikTok's consent — and any other tick a post cannot go out without — sits
          // under the caption; the Options tab keeps what is optional
          const isRequiredTick = (o: { control: string }) => o.control === 'consent'
          const optionGroups = groups
            .map(g => ({ ...g, options: g.options.filter(o => o.key !== 'trialReel' && !(wide && isRequiredTick(o))) }))
            .filter(g => g.options.length > 0)
          const requiredTicks = editable && wide ? groups.flatMap(g => g.options.filter(isRequiredTick)) : []
          const ticks = requiredTicks.length > 0 && (
            <div data-required-ticks className="flex flex-col gap-2 rounded-inner border border-accent-amber/50 bg-tint-amber/40 p-3">
              <span className="text-[12px] font-semibold">Needed before it can go out</span>
              {requiredTicks.map(o => (
                <ExtraRow key={o.key} option={o} channels={chosen.filter(a => o.platforms.includes(String(a.platform)))}
                  state={state} dispatch={dispatch} locations={locations} lists={lists} />
              ))}
            </div>
          )
          const options = editable && optionGroups.length > 0 && (
            <div data-tour="post-options" className="flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">More options</span>
              {optionGroups.map(group => (
                <div key={group.platform ?? 'shared'} className="flex flex-col gap-2.5">
                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-muted-foreground">
                    {group.platform && <PlatformIcon platform={group.platform} size={14} className="rounded-full" />}
                    {group.label}
                  </span>
                  {group.platform === 'tiktok' && tiktokLimit && <p className="text-[12px] text-muted-foreground">{tiktokLimit}</p>}
                  {group.options.map(o => (
                    <ExtraRow key={o.key} option={o} channels={chosen.filter(a => o.platforms.includes(String(a.platform)))}
                      state={state} dispatch={dispatch} locations={locations} lists={lists} />
                  ))}
                </div>
              ))}
            </div>
          )
          const alsoPost = editable && accounts.some(a => !state.channels.includes(a.id)) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-muted-foreground">Also post to</span>
              {accounts.filter(a => !state.channels.includes(a.id)).map(a => (
                <button key={a.id} type="button" onClick={() => dispatch({ type: 'channel', id: a.id, on: true })}
                  title={ownerLabel(a, context.client?.name || 'The business', contacts)}
                  className="flex min-h-11 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-semibold hover:bg-muted">
                  <PlatformIcon platform={String(a.platform)} size={16} className="rounded-full" />
                  {a.username || a.name}
                </button>
              ))}
            </div>
          )
          const outcomes = saved && saved.stage === 'posted' && Object.keys(saved.outcomes).length > 0 && (
            <ul className="flex flex-col gap-1 rounded-inner border border-border p-3 text-[13px]" aria-label="Where it went out">
              {Object.entries(saved.outcomes).map(([platform, o]) => (
                <li key={platform} className="flex items-center gap-2">
                  <PlatformIcon platform={platform} size={16} className="rounded-full" />
                  <span className="font-semibold">{networkName(platform)}</span>
                  <span className="text-muted-foreground">
                    {o.status === 'published' || o.status === 'duplicate' ? (mayBeDeleted(o, platform, removed, nowMs) ? 'posted' : 'live') : o.status === 'failed' ? `did not go out${o.error ? ` — ${o.error}` : ''}` : 'waiting for the network'}
                  </span>
                  {mayBeDeleted(o, platform, removed, nowMs)
                    ? <span className="ml-auto text-right text-accent-red-deep" data-may-be-deleted>{MAY_BE_DELETED}</span>
                    : o.url && <a href={o.url} target="_blank" rel="noreferrer" className="ml-auto underline">Open ↗</a>}
                </li>
              ))}
            </ul>
          )
          const notesBox = id && post && (
            <PostNotes slides={shown.slides} notes={notes} version={noteVersionOf(post)} onAdd={addNote} tz={tz} />
          )
          const previewPane = (frame?: string, intro?: string) => (
            <PostPreviewPane playable={playable} videoFor={(url, label) => videoView({ url, type: 'video' }, label, 'h-full w-full')} previews={storyPlan?.ok ? preview.networks.map(n => ({ ...n, problems: (n.problems ?? []).filter(x => !/Story takes exactly one|cannot mix photos and video/i.test(x)) })) : preview.networks} intro={intro}
              frameClassName={frame}
              empty="Pick a channel and the post appears here as that network will show it." />
          )
          // "How it sits on the client’s Instagram" under the preview is gone (the owner, 12 Nov 2026: "we should remove this
          // section") — the Feed preview tab shows the same grid, bigger, for every network.

          /* ── A PHONE: one column, Write and Preview as tabs (as before) ── */
          if (!wide) {
            return (
              <div data-window-body className="flex flex-col gap-5 p-3.5 sm:flex-row">
                <div data-window-media className="flex w-full shrink-0 flex-col gap-2.5 sm:w-[240px]">
                  {mainMedia('aspect-square')}
                  {thumbs}
                  {mediaTools}
                  {fileCheck}
                </div>
                <div data-window-write className="flex min-w-0 flex-1 flex-col gap-3.5">
                  <div className="flex gap-1.5 rounded-full border border-border p-1" role="tablist" aria-label="Write or preview">
                    {([['write', editable ? 'Write it' : 'The post', Pencil], ['preview', 'Preview', Eye]] as const).map(([key, label, Icon]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={pane === key}
                        onClick={() => setPane(key)}
                        className={cn('flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full text-[13px] font-semibold', pane === key ? 'bg-foreground text-background' : 'hover:bg-muted')}
                      >
                        <Icon className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
                        {label}
                      </button>
                    ))}
                  </div>
                  {pane === 'preview' && previewPane(undefined, PREVIEW_INTRO)}
                  {pane === 'write' && (
                    <>
                      {captionBox(5, false)}
                      {channelCaptions}
                      {automation}
                      {options}
                      {alsoPost}
                      {outcomes}
                      {notesBox}
                      {id && (
                        <details className="rounded-inner border border-border px-3 py-2">
                          <summary className="cursor-pointer text-[13px] font-semibold">Log — who did what, and who was told</summary>
                          <div className="mt-2"><PostLog postId={id} /></div>
                        </details>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          }

          /* ── A LAPTOP OR WIDER: the post as it will look on the left, always in view; what to change on the right,
                one section at a time, each with the whole height (the owner, 27 Oct 2026: "make the ui better … we
                have multi caption features etc — how is that gonna look") ── */
          const noteCount = id && post ? notes.length : 0
          const tabs: { key: WindowSection; label: string; count?: number; show: boolean }[] = [
            { key: 'caption', label: 'Caption', show: true },
            { key: 'channels', label: 'Per channel', count: chosen.length, show: !allStory && chosen.length > 0 },
            { key: 'media', label: 'Media', count: shown.slides.length, show: true },
            // the comment-to-DM section draws nothing on a post that cannot change and has none set (live check, 27 Oct
            // 2026: MGMT's booked REEL 4 opened an empty Options tab)
            { key: 'options', label: 'Options', show: !!options || !!alsoPost || (!!automation && (editable || mayRecover || !!shown.automation)) },
            // how it sits on each network's feed, booked posts and live ones (the owner, 2 Nov 2026)
            { key: 'feed', label: 'Feed preview', show: feedNetworks },
            { key: 'notes', label: 'Notes', count: noteCount, show: !!notesBox },
            // who did what, and who was told (the owner, 2 Nov 2026)
            { key: 'versions', label: 'Versions', show: !!id && saved?.sent_version != null },
            { key: 'log', label: 'Log', count: saved && logSeen != null && saved.rev > logSeen ? saved.rev - logSeen : undefined, show: !!id },
          ]
          const visible = tabs.filter(t => t.show)
          const open = visible.some(t => t.key === section) ? section : 'caption'
          return (
            <div data-window-body className="grid min-h-0 flex-1 grid-cols-[minmax(300px,0.85fr)_minmax(0,1.5fr)] overflow-hidden">
              <div data-window-side data-window-scroll className="flex min-h-0 flex-col gap-3 overflow-y-auto border-r border-border bg-paper/50 px-4 py-3">
                {/* no channel picked yet: the network preview has nothing to draw, so the post's own media stands in
                    (live check on a draft, 27 Oct 2026: the left side was empty) */}
                {preview.networks.length > 0
                  ? previewPane('mx-auto max-w-[max(200px,min(100%,calc((100dvh-27rem)*0.5625)))]')
                  : (
                    <>
                      {mainMedia('mx-auto aspect-[4/5] max-w-[max(200px,min(100%,calc((100dvh-24rem)*0.8)))]')}
                      <p className="text-center text-[12px] text-muted-foreground">Pick a channel and the post shows here as that network will show it.</p>
                    </>
                  )}
                {thumbs}
              </div>
              <div className="flex min-h-0 min-w-0 flex-col">
                <div role="tablist" aria-label="What to change" className="flex shrink-0 flex-wrap gap-1 border-b border-border px-4 pt-2">
                  {visible.map(t => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={open === t.key}
                      data-window-tab={t.key}
                      onClick={() => setSection(t.key)}
                      className={cn('-mb-px flex min-h-10 items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold',
                        open === t.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
                    >
                      {t.label}
                      {t.count != null && t.count > 0 && <span className="rounded-full bg-foreground/[0.08] px-1.5 text-[11px] tabular-nums">{t.count}</span>}
                    </button>
                  ))}
                </div>
                <div data-window-write data-window-scroll className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-3">
                  {open === 'caption' && (
                    <>
                      {mayRecover && !quickCaption && (
                        <button type="button" disabled={busy} data-quick-caption
                          onClick={() => setQuickCaption({ caption: shown.caption ?? '', per: Object.fromEntries(chosen.filter(a => (shown.perChannel[a.id]?.caption ?? '').trim()).map(a => [a.id, String(shown.perChannel[a.id]?.caption ?? '')])) })}
                          className="self-start rounded-full bg-foreground px-4 py-2 text-[12px] font-semibold text-background disabled:opacity-60">
                          Edit caption — stays booked
                        </button>
                      )}
                      {quickCaption && (
                        <div className="flex flex-col gap-2 rounded-inner border border-accent-blue/40 bg-tint-blue p-3" data-quick-caption-box>
                          <p className="text-[12px]">Change the words and Save — the post stays booked for {melb(saved?.scheduled_for)}. The caption it had now is kept in <strong>Versions</strong>.</p>
                          {Object.keys(quickCaption.per).length === 0 || (shown.caption ?? '').trim() ? (
                            <label className="flex flex-col gap-1 text-[12px] font-semibold">Caption (every channel without its own)
                              <textarea rows={6} value={quickCaption.caption} onChange={e => setQuickCaption({ ...quickCaption, caption: e.target.value })}
                                className="rounded-inner border border-border bg-background p-2 text-[13px] font-normal" />
                            </label>
                          ) : null}
                          {Object.entries(quickCaption.per).map(([ch, words]) => {
                            const a = chosen.find(x => x.id === ch)
                            return (
                              <label key={ch} className="flex flex-col gap-1 text-[12px] font-semibold">{a ? `${String(a.platform)[0].toUpperCase()}${String(a.platform).slice(1)} @${a.username ?? a.name ?? ''}` : 'Channel'}
                                <textarea rows={5} value={words} onChange={e => setQuickCaption({ ...quickCaption, per: { ...quickCaption.per, [ch]: e.target.value } })}
                                  className="rounded-inner border border-border bg-background p-2 text-[13px] font-normal" />
                              </label>
                            )
                          })}
                          <div className="flex gap-2">
                            <button type="button" disabled={busy} onClick={() => void changeBookedCaption(quickCaption.caption, quickCaption.per)}
                              className="min-h-10 rounded-full bg-foreground px-4 text-[12px] font-semibold text-background disabled:opacity-60">{busy ? 'Saving…' : 'Save — keep it booked'}</button>
                            <button type="button" disabled={busy} onClick={() => setQuickCaption(null)} className="min-h-10 rounded-full border border-border px-4 text-[12px] font-semibold">Never mind</button>
                          </div>
                        </div>
                      )}
                      {!quickCaption && captionBox(10, true)}
                      {ticks}
                      {chosen.length > 1 && !allStory && (
                        <button type="button" onClick={() => setSection('channels')} className="self-start text-[12px] font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground">
                          Give one channel its own caption
                        </button>
                      )}
                      {outcomes}
                    </>
                  )}
                  {open === 'channels' && (
                    <>
                      {!editable && !chosen.some(a => shown.perChannel[a.id]?.caption?.trim())
                        // read only and nothing set per channel: the section itself draws nothing, so say what is true
                        ? <p className="text-[13px] text-muted-foreground">All {chosen.length} channels post the same caption — none has words of its own.</p>
                        : <p className="text-[13px] text-muted-foreground">Each channel posts the caption from the Caption tab, unless it has its own here.</p>}
                      {channelCaptions}
                    </>
                  )}
                  {open === 'media' && (
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
                      <div className="flex flex-col gap-2.5">
                        {mainMedia('aspect-[4/5]')}
                        {thumbs}
                      </div>
                      <div className="flex min-w-0 flex-col gap-2.5">
                        {mediaTools}
                        {fileCheck}
                      </div>
                    </div>
                  )}
                  {open === 'options' && (
                    <>
                      {alsoPost}
                      {options}
                      {automation}
                    </>
                  )}
                  {open === 'feed' && (
                    <PostFeedPreview post={feedPost} others={clientStates} accounts={feedAccounts}
                      known={igAccountId ? { [igAccountId]: liveFeed } : undefined}
                      media={(g, label) => g.type === 'video'
                        ? (videoView(g, label, 'h-full w-full', true)
                          ?? <video src={playable(g.url)} muted playsInline preload="metadata" className="h-full w-full object-cover" />)
                        // eslint-disable-next-line @next/next/no-img-element
                        : <img src={g.url} alt={label} loading="lazy" className="h-full w-full object-cover" />} />
                  )}
                  {open === 'notes' && notesBox}
                  {open === 'log' && id && <PostLog postId={id} />}
                  {open === 'versions' && id && (
                    <PostVersions postId={id} busy={busy}
                      accounts={(context.allAccounts ?? accounts).map(a => ({ id: a.id, platform: String(a.platform), name: a.username ?? a.name ?? null }))}
                      now={{ slides: working.slides as never, caption: working.caption, channels: working.channels, per_channel: working.perChannel as never, scheduled_for: working.scheduledFor }}
                      onBringBack={(v, book) => void bringBack(v, book)} onNewPost={v => void newPostFrom(v)} />
                  )}
                </div>
              </div>
            </div>
          )
        })()}

        {tourOpen && <Tour tour={POST_WINDOW_TOUR} onClose={closeTour} />}

        {/* ── BOTTOM: only the buttons this stage allows. The question a button
             asks and any refusal sit right here, above the buttons, in the
             sticky footer — never below the fold, never hidden by a question
             (decision 2; audit W8). ── */}
        <div className="sticky bottom-0 z-20 mt-auto flex flex-col gap-2 border-t border-border bg-popover p-3.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-4 lg:px-4 lg:py-2">
          {/* what is said above the buttons never gets less than 20rem: when the buttons leave less, they take the next line */}
          {/* DUPLICATE TAKES THE WHOLE ROW (the owner's screenshot, 3 Dec 2026: "duplication ui is broken … just keep it
              simple"): its fourteen days sat in a narrow column with one button stranded far to the right. With the
              question open it is the full width and the buttons go on the line under it. */}
          <div ref={messagesRef} className={cn('flex flex-col gap-2 scroll-mt-4 lg:min-w-[20rem] lg:flex-1 lg:gap-1.5', asking?.q.needs.includes('copies') ? 'lg:basis-full' : 'lg:max-w-[560px]')}>
            {/* WHAT CAN CHANGE ON A BOOKED POST, AND UNTIL WHEN (the owner, 2 Nov 2026) */}
            {saved?.stage === 'booked' && editsUntil && (
              <p className={cn('rounded-inner border px-3 py-1.5 text-[12px] leading-snug', lockedSoon ? 'border-accent-amber/50 bg-tint-amber' : 'border-border bg-muted/40')} data-booked-edits>
                {lockedSoon
                  ? <><strong>Locked — it goes out at {melb(saved.scheduled_for)}.</strong> Nothing can be changed in the last 15 minutes while its files are prepared.</>
                  : <><strong>Caption, cover and time can be changed until {melb(editsUntil)}</strong> (15 minutes before it goes out) and it stays booked. Changing the video or pictures means Edit, which takes it off the schedule until it is booked again.</>}
              </p>
            )}
            {/* TAKEN OFF THE SCHEDULE, NOT BOOKED BACK (2 Nov 2026, Manal's two posts): one press restores it */}
            {wasBooked && (
              <div className="flex flex-wrap items-center gap-2 rounded-inner border border-accent-amber/50 bg-tint-amber px-3 py-2 text-[12px]" data-was-booked>
                {/* THE WORDS KEEP A READABLE WIDTH (the owner's screenshot, 25 Nov 2026: beside eight footer buttons the
                    words were squeezed to one per line next to the button). Under 14rem the button goes below them. */}
                <span className="min-w-[14rem] flex-1"><strong>Version {wasBooked.n} was booked for {melb(wasBooked.at)}</strong>{wasBooked.offBy ? ` — ${wasBooked.offBy} took it off the schedule` : ''}. It will not go out unless it is booked again.</span>
                <button type="button" disabled={busy} onClick={() => void bringBack(wasBooked.version, true)}
                  className="min-h-9 shrink-0 rounded-full bg-foreground px-3 text-[12px] font-semibold text-background disabled:opacity-60">
                  Book it back for {melb(wasBooked.at)}
                </button>
              </div>
            )}
            {/* SEVERAL VIDEOS IN ONE POST: who takes them, said before anyone presses anything (the owner, 2 Nov 2026) */}
            {beforeBooking && !storyPlan?.ok && shown.slides.filter(s => s.type === 'video').length > 1 && (
              <p className="rounded-inner border border-border bg-muted/40 px-3 py-1.5 text-[12px] leading-snug" data-many-videos>
                <strong>{shown.slides.filter(s => s.type === 'video').length} videos in one post:</strong> Instagram posts them as a carousel (up to 20, photos and videos mixed).
                Facebook, TikTok, LinkedIn, X and YouTube take one video per post — make a post for each video there.
              </p>
            )}
            {/* SEVERAL PICTURES AS STORIES (Renee, 2 Nov 2026): one Story post each, in slide order, waiting for the one before */}
            {storyPlan?.ok && (
              <div className="flex flex-wrap items-center gap-2 rounded-inner border border-accent-blue/40 bg-tint-blue px-3 py-2 text-[12px]" data-story-split>
                <span className="min-w-0 flex-1">
                  <strong>{storyPlan.parts.length} files in a Story.</strong> Instagram takes one per Story, so this goes out as {storyPlan.parts.length} Stories, in this order.
                  {post?.stage === 'ready'
                    ? ' Each keeps this approval. Story 1 is booked in; each next one goes out the moment the one before it is live, so the order never swaps.'
                    // A DRAFT HAS NO SPLIT-ONLY BUTTON (2 Nov 2026: Renee pressed 'Make 2 Stories' twice, expecting it to book, and
                    // was left with drafts): the footer's own buttons make the Stories
                    : <> <strong>Press Schedule it</strong> (or Send for quality check) — it makes the {storyPlan.parts.length} Stories for you.</>}
                </span>
                {post?.stage === 'ready' && (
                  <button type="button" disabled={busy} onClick={() => void splitStories()}
                    className="min-h-9 shrink-0 rounded-full bg-foreground px-3 text-[12px] font-semibold text-background disabled:opacity-60">
                    {busy ? 'Working…' : `Make ${storyPlan.parts.length} Stories and book them`}
                  </button>
                )}
              </div>
            )}
            {/* ON A LAPTOP THE BUTTONS SIT IN ONE LINE (the owner's screenshot, 27 Oct 2026: a reason under a button pushed it
                up and the row ran at four heights). Each reason is said here instead, naming its button, once. */}
            {wide && buttons.map((b, i) => {
              const why = b.offered.blocked
              if (!why || buttons.findIndex(x => x.offered.blocked === why) !== i) return null
              if ((editable ? composition : []).includes(why) || caps.stops.includes(why)) return null
              return (
                <p key={`why-${b.offered.action}`} id={`why-${b.offered.action}`} className="text-[12px] leading-snug text-muted-foreground">
                  <span className="font-semibold text-foreground">{b.offered.label}:</span> {why}
                </p>
              )
            })}
            {editable && composition.length > 0 && (
              <ul className="flex max-h-28 flex-col gap-1 overflow-y-auto" aria-label="What to fix before it can be sent" data-composition-problems>
                {composition.map(p => (
                  <li key={p} className="rounded-inner border border-accent-red/40 bg-tint-red px-3 py-1.5 text-[12px] font-medium">{p}</li>
                ))}
              </ul>
            )}
            {caps.stops.map(p => (
              <p key={p} className="rounded-inner border border-accent-red/40 bg-tint-red px-3 py-1.5 text-[12px] font-medium">{p}</p>
            ))}
            {reply && (
              <div role={reply.tone === 'error' ? 'alert' : 'status'} data-reply={reply.action}
                className={cn('rounded-inner border px-3 py-2 text-[13px] font-medium',
                  reply.tone === 'error' ? 'border-accent-red/40 bg-tint-red' : 'border-accent-green/40 bg-tint-green')}>
                {reply.text}
                {reply.problems.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-[12px]">{reply.problems.map(p => <li key={p}>{p}</li>)}</ul>
                )}
              </div>
            )}
            {asking && (
              <QuestionPanel
                asking={asking}
                busy={busy}
                copy={{
                  at: post?.scheduled_for ?? null,
                  nowMs,
                  mayKeep: !!post && ['ready', 'booked', 'posted'].includes(post.stage) && (!!post.approval || !!post.qc_pass),
                  // a Trial Reel copy (2 Dec 2026): one video, and an Instagram on the client to put it on
                  trialOk: media.length === 1 && media[0].type === 'video' && accounts.some(x => String(x.platform) === 'instagram'),
                  igOnPost: chosen.some(x => String(x.platform) === 'instagram'),
                }}
                tz={tz}
                recipients={recipients}
                team={team}
                makerId={post?.created_by ?? null}
                now={now}
                onNow={pressNow}
                onChange={answers => setAsking({ ...asking, answers, problem: null })}
                onGo={answer}
                onStay={() => setAsking(null)}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:max-w-full lg:shrink-0" data-footer-buttons>
            {changed && <span className="text-[12px] font-medium text-muted-foreground">Not saved yet</span>}
            {!me && <span className="text-[12px] text-muted-foreground">Checking who you are…</span>}
            {me && post && buttons.length === 0 && (
              <span className="text-[13px] text-muted-foreground">Nothing for you to do on this post right now.</span>
            )}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2" data-tour="post-submit">
              {buttons.map(({ offered, kind }, i) => {
                // a reason shared by several buttons is said once, under the first of them (the owner's check
                // of 30 Sep 2026: "Choose at least one channel" printed three times in a row)
                const saidBy = buttons.find(b => b.offered.blocked === offered.blocked)?.offered.action ?? offered.action
                // …and not at all when the red list above the buttons already says it
                const listed = (editable ? composition : []).includes(offered.blocked ?? '') || caps.stops.includes(offered.blocked ?? '')
                const sayReason = !!offered.blocked && !listed && buttons.findIndex(b => b.offered.blocked === offered.blocked) === i
                return (
                <span key={offered.action} className="flex flex-col items-end gap-0.5">
                  <button
                    type="button"
                    data-action={offered.action}
                    data-kind={kind}
                    disabled={busy || !!offered.blocked}
                    aria-describedby={offered.blocked && !listed ? `why-${saidBy}` : undefined}
                    onClick={() => press(offered)}
                    className={cn(
                      'flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50',
                      kind === 'primary' && 'bg-foreground text-background hover:bg-foreground/90',
                      kind === 'secondary' && 'border border-border bg-surface hover:bg-muted',
                      kind === 'danger' && 'border border-accent-red/50 bg-surface text-accent-red-deep hover:bg-tint-red',
                      asking?.q.action === offered.action && 'ring-2 ring-accent-blue ring-offset-2',
                    )}
                  >
                    {kind === 'danger' && <Trash2 className="h-4 w-4" strokeWidth={1.8} aria-hidden />}
                    {busy && asking?.q.action === offered.action ? 'Working…' : offered.label}
                  </button>
                  {sayReason && !wide && (
                    <span id={`why-${offered.action}`} className="max-w-[260px] text-right text-[11px] leading-snug text-muted-foreground">{offered.blocked}</span>
                  )}
                </span>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {editable && (
        <MediaPicker
          open={picking}
          onClose={() => setPicking(false)}
          itemId={itemId ?? ''}
          approved={seed?.pieceFiles ?? []}
          versions={seed?.pieceVersions}
          versionLabel={title}
          slides={state.slides}
          platforms={platforms}
          onSave={saveMedia}
          onEditSlide={index => { setPicking(false); editSlide(index) }}
          saving={busy}
          saveProblems={mediaProblems}
          usedBefore={usedBefore}
          allowUploads
        />
      )}
    </div>
  )
}

/* ── the question a button asks, drawn right above the buttons ────────── */

function QuestionPanel({ asking, busy, tz, recipients, team, makerId, now, onNow, onChange, onGo, onStay, copy }: {
  asking: { q: Question; answers: Answers; problem: string | null }
  busy: boolean
  /** Duplicate: the original's time, the clock, and whether its approval may be kept */
  copy?: { at: string | null; nowMs: number; mayKeep: boolean; trialOk?: boolean; igOnPost?: boolean }
  tz: string
  recipients: { email: string; name: string }[]
  team: { id: string; name: string }[]
  makerId: string | null
  now: { enabled: boolean; reason: string | null }
  onNow: () => void
  onChange: (a: Answers) => void
  onGo: () => void
  onStay: () => void
}) {
  const { q, answers: a, problem } = asking
  const set = (patch: Partial<Answers>) => onChange({ ...a, ...patch })
  const field = 'min-h-11 rounded-full border border-border bg-surface px-3 text-[13px]'
  const people = [
    ...(makerId ? [{ id: makerId, name: team.find(t => t.id === makerId)?.name ?? 'The person who made it' }] : []),
    ...team.filter(t => t.id !== makerId),
  ]
  return (
    <div role="group" aria-label={q.label} data-question={q.action} className="flex flex-col gap-2 rounded-inner border border-accent-blue/50 bg-tint-blue/40 p-3">
      <p className="text-[13px] font-semibold">{q.prompt}</p>

      {q.needs.includes('copies') && copy && <CopyDays tz={tz} copy={copy} chosen={a.keep_approval ?? undefined} trial={a.trial ?? ''} onChange={patch => set(patch)} />}

      {q.needs.includes('time') && (
        <div className="flex flex-wrap items-center gap-2">
          <TimePicker value={a.scheduled_for ?? null} tz={tz} minLeadMs={15 * 60_000} onChange={iso => set({ scheduled_for: iso })}
            now={q.action === 'change_time' ? { ...now, onNow } : null} />
          <span className="text-[12px] text-muted-foreground">{a.scheduled_for ? formatInZone(a.scheduled_for, tz, 'full') : ''}</span>
        </div>
      )}

      {q.needs.includes('agreed_via') && (
        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          How the client agreed
          <select value={a.agreed_via ?? ''} onChange={e => set({ agreed_via: (e.target.value || null) as Answers['agreed_via'] })} className={field}>
            <option value="">Choose…</option>
            {AGREED_VIA_CHOICES.filter(c => (AGREED_VIA as readonly string[]).includes(c.value)).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      )}

      {q.needs.includes('assign_to') && (
        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          Who makes the change
          <select value={a.assign_to ?? makerId ?? ''} onChange={e => set({ assign_to: e.target.value || null })} className={field}>
            {people.length === 0 && <option value="">The person who made it</option>}
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}

      {q.needs.includes('note') && (
        <label className="flex flex-col gap-1 text-[12px] font-semibold">
          {q.action === 'approve_for_client' ? 'Anything to add (needed for "another way")'
            : q.action === 'team_decides' ? 'Why the team is deciding' : 'What needs changing'}
          <textarea value={a.note ?? ''} onChange={e => set({ note: e.target.value })} rows={2}
            className="w-full resize-y rounded-inner border border-border bg-surface p-2 text-[13px] font-normal outline-none" />
        </label>
      )}

      {q.needs.includes('recipients') && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-[12px] font-semibold">Who gets it</legend>
          {recipients.length === 0 && <p className="text-[12px] text-muted-foreground">This client has no email address on file. Copy the link instead, or add a contact on the client&rsquo;s page.</p>}
          {recipients.map(r => (
            <label key={r.email} className="flex min-h-9 items-center gap-2 text-[13px]">
              <input type="checkbox" className="h-4 w-4" disabled={a.via === 'link'}
                checked={(a.send_to ?? []).includes(r.email)}
                onChange={e => set({ send_to: e.target.checked ? [...(a.send_to ?? []), r.email] : (a.send_to ?? []).filter(x => x !== r.email) })} />
              {r.name}{r.name !== r.email && <span className="text-muted-foreground"> · {r.email}</span>}
            </label>
          ))}
          {!isReminderSend(q.action) && (
            <label className="flex min-h-9 items-center gap-2 text-[13px]">
              <input type="checkbox" className="h-4 w-4" checked={a.via === 'link'} onChange={e => set({ via: e.target.checked ? 'link' : 'email' })} />
              Copy the link instead — I will send it myself
            </label>
          )}
        </fieldset>
      )}

      {q.needs.includes('recipients') && !isReminderSend(q.action) && (
        <div className="flex flex-col gap-1" data-answer-by-question>
          <p className="text-[12px] font-semibold">The client answers by</p>
          <div className="flex flex-wrap items-center gap-2">
            <TimePicker value={a.approve_by ?? null} tz={tz} onChange={iso => set({ approve_by: iso })} now={null} />
            <span className="text-[12px] text-muted-foreground">{a.approve_by ? formatInZone(a.approve_by, tz, 'full') : 'Two hours before the posting time'}</span>
          </div>
          <p className="text-[12px] text-muted-foreground">After this the client can no longer approve it, and the post shows it needs a new time. The account manager is reminded 24 hours and 1 hour before.</p>
        </div>
      )}

      {q.needs.includes('steps') && (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-[12px] font-semibold">Approval steps</legend>
          {APPROVAL_STEPS.map(s => (
            <label key={s} className="flex min-h-9 items-center gap-2 text-[13px]">
              <input type="radio" name="steps" className="h-4 w-4" checked={a.steps === s} onChange={() => set({ steps: s })} />
              {APPROVAL_STEPS_LABEL[s]}
            </label>
          ))}
        </fieldset>
      )}

      {problem && <p role="alert" className="text-[12px] font-semibold text-accent-red-deep">{problem}</p>}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onStay} className="min-h-11 rounded-full border border-border bg-surface px-4 text-[13px] font-semibold">{q.stay}</button>
        <button type="button" disabled={busy} onClick={onGo} data-go={q.action}
          className="min-h-11 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-60">
          {busy ? 'Working…' : q.go}
        </button>
      </div>
    </div>
  )
}

/* ── helpers ──────────────────────────────────────────────────────────── */

/**
 * The 1,000-follower floor with this account's own count, where a Trial Reel is picked (15 Dec 2026). The count is
 * the newest day in the account's `follower_months` rows, read live. It warns and never closes the choice.
 */
function TrialFollowers({ accountId, handle, className }: { accountId: string; handle: string | null; className?: string }) {
  const [thisMonth, lastMonth] = useMemo(() => trialFollowerMonths(new Date()), [])
  const { row: a, loading: la } = useRow<{ id: string; days?: Record<string, unknown> | null }>('follower_months', `${accountId}__${thisMonth}`)
  const { row: b, loading: lb } = useRow<{ id: string; days?: Record<string, unknown> | null }>('follower_months', `${accountId}__${lastMonth}`)
  if (la || lb) return null
  const line = trialFollowersLine(newestFollowerCount([a, b]), handle)
  return (
    <span data-trial-followers role={line.short ? 'alert' : undefined}
      className={cn('block text-[12px] font-normal leading-snug', line.short ? 'font-semibold text-red-700 dark:text-red-400' : 'text-muted-foreground', className)}>
      {line.text}
    </span>
  )
}

function composerFieldsOf(w: WorkingCopy) {
  return {
    slides: w.slides, caption: w.caption, channels: w.channels, scheduledFor: w.scheduledFor, perChannel: w.perChannel,
    automation: w.automation ?? null,
  }
}

/** The accounts a post goes to, in the post's own order. */
function accountsFor(ids: readonly string[], accounts: readonly SocialAccount[]): SocialAccount[] {
  const byId = new Map(accounts.map(a => [a.id, a]))
  return ids.map(i => byId.get(i)).filter((a): a is SocialAccount => !!a)
}

/**
 * THE SAME WINDOW FROM ANYWHERE — given only a post's id. For the Post
 * approval board, a Waiting row, or any page that has not loaded the client:
 * it reads the post, its client, the client's channels and people itself, and
 * opens the one PostWindow on them (decision 2).
 */
/**
 * THE POST WINDOW, OPENED FROM A POST'S ID (Post approval, the bell, a link).
 *
 * IT WAITS FOR ITS ANSWERS BEHIND A SKELETON (the owner, 4 Dec 2026: "opening a post approval card sometimes it
 * doesn't have a proper skeleton, I can see a glimpse of 'no account connected' error, and it loads everything,
 * layout shift"). The window used to be drawn the moment the post's client was known, before that client's
 * channels, contacts and card had been read: for that moment every channel on the post read as "not connected",
 * the Per channel and Feed preview tabs were missing, and then everything jumped into place. Now the window's own
 * outline is drawn at once, and the real window replaces it only when the client, its channels, its contacts and
 * the card have each answered.
 *
 * The part that reads them is mounted once the client is known (and again for another client), so each read
 * starts as "loading" and "not asked yet" can never be taken for "nothing there".
 */
export function OpenPostWindow({ postId, onClose, onDone, onEditMedia }: {
  postId: string
  onClose: () => void
  onDone?: (outcome: PostWindowOutcome) => void
  onEditMedia?: (target: ImageEditorTarget) => void
}) {
  const { row, loading } = useRow<SocialPost>('social_posts', postId)
  const mine = row && row.id === postId ? row : null
  const clientId = mine?.client_id ?? null
  if (!mine || !clientId) return loading || (!!row && !mine) ? <PostWindowSkeleton onClose={onClose} /> : null
  return <OpenPostWindowFor key={`${postId}:${clientId}`} postId={postId} row={mine} clientId={clientId} onClose={onClose} onDone={onDone} onEditMedia={onEditMedia} />
}

/** the post window's outline while it is being read: the same card, in the same place, at the same size */
function PostWindowSkeleton({ onClose }: { onClose: () => void }) {
  const bar = 'animate-pulse rounded-inner bg-foreground/[0.07]'
  return (
    <div role="dialog" aria-modal="true" aria-label="Post" aria-busy="true" data-post-window-loading
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-ink/55 p-3 sm:items-center sm:p-6 lg:p-3">
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[760px] flex-col overflow-hidden rounded-card bg-popover text-popover-foreground shadow-xl sm:max-h-[calc(100dvh-3rem)] lg:h-[calc(100dvh-1.5rem)] lg:max-h-none lg:max-w-[1440px]">
        <div className="flex items-center gap-2.5 border-b border-border p-3.5 lg:px-4 lg:py-2">
          <span className={cn(bar, 'h-7 w-24 rounded-full')} />
          <span className={cn(bar, 'h-6 w-56 max-w-[45%]')} />
          <button type="button" onClick={onClose} aria-label="Close" className="ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-muted">
            <X className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
          </button>
        </div>
        {/* the same rows as the window: where it goes and when, the picture beside the tabs, the buttons */}
        <div className="flex items-center gap-2 border-b border-border px-3.5 py-2 lg:px-4">
          <span className={cn(bar, 'h-10 w-36 rounded-full')} /><span className={cn(bar, 'h-10 w-40 rounded-full')} />
        </div>
        <div className="grid min-h-[55dvh] flex-1 gap-4 p-3.5 lg:grid-cols-[minmax(0,0.5fr)_minmax(0,1fr)] lg:p-4">
          <span className={cn(bar, 'aspect-[4/5] w-full lg:max-h-full')} />
          <div className="flex min-h-[180px] flex-col gap-3">
            <div className="flex gap-3">
              {['w-16', 'w-24', 'w-16', 'w-16', 'w-12'].map((w, i) => <span key={i} className={cn(bar, 'h-7', w)} />)}
            </div>
            <span className={cn(bar, 'min-h-[140px] w-full flex-1')} />
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border p-3.5 lg:px-4 lg:py-2.5">
          <span className={cn(bar, 'h-11 w-40 rounded-full')} /><span className={cn(bar, 'h-11 w-28 rounded-full')} /><span className={cn(bar, 'h-11 w-20 rounded-full')} />
        </div>
        <span className="sr-only" role="status">Opening the post…</span>
      </div>
    </div>
  )
}

function OpenPostWindowFor({ postId, row, clientId, onClose, onDone, onEditMedia }: {
  postId: string
  row: SocialPost
  clientId: string
  onClose: () => void
  onDone?: (outcome: PostWindowOutcome) => void
  onEditMedia?: (target: ImageEditorTarget) => void
}) {
  const { row: client, loading: clientLoading } = useRow<Record<string, unknown> & { id: string }>('clients', clientId)
  const byClient = useMemo(() => ({ client_id: clientId ?? '' }), [clientId])
  const accounts = useTable<SocialAccount>('social_accounts', { by: byClient, enabled: !!clientId })
  const contacts = useTable<ClientContact>('client_contacts', { by: byClient, enabled: !!clientId })
  const all = useMemo(() => accounts.rows.filter(a => a.client_id === clientId), [accounts.rows, clientId])
  const context: PostWindowContext | null = useMemo(() => (clientId ? {
    clientId,
    tz: safeZone((client as { timezone?: string | null } | null)?.timezone ?? null),
    client: client as PostWindowContext['client'],
    accounts: all.filter(a => a.active),
    allAccounts: all,
    contacts: contacts.rows.filter(c => c.client_id === clientId),
    locations: readLocations((client as { instagram_locations?: unknown } | null)?.instagram_locations),
  } : null), [clientId, client, all, contacts.rows])
  // THE CARD'S FILES, EVERY VERSION, for "Change media" (1 Oct 2026, the walk: on Post approval the picker said "This
  // piece has no files yet" for a card with three versions — the Schedule page passed the piece in, this window did not)
  const itemId = (row as { source_item_id?: string | null; item_id?: string | null } | null)?.source_item_id
    ?? (row as { item_id?: string | null } | null)?.item_id ?? null
  const { row: item, loading: itemLoading } = useRow<ContentItem>('content_items', itemId)
  const byItem = useMemo(() => ({ item_id: itemId ?? '' }), [itemId])
  const itemVersions = useTable<AssetVersion>('asset_versions', { by: byItem, enabled: !!itemId })
  const seed: PostWindowSeed | null = useMemo(() => {
    if (!item || !itemId) return null
    const groups = cardVersionGroups(item as never, itemVersions.rows.filter(v => v.item_id === itemId) as never)
    const latest = groups[0]?.slides ?? []
    return {
      itemId, title: String((item as { title?: unknown }).title ?? 'Post'), slides: latest, pieceFiles: latest,
      pieceVersions: groups, versionNumber: groups[0]?.round ?? null, coverUrl: null, at: null,
    }
  }, [item, itemId, itemVersions.rows])
  // every answer the first frame is judged on has arrived (see OpenPostWindow)
  const ready = !clientLoading && !accounts.loading && !contacts.loading && !(itemId && (itemLoading || itemVersions.loading))
  if (!context) return null
  if (!ready) return <PostWindowSkeleton onClose={onClose} />
  return <PostWindow postId={postId} openedRow={row} seed={seed} context={context} onClose={onClose} onDone={onDone} onEditMedia={onEditMedia} />
}

/** a screen wide enough for the three-column window (Tailwind's lg, 1024px) — read after mount, so the server
 *  render and the first paint agree (one column), then the wide layout takes over */
function useWideWindow(): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const q = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(q.matches)
    on()
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return wide
}

/** the sections of the wide post window's right side, one open at a time */
type WindowSection = 'caption' | 'channels' | 'media' | 'options' | 'feed' | 'notes' | 'versions' | 'log'
