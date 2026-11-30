'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronLeft, ChevronRight, FileText, Film, ImageIcon, Link2, MapPin } from 'lucide-react'
import { cn } from '@/lib/utils'
import PlatformIcon from '../../dashboard/social/PlatformIcon'
import { fitRange, fittedAspect, tabTone, type ClientPreview } from '../../lib/post-preview-core'
import { CANNOT_PLAY_HERE } from '../../lib/playable-core'
import { boardThumb } from '../../lib/board-thumb-core'
import { SWIPE_THRESHOLD_PX, counterLabel, nextIndex, prevIndex, swipeDecision } from '../../lib/slide-carousel-core'

/**
 * THE POST, AS EACH NETWORK WILL SHOW IT.
 *
 * ONE frame for every network. Everything that differs — the shape of the
 * picture, where the caption sits, where the words fold, whether there are
 * dots, a place, a first comment, a headline, a link card — arrives already
 * decided on the object, from the table in `post-preview-core`. So a new
 * network is a row in that table and nothing here changes.
 *
 * The same component serves three screens: the composer's Preview tab, the
 * reviewer's read-only copy, and the client's portal. The portal is handed
 * `ClientPreview` objects, which simply do not carry the refusals or the
 * account id — the component draws what it is given and asks for nothing.
 */

/** What the frame accepts: the client's copy, or the fuller internal one. */
export type PreviewFrameData = ClientPreview & {
  problems?: readonly string[]
  notes?: readonly string[]
}

/* ── the marks along the top, one per network ───────────────────────────── */

export function PreviewTabs({ previews, active, onPick, className }: {
  previews: readonly PreviewFrameData[]
  active: number
  onPick: (index: number) => void
  className?: string
}) {
  if (previews.length < 2) return null
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)} role="tablist" aria-label="Networks">
      {previews.map((p, i) => {
        const wrong = tabTone(p) === 'problem'
        return (
          <button
            key={`${p.platform}-${i}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            onClick={() => onPick(i)}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-full border px-3 text-[13px] font-semibold',
              i === active
                ? 'border-foreground bg-foreground text-background'
                : 'border-border bg-surface hover:bg-muted',
            )}
          >
            <PlatformIcon platform={p.platform} size={18} className="rounded-full" />
            <span>{p.network}</span>
            {wrong && (
              <AlertTriangle
                className={cn('h-3.5 w-3.5', i === active ? 'text-background' : 'text-accent-red')}
                strokeWidth={2.4}
                aria-label="Something on this one would stop the post"
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

/* ── the picture, in the network's own crop ─────────────────────────────── */

/** What to draw for a video the browser cannot play as it is (a .mov): Cloudflare's preview, or its still
 *  and "Preview being made" — null to play the file as before (1 Oct 2026). Shown only; never published. */
export type VideoFor = (url: string, label: string) => React.ReactNode | null

/** the frame is at most 400px wide; the 1280 copy keeps a graphic's small print sharp on a phone's dense screen */
const THUMB_FOR = 1280

function Frame({ media, aspect, label, playable, videoFor }: {
  media: PreviewFrameData['media'][number] | undefined
  aspect: string
  label: string
  /** the file a browser can play for a master (the encoder's copy) */
  playable?: (url: string) => string
  videoFor?: VideoFor
}) {
  const [broken, setBroken] = useState(false)
  // the small copy could not be had — draw the file itself
  const [fullSize, setFullSize] = useState(false)
  const instead = media && media.type === 'video' && videoFor ? videoFor(media.url, label) : null
  return (
    <div
      style={{ aspectRatio: aspect }}
      className="relative w-full overflow-hidden bg-foreground/[0.06]"
    >
      {!media ? (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
          <ImageIcon className="h-5 w-5" strokeWidth={1.8} aria-hidden />
          <span className="text-[12px]">Nothing picked yet</span>
        </span>
      ) : media.type === 'video' && instead ? (
        <span className="relative flex h-full w-full">{instead}</span>
      ) : media.type === 'video' ? (
        // THE VIDEO ITSELF, playable. This was a black box with a film icon
        // and "Video — it plays here", which read as a broken preview (the
        // owner, 9 Sep 2026: "the preview is showing black screen"). Half a
        // second in so a fade-from-black master does not open on black; the
        // film icon stays underneath for a file the browser cannot decode.
        <span className="relative flex h-full w-full flex-col items-center justify-center gap-2 bg-ink px-4 text-center text-cream">
          <Film className="h-6 w-6" strokeWidth={1.6} aria-hidden />
          {broken ? (
            <span className="text-[12px] opacity-90">{CANNOT_PLAY_HERE}</span>
          ) : (
            <video
              src={`${playable ? playable(media.url) : media.url}#t=0.5`}
              controls
              muted
              playsInline
              preload="metadata"
              onError={() => setBroken(true)}
              className="absolute inset-0 h-full w-full object-contain"
            />
          )}
        </span>
      ) : media.type === 'document' ? (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
          <FileText className="h-6 w-6" strokeWidth={1.6} aria-hidden />
          <span className="text-[12px]">{media.name ?? 'A PDF'}</span>
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          // a new element per picture, so the last one never lingers under the new count; and the SMALL copy —
          // a client's phone was fetching a 4 to 8.5 MB file per press of the arrow (30 Nov 2026)
          key={media.url}
          src={fullSize ? media.url : boardThumb(media.url, THUMB_FOR)}
          onError={() => setFullSize(true)}
          alt={label}
          // a native image-drag fires pointercancel mid-swipe and eats the swipe
          draggable={false}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      )}
    </div>
  )
}

/** The caption, folded where the network folds it. */
function Caption({ caption }: { caption: PreviewFrameData['caption'] }) {
  const [open, setOpen] = useState(false)
  if (!caption) return null
  if (!caption.shown && !caption.folded) return null
  return (
    <p className="whitespace-pre-wrap px-3 text-[13px] leading-[1.45]">
      {open ? `${caption.shown}${caption.rest ? ` ${caption.rest}` : ''}` : caption.shown}
      {caption.folded && !open && (
        <>
          {caption.shown ? '… ' : ''}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="font-semibold text-muted-foreground underline-offset-2 hover:underline"
          >
            {caption.more}
          </button>
        </>
      )}
    </p>
  )
}

/* ── one network's whole frame ──────────────────────────────────────────── */

export function PostPreviewFrame({ preview, className, playable, videoFor, onSlide }: {
  preview: PreviewFrameData
  /** told which picture is showing — the portal's sheet puts a comment on that picture (30 Nov 2026) */
  onSlide?: (index: number) => void
  className?: string
  playable?: (url: string) => string
  videoFor?: VideoFor
}) {
  const [slide, setSlide] = useState(0)
  // the set can shrink under the picked slide while somebody is editing
  useEffect(() => { setSlide(s => (s < preview.media.length ? s : 0)) }, [preview.media.length])
  const shown = preview.media[slide] ?? preview.media[0]
  // the callback is usually an inline arrow — depending on it would loop
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { onSlide?.(slide) }, [slide])
  const total = preview.media.length
  const many = total > 1
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  // the other pictures are fetched ahead (small copies), so an arrow shows the next one at once
  const stills = preview.media.filter(m => m.type === 'image').map(m => m.url).join(' ')
  useEffect(() => {
    if (!many) return
    for (const url of stills.split(' ')) if (url) { const img = new Image(); img.src = boardThumb(url, THUMB_FOR) }
  }, [many, stills])

  const caption = <Caption caption={preview.caption} />

  // Instagram shows a feed post or carousel at its FIRST picture's shape — every slide in that one frame
  const range = fitRange(preview.platform, preview.kind)
  const first = preview.media[0]
  const firstImg = range && first && first.type === 'image' ? first.url : null
  const [fitted, setFitted] = useState<{ url: string; aspect: string } | null>(null)
  useEffect(() => {
    if (!firstImg || !range) return
    let live = true
    const img = new Image()
    img.onload = () => { const a = fittedAspect(range, img.naturalWidth, img.naturalHeight); if (live && a) setFitted({ url: firstImg, aspect: a }) }
    img.src = firstImg
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstImg, range?.[0], range?.[1]])
  const aspect = firstImg && fitted?.url === firstImg ? fitted.aspect : preview.aspect

  return (
    <div className={cn(
      'flex w-full max-w-[400px] flex-col overflow-hidden rounded-inner border border-border bg-surface',
      className,
    )}
    >
      {/* who it goes out as */}
      <div className="flex items-center gap-2.5 p-3">
        {preview.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
        ) : (
          <PlatformIcon platform={preview.platform} size={36} className="shrink-0 rounded-full" />
        )}
        <span className="flex min-w-0 flex-1 flex-col leading-[1.2]">
          <span className="truncate text-[13px] font-semibold">{preview.handle}</span>
          <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
            {preview.place ? (
              <>
                <MapPin className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden />
                {preview.place}
              </>
            ) : (
              preview.kindWord
            )}
          </span>
        </span>
        <span className={cn(
          'shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold',
          preview.trial ? 'bg-accent-blue text-white' : 'bg-muted text-muted-foreground',
        )}>
          {preview.trial ? 'Trial Reel' : preview.kindWord}
        </span>
      </div>
      {/* a trial is the one thing about a Reel a client cannot see for
          themselves — their own feed will not show it */}
      {preview.trial && (
        <p className="px-3 pb-2 text-[11px] leading-snug text-muted-foreground">
          {preview.trial.replace(/^Trial Reel · /, 'Shown to non-followers first. ').replace(/^(\w)/, m => m.toUpperCase())}
        </p>
      )}

      {preview.title && (
        <p className="px-3 pb-2 text-[15px] font-semibold leading-tight">{preview.title}</p>
      )}

      {preview.captionAbove && <div className="pb-3">{caption}</div>}

      {/* SEVERAL PICTURES CAN BE MOVED THROUGH (Paula, a client, 30 Nov 2026, on a seven-picture post: "I cannot
          see the next images, hold this post"). The frame only moved by its 6px dots — and not at all on a network
          that draws none. Arrows, a swipe and a count, the same rules as the review page's carousel. */}
      <div
        className={cn('relative', many && 'touch-pan-y select-none')}
        onPointerDown={e => {
          if (!many || (e.target as HTMLElement | null)?.closest('video, audio, button, a')) return
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        }}
        onPointerUp={e => {
          const d = drag.current
          drag.current = null
          if (!d || d.id !== e.pointerId) return
          const way = swipeDecision(e.clientX - d.x, e.clientY - d.y, SWIPE_THRESHOLD_PX)
          if (way === 'next') setSlide(nextIndex(slide, total))
          if (way === 'prev') setSlide(prevIndex(slide, total))
        }}
        onPointerCancel={() => { drag.current = null }}
      >
        <Frame media={shown} aspect={aspect} label={preview.name} playable={playable} videoFor={videoFor} />
        {many && (
          <>
            <button type="button" aria-label="Previous slide" onClick={() => setSlide(prevIndex(slide, total))}
              className="group absolute left-0 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white group-hover:bg-black/75"><ChevronLeft className="h-4 w-4" aria-hidden /></span>
            </button>
            <button type="button" aria-label="Next slide" onClick={() => setSlide(nextIndex(slide, total))}
              className="group absolute right-0 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white group-hover:bg-black/75"><ChevronRight className="h-4 w-4" aria-hidden /></span>
            </button>
            <span className="pointer-events-none absolute right-2 top-2 z-10 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-white">
              {counterLabel(slide, total)}
            </span>
          </>
        )}
      </div>

      {/* the dots under a carousel — and they move it */}
      {preview.dots && (
        <div className="flex items-center justify-center gap-1.5 py-2.5">
          {preview.media.map((m, i) => (
            <button
              key={`${m.url}-${i}`}
              type="button"
              aria-label={`Show slide ${i + 1} of ${preview.media.length}`}
              aria-current={i === slide}
              onClick={() => setSlide(i)}
              className="flex h-11 w-4 items-center justify-center"
            >
              <span className={cn(
                'block h-1.5 w-1.5 rounded-full',
                i === slide ? 'bg-foreground' : 'bg-foreground/25',
              )}
              />
            </button>
          ))}
        </div>
      )}

      {!preview.captionAbove && <div className="pt-3">{caption}</div>}

      {preview.link && (
        <a
          href={preview.link}
          target="_blank"
          rel="noreferrer noopener"
          className="mx-3 mt-3 flex min-h-11 items-center gap-2 rounded-tile border border-border bg-paper px-3 text-[12px] font-medium"
        >
          <Link2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span className="truncate">{preview.link}</span>
        </a>
      )}

      {preview.firstComment && (
        <p className="mx-3 mt-3 rounded-tile bg-muted px-3 py-2 text-[12px] leading-[1.45]">
          <span className="font-semibold">{preview.handle}</span>{' '}
          {preview.firstComment}
        </p>
      )}

      <div className="p-3" />
    </div>
  )
}

/* ── the whole pane: the marks, the frame, and anything wrong ───────────── */

export default function PostPreviewPane({ previews, intro, empty, className, frameClassName, playable, videoFor }: {
  previews: readonly PreviewFrameData[]
  /** the frame's own size — the post window caps it by the screen's height, so a 9:16 reel fits beside the writing */
  frameClassName?: string
  /** the file a browser can play for a master (the encoder's copy) */
  playable?: (url: string) => string
  videoFor?: VideoFor
  /** the sentence over the frame */
  intro?: string
  /** what to say when no channel is picked yet */
  empty?: string
  className?: string
}) {
  const [active, setActive] = useState(0)
  useEffect(() => { setActive(a => (a < previews.length ? a : 0)) }, [previews.length])
  const shown = previews[active] ?? previews[0] ?? null

  if (!shown) {
    return (
      <p className="rounded-inner border border-dashed border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
        {empty ?? 'Pick a channel and there will be something to look at.'}
      </p>
    )
  }

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {intro && <p className="text-[12px] text-muted-foreground">{intro}</p>}
      <PreviewTabs previews={previews} active={active} onPick={setActive} />

      {/* what would stop this one going out — publish-core's own words */}
      {(shown.problems?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1.5">
          {shown.problems!.map(p => (
            <p key={p} className="rounded-inner border border-accent-red/40 bg-tint-red px-3 py-2 text-[12px] font-medium">
              {p}
            </p>
          ))}
        </div>
      )}

      {(shown.notes?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1.5">
          {shown.notes!.map(n => (
            <p key={n} className="rounded-inner border border-accent-amber/40 bg-tint-amber px-3 py-2 text-[12px] font-medium">
              {n}
            </p>
          ))}
        </div>
      )}

      <PostPreviewFrame preview={shown} playable={playable} videoFor={videoFor} className={frameClassName} />
    </div>
  )
}
