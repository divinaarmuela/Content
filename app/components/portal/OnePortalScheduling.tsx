'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { PostPreviewFrame } from '../social/PostPreview'
import OwnCaptions from './OwnCaptions'
import PlatformIcon from '../../dashboard/social/PlatformIcon'
import type { NetworkProfile, PostedTile, ScheduledTile, SchedulingNetwork } from '../../lib/one-portal-schedule'
import { portalStateWords } from '../../lib/one-portal-core'
import { pictureLabel, pictureWord } from '../../lib/picture-comment-core'

/**
 * THE SCHEDULING TAB (docs/ONE_PORTAL_SPEC.md R10, R11) — each network as its own profile: Instagram a 3-column
 * grid, LinkedIn a scrolling feed, TikTok a 9:16 grid. Booked posts lead, marked with their date and where the
 * client's word stands; what is already posted follows. Tap a booked post → it as the network will show it, and
 * Approve / Not approved. Tap a posted one → its numbers.
 */

const NETWORK_WORD: Record<SchedulingNetwork, string> = { instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', tiktok: 'TikTok' }
const NAME_KEY = 'mdm-portal-name'

const STATE_TONE: Record<ScheduledTile['state'], string> = {
  approved: 'bg-emerald-500',
  asked_again: 'bg-amber-400',
  not_reviewed: 'bg-amber-400',
  not_approved: 'bg-red-500',
}

/**
 * WHERE THE CLIENT'S WORD STANDS ON ONE NETWORK'S PROFILE (the owner, 1 Dec 2026: "approve per platform"). A post
 * approved on Instagram and not yet on TikTok is approved on the Instagram profile and still to review on TikTok's.
 */
function stateOn(t: Pick<ScheduledTile, 'state' | 'platforms'>, network: string | null): ScheduledTile['state'] {
  if (t.state === 'approved' || t.state === 'not_approved') return t.state
  return network && t.platforms.some(p => p.platform === network && p.approved) ? 'approved' : t.state
}

/** a post that needs no approval is scheduled, not waiting: a quiet dot, never the amber "look at this" one */
const toneOf = (t: Pick<ScheduledTile, 'state' | 'no_approval' | 'platforms'>, network: string | null = null) => {
  const state = stateOn(t, network)
  return t.no_approval && (state === 'not_reviewed' || state === 'asked_again') ? 'bg-foreground/30' : STATE_TONE[state]
}

function Cover({ tile, className }: { tile: { cover?: ScheduledTile['cover']; thumbnail?: string | null; mediaType?: string | null }; className?: string }) {
  const url = 'cover' in tile && tile.cover ? tile.cover.url : (tile as PostedTile).thumbnail ?? null
  // a posted tile's "thumbnail" can itself be a video file (an Instagram reel) — drawn as a video too
  const video = 'cover' in tile && tile.cover ? tile.cover.type === 'video' : /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(url ?? '')
  if (!url) return <div className={`bg-muted ${className ?? ''}`} />
  // THE STILL FIRST (3 Oct 2026, the Safari check: Justin's booked .mov drew an empty tile): a video with a Cloudflare
  // still shows the still — every browser can draw a picture; not every browser can draw a frame of a camera .mov
  const poster = 'cover' in tile && tile.cover?.type === 'video' ? tile.cover.poster ?? null : null
  // eslint-disable-next-line @next/next/no-img-element
  if (poster) return <img src={poster} alt="" loading="eager" decoding="async" className={`object-cover ${className ?? ''}`} />
  // A PHONE DRAWS NOTHING FOR A VIDEO UNTIL IT PLAYS (the owner, 2 Oct 2026: "on phone the feed for videos … not
  // showing unless I clicked it"): asking for the frame at 0.001 s makes iOS Safari paint the first frame on load
  return video
    ? <video src={url.includes('#') ? url : `${url}#t=0.001`} muted playsInline preload="metadata" className={`object-cover ${className ?? ''}`} />
    // eslint-disable-next-line @next/next/no-img-element
    // EAGER, NOT LAZY (the owner, 2 Oct 2026: "in portal preview it's showing grey box"): a phone's scrolling grid
    // left all 25 pictures waiting to be "in view" and drew empty tiles; 25 small pictures load at once without harm.
    // No referrer, so Instagram's picture servers never refuse a request for coming from another site.
    : <img src={url} alt="" loading="eager" decoding="async" referrerPolicy="no-referrer" className={`object-cover ${className ?? ''}`} />
}

function StateMark({ t, network }: { t: ScheduledTile; network: string | null }) {
  return (
    <span className="absolute left-1.5 top-1.5 inline-flex max-w-[calc(100%-12px)] items-center gap-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${toneOf(t, network)}`} aria-hidden />
      <span className="truncate">{t.when ? t.when.split(',').slice(0, 1).join('') : 'Booked'}</span>
    </span>
  )
}

/** THE ANSWER, IN A WORD, ON THE TILE (12 Nov 2026 — Anthony could not tell which posts he had already answered:
 *  the only sign was a 6px dot turning green). Nothing on a post still to review: the count above says how many. */
function AnswerMark({ t, network }: { t: ScheduledTile; network: string | null }) {
  const state = stateOn(t, network)
  // a post still to answer says so on its tile — a yellow dot beside a date said nothing (1 Dec 2026)
  if (state === 'not_reviewed' && t.answerable && !t.no_approval && !t.updated_after_no) {
    return (
      <span data-answer-mark="needed" className="absolute bottom-1.5 left-1.5 inline-flex max-w-[calc(100%-12px)] items-center rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-black">
        <span className="truncate">Needs your answer</span>
      </span>
    )
  }
  if (state !== 'approved' && state !== 'asked_again') return null
  return (
    <span data-answer-mark={state}
      className={`absolute bottom-1.5 left-1.5 inline-flex max-w-[calc(100%-12px)] items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${state === 'approved' ? 'bg-emerald-600 text-white' : 'bg-amber-400 text-black'}`}>
      <span className="truncate">{state === 'approved' ? '✓ Approved' : 'Updated — look again'}</span>
    </span>
  )
}

/** a post they refused, changed and booked again: it says so on the tile, so it is not taken for a new post */
function UpdatedMark({ t, network }: { t: ScheduledTile; network: string | null }) {
  if (!t.updated_after_no || stateOn(t, network) === 'approved') return null
  return (
    <span data-updated-mark className="absolute bottom-1.5 left-1.5 inline-flex max-w-[calc(100%-12px)] items-center rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-black">
      <span className="truncate">Updated for you</span>
    </span>
  )
}

const fmt = (n: number | null | undefined) => (n == null ? '—' : n >= 10000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : n.toLocaleString('en-AU'))

export default function OnePortalScheduling({ token, profiles, openPostId }: {
  token: string
  profiles: NetworkProfile[]
  openPostId?: string | null
}) {
  const [net, setNet] = useState<SchedulingNetwork | null>(() =>
    (openPostId ? profiles.find(p => [...p.booked, ...p.off].some(t => t.post_id === openPostId))?.network : null) ?? profiles[0]?.network ?? null)
  // THE OPEN POST IS HELD BY ITS ID, NOT AS A COPY (1 Dec 2026): an answer for one platform keeps the sheet open, and
  // the sheet has to show what the server now says — a copy taken when it opened would go on showing the old answer
  const [openState, setOpen] = useState<{ booked: ScheduledTile } | { posted: PostedTile } | null>(() => {
    if (!openPostId) return null
    for (const p of profiles) { const t = [...p.booked, ...p.off].find(x => x.post_id === openPostId); if (t) return { booked: t } }
    return null
  })
  const freshTile = (id: string): ScheduledTile | null => {
    const own = profiles.find(p => p.network === net)
    for (const p of [...(own ? [own] : []), ...profiles]) { const t = [...p.booked, ...p.off].find(x => x.post_id === id); if (t) return t }
    return null
  }
  const open = openState && 'booked' in openState ? { booked: freshTile(openState.booked.post_id) ?? openState.booked } : openState
  const profile = profiles.find(p => p.network === net) ?? null

  if (profiles.length === 0) {
    return <p className="rounded-inner border border-dashed border-border px-4 py-10 text-center text-[14px] text-muted-foreground">No social accounts are connected yet. Once they are, your scheduled and posted posts show here.</p>
  }

  return (
    <div className="flex flex-col gap-5" data-one-portal-scheduling>
      {profiles.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Network">
          {profiles.map(p => (
            <button key={p.network} type="button" role="tab" aria-selected={p.network === net} onClick={() => setNet(p.network)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold ${p.network === net ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`}>
              {NETWORK_WORD[p.network]}
              {p.booked.length > 0 && <span className="text-[11px] opacity-70">{p.booked.length} booked</span>}
            </button>
          ))}
        </div>
      )}

      {profile && (
        <section className="mx-auto flex w-full max-w-[640px] flex-col gap-4" data-network={profile.network}>
          {/* the profile header, as the network draws it */}
          <div className="flex items-center gap-4">
            <Avatar url={profile.avatar_url} letter={(profile.name ?? profile.handle ?? '?').replace(/^@/, '').slice(0, 1).toUpperCase()} />
            <div className="min-w-0">
              <p className="truncate text-[16px] font-semibold">{profile.handle ? `@${profile.handle.replace(/^@/, '')}` : profile.name}</p>
              {/* the feed is their profile as the network shows it — every recent post, not only ours (2 Oct 2026: "why is
                  justin showing as 25 posted"); 25 is how many we show, not how many we posted */}
              <p className="text-[13px] text-muted-foreground">{profile.booked.length} booked · {profile.posted.length > 0 ? `your latest ${profile.posted.length} ${profile.posted.length === 1 ? 'post' : 'posts'} on ${NETWORK_WORD[profile.network]}` : NETWORK_WORD[profile.network]}</p>
            </div>
          </div>

          {/* WHAT NEEDS THEM, SAID OUT LOUD (the owner, 1 Dec 2026, Cubiic's page: "why is this words there … didn't I tell
              you to make it clear"). The page had three lines of small grey print and the one post to answer was a tile
              with a yellow dot among 25 old ones. Now: a box that says how many posts need an answer, each with a
              Review button — or one line saying nothing does. */}
          {(() => {
            // only the posts they are asked about are counted — one that needs no approval is not theirs to review
            const asked = profile.booked.filter(t => !t.no_approval)
            if (asked.length === 0) return null
            const todo = asked.filter(t => t.answerable && stateOn(t, profile.network) !== 'approved')
            const done = asked.length - todo.length
            if (todo.length === 0) {
              return <p className="rounded-2xl border border-border bg-card p-4 text-[15px] font-semibold" data-answer-count role="status">✓ All approved — nothing needs your answer.</p>
            }
            return (
              <div className="flex flex-col gap-3 rounded-2xl border-2 border-amber-400 bg-amber-400/10 p-4" data-needs-answer={todo.length}>
                <p className="text-[18px] font-semibold leading-snug" data-answer-count role="status">
                  {todo.length === 1 ? '1 post needs your answer' : `${todo.length} posts need your answer`}
                  {done > 0 && <span className="ml-2 text-[13px] font-normal text-muted-foreground">· {done} approved</span>}
                </p>
                {todo.map(t => (
                  <button key={t.post_id} type="button" onClick={() => setOpen({ booked: t })} data-review={t.post_id}
                    className="flex items-center gap-3 rounded-xl border border-border bg-card p-2 text-left hover:border-foreground/40">
                    <Cover tile={t} className="h-16 w-16 shrink-0 rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{t.title}</span>
                      <span className="block text-[13px] text-muted-foreground">{t.when ? `Goes out ${t.when}` : 'Booked'}{t.updated_after_no ? ' · Updated after your note' : ''}</span>
                    </span>
                    <span className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-foreground px-4 text-[14px] font-semibold text-background">Review</span>
                  </button>
                ))}
              </div>
            )
          })()}

          {(profile.booked.length > 0 || profile.posted.length > 0) && (
            <p className="mt-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">How your {NETWORK_WORD[profile.network]} will look</p>
          )}

          {/* ABOVE THE FEED (12 Nov 2026): under 25 posted tiles nobody found the post they had said no to */}
          {profile.off.length > 0 && (
            <div className="flex flex-col gap-2" data-one-portal-off>
              <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Off the schedule</p>
              {profile.off.map(t => (
                <button key={t.post_id} type="button" onClick={() => setOpen({ booked: t })}
                  className="flex items-center gap-3 rounded-inner border border-border p-2 text-left hover:bg-muted">
                  <Cover tile={t} className="h-14 w-14 shrink-0 rounded" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{t.title}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      {t.state === 'not_approved' ? `Not approved — the team is changing it${t.note ? `: “${t.note}”` : ''}` : 'Waiting for your approval — it goes out once you approve'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {profile.network === 'linkedin' || profile.network === 'facebook'
            ? <LinkedInFeed profile={profile} onOpen={setOpen} />
            : <Grid profile={profile} tall={profile.network === 'tiktok'} onOpen={setOpen} />}

          {profile.feed_problem && <p className="text-[13px] text-muted-foreground" role="status">{profile.feed_problem}</p>}

        </section>
      )}

      {open && 'booked' in open && <BookedSheet token={token} tile={open.booked} onClose={() => setOpen(null)} network={net} />}
      {open && 'posted' in open && <PostedSheet tile={open.posted} network={net} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** The profile picture, or the first letter when there is none or it will not load (TikTok's links expire). */
function Avatar({ url, letter }: { url: string | null; letter: string }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(false) }, [url])
  return url && !broken
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-16 w-16 rounded-full object-cover" />
    : <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-muted text-[20px] font-semibold" aria-hidden>{letter}</div>
}

function Grid({ profile, tall, onOpen }: { profile: NetworkProfile; tall: boolean; onOpen: (o: { booked: ScheduledTile } | { posted: PostedTile }) => void }) {
  const aspect = tall ? 'aspect-[9/16]' : 'aspect-[4/5]'
  if (profile.booked.length === 0 && profile.posted.length === 0) {
    return <p className="rounded-inner border border-dashed border-border px-4 py-10 text-center text-[14px] text-muted-foreground">Nothing booked or posted here yet.</p>
  }
  return (
    <div className="grid grid-cols-3 gap-0.5" data-grid>
      {profile.booked.map(t => (
        <button key={t.post_id} type="button" onClick={() => onOpen({ booked: t })} className={`relative ${aspect} overflow-hidden bg-muted`}
          aria-label={`${t.title}, ${t.when ?? 'booked'} — ${portalStateWords(t)}`} data-booked={t.post_id}>
          <Cover tile={t} className="h-full w-full" />
          <StateMark t={t} network={profile.network} />
          <AnswerMark t={t} network={profile.network} />
          <UpdatedMark t={t} network={profile.network} />
        </button>
      ))}
      {profile.posted.map(t => (
        <button key={t.id} type="button" onClick={() => onOpen({ posted: t })} className={`relative ${aspect} overflow-hidden bg-muted`}
          aria-label="A posted post — see how it did" data-posted={t.id}>
          <Cover tile={t} className="h-full w-full" />
        </button>
      ))}
    </div>
  )
}

function LinkedInFeed({ profile, onOpen }: { profile: NetworkProfile; onOpen: (o: { booked: ScheduledTile } | { posted: PostedTile }) => void }) {
  if (profile.booked.length === 0 && profile.posted.length === 0) {
    return <p className="rounded-inner border border-dashed border-border px-4 py-10 text-center text-[14px] text-muted-foreground">Nothing booked or posted here yet.</p>
  }
  return (
    <div className="flex flex-col gap-3" data-feed>
      {profile.booked.map(t => {
        const frame = t.preview.find(p => p.platform === profile.network)
        const needs = t.answerable && !t.no_approval && stateOn(t, profile.network) !== 'approved'
        const pictures = frame?.media?.length ?? 0
        return (
          // THE ARROWS MOVE THE PICTURES; ONE BUTTON OPENS THE POST (the owner, 1 Dec 2026, Capila's Facebook feed on a
          // desktop: "what's the point of clicking the arrows or dots and it opens another popup … and there's space
          // on big screen"). The whole card was one button with a dead preview inside it, so an arrow opened the popup,
          // and on a wide screen the 400px preview left half the card empty. Now the preview works where it sits, and
          // beside it (above it on a phone) the card says when it goes out, where it stands, and has the one button.
          <div key={t.post_id} className="rounded-card border border-border bg-card p-3 sm:p-4" data-booked={t.post_id}>
            <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-start">
              <div className="w-full sm:w-[400px] sm:shrink-0" data-feed-preview>
                {frame ? <PostPreviewFrame preview={frame as never} /> : <Cover tile={t} className="aspect-[1.91/1] w-full rounded" />}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3 sm:pt-1">
                <p className="text-[17px] font-semibold leading-snug">{t.title}</p>
                <p className="flex items-center gap-2 text-[14px]">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${toneOf(t, profile.network)}`} aria-hidden />
                  <span><span className="font-semibold">{portalStateWords({ ...t, state: stateOn(t, profile.network) })}</span>{t.when ? ` · goes out ${t.when}` : ''}</span>
                </p>
                {pictures > 1 && <p className="text-[13px] text-muted-foreground">{pictures} pictures — use the arrows on the post to see each one.</p>}
                <button type="button" onClick={() => onOpen({ booked: t })} data-open-post={t.post_id}
                  className={`inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-[15px] font-semibold sm:w-fit ${needs ? 'bg-foreground text-background' : 'border border-border hover:border-foreground/40'}`}>
                  {needs ? 'Review and answer' : 'Open this post'}
                </button>
              </div>
            </div>
          </div>
        )
      })}
      {profile.posted.map(t => (
        <button key={t.id} type="button" onClick={() => onOpen({ posted: t })} className="rounded-card border border-border bg-card p-3 text-left hover:border-foreground/40" data-posted={t.id}>
          {t.caption && <p className="mb-2 line-clamp-3 whitespace-pre-wrap text-[14px]">{t.caption}</p>}
          {/* THE PICTURE AT ITS OWN SHAPE (the owner, 1 Dec 2026, Capila's Facebook feed on a phone: "again on phone its
              cut"). A fixed wide box cut every 4:5 picture to a strip; no fixed shape now, so all of it shows. */}
          <Cover tile={t} className="h-auto w-full rounded sm:max-w-[400px]" />
          <p className="mt-2 text-[12px] text-muted-foreground">{fmt(t.likes)} reactions · {fmt(t.comments)} comments</p>
        </button>
      ))}
    </div>
  )
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    // ABOVE THE LIGHT/DARK PILL (z-50), WITH THE CLOSE ALWAYS IN SIGHT (the owner, 2 Oct 2026: "the close button top
    // right is hard to see because of the top bar"; "no scroll indicator?"): the title bar and Close stay pinned while
    // the post scrolls under them, and a fade at the foot says there is more below
    // ON A PHONE, THE SCREEN YOU CAN SEE (29 Oct 2026: "mobile portal schedule approve popup is too large can't exit from
    // top"): vh counts the space behind the browser's own bars, so a 92vh sheet ran up under them and took Close out of
    // reach. It is sized on the visible height (dvh) and kept clear of the notch, so Close is always on screen.
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 pt-[max(env(safe-area-inset-top),12px)] sm:items-center sm:pt-0" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="relative flex max-h-[85vh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-2xl border border-border bg-popover supports-[height:100dvh]:max-h-[85dvh] sm:rounded-2xl sm:supports-[height:100dvh]:max-h-[92dvh]" onClick={e => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-border bg-popover px-5 py-3">
          <p className="min-w-0 flex-1 text-[17px] font-semibold leading-snug">{title}</p>
          <button type="button" onClick={onClose} aria-label="Close"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background">
            <span aria-hidden>✕</span> Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8 pt-4 [scrollbar-width:thin]">
          {children}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-popover to-transparent" />
      </div>
    </div>
  )
}

function BookedSheet({ token, tile, network, onClose }: { token: string; tile: ScheduledTile; network: SchedulingNetwork | null; onClose: () => void }) {
  const router = useRouter()
  /** which platform's look is showing — the profile it was opened from, until a platform's row is tapped */
  const [shown, setShown] = useState<string | null>(network)
  const frame = tile.preview.find(p => p.platform === shown) ?? tile.preview.find(p => p.platform === network) ?? tile.preview[0] ?? null
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  /** whose "what should change" box is open: 'no' = the whole post, or one platform's channel id */
  const [saying, setSaying] = useState<string | null>(null)
  /** a note that goes with Approve — for every platform at once (the owner, 1 Dec 2026) */
  const [allNote, setAllNote] = useState('')
  const [addNote, setAddNote] = useState(false)
  /** Ask for a change → "Where?": the platforms picked; none picked is everywhere */
  const [where, setWhere] = useState<string[]>([])
  const [approveRest, setApproveRest] = useState(true)
  const [busy, setBusy] = useState(false)
  // ONE ANSWER PER PLATFORM (the owner, 1 Dec 2026): a post going to several platforms is answered for all of them
  // in one press, or one by one
  const many = tile.platforms.length > 1
  const okCount = tile.platforms.filter(p => p.approved).length
  const left = tile.platforms.length - okCount
  /** the list of platforms shows whenever there is more than one to speak of — on this post, or split off from it */
  const showList = tile.platforms.length + tile.siblings.length > 1
  const shownPf = tile.platforms.find(p => p.platform === frame?.platform) ?? null
  const picked = tile.platforms.filter(p => where.includes(p.channel_id))
  const everywhere = picked.length === 0 || picked.length === tile.platforms.length
  const others = tile.platforms.filter(p => !where.includes(p.channel_id))
  /** the platforms a change is NOT asked for, and not approved yet — offered as approved in the same press */
  const toApprove = others.filter(p => !p.approved)
  const listWords = (w: string[]) => (w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`)
  const wordOf = (platform: string) => NETWORK_WORD[platform as SchedulingNetwork] ?? platform.slice(0, 1).toUpperCase() + platform.slice(1)
  /** what is typed in the comment box and not sent yet — an answer takes it along, so it is never lost
   *  (12 Nov 2026, Anthony typed "FUND to BROKER", pressed Approve, and the words were gone) */
  const [draft, setDraft] = useState('')
  /** which picture of a carousel is showing — a comment can be about that one (30 Nov 2026) */
  const [slide, setSlide] = useState(0)
  const media = frame?.media ?? []
  const picture = media.length > 1 && media[slide] ? { url: media[slide].url, index: slide, total: media.length, word: pictureWord(media[slide]) } : null
  useEffect(() => { try { setName(localStorage.getItem(NAME_KEY) ?? '') } catch { /* private window */ } }, [])

  /** `one`: the answer is for this platform only; without it, for the whole post (every platform) */
  const answer = async (action: 'client_ok' | 'client_not_approved', one?: ScheduledTile['platforms'][number]) => {
    if (!name.trim()) { toast.error('Add your name so the team knows who answered.'); return }
    // an approval of one platform does not take the comment box's words along: they may be about another platform
    const words = one && action === 'client_ok' ? '' : [note.trim(), one ? '' : allNote.trim(), draft.trim()].filter(Boolean).join(' — ')
    if (action === 'client_not_approved' && !words) { toast.error('Say what should change, so the team can fix it.'); return }
    setBusy(true)
    try { localStorage.setItem(NAME_KEY, name.trim()) } catch { /* private window */ }
    try {
      const res = await fetch('/api/portal/act', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, post_id: tile.post_id, version: tile.version, action, note: words || null, author_name: name.trim(), ...(one ? { channels: [one.channel_id] } : {}) }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'That did not go through — reload the page and try again.')
      if (words) { setDraft(''); setNote(''); if (!one) setAllNote('') }
      setSaying(null)
      if (one) {
        // the sheet stays open: the other platforms are still theirs to answer, and it redraws from the server
        toast.success(action === 'client_ok'
          ? `Approved on ${wordOf(one.platform)} — thank you.`
          : `Thanks — ${wordOf(one.platform)} is off the schedule and the team has your note. The other platforms stay as they are.`)
        router.refresh()
        return
      }
      toast.success(action === 'client_ok' ? (words ? 'Approved — and the team has your comment.' : many ? `Approved on all ${tile.platforms.length} platforms — thank you.` : 'Approved — thank you.') : 'Thanks — it is off the schedule and the team has your note.')
      onClose()
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not go through.')
    } finally {
      setBusy(false)
    }
  }

  /**
   * ASK FOR A CHANGE, SENT (1 Dec 2026): everywhere is the whole post's no, as it always was. For some platforms only,
   * those come off — and, when the box is ticked, the rest are approved in the same press, on the version the first
   * answer left behind (the post is frozen again without the platforms that came off).
   */
  const sendChange = async () => {
    if (!name.trim()) { toast.error('Add your name so the team knows who answered.'); return }
    const words = note.trim()
    if (!words) { toast.error('Say what should change, so the team can fix it.'); return }
    setBusy(true)
    try { localStorage.setItem(NAME_KEY, name.trim()) } catch { /* private window */ }
    const post = async (body: Record<string, unknown>) => {
      const res = await fetch('/api/portal/act', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, post_id: tile.post_id, author_name: name.trim(), ...body }),
      })
      const json = await res.json().catch(() => ({})) as { error?: string; version?: number }
      if (!res.ok) throw new Error(json.error ?? 'That did not go through — reload the page and try again.')
      return json
    }
    try {
      if (everywhere) {
        await post({ version: tile.version, action: 'client_not_approved', note: words })
        toast.success('Thanks — it is off the schedule and the team has your note.')
        setNote(''); setSaying(null)
        onClose()
        router.refresh()
        return
      }
      const off = listWords(picked.map(p => wordOf(p.platform)))
      const first = await post({ version: tile.version, action: 'client_not_approved', note: words, channels: picked.map(p => p.channel_id) })
      let approved = false
      if (approveRest && toApprove.length > 0) {
        try { await post({ version: first.version ?? tile.version, action: 'client_ok', note: null }); approved = true }
        catch { toast.error('Your change was sent, but the approval did not go through — press Approve once the page has reloaded.') }
      }
      toast.success(approved
        ? `Thanks — the team has your note for ${off}, and the rest is approved.`
        : `Thanks — ${off} ${picked.length === 1 ? 'is' : 'are'} off the schedule and the team has your note. The rest stays booked.`)
      setNote(''); setSaying(null); setWhere([])
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That did not go through.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title={tile.title} onClose={onClose}>
      <p className="mb-3 text-[13px] text-muted-foreground">
        {tile.when ? `Goes out ${tile.when}` : 'Booked'} · <span className="font-semibold text-foreground">{many && okCount > 0 && left > 0 ? `${okCount} of ${tile.platforms.length} approved` : portalStateWords(tile)}</span>
      </p>
      {tile.updated_after_no && tile.answerable && (
        <p className="mb-3 rounded-inner border border-amber-400/60 bg-amber-400/15 p-3 text-[14px]" data-updated-after-no>
          <span className="font-semibold">Updated after your note.</span>{' '}
          {tile.updated_after_no.note ? <>You asked: “{tile.updated_after_no.note}”. </> : null}
          This is the new version — approve it, or tell us what still needs changing.
        </p>
      )}
      {/* WHERE EVERY PLATFORM STANDS, FIRST AND IN WORDS (the owner, 1 Dec 2026, Cubiic's post: "please explain better this
          section … approve 1 instagram etc, easy for user to understand if not approved, being changed"). The other
          platform's words used to sit under this platform's preview and the platform tabs were at the very bottom. Now
          one line per platform — Approved, Needs your answer, Being changed after your note — and tapping a line shows
          that platform, with its own words, below. */}
      {showList && (
        <div className="mb-3 overflow-hidden rounded-2xl border border-border bg-card" role="tablist" aria-label="Where this post goes" data-platform-list>
          <p className="border-b border-border px-4 py-2.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Where this post goes</p>
          {tile.platforms.map(pf => {
            const showing = frame?.platform === pf.platform
            const todo = !pf.approved && tile.answerable && !tile.no_approval
            return (
              <button key={pf.channel_id} type="button" role="tab" aria-selected={showing} onClick={() => setShown(pf.platform)}
                data-platform-row={pf.platform} data-platform-approved={pf.approved ? 'yes' : 'no'}
                className={`flex min-h-14 w-full items-center gap-3 border-b border-border px-4 py-2 text-left last:border-b-0 ${showing ? 'bg-muted/70' : 'hover:bg-muted/40'}`}>
                <PlatformIcon platform={pf.platform} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{wordOf(pf.platform)}</span>
                  <span className="block text-[12px] text-muted-foreground">{showing ? 'Showing below' : 'Tap to see it'}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${pf.approved ? 'bg-emerald-600 text-white' : todo ? 'bg-amber-400 text-black' : 'bg-foreground/10'}`}>
                  {pf.approved ? '✓ Approved' : todo ? 'Needs your answer' : 'Scheduled'}
                </span>
              </button>
            )
          })}
          {tile.siblings.map((sb, i) => (
            <div key={`${sb.platform}-${i}`} className="flex min-h-14 items-center gap-3 border-b border-border px-4 py-2 last:border-b-0" data-platform-sibling={sb.platform}>
              <PlatformIcon platform={sb.platform} size={26} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{wordOf(sb.platform)}</span>
                <span className="block text-[12px] text-muted-foreground">{sb.state === 'changing' ? 'It comes back here for you to look at' : 'Find it under “Off the schedule”'}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold ${sb.state === 'changing' ? 'bg-foreground/10' : 'bg-red-500 text-white'}`}>
                {sb.state === 'changing' ? 'Being changed' : 'Needs your answer'}
              </span>
            </div>
          ))}
        </div>
      )}
      {/* smaller on a phone, so a tall reel leaves the answer close by */}
      <div className="mx-auto w-full max-w-[min(420px,30dvh)] sm:max-w-[420px]">
        {showList && frame && <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">On {wordOf(frame.platform)}</p>}
        {frame ? <PostPreviewFrame preview={frame as never} onSlide={setSlide} /> : <Cover tile={tile} className="aspect-square w-full rounded" />}
        {/* with the list above, each platform's own words are seen by tapping it — not stacked under another's preview */}
        {!many && <OwnCaptions captions={tile.own_captions} except={frame?.platform ?? null} />}
      </div>
      {/* one name box for the answer and the comments alike */}
      {(tile.answerable || tile.may_comment) && !(tile.answerable && many && tile.state !== 'not_approved') && (
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name" aria-label="Your name"
          className="mt-4 h-11 w-full rounded-full border border-border bg-background px-4 text-[14px]" />
      )}

      {tile.state === 'not_approved' ? (
        <p className="mt-4 rounded-inner bg-muted p-3 text-[14px]">You asked for a change{tile.note ? `: “${tile.note}”` : ''}. The team is on it — the new version will show here.</p>
      ) : tile.answerable && many ? (
        // ONE QUESTION, TWO BUTTONS (the owner, 1 Dec 2026, looking at the first build: "don't you think it still looks
        // confusing" — it had six buttons, a name box and two comment boxes at once). Approve is every platform in one
        // press. Ask for a change opens ONE box, and only then asks where: everywhere, or just some platforms.
        <div className="mt-4 flex flex-col gap-3" data-answer={tile.post_id} data-answer-platforms={tile.platforms.length}>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <p className="text-[17px] font-semibold leading-snug" role="status" data-platform-count>
              {left === 0 ? 'You approved this post' : okCount > 0 ? `${okCount} of ${tile.platforms.length} approved — what about the rest?` : 'Happy with this post?'}
            </p>
            {tile.last_slot && <p className="text-[13px] text-muted-foreground">This goes out in under 15 minutes, so your answer moves it to the next free time first.</p>}
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name" aria-label="Your name"
              className="h-11 w-full rounded-full border border-border bg-background px-4 text-[14px]" />
            {saying === null ? (
              <>
                {left > 0 && (
                  <button type="button" disabled={busy} onClick={() => void answer('client_ok')} data-approve-all
                    className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-foreground px-5 text-[15px] font-semibold text-background disabled:opacity-50">
                    {okCount === 0 ? `Approve all ${tile.platforms.length}` : 'Approve the rest'}
                  </button>
                )}
                {/* …or only the platform they are looking at (the owner, 1 Dec 2026: "approve 1 instagram etc") */}
                {left > 1 && shownPf && !shownPf.approved && (
                  <button type="button" disabled={busy} onClick={() => void answer('client_ok', shownPf)} data-approve-one={shownPf.platform}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-border px-5 text-[15px] font-semibold disabled:opacity-50">
                    <PlatformIcon platform={shownPf.platform} size={18} />Approve {wordOf(shownPf.platform)} only
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => { setNote(''); setWhere([]); setSaying('change') }} data-ask-change
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-border px-5 text-[15px] font-semibold">
                  Ask for a change
                </button>
                {left > 0 && (addNote ? (
                  <input value={allNote} onChange={e => setAllNote(e.target.value)} autoFocus data-approve-all-comment
                    placeholder="Your note — sent when you press Approve" aria-label="A note sent with your approval"
                    className="h-11 w-full rounded-full border border-border bg-background px-4 text-[14px]" />
                ) : (
                  <button type="button" onClick={() => setAddNote(true)} data-add-note
                    className="min-h-11 w-fit self-center text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">Add a note with your approval</button>
                ))}
              </>
            ) : (
              <>
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} autoFocus
                  placeholder="What should change?" aria-label="What should change"
                  className="rounded-inner border border-border bg-background p-3 text-[14px]" />
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] font-semibold">Where?</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Where should it change">
                    <button type="button" aria-pressed={everywhere} onClick={() => setWhere([])} data-where="everywhere"
                      className={`inline-flex min-h-11 items-center rounded-full border px-4 text-[13px] font-semibold ${everywhere ? 'border-foreground bg-foreground text-background' : 'border-border'}`}>Everywhere</button>
                    {tile.platforms.map(pf => {
                      const on = !everywhere && where.includes(pf.channel_id)
                      return (
                        <button key={pf.channel_id} type="button" aria-pressed={on} data-where={pf.platform}
                          onClick={() => setWhere(w => (w.includes(pf.channel_id) ? w.filter(x => x !== pf.channel_id) : [...w, pf.channel_id]))}
                          className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold ${on ? 'border-foreground bg-foreground text-background' : 'border-border'}`}>
                          <PlatformIcon platform={pf.platform} size={18} />Only {wordOf(pf.platform)}
                        </button>
                      )
                    })}
                  </div>
                  <p className="text-[13px] text-muted-foreground" data-where-says>
                    {everywhere
                      ? 'The whole post comes off the schedule until the team has changed it.'
                      : `Only ${listWords(picked.map(p => wordOf(p.platform)))} ${picked.length === 1 ? 'comes' : 'come'} off the schedule. ${listWords(others.map(p => wordOf(p.platform)))} ${others.length === 1 ? 'stays' : 'stay'} booked.`}
                  </p>
                  {!everywhere && toApprove.length > 0 && (
                    <label className="flex min-h-11 items-center gap-2 text-[14px]">
                      <input type="checkbox" className="h-5 w-5" checked={approveRest} onChange={e => setApproveRest(e.target.checked)} data-approve-rest />
                      <span>I approve it on {listWords(toApprove.map(p => wordOf(p.platform)))}</span>
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void sendChange()} data-send-change
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-foreground px-5 text-[15px] font-semibold text-background disabled:opacity-50">{busy ? 'Sending…' : 'Send'}</button>
                  <button type="button" disabled={busy} onClick={() => setSaying(null)}
                    className="inline-flex min-h-12 items-center rounded-full border border-border px-5 text-[14px]">Back</button>
                </div>
              </>
            )}
          </div>
          {tile.waiting_for_them && left > 0 && (
            <p className="text-[12px] text-muted-foreground">This post waits for your approval — only the platforms you approve go out.</p>
          )}
        </div>
      ) : tile.answerable ? (
        <div className="mt-4 flex flex-col gap-3" data-answer={tile.post_id}>
          {tile.last_slot && <p className="text-[13px] text-muted-foreground">This goes out in under 15 minutes, so your answer moves it to the next free time first.</p>}
          {saying === 'no' && (
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} autoFocus
              placeholder="What should change?" aria-label="What should change"
              className="rounded-inner border border-border bg-background p-3 text-[14px]" />
          )}
          <div className="flex flex-wrap gap-2">
            {saying === 'no' ? (
              <>
                <button type="button" disabled={busy} onClick={() => void answer('client_not_approved')}
                  className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 text-[14px] font-semibold text-background disabled:opacity-50">Send — take it off the schedule</button>
                <button type="button" disabled={busy} onClick={() => setSaying(null)}
                  className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-[14px]">Back</button>
              </>
            ) : (
              <>
                {tile.state !== 'approved' && (
                  <button type="button" disabled={busy} onClick={() => void answer('client_ok')}
                    className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 text-[14px] font-semibold text-background disabled:opacity-50">Approve</button>
                )}
                <button type="button" disabled={busy} onClick={() => setSaying('no')}
                  className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-[14px] font-semibold">Not approved</button>
              </>
            )}
          </div>
          {tile.waiting_for_them && tile.state !== 'approved' && (
            <p className="text-[12px] text-muted-foreground">This post waits for your approval — it does not go out until you approve it.</p>
          )}
        </div>
      ) : tile.no_approval ? (
        <p className="mt-4 rounded-inner bg-muted p-3 text-[14px]" data-no-approval>This post is scheduled. Nothing is needed from you.</p>
      ) : null}

      {/* ONE BOX AT A TIME (Paula, 29 Nov 2026: "I've sent through my comments. I don't know why it's not going through
          altogether with this post" — a comment box and a "what should change" box were both open): while they are
          saying what should change, the comment box steps aside */}
      <Comments token={token} tile={tile} name={name} text={draft} setText={setDraft} picture={picture} files={media} boxHidden={saying !== null} />
    </Sheet>
  )
}

/** THE POST'S COMMENTS (the owner, 2 Oct 2026: "why can't [they] leave comments?") — the client thread, every
 *  version, and a box to add one while the post is still to go out. The team sees and answers it in the post window. */
function Comments({ token, tile, name, text, setText, picture, files, boxHidden = false }: {
  token: string; tile: ScheduledTile; name: string; text: string; setText: (v: string) => void
  /** the picture showing in a carousel, or null for a post of one file */
  picture: { url: string; index: number; total: number; word: string } | null
  files: readonly { url: string; type?: string | null }[]
  /** the answer's own "what should change" box is open — one box at a time */
  boxHidden?: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  /** the box is one tap away while the post still wants an answer — the answer is the thing to do (1 Dec 2026) */
  const [opened, setOpened] = useState(false)
  const boxOpen = opened || text.trim().length > 0 || !tile.answerable
  const add = async (onPicture: boolean) => {
    if (!text.trim()) return
    if (!name.trim()) { toast.error('Add your name so the team knows who wrote it.'); return }
    setBusy(true)
    try { localStorage.setItem(NAME_KEY, name.trim()) } catch { /* private window */ }
    try {
      const res = await fetch('/api/portal/act', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token, post_id: tile.post_id, version: tile.version, action: 'client_comment', note: text.trim(), author_name: name.trim(),
          file_url: onPicture && picture ? picture.url : null,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'Your comment did not go through — try again.')
      toast.success('Comment sent — the team has it.')
      setText('')
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Your comment did not go through.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-5 flex flex-col gap-2 border-t border-border pt-4" data-comments={tile.post_id}>
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Comments</p>
      {tile.notes.length === 0
        ? <p className="text-[13px] text-muted-foreground">No comments yet.</p>
        : tile.notes.map(n => (
          <div key={n.id} className="rounded-inner bg-muted/60 p-2.5">
            <p className="text-[12px] text-muted-foreground">
              <span className="font-semibold text-foreground">{n.author_name}</span>
              {n.from_team ? ' · MD Media' : ''} · {new Date(n.created_at).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {n.version != null && n.version !== tile.version ? ` · on an earlier version` : ''}
            </p>
            {pictureLabel(n.file_url, files) && (
              <p className="mt-1 w-fit rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">{pictureLabel(n.file_url, files)}</p>
            )}
            <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px]">{n.body}</p>
          </div>
        ))}
      {tile.may_comment && !boxHidden && !boxOpen && (
        <button type="button" onClick={() => setOpened(true)} data-open-comment
          className="min-h-11 w-fit text-[13px] font-semibold underline underline-offset-4">Add a comment for the team</button>
      )}
      {tile.may_comment && !boxHidden && boxOpen && (
        <>
          {tile.answerable && <p className="text-[12px] text-muted-foreground">A comment is a note for the team. It does not approve the post or take it off the schedule.</p>}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={2}
            placeholder={picture ? `A comment on ${picture.word} ${picture.index + 1} of ${picture.total}, or on the whole post` : 'Add a comment for the team'}
            aria-label="Add a comment" className="rounded-inner border border-border bg-background p-3 text-[14px]" />
          <div className="flex flex-wrap gap-2">
            {picture && (
              <button type="button" disabled={busy || !text.trim()} onClick={() => void add(true)} data-comment-picture={picture.index + 1}
                className="inline-flex min-h-11 w-fit items-center rounded-full bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-50">
                {busy ? 'Sending…' : `Comment on ${picture.word} ${picture.index + 1}`}
              </button>
            )}
            <button type="button" disabled={busy || !text.trim()} onClick={() => void add(false)}
              className="inline-flex min-h-11 w-fit items-center rounded-full border border-border px-4 text-[13px] font-semibold disabled:opacity-50">
              {busy ? 'Sending…' : picture ? 'Comment on the whole post' : 'Send comment'}
            </button>
          </div>
          {picture && <p className="text-[12px] text-muted-foreground">Use the arrows on the post to pick the {picture.word} your comment is about.</p>}
        </>
      )}
    </div>
  )
}

function PostedSheet({ tile, network, onClose }: { tile: PostedTile; network: SchedulingNetwork | null; onClose: () => void }) {
  const s = tile.stats
  const cells: [string, number | null | undefined][] = s
    ? [['Views', s.views], ['Reach', s.reach], ['Likes', s.likes], ['Comments', s.comments], ['Shares', s.shares], ['Saves', s.saves]]
    : [['Likes', tile.likes], ['Comments', tile.comments]]
  return (
    <Sheet title="How it did" onClose={onClose}>
      <Cover tile={tile} className="aspect-square w-full rounded" />
      <div className="mt-4 grid grid-cols-3 gap-2" data-stats>
        {cells.filter(([, v]) => v != null).map(([k, v]) => (
          <div key={k} className="rounded-inner border border-border p-3">
            <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{k}</p>
            <p className="text-[18px] font-semibold tabular-nums">{fmt(v)}</p>
          </div>
        ))}
      </div>
      {!s && <p className="mt-2 text-[12px] text-muted-foreground">More numbers arrive within the hour of posting.</p>}
      {tile.caption && <p className="mt-4 whitespace-pre-wrap text-[14px]">{tile.caption}</p>}
      {tile.permalink && (
        <a href={tile.permalink} target="_blank" rel="noreferrer noopener" className="mt-4 inline-flex min-h-11 items-center rounded-full border border-border px-5 text-[14px] font-semibold">
          Open on {network ? NETWORK_WORD[network] : 'the network'}
        </a>
      )}
    </Sheet>
  )
}
