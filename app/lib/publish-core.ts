/**
 * Pure publishing rules. No I/O, no SDK — unit-tested directly.
 *
 * Everything here answers one question: is this post legal on this platform,
 * and what exact payload does the provider want? Getting it wrong means a
 * failed or mangled post on a client's real account, so the rules are encoded
 * and tested rather than discovered in production.
 */

export type Platform =
  | 'instagram' | 'facebook' | 'tiktok' | 'linkedin' | 'twitter'
  | 'youtube' | 'threads' | 'pinterest' | 'bluesky' | 'reddit'

export type MediaType = 'image' | 'video' | 'document'

/** What a network is CALLED, once, so no two screens spell X differently.
 *
 *  It lives HERE rather than in the schedule rules because the posting-option
 *  refusals below name the network they are about, and a second spelling of
 *  "TikTok" is exactly how a person ends up reading two names for one thing.
 *  `social-schedule-core` re-exports it, so every existing caller is unmoved. */
export const NETWORK_LABEL: Record<string, string> = {
  instagram: 'Instagram', tiktok: 'TikTok', linkedin: 'LinkedIn',
  facebook: 'Facebook', twitter: 'X', x: 'X', youtube: 'YouTube',
  threads: 'Threads', pinterest: 'Pinterest', bluesky: 'Bluesky', reddit: 'Reddit',
}

/** The network's own name, for a sentence a person reads. */
export function networkName(platform: string): string {
  return NETWORK_LABEL[String(platform).toLowerCase()] ?? String(platform)
}

export type MediaItem = {
  url: string
  type: MediaType
  /** a cover picture for THIS file — how YouTube takes a custom thumbnail
   *  (JPEG/PNG/GIF, 1280x720, up to 2 MB; Shorts do not have one) */
  thumbnail?: string
}

/**
 * THE LONGEST VIDEO INSTAGRAM TAKES INSIDE A CAROUSEL, in seconds (the owner, 23 Nov 2026: "for now put 90 seconds to
 * let them know"). Neither Meta's pages nor the provider's give a number: both list a Reel (15 minutes) and a Story
 * (60 seconds) and nothing for a carousel's video. It was found by posting: 55 s and 90 s went out, 2 min 50 s was
 * refused three times (from our storage, from the provider's, and as a smaller file), each time with the misleading
 * "Instagram couldn't download your video from the media URL … will retry automatically". A video on its own is a
 * Reel and is not held to this.
 */
export const INSTAGRAM_CAROUSEL_VIDEO_SECONDS = 90

/** Per-platform limits.
 *
 *  `images` / `videos` / `documents` are maxima for that kind. `mixed: false`
 *  means images and video cannot appear in the same post — the rule that most
 *  often bites, because a carousel with a stray video is silently rejected.
 *
 *  A CAROUSEL is its own set of limits, not the single-post ones: Instagram
 *  takes 2–10 items in one carousel and they may be images and videos
 *  together, even though the same account may only post ONE video as an
 *  ordinary feed post. `carousel: 0` means the platform has no such thing.
 *  Applying the single-post rules to a carousel is what made a six-card drop
 *  publishable as one photo. */
export const PLATFORM_RULES: Record<Platform, {
  captionMax: number
  images: number
  videos: number
  documents: number
  mixed: boolean
  requiresMedia: boolean
  /** most items in one carousel; 0 = this platform has no carousel */
  carousel: number
  /** may that carousel hold images AND videos together */
  mixedCarousel: boolean
  /** does this platform have Stories at all — the 24-hour kind. Choosing
   *  Story while a channel without them is selected is not a style choice,
   *  it is a post that cannot exist. */
  stories: boolean
  /** does it have a distinct short-form vertical slot — a Reel, a Short. On
   *  a platform without one, a vertical video is simply a video, and offering
   *  "Reel" there would be inventing a format. */
  shortForm: boolean
}> = {
  // TEN THROUGH THE API (28 Sep 2026: Justin's 15-slide carousel went out with 10). The Instagram APP allows 20; the
  // publishing API the provider uses takes 10 — its docs: "Carousel: up to 10 items" — and its log for that post read
  // `media_count: 10`, status success: the extra five were dropped with no error. So the composer refuses the eleventh
  // (24 Sep's twenty was right about the app and wrong about posting through it).
  // TWENTY SINCE 23 NOV 2026 (the owner: "i recently found out that u can post 20 from zernio docs"). The provider's docs now
  // read "Carousel: Up to 20 items, images and videos mixed", its dry run warns only at the 21st ("Instagram will receive
  // the first 20 of your 21"), and a real post of 17 pictures and 3 videos to @mdmediatestaut was counted on Instagram
  // itself: 20 slides (instagram.com/p/DgEXo_DCQLH). The history above is why this was 10 until that count was made.
  instagram: { captionMax: 2200,  images: 20, videos: 1, documents: 0, mixed: false, requiresMedia: true,  carousel: 20, mixedCarousel: true,  stories: true,  shortForm: true  },
  tiktok:    { captionMax: 2200,  images: 35, videos: 1, documents: 0, mixed: false, requiresMedia: true,  carousel: 35, mixedCarousel: false, stories: false, shortForm: true  },
  twitter:   { captionMax: 280,   images: 4,  videos: 1, documents: 0, mixed: false, requiresMedia: false, carousel: 4,  mixedCarousel: false, stories: false, shortForm: false },
  linkedin:  { captionMax: 3000,  images: 20, videos: 1, documents: 1, mixed: false, requiresMedia: false, carousel: 20, mixedCarousel: false, stories: false, shortForm: false },
  // Facebook's multi-item post is up to 10 images OR one video, never mixed (Zernio's Facebook guide, read 2 Nov 2026)
  facebook:  { captionMax: 63206, images: 10, videos: 1, documents: 0, mixed: false, requiresMedia: false, carousel: 10, mixedCarousel: false, stories: true,  shortForm: true  },
  threads:   { captionMax: 500,   images: 10, videos: 1, documents: 0, mixed: false, requiresMedia: false, carousel: 10, mixedCarousel: true,  stories: false, shortForm: false },
  youtube:   { captionMax: 5000,  images: 0,  videos: 1, documents: 0, mixed: false, requiresMedia: true,  carousel: 0,  mixedCarousel: false, stories: false, shortForm: true  },
  pinterest: { captionMax: 500,   images: 1,  videos: 1, documents: 0, mixed: false, requiresMedia: true,  carousel: 0,  mixedCarousel: false, stories: false, shortForm: false },
  bluesky:   { captionMax: 300,   images: 4,  videos: 1, documents: 0, mixed: false, requiresMedia: false, carousel: 4,  mixedCarousel: false, stories: false, shortForm: false },
  reddit:    { captionMax: 40000, images: 1,  videos: 1, documents: 0, mixed: false, requiresMedia: false, carousel: 0,  mixedCarousel: false, stories: false, shortForm: false },
}

/**
 * The post types this platform actually has.
 *
 * The composer offers one choice per channel rather than one choice for all
 * of them, and a menu is the wrong place to learn that YouTube has no Stories
 * — an option that cannot be chosen never has to be explained.
 */
export function availableKinds(platform: Platform, media?: MediaItem[]): PostKind[] {
  const r = PLATFORM_RULES[platform]
  if (!r) return ['feed']
  const kinds: PostKind[] = ['feed']
  if (r.shortForm) kinds.push('reel')
  if (r.stories) kinds.push('story')
  if (r.carousel > 0) kinds.push('carousel')
  // Instagram has no feed video: per Zernio's guide, "any single video
  // publishes as a Reel automatically". Offering "Feed post" for a lone video
  // there is a choice that changes nothing except what the check looks for —
  // which is how a 2 GB landscape master passed as feed and was refused as a
  // Reel. The option goes when it would lie.
  const loneVideo = media?.length === 1 && media[0].type === 'video'
  if (platform === 'instagram' && loneVideo) return kinds.filter(k => k !== 'feed')
  return kinds
}

/**
 * What "Automatic" means on THIS platform.
 *
 * The provider reads the media: one video is short-form, several items are a
 * carousel, anything else is a feed post. Clamped to what the platform has,
 * because the old global guess sent "carousel" to YouTube — a choice nobody
 * made, failing validation for a reason nobody chose.
 */
export function autoKindFor(platform: Platform, media: MediaItem[]): PostKind {
  const guess: PostKind =
    media.length > 1 ? 'carousel'
    : media.length === 1 && media[0].type === 'video' ? 'reel'
    : 'feed'
  const allowed = availableKinds(platform, media)
  return allowed.includes(guess) ? guess : allowed.includes('feed') ? 'feed' : allowed[0]
}

/**
 * A publish job in one of these still owns its content item: 'scheduled'
 * included, because the provider is holding that post until its time.
 *
 * Lives here (rather than in publish.ts, which needs `server-only`) so the
 * pure schedule rules — `mirrorStatus` in particular — can read the same
 * list the publisher does, instead of a second copy that could drift.
 */
export const LIVE_JOB_STATUSES = ['queued', 'publishing', 'scheduled']

/** Said wherever an edit card, not a post, is asked to go out (the posting rebuild, 29 Sep 2026). */
export const BOOK_FROM_THE_POST =
  'Book this from its post on Schedule. A post has to pass its approval before it goes out.'

/**
 * THE ONE DOOR ONTO A CLIENT'S ACCOUNT (the posting rebuild, 29 Sep 2026).
 *
 * The item-wide approval gate is gone (it was one gate per ITEM, audit V1),
 * so the door asks the post instead: a job for a card's files goes out only
 * for a post that is Booked in, holding an approval of the version it is
 * about to send. The post's own claim (ready → booked) already checked that;
 * this is the second lock on the same door, so no other path — the item
 * page, the old composer — can walk round it.
 *
 * `post` is the post as `readPostState` reads it, or null when the row is
 * missing. A job with no card and no post (a text post from the composer)
 * has nothing to ask and is let through, as before.
 */
export function publishDoorRefusal(
  input: { contentItemId?: string | null; postId?: string | null; clientId?: string | null },
  post: { stage: string; client_id: string; sent_version: number | null; approval: { version: number } | null } | null,
): string | null {
  if (!input.postId) return input.contentItemId ? BOOK_FROM_THE_POST : null
  if (!post) return 'That post no longer exists.'
  if (input.clientId && post.client_id !== input.clientId) return 'That post belongs to another client.'
  if (post.stage !== 'booked') return 'This post is not booked in, so it cannot go out.'
  if (!post.approval || post.approval.version !== post.sent_version) return 'This version of the post is not approved, so it cannot go out.'
  return null
}

export const SUPPORTED_PLATFORMS = Object.keys(PLATFORM_RULES) as Platform[]

export function isPlatform(v: string): v is Platform {
  return Object.prototype.hasOwnProperty.call(PLATFORM_RULES, v)
}

/** Content-type → the media kind the provider expects. */
export function mediaTypeFor(contentType: string): MediaType | null {
  const t = contentType.toLowerCase()
  if (t.startsWith('image/')) return 'image'
  if (t.startsWith('video/')) return 'video'
  if (t === 'application/pdf') return 'document'
  return null
}

export type ValidationIssue = { platform: Platform; problem: string }

/**
 * FACEBOOK GETS THE FIRST TEN (the owner, 3 Dec 2026: "still allow them but the first 10 will be posted").
 *
 * A carousel of more than ten pictures used to be refused outright while Facebook was on the post, so a 14-picture
 * post made for Instagram and LinkedIn could not carry Facebook at all. Now the post is allowed and Facebook is sent
 * the first ten, in order; every other channel still gets all of them. Pictures only: a set with a video in it is
 * a different refusal (Facebook does not mix them) and is left to say so.
 *
 * ONE function, read by the check, the sender, the direct (Meta) road and the preview — so what is checked, what is
 * shown and what is sent are the same ten.
 */
export function mediaPosted<T extends { type: string }>(platform: string, media: readonly T[]): T[] {
  if (String(platform).toLowerCase() !== 'facebook') return [...media]
  const max = PLATFORM_RULES.facebook.images
  if (media.length <= max || media.some(m => m.type !== 'image')) return [...media]
  return media.slice(0, max)
}

/** The sentence that says so, or null when nothing is left out. */
export function firstOnlyNote(platform: string, media: readonly { type: string }[]): string | null {
  const sent = mediaPosted(platform, media).length
  if (sent === media.length) return null
  return `Facebook takes ${sent} pictures in one post, so it gets the first ${sent} of these ${media.length}. The other channels get all ${media.length}.`
}

/**
 * Check a caption + media set against every target platform.
 *
 * Returns every problem rather than the first, so an editor fixes one post
 * once instead of discovering faults one publish at a time.
 */
export function validatePost(input: {
  caption: string
  media: MediaItem[]
  platforms: Platform[]
  /** intent per platform, when the caller has one */
  kinds?: Partial<Record<Platform, PostKind>>
  /** a channel with its own media is judged on that, not on the shared set */
  mediaByPlatform?: Partial<Record<Platform, MediaItem[]>>
  /** …and likewise its own caption */
  captionByPlatform?: Partial<Record<Platform, string>>
  /** the per-network posting options the composer collected */
  optionsByPlatform?: Partial<Record<Platform, PostOptions>>
}): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (input.platforms.length === 0) {
    return [{ platform: 'instagram', problem: 'No platform selected' }]
  }

  /**
   * ONE CHANNEL PER NETWORK IN ONE POST.
   *
   * Everything per-channel in this body is keyed by NETWORK — the options,
   * the media override, the words, and TikTok's settings block, which is top
   * level and singular. Two Instagram accounts in one post therefore share
   * one set of answers, and the second account's choices are neither checked
   * nor sent. Refusing it in a sentence is honest; sending it and quietly
   * dropping half of it is not.
   */
  const already = new Set<Platform>()
  const platforms: Platform[] = []
  for (const p of input.platforms) {
    if (already.has(p)) {
      if (!issues.some(i => i.platform === p && i.problem.startsWith('Two '))) {
        issues.push({
          platform: p,
          problem: `Two ${networkName(p)} channels in one post is not something `
            + 'this can send yet — pick one, and make a second post for the other.',
        })
      }
      continue
    }
    already.add(p)
    platforms.push(p)
  }

  for (const p of platforms) {
    const caption = input.captionByPlatform?.[p] ?? input.caption
    // what this network is actually SENT (Facebook: the first ten of a longer set — mediaPosted)
    const media = mediaPosted(p, input.mediaByPlatform?.[p] ?? input.media)
    const images = media.filter(m => m.type === 'image').length
    const videos = media.filter(m => m.type === 'video').length
    const docs   = media.filter(m => m.type === 'document').length
    const r = PLATFORM_RULES[p]
    if (!r) { issues.push({ platform: p, problem: `Unsupported platform "${p}"` }); continue }

    if (caption.length > r.captionMax) {
      issues.push({
        platform: p,
        problem: `Caption is ${caption.length} characters; ${p} allows ${r.captionMax}`,
      })
    }
    if (r.requiresMedia && media.length === 0) {
      issues.push({ platform: p, problem: `${p} requires at least one image or video` })
    }
    // WHAT THIS POST IS ON THIS NETWORK: the kind picked, else what Automatic makes of it — and several items are a
    // carousel whatever was picked, because that is what the network receives (Zernio: a post with more than one
    // media item is a carousel). Renee, 2 Nov 2026: two videos on Instagram showed as a Carousel and were refused
    // with 'instagram: 2 videos; instagram allows 1' — the post carried no kind, so it was measured as a single post.
    const picked = input.kinds?.[p] ?? autoKindFor(p as Platform, media)
    const kind: PostKind = picked === 'feed' && media.length > 1 && r.carousel > 0 ? 'carousel' : picked
    // a carousel is measured as a carousel: one ceiling for the whole set,
    // and — where the platform allows it — no objection to mixing kinds
    const asCarousel = kind === 'carousel' && r.carousel > 0
    const imageMax = asCarousel ? r.carousel : r.images
    const videoMax = asCarousel && r.mixedCarousel ? r.carousel : r.videos
    if (images > imageMax) {
      // SAID AS WHAT TO DO, not as a limit (the owner, 2 Nov 2026: 'make sure this thing mentions in the popup')
      issues.push({ platform: p, problem: `${networkName(p)} takes up to ${imageMax} photo${imageMax === 1 ? '' : 's'} in one post — this has ${images}. Take some out, or make a second post.` })
    }
    if (videos > videoMax) {
      issues.push({ platform: p, problem: videoMax === 1
        ? `${networkName(p)} takes one video per post — this has ${videos}. Only Instagram takes several videos as a carousel: make a post for each video on ${networkName(p)}, or take ${networkName(p)} off this one.`
        : `${networkName(p)} takes up to ${videoMax} videos in one post — this has ${videos}. Take some out, or make a second post.` })
    }
    if (docs > r.documents) {
      issues.push({
        platform: p,
        problem: r.documents === 0
          ? `${p} does not accept documents`
          : `${docs} documents; ${p} allows ${r.documents}`,
      })
    }
    if (!r.mixed && !(asCarousel && r.mixedCarousel) && images > 0 && videos > 0) {
      issues.push({ platform: p, problem: `${networkName(p)} cannot mix photos and video in one post — make one post with the photos and one with the video, or take ${networkName(p)} off this one.` })
    }

    // intent-specific rules — a Reel is a single vertical video, a Story is a
    // single item, and a carousel needs more than one
    if (kind === 'reel') {
      if (videos !== 1) {
        issues.push({ platform: p, problem: 'A Reel needs exactly one video' })
      }
      if (images > 0) {
        issues.push({ platform: p, problem: 'A Reel cannot include still images' })
      }
    }
    if (kind === 'story') {
      // caught before the media rules: "a Story takes one item" is useless
      // advice on a platform that has no Stories to put the item in
      if (!r.stories) {
        issues.push({ platform: p, problem: `${p} has no Stories — pick a different post type for it` })
      } else if (media.length !== 1) {
        issues.push({ platform: p, problem: 'A Story takes exactly one image or video' })
      }
    }
    if (kind === 'carousel') {
      if (r.carousel === 0) {
        issues.push({ platform: p, problem: `${p} does not post carousels` })
      } else if (media.length < 2) {
        issues.push({ platform: p, problem: 'A carousel needs at least two slides' })
      } else if (media.length > r.carousel) {
        issues.push({
          platform: p,
          problem: `${media.length} slides; ${p} allows ${r.carousel} in one carousel`,
        })
      }
    }

    // …and everything wrong with the per-network options themselves.
    //
    // Only for a caller that COLLECTS options (the composer's path passes the
    // map, empty entries and all): for one of those, a channel nobody opened
    // still has to answer for TikTok's tick, which is missing precisely when
    // nothing has been touched. A caller that knows nothing about options —
    // the ad-hoc publish endpoint — is judged on the media and the words, as
    // it always was.
    if (input.optionsByPlatform) {
      const options = input.optionsByPlatform[p] ?? {}
      for (const problem of optionProblems(
        p, { ...options, kind: options.kind ?? kind }, media, caption,
      )) {
        issues.push({ platform: p, problem })
      }
    }
  }
  return issues
}

/**
 * Everything wrong with ONE network's posting options, in plain words.
 *
 * Shared deliberately: `validatePost` runs it on the way out and the
 * composer's live check runs the same function while somebody is still
 * typing, so the sentence a person reads before they press the button is the
 * same sentence that would stop the post — never a second, kinder set of
 * rules that lets a doomed post through.
 */
export function optionProblems(
  platform: Platform,
  o: PostOptions | null | undefined,
  media?: readonly MediaItem[] | null,
  /** the words that would go out on this channel — YouTube's title is taken
   *  from them when nobody writes one, so "no title" and "no caption" are the
   *  same problem said once */
  caption?: string | null,
): string[] {
  const out: string[] = []
  const name = networkName(platform)
  const slides = Array.isArray(media) ? media : []
  if (platform === 'youtube' && !(o?.title?.trim()) && !String(caption ?? '').trim()) {
    out.push('YouTube needs a title — write a caption, or give the video its own title.')
  }
  if (!o) return out

  /* ── the two Story refusals ── */
  if (o.kind === 'story') {
    if (o.locationId && platform === 'instagram') {
      out.push(
        'Instagram refuses a Story with a place on it — take the place off, '
        + 'or make this a feed post.')
    }
    if (o.firstComment?.trim() && (platform === 'instagram' || platform === 'facebook')) {
      out.push(
        `A ${name} Story has no comments, so the first comment would never `
        + 'appear — take it off.')
    }
    if (o.collaborators?.length && platform === 'instagram') {
      out.push(
        'A Story cannot have collaborators — take them off, or make this a '
        + 'feed post or a Reel.')
    }
  }

  /* ── YouTube's three lengths ── */
  if (platform === 'youtube') {
    const title = o.title?.trim() ?? ''
    if (title.length > YOUTUBE_TITLE_MAX) {
      out.push(
        `The YouTube title is ${title.length} letters — YouTube takes ${YOUTUBE_TITLE_MAX}.`)
    }
    const tagLength = tagsLength(o.tags)
    if (tagLength > YOUTUBE_TAGS_MAX) {
      out.push(
        `Those YouTube tags come to ${tagLength} letters together — YouTube `
        + `takes ${YOUTUBE_TAGS_MAX} for the lot.`)
    }
    if ((o.firstComment?.length ?? 0) > YOUTUBE_FIRST_COMMENT_MAX) {
      out.push('The YouTube first comment is too long — YouTube takes 10,000 letters.')
    }
  }

  /* ── TikTok: the tick, and the one combination TikTok will not allow ── */
  if (platform === 'tiktok') {
    if (!o.tiktokConsent) {
      out.push(`Tick the TikTok box to say you have checked the preview — ${TIKTOK_CONSENT_TICK}.`)
    }
    if (o.commercialContentType === 'brand_content'
      && (o.privacyLevel ?? TIKTOK_DEFAULTS.privacy_level) === 'SELF_ONLY') {
      out.push(
        'TikTok does not allow a paid partnership that only the account can '
        + 'see — choose who else can see it, or say it is not a promotion.')
    }
    if ((o.tiktokDescription?.trim().length ?? 0) > TIKTOK_DESCRIPTION_MAX) {
      out.push(`The TikTok description is too long — TikTok takes ${TIKTOK_DESCRIPTION_MAX} letters.`)
    }
    if (typeof o.photoCoverIndex === 'number' && slides.length > 0
      && o.photoCoverIndex >= slides.length) {
      out.push(
        `The TikTok cover is picture ${o.photoCoverIndex + 1}, and this post `
        + `has ${slides.length}.`)
    }
  }

  /* ── LinkedIn: a company page that is not one ── */
  if (platform === 'linkedin' && o.organizationUrn && !isOrganizationUrn(o.organizationUrn)) {
    out.push(
      'That does not look like a company page — pick one from the list, or '
      + 'paste the page id, a plain number.')
  }

  /* ── Instagram: a song on something that is not a Reel ── */
  if (platform === 'instagram' && o.audio?.audioId?.trim()) {
    if (o.kind && o.kind !== 'reel') {
      out.push(
        'Instagram only puts music from its catalogue on a Reel. Change the '
        + 'post type to Reel, or take the music off.')
    }
    for (const [label, value] of [
      ['track', o.audio.audioVolume], ['video', o.audio.videoVolume],
    ] as const) {
      if (value === undefined) continue
      if (typeof value !== 'number' || !Number.isFinite(value)
        || value < 0 || value > AUDIO_VOLUME_MAX) {
        out.push(`The ${label} volume has to be a number from 0 to ${AUDIO_VOLUME_MAX}.`)
      }
    }
  }

  /* ── LinkedIn: a poll, and a repost, both of which are words alone ── */
  if (platform === 'linkedin') {
    const poll = o.poll
    const asked = poll?.question?.trim() ?? ''
    const answers = cleanPollOptions(poll?.options)
    const hasPoll = Boolean(asked) || answers.length > 0
    if (hasPoll) {
      if (slides.length > 0) {
        out.push(
          'A LinkedIn poll cannot carry a picture or video, take the media '
          + 'off or drop the poll.')
      }
      if (!asked) {
        out.push('The LinkedIn poll needs a question.')
      } else if (asked.length > POLL_QUESTION_MAX) {
        out.push(
          `The poll question is ${asked.length} letters. LinkedIn takes ${POLL_QUESTION_MAX}.`)
      }
      if (answers.length < POLL_OPTIONS_MIN || answers.length > POLL_OPTIONS_MAX) {
        out.push(
          `A LinkedIn poll needs ${POLL_OPTIONS_MIN} to ${POLL_OPTIONS_MAX} answers `
          + `to choose from. This one has ${answers.length}.`)
      }
      const tooLong = answers.filter(a => a.length > POLL_OPTION_MAX)
      if (tooLong.length > 0) {
        out.push(
          `Each poll answer takes ${POLL_OPTION_MAX} letters, and "${tooLong[0]}" is longer.`)
      }
      if (String(o.reshareUrl ?? '').trim()) {
        out.push('A LinkedIn post is either a poll or a repost, not both. Take one off.')
      }
    }
    const reshare = String(o.reshareUrl ?? '').trim()
    if (reshare) {
      if (slides.length > 0) {
        out.push(
          'A LinkedIn repost cannot carry a picture or video of its own, take '
          + 'the media off or drop the repost.')
      }
      if (!isReshareTarget(reshare)) {
        out.push(
          'That does not look like a LinkedIn post. Copy the link to the post '
          + 'from LinkedIn, or paste its urn:li:share id.')
      }
    }
  }

  /* ── Facebook: the link carousel, and the big-text background ── */
  if (platform === 'facebook') {
    const cards = Array.isArray(o.carouselCards) ? o.carouselCards : []
    if (cards.length > 0) {
      const images = slides.filter(m => m.type === 'image').length
      if (cards.length < CAROUSEL_CARDS_MIN || cards.length > CAROUSEL_CARDS_MAX) {
        out.push(
          `A Facebook carousel takes ${CAROUSEL_CARDS_MIN} to ${CAROUSEL_CARDS_MAX} `
          + `cards. This one has ${cards.length}.`)
      }
      if (slides.length > 0 && images !== slides.length) {
        out.push('A Facebook carousel is pictures only. Take the video out, or drop the cards.')
      } else if (slides.length > 0 && images !== cards.length) {
        out.push(
          `A Facebook carousel needs one card per picture. This post has ${images} `
          + `${images === 1 ? 'picture' : 'pictures'} and ${cards.length} `
          + `${cards.length === 1 ? 'card' : 'cards'}.`)
      }
      const missing = cards.findIndex(c => !isWebLink(c?.link))
      if (missing >= 0) {
        out.push(`Card ${missing + 1} needs a web address, starting with https.`)
      }
      const long = cards.findIndex(c => String(c?.name ?? '').trim().length > CARD_TEXT_MAX
        || String(c?.description ?? '').trim().length > CARD_TEXT_MAX)
      if (long >= 0) {
        out.push(`Card ${long + 1} has more than ${CARD_TEXT_MAX} letters on it.`)
      }
    } else if (String(o.carouselLink ?? '').trim()) {
      out.push('The "See more" link only shows on a carousel, and this post has no cards.')
    }
    const preset = String(o.textFormatPresetId ?? '').trim()
    if (preset) {
      if (!isTextFormatPresetId(preset)) {
        out.push('A Facebook background is a plain number, Facebook’s own preset id.')
      }
      if (slides.length > 0 || cards.length > 0) {
        out.push(
          'Facebook only puts a big-text background on a post with no pictures '
          + 'or video. Take the media off, or take the background off.')
      }
      if (!String(caption ?? '').trim() && !o.caption?.trim()) {
        out.push('A big-text background needs some words to put on it.')
      }
    }
  }

  /* ── LinkedIn: a document title with no document on it ── */
  if (platform === 'linkedin' && o.documentTitle?.trim() && slides.length > 0
    && !slides.some(m => m.type === 'document')) {
    out.push('The document name only shows on a PDF post — this one has no PDF in it.')
  }

  return out
}

/**
 * Per-platform posting options.
 *
 * `kind` is ours: the provider infers Reel vs feed post from the media (a
 * single video becomes a Reel), and only Stories are set explicitly. Carrying
 * an intent lets us validate it — asking for a Reel with a photo attached is a
 * mistake worth catching before it is sent, not after.
 */
export type PostKind = 'feed' | 'reel' | 'story' | 'carousel'

export type PostOptions = {
  kind?: PostKind
  /**
   * This channel's OWN media, replacing the shared set for this channel only
   * — Zernio's `customMedia`. The reason it exists: a twelve-minute cut for
   * YouTube and a ninety-second one for Instagram used to be two posts.
   */
  media?: MediaItem[]
  /** …and its own caption — `customContent`. X takes 280 characters where
   *  LinkedIn takes 3,000, and one caption cannot serve both. */
  caption?: string
  /** X Premium only: lift the 140-second / 512 MB cap. Sent as `longVideo`. */
  longVideo?: boolean
  /** Reels: also show in the main feed. */
  shareToFeed?: boolean
  /** Posted automatically once the post is live — the usual place for hashtags. */
  firstComment?: string
  /** Up to 3 usernames (Business/Creator accounts only). */
  collaborators?: string[]
  /** Custom Reel cover image. */
  thumbnailUrl?: string
  /** Milliseconds into the video to take the thumbnail from. */
  thumbOffset?: number
  isAiGenerated?: boolean
  /**
   * Tag accounts in the post.
   *
   * Positioning is the only placement the API offers, and it is inconsistent:
   * feed images REQUIRE x/y (0–1 from top-left), Stories accept them, and
   * Reels/videos ignore them and tag by username only. Link stickers, polls,
   * questions and countdowns cannot be placed at all — an Instagram Graph API
   * limitation, so no provider can offer them.
   */
  userTags?: UserTag[]
  /**
   * Tag the post to a place — Instagram only, sent as `locationId`.
   *
   * It is a NUMERIC FACEBOOK PAGE ID, not a place name and not an Instagram
   * handle: Instagram's own location index is the set of Facebook Pages, and
   * neither the Graph API nor Zernio exposes a place SEARCH, so the id has to
   * be known in advance (which is why a client keeps a saved list of theirs).
   *
   * Feed posts, Reels and carousels take it. STORIES DO NOT — Instagram
   * rejects the post rather than ignoring the field — so `toPlatformData`
   * drops it there rather than sending a post that cannot exist.
   */
  locationId?: string

  /**
   * Only people in these countries see the post — Facebook feed posts,
   * videos and Reels (not Stories) and LinkedIn organization pages (300+
   * followers in the countries). ISO 3166-1 alpha-2 codes, up to 25. Sent as
   * `geoRestriction.countries`.
   */
  geoCountries?: string[]

  /* ── Instagram ─────────────────────────────────────────────────────── */

  /**
   * Trial Reel: show it to people who do NOT follow the account first, and
   * let Instagram (or a person) decide afterwards whether it goes to the
   * followers' feed too. Sent as `trialParams.graduationStrategy`; absent
   * means an ordinary Reel, which is what almost every post wants.
   */
  trialGraduation?: TrialGraduation
  /** The name shown under a Reel for its custom audio. */
  audioName?: string
  /** `false` turns comments off the moment it is published. */
  commentsEnabled?: boolean
  /** Strip the sound before sending — Reels, Stories and video slides. */
  muteAudio?: boolean
  /** The "Paid partnership" label; needs the account connected with Facebook Login. */
  isPaidPartnership?: boolean
  /** Up to two sponsors, Instagram usernames — only with the label above. */
  brandedContentSponsors?: string[]
  /**
   * A track from Instagram's own audio catalogue, on a REEL.
   *
   * Sent as `audioConfiguration`. It is not the same thing as `audioName`,
   * which only renames the sound the video already has: this attaches a
   * licensed song (or somebody else's original sound) that Instagram itself
   * holds, and the account has to be connected with Facebook Login for
   * Instagram to hand the catalogue over at all.
   */
  audio?: InstagramAudio

  /* ── YouTube (and a Facebook Reel, which also carries a title) ─────── */

  /** The video's own headline — NOT the caption. YouTube takes 100
   *  characters; Facebook shows it on a Reel. */
  title?: string
  visibility?: YoutubeVisibility
  madeForKids?: boolean
  /** Search keywords. YouTube counts them TOGETHER: 500 characters for the
   *  lot, not per tag. */
  tags?: string[]
  /** YouTube's numeric category. `DEFAULT_YOUTUBE_CATEGORY` when nobody picks. */
  categoryId?: string
  playlistId?: string
  /** the video is AI-made or materially altered — YouTube's own disclosure */
  containsSyntheticMedia?: boolean

  /* ── LinkedIn ──────────────────────────────────────────────────────── */

  /** Post as a company page rather than the person. */
  organizationUrn?: string
  disableLinkPreview?: boolean
  /** The name shown on a PDF/document post. */
  documentTitle?: string
  /**
   * A poll instead of a post — a question and two to four answers.
   *
   * LinkedIn will not take a poll with a picture, a video or a repost on it,
   * and a poll cannot be edited once it is up.
   */
  poll?: LinkedInPoll
  /**
   * Share somebody else's LinkedIn post, with our caption as the comment on
   * top of it. A post link or a `urn:li:share` / `ugcPost` / `groupPost` URN.
   * Cannot carry media of its own.
   */
  reshareUrl?: string
  /**
   * People and companies MENTIONED on LinkedIn — their profile or company links (the owner, 1 Dec 2026: "add this").
   * Zernio turns `@[link]` in a LinkedIn caption into LinkedIn's own clickable name. The links are kept OUT of the
   * shared caption and written onto the end of LinkedIn's caption only at send time (`withLinkedInMentions`), so the
   * markup never reaches Instagram, the feed preview or the client's portal.
   */
  liMentions?: string[]

  /* ── Facebook ──────────────────────────────────────────────────────── */

  /** Other Pages invited onto a Facebook REEL as collaborators — their numeric Page ids, up to ten. */
  fbCollaborators?: string[]

  /** Which Page it goes to, when the account has more than one. */
  pageId?: string
  /** Save it in Facebook unpublished instead of posting it. */
  facebookDraft?: boolean
  /**
   * A link under every picture — Facebook's clickable carousel.
   *
   * One card per picture in the post, in the same order, two to twenty of them.
   * Sent inside `facebookSettings`.
   */
  carouselCards?: FacebookCarouselCard[]
  /** Where the "See more" card at the end of the carousel goes. Facebook
   *  uses the first card's link when nobody sets one. */
  carouselLink?: string
  /** Facebook's own number for a big-text background. TEXT-ONLY posts:
   *  Facebook answers a preset with media or cards on it with a 400. */
  textFormatPresetId?: string

  /* ── TikTok ────────────────────────────────────────────────────────────
   *
   * EVERY ONE OF THESE LANDS IN `tiktokSettings`, at the TOP LEVEL of the
   * body — never in `platformSpecificData`. That is Zernio's one special
   * case, and `tiktokSettingsFor` is the only thing that should know it. */

  privacyLevel?: TikTokPrivacy
  allowComment?: boolean
  allowDuet?: boolean
  allowStitch?: boolean
  commercialContentType?: CommercialContentType
  videoMadeWithAi?: boolean
  /** send it to the account's TikTok inbox as a draft instead of posting */
  tiktokDraft?: boolean
  /** photo posts: let TikTok add music */
  autoAddMusic?: boolean
  /** the moment in the video the cover frame is taken from */
  videoCoverTimestampMs?: number
  /** …or a cover picture of our own, which wins over the timestamp */
  videoCoverImageUrl?: string
  /** which picture of a photo post is the cover */
  photoCoverIndex?: number
  /** photo posts carry their own description, up to 4,000 characters */
  tiktokDescription?: string
  /**
   * The operator has ticked TikTok's box.
   *
   * TikTok requires the person publishing to confirm they have seen the
   * preview and agree to TikTok's terms. It is not a setting with a sensible
   * default — it is a statement somebody makes — so a TikTok post is refused
   * until it is ticked, and the flags themselves are always sent true.
   */
  tiktokConsent?: boolean
}

/* ── Instagram's audio catalogue ────────────────────────────────────────── */

/**
 * A track picked out of Instagram's catalogue, as the composer holds it.
 *
 * `audioId` is the only part Instagram is told; the title and the artist are
 * carried so the window can say what was picked without asking the network
 * again, and so a person reading the post back a month later sees a song
 * rather than a number.
 */
export type InstagramAudio = {
  audioId: string
  title: string
  /** the artist for licensed music, or the account name for an original sound */
  artist?: string
  /** how loud the track is, 0 to 100. Instagram uses 100 when nobody says. */
  audioVolume?: number
  /** how loud the video's own sound stays underneath, 0 to 100. 0 mutes it. */
  videoVolume?: number
}

export const AUDIO_VOLUME_MAX = 100

/** A volume as Instagram takes it: a whole number from 0 to 100, or nothing. */
export function cleanVolume(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  return Math.min(AUDIO_VOLUME_MAX, Math.max(0, Math.round(v)))
}

/* ── LinkedIn polls ─────────────────────────────────────────────────────── */

export type PollDuration = 'ONE_DAY' | 'THREE_DAYS' | 'SEVEN_DAYS' | 'FOURTEEN_DAYS'

export type LinkedInPoll = {
  question: string
  /** two to four answers, in the order they are shown */
  options: string[]
  duration?: PollDuration
}

/** How long a poll runs, in the words a person picks from. */
export const POLL_DURATION_LABELS: Record<PollDuration, string> = {
  ONE_DAY: '1 day',
  THREE_DAYS: '3 days',
  SEVEN_DAYS: '7 days',
  FOURTEEN_DAYS: '14 days',
}
export const POLL_DURATIONS = Object.keys(POLL_DURATION_LABELS) as PollDuration[]
/** What LinkedIn runs a poll for when nobody chooses. */
export const DEFAULT_POLL_DURATION: PollDuration = 'SEVEN_DAYS'
export const POLL_QUESTION_MAX = 140
export const POLL_OPTION_MAX = 30
export const POLL_OPTIONS_MIN = 2
export const POLL_OPTIONS_MAX = 4

/** The answers as LinkedIn takes them: trimmed, no blanks, no repeats. */
export function cleanPollOptions(list: readonly string[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const option = String(raw ?? '').trim()
    if (option && !out.includes(option)) out.push(option)
  }
  return out
}

/**
 * Is this something LinkedIn can reshare — a post link, or one of its URNs?
 *
 * A person copying a post's link gets a `linkedin.com/…` address; a person
 * reading the API gets `urn:li:share:123`. Both are real; anything else is a
 * post that LinkedIn refuses rather than explains.
 */
export function isReshareTarget(v: string | null | undefined): boolean {
  const value = String(v ?? '').trim()
  if (/^urn:li:(share|ugcPost|groupPost):\d+$/.test(value)) return true
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && /(^|\.)linkedin\.com$/i.test(url.hostname)
  } catch {
    return false
  }
}

/* ── Facebook link carousels ────────────────────────────────────────────── */

/** One card of a Facebook link carousel: the picture is the post's, in order;
 *  this is what sits under it. */
export type FacebookCarouselCard = {
  link: string
  /** the headline. Facebook takes 255 letters and shows about 35. */
  name?: string
  /** the line under it. 255 letters, about 30 shown. */
  description?: string
}

export const CAROUSEL_CARDS_MIN = 2
export const CAROUSEL_CARDS_MAX = 10
/** what Facebook takes for a card's headline and its line underneath */
export const CARD_TEXT_MAX = 255

/** Is this a web address a card can point at? */
export function isWebLink(v: string | null | undefined): boolean {
  try {
    const url = new URL(String(v ?? '').trim())
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/** Cards as Facebook takes them: a real link each, the text clamped. */
export function cleanCarouselCards(
  list: readonly FacebookCarouselCard[] | null | undefined,
): FacebookCarouselCard[] {
  const out: FacebookCarouselCard[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const link = String(raw?.link ?? '').trim()
    if (!isWebLink(link)) continue
    const name = String(raw?.name ?? '').trim().slice(0, CARD_TEXT_MAX)
    const description = String(raw?.description ?? '').trim().slice(0, CARD_TEXT_MAX)
    out.push({
      link,
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
    })
  }
  return out.slice(0, CAROUSEL_CARDS_MAX)
}

/** Facebook's text-background preset: digits, nothing else. */
export function isTextFormatPresetId(v: string | null | undefined): boolean {
  return /^\d{1,25}$/.test(String(v ?? '').trim())
}

export type TrialGraduation = 'MANUAL' | 'SS_PERFORMANCE'
export type YoutubeVisibility = 'public' | 'private' | 'unlisted'
export type CommercialContentType = 'none' | 'brand_organic' | 'brand_content'
export type TikTokPrivacy = TikTokSettings['privacy_level']

/* ── the numbers and the words each network attaches to those fields ────── */

export const YOUTUBE_TITLE_MAX = 100
/** all the tags together, not each one */
export const YOUTUBE_TAGS_MAX = 500
export const YOUTUBE_FIRST_COMMENT_MAX = 10_000
export const TIKTOK_DESCRIPTION_MAX = 4000

/** The YouTube categories anybody here posts into, by their plain name. The
 *  ids are YouTube's and cannot be invented; the names are what a person
 *  picks from. */
export const YOUTUBE_CATEGORIES: { id: string; name: string }[] = [
  { id: '1', name: 'Film and animation' },
  { id: '2', name: 'Cars and vehicles' },
  { id: '10', name: 'Music' },
  { id: '15', name: 'Pets and animals' },
  { id: '17', name: 'Sport' },
  { id: '20', name: 'Gaming' },
  { id: '22', name: 'People and blogs' },
  { id: '23', name: 'Comedy' },
  { id: '24', name: 'Entertainment' },
  { id: '25', name: 'News and politics' },
  { id: '26', name: 'How-to and style' },
  { id: '27', name: 'Education' },
  { id: '28', name: 'Science and technology' },
]

/** What a video is filed under when nobody chooses — YouTube's own default. */
export const DEFAULT_YOUTUBE_CATEGORY = '22'

export const YOUTUBE_VISIBILITY_LABELS: Record<YoutubeVisibility, string> = {
  public: 'Anyone can watch',
  unlisted: 'Only people with the link',
  private: 'Only the account',
}

/** Who can see a TikTok post, in TikTok's words rather than its constants. */
export const TIKTOK_PRIVACY_LABELS: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: 'Everyone',
  FOLLOWER_OF_CREATOR: 'Followers',
  MUTUAL_FOLLOW_FRIENDS: 'Friends — people they follow back',
  SELF_ONLY: 'Only the account itself',
}

/** The fallback list when the account's own allowed values cannot be read.
 *  TikTok decides per account which of these a creator may use, so the live
 *  list from the provider always wins over this one. */
export const TIKTOK_PRIVACY_LEVELS = Object.keys(TIKTOK_PRIVACY_LABELS) as TikTokPrivacy[]

export const COMMERCIAL_CONTENT_LABELS: Record<CommercialContentType, string> = {
  none: 'Not a promotion',
  brand_organic: 'Promoting our own brand',
  brand_content: 'Paid partnership',
}

/** The one sentence and the one tick TikTok requires before a post goes out. */
export const TIKTOK_CONSENT_LINE =
  'TikTok asks whoever posts to confirm they have seen how it will look and '
  + 'agree to TikTok’s terms — including its music rules for the sound on it.'
export const TIKTOK_CONSENT_TICK =
  'I’ve checked the preview and agree to TikTok’s terms'

export type UserTag = { username: string; x?: number; y?: number }

/** Is `v` a Facebook Page id — digits, nothing else? The whole validation
 *  there is: a name typed into the box is the mistake to catch, and it is
 *  caught by the shape. */
export function isPageId(v: string | null | undefined): boolean {
  return /^\d{5,25}$/.test(String(v ?? '').trim())
}

/** Facebook lets a Reel invite up to ten other Pages (docs.zernio.com/platforms/facebook, read 1 Dec 2026). */
export const FB_COLLABORATORS_MAX = 10
/** LinkedIn mentions on one post — our own ceiling, so a pasted list cannot turn a caption into a wall of names. */
export const LI_MENTIONS_MAX = 10

/** The Page ids a Facebook Reel invites: digits only, no repeats, ten at most. A name is not an id and is dropped —
 *  Zernio ignores a non-numeric value with a warning, so it would be a collaborator nobody was ever asked. */
export function cleanPageIds(list: readonly unknown[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const id = String(raw ?? '').trim()
    if (isPageId(id) && !out.includes(id)) out.push(id)
  }
  return out.slice(0, FB_COLLABORATORS_MAX)
}

/**
 * A LinkedIn profile or company link, in the one spelling that is sent: `https://www.linkedin.com/in/<name>` or
 * `…/company/<name>`. Null for anything else — a name, a post link, another site. Zernio REFUSES a post whose mention
 * cannot be found (`linkedin_mentions_invalid`), so what is not plainly a profile or a company is never sent.
 */
export function asLinkedInMentionUrl(v: unknown): string | null {
  const s = String(v ?? '').trim().replace(/^@\[?/, '').replace(/\]$/, '')
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(in|company)\/([^\s/?#]+)\/?(?:[?#].*)?$/i.exec(s)
  if (!m) return null
  return `https://www.linkedin.com/${m[1].toLowerCase()}/${m[2]}`
}

/** the mentions that will be sent: real profile or company links, no repeats, ten at most */
export function cleanLinkedInMentions(list: readonly unknown[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const url = asLinkedInMentionUrl(raw)
    if (url && !out.includes(url)) out.push(url)
  }
  return out.slice(0, LI_MENTIONS_MAX)
}

/** LinkedIn's caption with its mentions on the end, each as `@[link]` — the markup Zernio resolves to a name. */
export function withLinkedInMentions(caption: string, mentions: readonly unknown[] | null | undefined): string {
  const list = cleanLinkedInMentions(mentions)
  if (list.length === 0) return caption
  const words = String(caption ?? '').trimEnd()
  return `${words}${words ? '\n\n' : ''}${list.map(u => `@[${u}]`).join(' ')}`
}

/** Is `v` a LinkedIn company page — `urn:li:organization:<digits>`?
 *
 *  LinkedIn's lists sometimes hand back a bare numeric id, and a person with
 *  a company page open in another tab will paste whatever they see. Neither
 *  is refused by LinkedIn with an explanation; the post simply does not
 *  appear as the company. `asOrganizationUrn` turns a bare number into the
 *  real thing; anything else is dropped rather than sent. */
export function isOrganizationUrn(v: string | null | undefined): boolean {
  return /^urn:li:organization:\d+$/.test(String(v ?? '').trim())
}

/** …the same value as a URN, when it can be one. */
export function asOrganizationUrn(v: string | null | undefined): string | null {
  const value = String(v ?? '').trim()
  if (isOrganizationUrn(value)) return value
  if (/^\d+$/.test(value)) return `urn:li:organization:${value}`
  return null
}

/** May a post of this kind carry a place at all? */
export function kindTakesLocation(kind: PostKind | undefined): boolean {
  return kind !== 'story'
}

/** Do coordinates make any difference for this kind of post? */
export function tagsAcceptCoordinates(kind: PostKind | undefined): boolean {
  return kind !== 'reel'
}

export type Target = { platform: Platform; accountId: string; options?: PostOptions }

/** Media rules that apply to a particular kind of post, beyond the platform's
 *  general limits. Duration and aspect ratio cannot be checked here — they
 *  need the file — so they are documented for the UI to surface. */
export const REEL_REQUIREMENTS = {
  // Meta's published Reels spec — fifteen minutes, not the 90s that Zernio's
  // guide still quotes. See media-fit-core for the full set.
  maxSeconds: 15 * 60,
  aspect: '9:16 vertical',
  resolution: '1080 x 1920',
  maxMB: 300,
  formats: 'MP4 or MOV, H.264, 30fps',
} as const

export const STORY_REQUIREMENTS = {
  maxSeconds: 60,
  aspect: '9:16 vertical',
  resolution: '1080 x 1920',
  maxImageMB: 8,
  maxVideoMB: 100,
  formats: 'JPEG/PNG images, MP4/MOV video',
} as const

/**
 * Advisories: true things the operator should know that are not reasons to
 * block publishing.
 *
 * The important one is the caption. Instagram does not display text on a
 * Story, so a caption written here is silently discarded — the post succeeds
 * and the words simply never appear. Surfacing that before it is sent is the
 * difference between a mistake and a puzzle.
 */
export function postWarnings(input: {
  caption: string
  media: MediaItem[]
  kinds?: Partial<Record<Platform, PostKind>>
}): string[] {
  const warnings: string[] = []
  const kinds = Object.values(input.kinds ?? {})

  if (kinds.includes('story')) {
    if (input.caption.trim()) {
      warnings.push(
        'Instagram does not show captions on Stories — this text will not appear. ' +
        'Put any wording into the image or video itself.'
      )
    }
    warnings.push(
      `Stories should be ${STORY_REQUIREMENTS.aspect} (${STORY_REQUIREMENTS.resolution}), ` +
      `video up to ${STORY_REQUIREMENTS.maxSeconds}s.`
    )
    warnings.push('Link stickers, polls and countdowns cannot be added by any API — those need a manual post.')
  }

  // per network: a YouTube Short is not a Reel — three minutes, vertical,
  // and YouTube picks its cover (Zernio's YouTube guide, read 10 Sep 2026)
  const reelOn = Object.entries(input.kinds ?? {}).filter(([, k]) => k === 'reel').map(([p]) => p)
  if (reelOn.some(p => p !== 'youtube')) {
    warnings.push(
      `Reels should be ${REEL_REQUIREMENTS.aspect} (${REEL_REQUIREMENTS.resolution}), ` +
      `up to ${REEL_REQUIREMENTS.maxSeconds}s, ${REEL_REQUIREMENTS.formats}.`
    )
  }
  if ((input.kinds ?? {}).tiktok === 'carousel' || (('tiktok' in (input.kinds ?? {})) && input.media.length > 0 && input.media.every(m => m.type === 'image'))) {
    warnings.push(
      `TikTok shows a photo post's title as the first ${TIKTOK_PHOTO_TITLE_MAX} characters of the caption with the hashtags taken out`
      + `${input.caption.trim() ? ` — here "${tiktokPhotoTitle(input.caption)}"` : ''}. The whole caption goes under it as the description.`,
    )
  }
  if (reelOn.includes('youtube')) {
    warnings.push(
      'A YouTube Short is a vertical 9:16 video of up to 3 minutes — YouTube decides it is a Short from the file. '
      + 'Shorts cannot be given a cover picture; YouTube chooses a frame.'
    )
  }

  const videos = input.media.filter(m => m.type === 'video').length
  if (videos > 0 && kinds.includes('story')) {
    warnings.push('Only the first 60 seconds of a video will be used for a Story.')
  }

  return warnings
}

/**
 * Which networks accept each provider field.
 *
 * This is not tidiness. Meta answers an unknown field with a 400 naming it,
 * so a YouTube title sent to Instagram is not ignored — it is a post that
 * never happens, hours after anybody was watching. One table, read by
 * `toPlatformData`, is the whole guard.
 */
const FIELD_PLATFORMS: Record<string, Platform[]> = {
  // Facebook's guide has no `shareToFeed` and no `thumbOffset` — Meta answers
  // an unknown field with a 400 (the docs audit of 10 Sep 2026)
  shareToFeed: ['instagram'],
  firstComment: ['instagram', 'facebook', 'threads', 'linkedin', 'youtube'],
  collaborators: ['instagram'],
  instagramThumbnail: ['instagram'],
  thumbOffset: ['instagram'],
  geoRestriction: ['facebook', 'linkedin'],
  isAiGenerated: ['instagram'],
  userTags: ['instagram'],
  locationId: ['instagram'],
  trialParams: ['instagram'],
  audioName: ['instagram'],
  commentsEnabled: ['instagram'],
  muteAudio: ['instagram'],
  isPaidPartnership: ['instagram'],
  brandedContentSponsors: ['instagram'],
  audioConfiguration: ['instagram'],
  poll: ['linkedin'],
  reshareUrl: ['linkedin'],
  title: ['youtube', 'facebook'],
  visibility: ['youtube'],
  madeForKids: ['youtube'],
  categoryId: ['youtube'],
  playlistId: ['youtube'],
  containsSyntheticMedia: ['youtube'],
  organizationUrn: ['linkedin'],
  disableLinkPreview: ['linkedin'],
  documentTitle: ['linkedin'],
  pageId: ['facebook'],
  facebookSettings: ['facebook'],
}

/** Tags as YouTube wants them: no blanks, no duplicates, no leading hash. */
export function cleanTags(tags: readonly string[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = String(raw).trim().replace(/^#/, '')
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}

/** How long YouTube counts a set of tags as being: the tags plus the commas
 *  between them, which is the count that refuses a post. */
export function tagsLength(tags: readonly string[] | null | undefined): number {
  const list = cleanTags(tags)
  return list.length === 0 ? 0 : list.join(',').length
}

/** Translate our options into the provider's field names.
 *
 *  `contentType` is the one field that differs by platform, and Zernio's
 *  guides are precise about it:
 *   - Instagram: only "story" exists. A lone video is a Reel with no field at
 *     all, and Meta 400s an unknown field verbatim — so nothing is sent for it.
 *   - Facebook: "reel" and "story" both exist, and the DEFAULT is a feed
 *     video. Choosing Reel used to send nothing, so a Facebook "Reel" went out
 *     as an ordinary feed video every time. */
export function toPlatformData(
  o: PostOptions,
  platform?: Platform,
  /**
   * The media THIS channel is actually posting, when the caller knows it.
   *
   * Three of the newer settings are refused outright by the network when the
   * post has media on it — a LinkedIn poll, a LinkedIn repost, and Facebook's
   * big-text background — so they are dropped rather than sent, the same way
   * a location is dropped off a Story. A caller that hands over no media at
   * all is trusted; `validatePost` and `optionProblems` are what refuse the
   * combination before it ever gets here.
   */
  media?: readonly MediaItem[] | null,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  const slides = Array.isArray(media) ? media : []
  /** does this post carry files at all — the thing three settings cannot */
  const hasMedia = slides.length > 0
  const imageCount = slides.filter(m => m.type === 'image').length
  /** write a field only where the network HAS it. A caller that names no
   *  platform gets the unguarded shape — every real caller names one. */
  const put = (field: string, value: unknown) => {
    if (!platform || (FIELD_PLATFORMS[field] ?? []).includes(platform)) out[field] = value
  }
  if (o.kind === 'story') out.contentType = 'story'
  if (o.kind === 'reel' && platform === 'facebook') out.contentType = 'reel'
  // an unknown field is a 400 from Meta, so this goes only where it exists
  if (o.longVideo && platform === 'twitter') out.longVideo = true
  if (o.shareToFeed !== undefined) put('shareToFeed', o.shareToFeed)
  // a Story has no comments to put a first comment under: Facebook refuses
  // it, and Instagram simply never posts it
  if (o.firstComment && o.kind !== 'story') put('firstComment', o.firstComment)
  // a Story has no collaborators either — Meta answers the field with a 400
  // and the post never goes out, exactly as it does for a location
  if (o.collaborators?.length && o.kind !== 'story') {
    put('collaborators', o.collaborators.slice(0, 3))
  }
  if (o.thumbnailUrl) put('instagramThumbnail', o.thumbnailUrl)
  if (typeof o.thumbOffset === 'number') put('thumbOffset', o.thumbOffset)
  if (o.isAiGenerated) put('isAiGenerated', true)
  if (o.geoCountries?.length && o.kind !== 'story') {
    const countries = cleanCountries(o.geoCountries)
    if (countries.length) put('geoRestriction', { countries })
  }
  // the rest of Instagram's own switches (docs.zernio.com/platforms/instagram,
  // read 10 Sep 2026): each travels only when it says something the network
  // would not do on its own
  if (o.commentsEnabled === false) put('commentsEnabled', false)
  if (o.muteAudio) put('muteAudio', true)
  if (o.isPaidPartnership) {
    put('isPaidPartnership', true)
    const sponsors = (o.brandedContentSponsors ?? []).map(s => String(s).trim().replace(/^@/, '')).filter(Boolean)
    if (sponsors.length) put('brandedContentSponsors', sponsors.slice(0, 2))
  }

  /* ── Instagram: a trial Reel, and the name of its sound ── */
  // both are Reel settings; a carousel or a Story carrying them is a 400
  // 'reel' and nothing else: a post that was a Reel when this was set and is
  // saved as a carousel later would otherwise still send it, and Instagram
  // answers that with a 400
  // a lone video with no kind chosen IS a Reel on Instagram (`effectiveKind`),
  // and the card, the email and the portal all call such a post a Trial
  // Reel — so it is sent as one (review, 10 Sep 2026)
  if (o.trialGraduation && (o.kind ?? 'reel') === 'reel') {
    put('trialParams', { graduationStrategy: o.trialGraduation })
  }
  if (o.audioName?.trim() && o.kind === 'reel') {
    put('audioName', o.audioName.trim())
  }
  // A CATALOGUE TRACK IS A REEL SETTING TOO. Instagram takes
  // `audioConfiguration` on a Reel and nowhere else, and the volumes are
  // whole numbers from 0 to 100 — anything else is a 400 rather than a
  // rounding. They travel only when somebody moved them: leaving them out is
  // Instagram's own 100.
  if (o.audio?.audioId?.trim() && o.kind === 'reel') {
    const audioVolume = cleanVolume(o.audio.audioVolume)
    const videoVolume = cleanVolume(o.audio.videoVolume)
    put('audioConfiguration', {
      audioId: String(o.audio.audioId).trim(),
      ...(audioVolume === null ? {} : { audioVolume }),
      ...(videoVolume === null ? {} : { videoVolume }),
    })
  }

  /* ── YouTube ── */
  if (o.title?.trim()) {
    // Facebook takes a title on a Reel only; YouTube takes one on everything
    if (platform !== 'facebook' || o.kind === 'reel') {
      put('title', o.title.trim().slice(0, YOUTUBE_TITLE_MAX))
    }
  }
  if (o.visibility) put('visibility', o.visibility)
  if (o.madeForKids !== undefined) put('madeForKids', o.madeForKids)
  // YouTube tags are NOT here: Zernio reads `tags` at the top of the body
  // only, and named the misplaced field in `warnings` while every tag ever
  // typed was dropped (the research of 10 Sep 2026) — `buildPostBody` sets it
  if (o.categoryId) put('categoryId', String(o.categoryId))
  if (o.playlistId) put('playlistId', String(o.playlistId))
  if (o.containsSyntheticMedia) put('containsSyntheticMedia', true)

  /* ── LinkedIn ── */
  // a bare id pasted into the box is the mistake people make, and LinkedIn
  // answers it by refusing the post rather than by asking
  if (isOrganizationUrn(o.organizationUrn)) {
    put('organizationUrn', String(o.organizationUrn).trim())
  }
  if (o.disableLinkPreview !== undefined) put('disableLinkPreview', o.disableLinkPreview)
  if (o.documentTitle?.trim()) put('documentTitle', o.documentTitle.trim())
  // a poll and a repost are both posts made of WORDS: LinkedIn refuses
  // either one the moment a picture or a video is attached, so a post that
  // has grown media since the choice was made sends neither
  if (o.poll?.question?.trim() && !hasMedia) {
    const options = cleanPollOptions(o.poll.options)
    if (options.length >= POLL_OPTIONS_MIN) {
      put('poll', {
        question: o.poll.question.trim().slice(0, POLL_QUESTION_MAX),
        options: options.slice(0, POLL_OPTIONS_MAX).map(x => x.slice(0, POLL_OPTION_MAX)),
        duration: o.poll.duration ?? DEFAULT_POLL_DURATION,
      })
    }
  }
  if (isReshareTarget(o.reshareUrl) && !hasMedia) {
    put('reshareUrl', String(o.reshareUrl).trim())
  }

  /* ── Facebook ── */
  if (o.pageId) put('pageId', String(o.pageId))
  // A REEL'S COLLABORATORS (1 Dec 2026): other Pages, by numeric id, on a Reel only (Zernio itself leaves them off
  // a draft). The field shares its name with Instagram's, which takes usernames, so it is written here by platform
  // and not through the table.
  if (platform === 'facebook' && o.kind === 'reel') {
    const pages = cleanPageIds(o.fbCollaborators)
    if (pages.length) out.collaborators = pages
  }
  /**
   * FACEBOOK'S OWN BLOCK IS ONE OBJECT, NOT THREE.
   *
   * The draft flag, the link carousel and the big-text background all live
   * under `facebookSettings`, so they are gathered here and written once —
   * writing them one at a time would leave the last one standing and quietly
   * throw the others away.
   */
  const facebookSettings: Record<string, unknown> = {}
  if (o.facebookDraft) facebookSettings.draft = true
  const cards = cleanCarouselCards(o.carouselCards)
  // one card per picture, in the same order: a count that does not match the
  // pictures is a 400, so a set that has changed under the cards is dropped
  if (cards.length >= CAROUSEL_CARDS_MIN && (!hasMedia || imageCount === cards.length)) {
    facebookSettings.carouselCards = cards
    if (isWebLink(o.carouselLink)) facebookSettings.carouselLink = String(o.carouselLink).trim()
  }
  // …and the background, which is the opposite: text and nothing else
  if (isTextFormatPresetId(o.textFormatPresetId) && !hasMedia && !facebookSettings.carouselCards) {
    facebookSettings.textFormatPresetId = String(o.textFormatPresetId).trim()
  }
  if (Object.keys(facebookSettings).length > 0) put('facebookSettings', facebookSettings)
  // Instagram only, and never on a Story: Instagram REFUSES a Story carrying
  // a location rather than ignoring it, so sending it there would turn a
  // harmless extra into a post that never goes out.
  if (o.locationId && platform === 'instagram' && kindTakesLocation(o.kind)) {
    const id = String(o.locationId).trim()
    if (isPageId(id)) out.locationId = id
  }

  if (o.userTags?.length) {
    const withCoords = tagsAcceptCoordinates(o.kind)
    put('userTags', o.userTags
      .filter(t => t.username?.trim())
      .map(t => {
        const username = t.username.trim().replace(/^@/, '')
        // Reels ignore coordinates entirely; sending them is noise at best
        if (!withCoords || t.x === undefined || t.y === undefined) return { username }
        return {
          username,
          x: Math.min(1, Math.max(0, t.x)),
          y: Math.min(1, Math.max(0, t.y)),
        }
      }))
  }

  return Object.keys(out).length > 0 ? out : null
}

/** The exact body POST /posts expects. */
export type ZernioPostBody = {
  content: string
  platforms: {
    platform: Platform
    accountId: string
    platformSpecificData?: Record<string, unknown>
    /** replaces `mediaItems` for this platform only */
    customMedia?: MediaItem[]
    /** replaces `content` for this platform only */
    customContent?: string
  }[]
  mediaItems?: MediaItem[]
  scheduledFor?: string
  timezone?: string
  publishNow?: boolean
  /** TikTok's mandatory settings — top level, NOT platformSpecificData; Zernio
   *  calls that out as the one special case */
  tiktokSettings?: TikTokSettings
  /** YouTube search tags — top level too, so one set serves every YouTube
   *  channel in the body (one per post today) */
  tags?: string[]
}

export type TikTokSettings = {
  privacy_level: 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY'
  allow_comment: boolean
  allow_duet: boolean
  allow_stitch: boolean
  content_preview_confirmed: boolean
  express_consent_given: boolean
  /** send to the Creator Inbox for review instead of publishing */
  draft?: boolean
  /** none / our own brand / a paid partnership — TikTok's disclosure */
  commercial_content_type?: CommercialContentType
  video_made_with_ai?: boolean
  /** photo posts: let TikTok add music */
  auto_add_music?: boolean
  /** the moment the cover frame is taken from */
  video_cover_timestamp_ms?: number
  /** …or a cover picture of our own */
  video_cover_image_url?: string
  /** which picture of a photo post is the cover */
  photo_cover_index?: number
  media_type?: 'video' | 'photo'
  /** a photo post's own description */
  description?: string
}

/**
 * One TikTok target's options as the settings block TikTok insists on.
 *
 * The defaults are what an agency means by "post it", so a post with nothing
 * touched still carries a legal, complete block. The two consent flags are
 * always true — they are what the operator's tick asserts, and a post whose
 * tick is missing is refused by `optionProblems` rather than sent with them
 * quietly false, which TikTok would reject anyway.
 *
 * A cover PICTURE beats a cover MOMENT: sending both is ambiguous, and the
 * picture is the more deliberate of the two.
 */
export function tiktokSettingsFor(
  o?: PostOptions | null,
  /** the post's caption and whether this is a PHOTO post: TikTok shows the
   *  first 90 characters of `content` as a photo post's title with the
   *  hashtags stripped, and the whole caption belongs in `description` —
   *  which the app never copied there (the docs audit of 10 Sep 2026) */
  post?: { caption?: string | null; photo?: boolean },
): TikTokSettings {
  const opts = o ?? {}
  const settings: TikTokSettings = {
    ...TIKTOK_DEFAULTS,
    ...(opts.privacyLevel ? { privacy_level: opts.privacyLevel } : {}),
    ...(opts.allowComment !== undefined ? { allow_comment: opts.allowComment } : {}),
    ...(opts.allowDuet !== undefined ? { allow_duet: opts.allowDuet } : {}),
    ...(opts.allowStitch !== undefined ? { allow_stitch: opts.allowStitch } : {}),
  }
  if (opts.commercialContentType) settings.commercial_content_type = opts.commercialContentType
  if (opts.videoMadeWithAi) settings.video_made_with_ai = true
  if (opts.tiktokDraft) settings.draft = true
  // TikTok and Zernio both ADD a song of their own to a photo post when this is left out, while our switch
  // reads off (a client's post went out with a strange song, 29 Dec 2026): untouched is sent as off
  if (opts.autoAddMusic !== undefined) settings.auto_add_music = opts.autoAddMusic
  else if (post?.photo) settings.auto_add_music = false
  if (opts.videoCoverImageUrl?.trim()) {
    settings.video_cover_image_url = opts.videoCoverImageUrl.trim()
  } else if (typeof opts.videoCoverTimestampMs === 'number'
    && Number.isFinite(opts.videoCoverTimestampMs) && opts.videoCoverTimestampMs >= 0) {
    settings.video_cover_timestamp_ms = Math.round(opts.videoCoverTimestampMs)
  }
  if (typeof opts.photoCoverIndex === 'number' && Number.isFinite(opts.photoCoverIndex)
    && opts.photoCoverIndex >= 0) {
    settings.photo_cover_index = Math.trunc(opts.photoCoverIndex)
  }
  if (opts.tiktokDescription?.trim()) {
    settings.description = opts.tiktokDescription.trim().slice(0, TIKTOK_DESCRIPTION_MAX)
  } else if (post?.photo && post.caption?.trim()) {
    settings.description = post.caption.trim().slice(0, TIKTOK_DESCRIPTION_MAX)
  }
  if (post?.photo) settings.media_type = 'photo'
  return settings
}

/** TikTok's photo-post title: the first 90 characters of the caption, with
 *  hashtags and links stripped — what the network does to `content`. */
export const TIKTOK_PHOTO_TITLE_MAX = 90
export function tiktokPhotoTitle(caption: string | null | undefined): string {
  return String(caption ?? '').replace(/#[^\s#]+/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, TIKTOK_PHOTO_TITLE_MAX)
}

/**
 * What every TikTok post carries unless told otherwise.
 *
 * Zernio marks all six of these REQUIRED, and we were sending none of them —
 * every TikTok target in every post this app has ever made went out without
 * the block TikTok insists on. A public post that allows comments, duets and
 * stitches is what an agency posting for a brand means by "post it"; the two
 * consent flags are TikTok's legal requirement that the operator has seen the
 * preview and agreed to publish, which pressing Publish is.
 */
export const TIKTOK_DEFAULTS: TikTokSettings = {
  privacy_level: 'PUBLIC_TO_EVERYONE',
  allow_comment: true,
  allow_duet: true,
  allow_stitch: true,
  content_preview_confirmed: true,
  express_consent_given: true,
}

/**
 * What a YouTube post carries when nobody opens its options.
 *
 * YouTube will not take a video without a title, a category and an answer to
 * the made-for-children question, and none of the three is a decision an
 * agency makes per post. The title is the caption's first line — the words
 * already written — and anything actually chosen in the window wins over all
 * of it.
 *
 * WHO CAN WATCH IS NOT IN HERE, deliberately. A channel that publishes its
 * uploads privately by default would start publishing them to the world
 * because of a default WE invented; that is the provider's decision unless
 * somebody in the window makes it.
 */
export function youtubeDefaults(caption: string | null | undefined): Record<string, unknown> {
  const first = String(caption ?? '').split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? ''
  return {
    ...(first ? { title: first.slice(0, YOUTUBE_TITLE_MAX) } : {}),
    categoryId: DEFAULT_YOUTUBE_CATEGORY,
    madeForKids: false,
  }
}

export function buildPostBody(input: {
  caption: string
  media: MediaItem[]
  targets: Target[]
  scheduledFor?: string | null
  timezone?: string
}): ZernioPostBody {
  const body: ZernioPostBody = {
    content: input.caption,
    platforms: input.targets.map(t => {
      // WITH THE MEDIA THIS CHANNEL IS ACTUALLY POSTING. A LinkedIn poll and
      // a Facebook carousel are both decided by what is attached, and this
      // channel may have its own set — judging them on everybody's would send
      // a poll on a post that has a video on it for this channel alone.
      const given = t.options?.media?.length ? t.options.media : input.media
      // Facebook is sent the first ten of a longer set of pictures (mediaPosted) — as its own media, below
      const ownMedia = mediaPosted(t.platform, given)
      const cut = ownMedia.length !== given.length
      const chosen = t.options ? toPlatformData(t.options, t.platform, ownMedia) : null
      // YouTube refuses a video with no title and no category, so a post
      // nobody opened the options for still carries both — under whatever
      // was actually chosen, never over it
      const data = t.platform === 'youtube'
        ? { ...youtubeDefaults(t.options?.caption?.trim() || input.caption), ...(chosen ?? {}) }
        : chosen
      /**
       * A YOUTUBE THUMBNAIL RIDES ON THE MEDIA, NOT ON THE SETTINGS.
       *
       * Zernio takes it as `mediaItems[].thumbnail`, so the only way to give
       * one channel its own cover picture without changing everybody's is to
       * hand YouTube its own copy of the media with the thumbnail on it.
       * Shorts have no custom thumbnail at all — YouTube ignores it there —
       * so nothing is attached to one.
       */
      const wantsThumb = t.platform === 'youtube' && t.options?.thumbnailUrl?.trim()
        && t.options?.kind !== 'reel' && ownMedia.length > 0
      const customMedia = wantsThumb
        ? ownMedia.map((m, i) => (i === 0 ? { ...m, thumbnail: t.options!.thumbnailUrl!.trim() } : m))
        : t.options?.media?.length || cut ? ownMedia : null

      return {
        platform: t.platform,
        accountId: t.accountId,
        ...(data && Object.keys(data).length > 0 ? { platformSpecificData: data } : {}),
        ...(customMedia ? { customMedia } : {}),
        // LinkedIn's mentions ride on the end of LinkedIn's OWN caption, never the shared one (liMentions)
        ...(t.platform === 'linkedin' && cleanLinkedInMentions(t.options?.liMentions).length > 0
          ? { customContent: withLinkedInMentions(t.options?.caption?.trim() ? t.options.caption : input.caption, t.options?.liMentions) }
          : t.options?.caption?.trim() ? { customContent: t.options.caption } : {}),
      }
    }),
  }
  if (input.media.length > 0) body.mediaItems = input.media
  // TikTok's block is TOP LEVEL and there is exactly one of it, so a body
  // with two TikTok accounts in it carries the first one's settings. Nothing
  // in this app targets two TikTok accounts from one post today; if it ever
  // does, the post has to be split rather than the second one's choices
  // silently thrown away.
  const tiktok = input.targets.find(t => t.platform === 'tiktok')
  if (tiktok) {
    const ttMedia = tiktok.options?.media?.length ? tiktok.options.media : input.media
    const photo = ttMedia.length > 0 && ttMedia.every(m => m.type === 'image')
    body.tiktokSettings = tiktokSettingsFor(tiktok.options, { caption: tiktok.options?.caption ?? input.caption, photo })
  }
  // YouTube's tags ride at the top level as well — inside the platform entry
  // Zernio ignores them and says so in `warnings` (10 Sep 2026)
  const youtube = input.targets.find(t => t.platform === 'youtube' && t.options?.tags?.length)
  if (youtube) {
    const tags = cleanTags(youtube.options!.tags)
    if (tags.length) body.tags = tags
  }
  if (input.scheduledFor) {
    body.scheduledFor = input.scheduledFor
    body.timezone = input.timezone ?? 'Australia/Melbourne'
  } else {
    body.publishNow = true
  }
  return body
}

/**
 * Classify a provider response so the caller knows whether the post exists.
 *
 * The critical case is 409: the provider's content-hash layer has already
 * created this post within the last 24 hours. That is a SUCCESS from our point
 * of view — the client's account has the post — and must never be retried,
 * or we would spin forever on a post that already went out.
 */
export type PublishOutcome =
  /** `platforms`: the provider's per-channel rows when it sent them — a
   *  207 "partial" carries one live channel and one refused in the same body */
  | { kind: 'published'; postId: string; replayed: boolean; platforms?: RemotePlatformRow[] }
  | { kind: 'duplicate'; postId: string | null }
  | { kind: 'retryable'; message: string }
  | { kind: 'permanent'; message: string; postId?: string | null; platforms?: RemotePlatformRow[] }

export function classifyResponse(
  status: number,
  body: unknown
): PublishOutcome {
  const b = (body ?? {}) as Record<string, unknown>
  const post = (b.post ?? b.existingPost ?? {}) as Record<string, unknown>
  const postId = typeof post._id === 'string' ? post._id : null

  if (status === 200 && b.existingPost) {
    // same x-request-id inside the ~5 minute window — our own retry
    return { kind: 'published', postId: postId ?? '', replayed: true }
  }
  if (status >= 200 && status < 300) {
    if (!postId) return { kind: 'retryable', message: 'Provider returned no post id' }
    // 207 IS A 2XX AND IT MEANS "CREATED BUT NOT PUBLISHED": every one of
    // Zernio's platform guides says to branch on `post.status` as well as the
    // code. A post that failed on every channel was being recorded as posted
    // until the next sweep (the docs audit of 10 Sep 2026).
    const rows = Array.isArray(post.platforms) ? post.platforms as RemotePlatformRow[] : []
    const said = String(post.status ?? '').toLowerCase()
    if (said === 'failed') {
      const why = rows.map(r => String(r.errorMessage ?? r.error ?? '').trim()).find(Boolean)
        ?? messageFrom(b, 'The provider could not publish it')
      return { kind: 'permanent', message: platformErrorWords(why), postId, platforms: rows }
    }
    return { kind: 'published', postId, replayed: false, ...(rows.length ? { platforms: rows } : {}) }
  }
  if (status === 409) {
    return { kind: 'duplicate', postId }
  }
  if (status === 429 || status >= 500) {
    return { kind: 'retryable', message: messageFrom(b, `Provider error ${status}`) }
  }
  // 400/401/403/404 — bad payload, bad key, unknown account. Retrying cannot help.
  return { kind: 'permanent', message: messageFrom(b, `Provider rejected the post (${status})`) }
}

/**
 * THE PROVIDER'S DOCUMENTED ERRORS, AS A PERSON WOULD SAY THEM — with what to
 * do. Read off the "Common errors" tables of Zernio's TikTok, Instagram,
 * Facebook and LinkedIn guides on 10 Sep 2026. Anything not listed is
 * returned as the provider wrote it.
 */
const PLATFORM_ERROR_WORDS: readonly [RegExp, string][] = [
  [/at capacity|active user quota/i, 'TikTok is at capacity for new posting accounts right now — it clears within a few hours. Move the post later, or turn on "Send it to the TikTok inbox as a draft" in More options, which is not affected.'],
  [/too many posts in the last 24 hours/i, 'This account has hit TikTok\'s daily limit for posts made through apps. Wait for the day to roll over, or post it in the TikTok app.'],
  [/5 pending drafts/i, 'TikTok allows five waiting drafts per account per day. Finish or discard some in the TikTok app — waiting does not free the slot.'],
  [/timeout waiting for platform/i, 'The network took too long to process the upload, which is normal for a big video. Check the post again in a few minutes before doing anything.'],
  [/privacy level .* not available/i, 'That privacy setting is not one this TikTok account allows. Open More options and pick one of the offered ones.'],
  [/spam_risk|potentially risky/i, 'TikTok\'s moderation flagged this post. Review the caption and video — moderation through apps is stricter than in the TikTok app.'],
  [/duplicate content|duplicate of urn/i, 'The network sees this as a repeat of a recent post. Change the caption or the media, then send it again.'],
  [/download failed|cannot process video from this url|unable to fetch video|media fetch failed/i, 'The network could not download the file. Attach it again from the library and try once more.'],
  [/missing required tiktok permissions|reconnect with all required scopes/i, 'TikTok needs the account reconnected with every permission granted. Use the connect link.'],
  [/access token expired|tokens? expired|please reconnect/i, 'The account\'s connection has run out. Reconnect it from the Schedule page, then send the post again.'],
  [/maximum of 100 posts per day/i, 'Instagram allows 100 posts per account per day, every kind counted. Move this one to tomorrow.'],
  [/blocked your request/i, 'Instagram blocked the request as automation. Wait a while, vary the content, then try again.'],
  [/photos should be smaller than 4mb/i, 'Facebook takes pictures up to 4 MB as JPEG or PNG. Attach a smaller export.'],
  [/missing or invalid image file/i, 'Facebook could not read the picture. Attach it again as a JPEG or PNG under 4 MB.'],
  [/confirm your identity/i, 'Facebook wants the Page owner to confirm their identity in the Facebook app before it publishes. Ask them to open the Page in the app and complete it, then send again.'],
  [/max retries reached|preflight checks/i, 'The network refused it three times running, which is usually temporary. Send it again in a little while.'],
  [/cannot mix media types/i, 'LinkedIn takes pictures, one video or one document in a post — never together. Split them into separate posts.'],
  [/video processing failed/i, 'LinkedIn could not process the video: it needs H.264, within the length limit, and a shape between 1:2.4 and 2.4:1.'],
  [/trial reels require/i, 'Instagram refused this Trial Reel because the account has too few followers. A business or creator account needs 200 or more. Change the type to Reel and send it again.'],
]

/** Two-letter country codes, upper case, de-duplicated, at most 25. */
export function cleanCountries(list: readonly string[] | null | undefined): string[] {
  const out: string[] = []
  for (const raw of list ?? []) {
    const code = String(raw ?? '').trim().toUpperCase()
    if (/^[A-Z]{2}$/.test(code) && !out.includes(code)) out.push(code)
  }
  return out.slice(0, 25)
}

export function platformErrorWords(message: string | null | undefined): string {
  const text = String(message ?? '').trim()
  for (const [re, words] of PLATFORM_ERROR_WORDS) if (re.test(text)) return words
  return text
}

function messageFrom(b: Record<string, unknown>, fallback: string): string {
  for (const k of ['error', 'message', 'detail']) {
    const v = b[k]
    if (typeof v === 'string' && v.trim()) return v
  }
  return fallback
}

/**
 * What the provider's per-platform results actually say, in one line.
 *
 * A four-channel post that lands on three and fails on one comes back as
 * `partial`, and the reconcile used to store exactly that word: "Provider
 * reported the post as partial after creation". The per-platform rows — which
 * channel, and the platform's own reason — were in the same response and
 * thrown away, so a post that was LIVE on YouTube read as a failure with no
 * reason anyone could act on.
 *
 * Pure. The row shape is Zernio's, kept loose: `platform`/`name`, `status`,
 * `errorMessage`/`error`, `platformPostUrl`.
 */
export type RemotePlatformRow = {
  platform?: string; name?: string; status?: string
  errorMessage?: string | null; error?: string | null
  platformPostUrl?: string | null
  /** the network's own id for the post and the account's handle, when the provider gives them */
  platformPostId?: string | null
  accountUsername?: string | null
  /** `isDraft: true` — handed to the creator's inbox / Publishing Tools, not live */
  platformSpecificData?: { isDraft?: boolean } | null
}

/**
 * A "failure" that is a wait.
 *
 * Zernio reports a TikTok upload that TikTok is still processing as
 * `status: "failed"` with this message and `tiktokTerminalDeferred: true`,
 * keeps checking, and flips it to published when TikTok finishes — a 2 GB
 * master took 63 minutes and went live. Reading that row as failed marked a
 * post that was going to succeed as one that had not, and offered a retry
 * that would have posted the video twice, which the message itself warns of.
 */
export function isStillProcessing(row: RemotePlatformRow): boolean {
  return /still processing/i.test(String(row.errorMessage ?? row.error ?? ''))
}

export function describeRemoteOutcome(
  overall: string, rows: RemotePlatformRow[] | null | undefined,
): {
  error: string; permalink: string | null
  livePlatforms: string[]; failedPlatforms: string[]; pendingPlatforms: string[]
} {
  const list = Array.isArray(rows) ? rows : []
  const name = (r: RemotePlatformRow) => String(r.platform ?? r.name ?? 'a channel').toLowerCase()
  const LIVE = ['published', 'posted', 'success']
  const live = list.filter(r => LIVE.includes(String(r.status ?? '').toLowerCase()))
  const pending = list.filter(r => isStillProcessing(r)
    || ['pending', 'processing', 'publishing'].includes(String(r.status ?? '').toLowerCase()))
  const failed = list.filter(r => String(r.status ?? '').toLowerCase() === 'failed' && !isStillProcessing(r))
  const reasons = failed.map(r => {
    const why = String(r.errorMessage ?? r.error ?? '').trim()
    return why ? `${name(r)}: ${why}` : `${name(r)}: no reason given`
  })
  const permalink = list.find(r => r.platformPostUrl)?.platformPostUrl ?? null

  const waiting = pending.length
    ? ` Still going out on ${pending.map(name).join(', ')} — the platform is processing it; do not resend.`
    : ''
  let error: string
  if (live.length > 0 && (reasons.length > 0 || pending.length > 0)) {
    error = `Went out on ${live.map(name).join(', ')}.`
      + (reasons.length ? ` Did not go out on ${reasons.join('; ')}.` : '')
      + waiting
  } else if (reasons.length > 0) {
    error = `Did not go out — ${reasons.join('; ')}.${waiting}`
  } else if (pending.length > 0) {
    error = waiting.trim()
  } else {
    error = `Provider reported the post as ${overall} after creation`
  }
  return {
    error, permalink,
    livePlatforms: live.map(name), failedPlatforms: failed.map(name), pendingPlatforms: pending.map(name),
  }
}


/* ── re-send what timed out ─────────────────────────────────────────────── */

/**
 * RE-SEND THE NETWORKS THAT TIMED OUT, ONE AT A TIME (Jordan Wilson's 7 pm post, 24 Sep 2026).
 *
 * Zernio posted to Instagram in thirty seconds, then its own upload of the 81 MB video to LinkedIn and to TikTok
 * ran past its time limit and it gave up on both: "Publishing timed out during platform API call". A re-send by
 * hand of those two, then of TikTok alone from Zernio's own copy, went out. Nobody should have to be watching at
 * 7 pm for that: a partial whose failures are TRANSIENT — a timeout, a slow transfer, a dropped connection — is
 * re-sent by the app, each failed network as its own job, a few minutes apart, from the media the parent job
 * already relayed to the provider. Once per network, never for a re-send itself, and never for a failure that
 * says something is wrong with the post (a format the network refuses, a missing token): those need a person.
 */
export const TRANSIENT_PUBLISH_ERROR = /timed out|time out|timeout|too slow|connection (was )?(reset|closed|refused)|ECONNRESET|socket hang up|network error|gateway|503|502/i
export const RESEND_GAP_MINUTES = 3
/** how long after its slot a job may still be re-sent: a timeout is re-sent promptly or not at all. The
 *  7 pm post was re-sent by the sweep at 20:10 — seventy minutes on, after two hand re-sends — and LinkedIn
 *  went out twice (24 Sep 2026). */
export const RESEND_WINDOW_MINUTES = 45

export function isTransientPublishError(reason: string | null | undefined): boolean {
  return TRANSIENT_PUBLISH_ERROR.test(String(reason ?? ''))
}

/**
 * INSTAGRAM HAD NOT FINISHED WITH THE VIDEO (Intersign's 4:45 pm reel, 1 Dec 2026). A 100 MB reel — under the
 * 300 MB line, so sent as the master — came back one minute after its slot as "Instagram is still processing the
 * media. Please retry in a moment." Nothing is wrong with the post and nothing went out, so it is re-sent like a
 * timeout. INSTAGRAM ONLY: TikTok's "still processing this upload… do not repost it" is a post that IS going out
 * (isStillProcessing), and re-sending that one posts it twice.
 */
export const INSTAGRAM_NOT_READY = /still processing the media|retry in a moment/i

/** is this network's failure one the app re-sends by itself? */
export function isResendableFailure(platform: string, reason: string | null | undefined): boolean {
  if (isTransientPublishError(reason)) return true
  return String(platform).toLowerCase() === 'instagram' && INSTAGRAM_NOT_READY.test(String(reason ?? ''))
}

/** the networks a settled job should be re-sent to: failed for a transient reason, targeted by the job, not
 *  already re-sent — and none at all when the job is itself a re-send */
export function resendPlanFor(
  job: { resend_of?: string | null; resent_platforms?: unknown; targets?: unknown; status?: string | null; scheduled_for?: string | null; created_at?: string | null },
  outcomes: readonly { platform: string; status: string; reason?: string | null }[],
  now: Date = new Date(),
): string[] {
  if (job.resend_of) return []
  // a job already written down as out is not re-sent, whatever the provider's stale verdict says
  if (job.status === 'published') return []
  // and only a FRESH timeout: past the window after the slot, a person has long since dealt with it
  const slot = Date.parse(String(job.scheduled_for ?? job.created_at ?? ''))
  if (!Number.isFinite(slot) || now.getTime() - slot > RESEND_WINDOW_MINUTES * 60_000) return []
  const targeted = new Set((Array.isArray(job.targets) ? job.targets : []).map(t => String((t as { platform?: unknown })?.platform ?? '').toLowerCase()).filter(Boolean))
  const done = new Set((Array.isArray(job.resent_platforms) ? job.resent_platforms : []).map(p => String(p).toLowerCase()))
  const out: string[] = []
  for (const o of outcomes) {
    const p = String(o.platform ?? '').toLowerCase()
    if (o.status !== 'failed' || !isResendableFailure(p, o.reason) || !targeted.has(p) || done.has(p) || out.includes(p)) continue
    out.push(p)
  }
  return out
}

/** the row of one re-send: the parent's caption and relayed media, one target, spaced by its place in the line */
export function childJobFor(
  job: {
    id: string; client_id?: string | null; content_item_id?: string | null; schedule_entry_id?: string | null
    caption: string; media: unknown; targets: unknown; timezone?: string | null; created_by?: string | null
  },
  platform: string,
  index: number,
  ids: { id: string; requestId: string },
  now: Date,
): Record<string, unknown> | null {
  const target = (Array.isArray(job.targets) ? job.targets : []).find(t => String((t as { platform?: unknown })?.platform ?? '').toLowerCase() === platform)
  if (!target) return null
  const at = new Date(now.getTime() + index * RESEND_GAP_MINUTES * 60_000).toISOString()
  return {
    id: ids.id,
    client_id: job.client_id ?? null,
    content_item_id: job.content_item_id ?? null,
    schedule_entry_id: job.schedule_entry_id ?? null,
    caption: job.caption,
    media: Array.isArray(job.media) ? job.media : [],
    targets: [target],
    scheduled_for: at,
    timezone: job.timezone ?? 'Australia/Melbourne',
    created_by: job.created_by ?? null,
    status: 'queued',
    request_id: ids.requestId,
    attempts: 0,
    resend_of: job.id,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  }
}

/* ── a network whose copy is late goes on its own ─────────────────────────── */

/** how close to its time a booking stops waiting for its slowest copy: the networks that are ready are handed over
 *  (still at their time), and the late one is split off to go the moment its copy lands */
export const SPLIT_LATE_LEAD_MS = 15 * 60_000

/**
 * SEND WHAT IS READY ON TIME (the owner, 20 Oct 2026). Jordan Wilson's 6:30 pm post waited for all three clean
 * copies; Instagram's finished at 7:02, so LinkedIn and TikTok — ready since 5:32 — missed their time with it.
 * Near its time a booking still waiting on some networks' copies is split: the waiting networks each become their
 * own job (`resend_of` the parent, `late_slot` the post's time), and the parent goes on with the rest.
 * Empty when there is nothing to split: not near its time yet, every network waiting, or a re-send itself.
 */
export function lateSplitPlan(
  job: { resend_of?: string | null; resent_platforms?: unknown; targets?: unknown; scheduled_for?: string | null },
  waiting: readonly string[],
  now: Date = new Date(),
): string[] {
  if (job.resend_of) return []
  const slot = job.scheduled_for ? Date.parse(job.scheduled_for) : now.getTime()
  if (!Number.isFinite(slot) || slot - now.getTime() > SPLIT_LATE_LEAD_MS) return []
  const targeted = (Array.isArray(job.targets) ? job.targets : []).map(t => String((t as { platform?: unknown })?.platform ?? '').toLowerCase()).filter(Boolean)
  const done = new Set((Array.isArray(job.resent_platforms) ? job.resent_platforms : []).map(p => String(p).toLowerCase()))
  const out = [...new Set(waiting.map(p => p.toLowerCase()))].filter(p => targeted.includes(p) && !done.has(p))
  // nothing would be left to send now: the whole job waits, as before
  return out.length > 0 && out.length < targeted.length ? out : []
}

/** the row of a network split off to wait for its copy: at the post's own time (or at once if that has gone),
 *  remembering that time in `late_slot` so it stops trying 3 hours after it (post-outcome-core.providerTiming) */
export function lateChildJobFor(
  job: Parameters<typeof childJobFor>[0] & { scheduled_for?: string | null },
  platform: string,
  ids: { id: string; requestId: string },
  now: Date,
): Record<string, unknown> | null {
  const row = childJobFor(job, platform, 0, ids, now)
  if (!row) return null
  const slot = job.scheduled_for && Number.isFinite(Date.parse(job.scheduled_for)) ? job.scheduled_for : now.toISOString()
  return { ...row, scheduled_for: Date.parse(slot) > now.getTime() ? slot : now.toISOString(), late_slot: slot }
}

/** the sentence on the parent row once its late networks are split off */
export function lateSplitWords(platforms: readonly string[]): string {
  return platforms.length ? ` ${platforms.join(', ')} will go out as soon as its video copy is ready.` : ''
}

/** the sentence on the parent row once its failed networks are re-sent */
export function resendWords(platforms: readonly string[]): string {
  return platforms.length ? ' Re-sending ' + platforms.join(', ') + ' — one at a time, ' + RESEND_GAP_MINUTES + ' minutes apart.' : ''
}
