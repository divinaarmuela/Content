/**
 * A POST, AS META WOULD TAKE IT — the first piece of posting Instagram and Facebook through our own Meta app (the
 * owner, 4 Dec 2026: "please build everything we have on post approval for Instagram and FB" … "keep it on the side").
 *
 * ON THE SIDE means: nothing in the scheduler calls this. Every post still goes out through Zernio. This file only
 * answers one question for one channel of one post: could Meta post this exactly as it was set up, and if so, as what?
 *
 * THE RULE THAT MATTERS: a post is never sent with something quietly left off. Meta's road (md-app.ts `mdPublish`)
 * can today send an Instagram picture, Reel (with its cover and "also show in the feed"), Story and carousel, and a
 * Facebook text, link, picture, several pictures and video. Everything else the composer offers (a first comment,
 * collaborators, a place, tagged people, music, a trial Reel, Facebook Reels and Stories, link cards, countries…)
 * is NOT built on this road yet, and a post that uses one is REFUSED BY NAME rather than sent without it. The list
 * below is therefore also the list of what is left to build.
 *
 * Pure: no I/O.
 */
import type { MediaItem, PostOptions } from './publish-core'
import type { MdPublishRequest } from './md-app-core'

export type MetaPlan =
  | { ok: true; request: MdPublishRequest }
  | { ok: false; reasons: string[] }

type Opts = PostOptions & { pageId?: string; facebookDraft?: boolean; carouselCards?: unknown[]; carouselLink?: string; textFormatPresetId?: string; fbCollaborators?: string[] }

/** what a post uses that Meta's road cannot carry yet, in the composer's own words */
export function notYetOnMeta(platform: 'instagram' | 'facebook', o: Opts): string[] {
  const out: string[] = []
  const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : v != null && v !== false)
  if (has(o.firstComment)) out.push('a first comment')
  if (platform === 'instagram') {
    if (has(o.collaborators)) out.push('invited collaborators')
    if (has(o.locationId)) out.push('a location')
    if (has(o.userTags)) out.push('tagged people')
    if (has(o.trialGraduation)) out.push('a Trial Reel')
    if (has(o.audio)) out.push('music from Instagram’s library')
    if (has(o.audioName)) out.push('a name for the sound')
    if (o.muteAudio === true) out.push('muted sound')
    if (o.commentsEnabled === false) out.push('comments turned off')
    if (o.isAiGenerated === true) out.push('the “Made with AI” label')
    if (o.isPaidPartnership === true || has(o.brandedContentSponsors)) out.push('a paid partnership label')
    if (typeof o.thumbOffset === 'number' && !has(o.thumbnailUrl)) out.push('a cover picked by the second (a cover picture works)')
  } else {
    if (o.kind === 'reel') out.push('a Facebook Reel')
    if (o.kind === 'story') out.push('a Facebook Story')
    if (has(o.title)) out.push('a Reel title')
    if (o.facebookDraft === true) out.push('saving it in Facebook as a draft')
    if (has(o.carouselCards) || has(o.carouselLink)) out.push('a link under each picture')
    if (has(o.textFormatPresetId)) out.push('a big-text background')
    if (has(o.fbCollaborators)) out.push('collaborator Pages')
  }
  if (has(o.geoCountries)) out.push('showing it only in some countries')
  return out
}

/**
 * One channel of one post → Meta's request, or the plain reasons it cannot go this way yet.
 * `caption` and `media` are the post's own; a channel's own words or files (options.caption / options.media) win.
 */
export function metaPlanFor(platform: 'instagram' | 'facebook', post: { caption?: string | null; media?: readonly MediaItem[] | null }, options: Opts = {}): MetaPlan {
  const reasons = notYetOnMeta(platform, options).map(r => `This post uses ${r}, which posting through Meta does not do yet`)
  const caption = String(options.caption ?? post.caption ?? '').trim()
  const media = (options.media?.length ? options.media : post.media ?? []).filter(m => m.type === 'image' || m.type === 'video')
  if ((options.media?.length ? options.media : post.media ?? []).some(m => m.type === 'document')) reasons.push('A document cannot be posted to this network through Meta')
  const item = (m: MediaItem) => ({ type: m.type === 'video' ? 'video' as const : 'image' as const, url: m.url })
  const first = media[0]

  if (platform === 'instagram') {
    if (!first) reasons.push('Instagram needs a picture or a video')
    if (reasons.length) return { ok: false, reasons }
    if (options.kind === 'story') {
      if (media.length > 1) return { ok: false, reasons: ['A Story is one picture or video; this post has several'] }
      return { ok: true, request: { network: 'instagram', req: { kind: 'STORIES', media: item(first!) } } }
    }
    if (media.length > 1) {
      if (options.kind === 'reel') return { ok: false, reasons: ['A Reel is one video; this post has several files'] }
      return { ok: true, request: { network: 'instagram', req: { kind: 'CAROUSEL', items: media.map(item), ...(caption ? { caption } : {}) } } }
    }
    if (first!.type === 'video') {
      const cover = String(options.thumbnailUrl ?? '').trim()
      return { ok: true, request: { network: 'instagram', req: { kind: 'REELS', videoUrl: first!.url, ...(caption ? { caption } : {}), ...(cover ? { coverUrl: cover } : {}), ...(options.shareToFeed === false ? { shareToFeed: false } : {}) } } }
    }
    if (options.kind === 'reel') return { ok: false, reasons: ['A Reel needs a video; this post has a picture'] }
    return { ok: true, request: { network: 'instagram', req: { kind: 'IMAGE', imageUrl: first!.url, ...(caption ? { caption } : {}) } } }
  }

  if (reasons.length) return { ok: false, reasons }
  const videos = media.filter(m => m.type === 'video'), pictures = media.filter(m => m.type === 'image')
  if (videos.length && pictures.length) return { ok: false, reasons: ['Facebook takes pictures or a video in one post, not both'] }
  if (videos.length > 1) return { ok: false, reasons: ['Facebook takes one video in a post'] }
  if (videos.length === 1) return { ok: true, request: { network: 'facebook', req: { kind: 'VIDEO', url: videos[0].url, ...(caption ? { description: caption } : {}) } } }
  if (pictures.length > 1) return { ok: true, request: { network: 'facebook', req: { kind: 'PHOTOS', urls: pictures.map(p => p.url), ...(caption ? { message: caption } : {}) } } }
  if (pictures.length === 1) return { ok: true, request: { network: 'facebook', req: { kind: 'PHOTO', url: pictures[0].url, ...(caption ? { message: caption } : {}) } } }
  if (!caption) return { ok: false, reasons: ['A Facebook post needs words, a picture or a video'] }
  return { ok: true, request: { network: 'facebook', req: { kind: 'TEXT', message: caption } } }
}
