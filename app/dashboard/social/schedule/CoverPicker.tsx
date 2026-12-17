'use client'

import { useEffect, useRef, useState } from 'react'
import { isSameOriginMedia, sameOriginVideoUrl } from '../../../lib/same-origin-media-core'
import { ImageIcon, Upload, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { COVER_RULES, coverFrameTimes, coverPlatforms, coverProblems } from '@/app/lib/cover-core'
import { uploadFiles } from '../../uploadQueue'
import { SAVE_WAIT_MS, withTimeout } from '@/app/lib/wait-core'
import { FRAME_WAIT_MS, frameSources } from '@/app/lib/cover-frames-core'
import PlatformIcon from '../PlatformIcon'

/**
 * THE COVER, CHOSEN IN THE POST WINDOW.
 *
 * Two ways in — a frame off the video, or a picture of your own — and one
 * result: a URL the window writes into each channel's own cover field
 * (`cover-core.coverPatchFor`). Instagram and Facebook take it as the Reel
 * cover, TikTok stitches it in as the first frame, YouTube uses it as the
 * thumbnail on a video (never a Short). The owner, 10 Sep 2026: "can I have
 * an option to upload a cover or choose from the frames?"
 *
 * Frames are taken the way the video editor takes them: the clip is opened
 * with `crossOrigin` so a still can be drawn out of it; a store that will
 * not allow that is said plainly rather than shown as a black strip.
 */
export default function CoverPicker({
  videoUrl, playable, platforms, current, locked, onPick, channels, saveWords, savedNote, perChannel, onSaving,
}: {
  /** the master file in the post */
  videoUrl: string
  /** the file a browser can play for it (the encoder's copy) */
  playable: (url: string) => string
  /** the networks on the post */
  platforms: readonly string[]
  /** what the post carries now, and where it came from */
  current: { url: string; source: 'window' | 'editor' } | null
  locked: boolean
  /** a new cover URL, or null to go back to the editor's / the network's own — for these channels */
  onPick: (url: string | null, channelIds: string[] | null) => void
  /** the post's channels; with two or more that take a cover, the person picks which ones get it (the owner, 2 Nov
   *  2026: 'same one for both … make sure it applies to which channels') */
  channels?: readonly { id: string; platform: string; name: string | null }[]
  /** on a booked post: what saving does, said on the picker ('Saved and booked back in for its time') */
  saveWords?: string
  /** said in green once a cover was chosen: saved (a booked post) or set until Save (a draft) — the owner, 2 Nov 2026 */
  savedNote?: string | null
  /** the cover each channel gets now, to show side by side (the owner, 2 Nov 2026: 'we can see the cover it shows for each platform') */
  perChannel?: readonly { id: string; platform: string; name: string | null; url: string | null }[]
  /** true while a chosen cover is still being saved, so the window holds Save / Schedule until it is in (Renee,
   *  10 Dec 2026: the Alia reel went out with no cover — a frame was chosen, nothing showed, it was booked first) */
  onSaving?: (saving: boolean) => void
}) {
  const takers = coverPlatforms(platforms)
  // WHICH CHANNELS GET IT: every channel that takes a cover, until the person unticks one
  const coverChannels = (channels ?? []).filter(c => String(c.platform).toLowerCase() in COVER_RULES)
  const [targets, setTargets] = useState<string[] | null>(null)
  const ticked = targets ?? coverChannels.map(c => c.id)
  const pick = (url: string | null) => onPick(url, coverChannels.length > 1 ? ticked : null)
  const [mode, setMode] = useState<'closed' | 'frames'>('closed')
  const [frames, setFrames] = useState<{ at: number; still: string }[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // SCRUBBING (the owner, 22 Sep 2026: "like a scroll through frame and pick"): any instant of the clip, not
  // only the eight stills — the slider seeks the same video element and draws what is there
  const [duration, setDuration] = useState(0)
  const [scrub, setScrub] = useState<{ at: number; still: string } | null>(null)
  const scrubWant = useRef<number | null>(null)
  const scrubRun = useRef(false)
  const video = useRef<HTMLVideoElement | null>(null)
  const file = useRef<HTMLInputElement | null>(null)
  // THE FILE THE PICKER OPENED WITH, kept until it closes: `playable` is a new function every time ANY encode job in
  // the agency changes, and the strip used to start again from nothing each time (Karly, 17 Dec 2026)
  const playableNow = useRef(playable)
  playableNow.current = playable
  const [openSrc, setOpenSrc] = useState('')
  // set while 'Use this frame' has the hidden player, so the strip stops moving it underneath
  const taking = useRef(false)
  const saving = busy === 'Saving the cover' || busy === 'Uploading the cover'
  useEffect(() => { onSaving?.(saving) }, [saving, onSaving])
  useEffect(() => () => onSaving?.(false), [onSaving])

  /* ── the strip: eight stills along the clip, drawn small ── */
  useEffect(() => {
    if (mode !== 'frames') return
    let cancelled = false
    const el = document.createElement('video')
    // STRAIGHT FROM STORAGE FIRST, OUR OWN SERVER SECOND (Karly, 17 Dec 2026: "it freezes so much I need to refresh").
    // Timed live that day on a 78 MB copy: eight stills took 2.4 s read from the bucket and about 17 s through
    // /api/assets/stream, and the 323 MB original stalled on the second still. The server route stays as the way in
    // for a browser the bucket turns away (22 Sep 2026, same-origin-media-core.ts) — tried only after the first fails.
    const opened = playableNow.current(videoUrl)
    const sources = frameSources(opened, sameOriginVideoUrl(opened))
    let tryNo = 0
    let ready = false
    const open = () => {
      const src = sources[tryNo]
      if (isSameOriginMedia(src)) el.removeAttribute('crossorigin'); else el.crossOrigin = 'anonymous'
      el.src = src
      el.load()
    }
    el.muted = true
    el.playsInline = true
    el.preload = 'auto'
    video.current = el
    taking.current = false
    setOpenSrc(opened)
    setFrames([])
    setScrub(null)
    setDuration(0)
    setProblem(null)
    setBusy('Reading the video')
    const fail = (why: string) => { if (!cancelled) { setProblem(why); setBusy(null) } }
    el.onerror = () => {
      if (cancelled) return
      if (!ready && tryNo + 1 < sources.length) { tryNo += 1; open(); return }
      fail('This video will not open here — the place it is stored will not let the page read it.')
    }
    el.onloadedmetadata = async () => {
      if (ready) return
      ready = true
      try {
        const times = coverFrameTimes(el.duration)
        setDuration(el.duration)
        const out: { at: number; still: string }[] = []
        for (const at of times) {
          if (cancelled || taking.current) return
          await seek(el, at)
          if (cancelled || taking.current) return
          out.push({ at, still: draw(el, 180) })
          setFrames([...out])
        }
        if (!cancelled && !taking.current) setBusy(null)
      } catch (e) {
        if (!taking.current) fail(words(e))
      }
    }
    open()
    return () => { cancelled = true; el.onerror = null; el.onloadedmetadata = null; el.removeAttribute('src'); el.load(); video.current = null }
  }, [mode, videoUrl])

  /** SCRUBBING WITHOUT LAG (the owner, 2 Nov 2026: 'choosing frames is laggy'): the slider moves a VISIBLE player that
   *  loads straight from storage, so the frame shows at once — it used to seek a hidden copy read through our own
   *  server and draw a still on every move. Only 'Use this frame' draws the still, once. */
  const live = useRef<HTMLVideoElement | null>(null)
  const scrubTo = (at: number) => {
    const v = live.current
    if (v) {
      setScrub(cur => ({ at, still: cur?.still ?? '' }))
      const fast = (v as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek
      if (typeof fast === 'function') fast.call(v, at); else v.currentTime = at
      return
    }
    scrubWant.current = at
    if (scrubRun.current) return
    scrubRun.current = true
    void (async () => {
      const el = video.current
      while (el && scrubWant.current !== null) {
        const want = scrubWant.current
        scrubWant.current = null
        try { await seek(el, want); setScrub({ at: want, still: draw(el, 180) }) } catch { break }
      }
      scrubRun.current = false
    })()
  }

  const useFrame = async (at: number) => {
    const el = video.current
    if (!el) return
    taking.current = true
    setBusy('Saving the cover')
    setProblem(null)
    try {
      await seek(el, at)
      const canvas = document.createElement('canvas')
      canvas.width = el.videoWidth || 1080
      canvas.height = el.videoHeight || 1920
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('This browser could not take a still from the video')
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.92))
      if (!blob) throw new Error('The cover picture could not be written out')
      const url = await send(new File([blob], `cover-${Math.round(at * 10)}.jpg`, { type: 'image/jpeg' }))
      pick(url)
      setMode('closed')
    } catch (e) {
      setProblem(words(e))
    } finally {
      taking.current = false
      setBusy(null)
    }
  }

  const usePicture = async (f: File | null | undefined) => {
    if (!f) return
    const wrong = coverProblems({ name: f.name, size: f.size }, takers)
    if (wrong.length) { setProblem(wrong.join(' ')); return }
    setBusy('Uploading the cover')
    setProblem(null)
    try {
      pick(await send(f))
      setMode('closed')
    } catch (e) {
      setProblem(words(e))
    } finally {
      setBusy(null)
      if (file.current) file.current.value = ''
    }
  }

  if (takers.length === 0) return null

  return (
    <div className="flex flex-col gap-2 rounded-inner border border-border p-3">
      <div className="flex items-center gap-3">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt="The cover" className="h-[70px] w-[40px] shrink-0 rounded-tile object-cover bg-foreground/[0.06]" />
        ) : (
          <span className="flex h-[70px] w-[40px] shrink-0 items-center justify-center rounded-tile bg-foreground/[0.06] text-muted-foreground">
            <ImageIcon className="h-4 w-4" strokeWidth={1.6} aria-hidden />
          </span>
        )}
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="text-[13px] font-semibold">Cover</span>
          <span className="text-[12px] text-muted-foreground">
            {current
              ? current.source === 'editor' ? 'From the video editor.' : 'Chosen here.'
              : 'None chosen — each network picks a frame itself.'}
            {' '}The picture people see before they press play.
          </span>
          <span className="mt-0.5 flex items-center gap-1">
            {takers.map(p => <PlatformIcon key={p} platform={p} size={14} className="rounded-full" />)}
          </span>
        </span>
      </div>

      {perChannel && perChannel.length > 0 && (
        <ul className="flex flex-wrap gap-3" data-cover-per-channel aria-label="The cover each channel shows">
          {perChannel.map(c => (
            <li key={c.id} className="flex flex-col items-center gap-1">
              {c.url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={c.url} alt={`${c.platform} cover`} className="h-[96px] w-[54px] rounded-tile border border-border object-cover" />
                : <span className="flex h-[96px] w-[54px] items-center justify-center rounded-tile border border-dashed border-border px-1 text-center text-[10px] leading-tight text-muted-foreground">its own frame</span>}
              <span className="flex items-center gap-1 text-[11px] font-semibold"><PlatformIcon platform={c.platform} size={12} className="rounded-full" />{c.name ?? c.platform}</span>
            </li>
          ))}
        </ul>
      )}
      {!locked && coverChannels.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" data-cover-targets>
          <span className="text-[12px] font-semibold text-muted-foreground">Apply to</span>
          {coverChannels.map(c => {
            const on = ticked.includes(c.id)
            return (
              <button key={c.id} type="button" aria-pressed={on}
                onClick={() => setTargets(on ? ticked.filter(x => x !== c.id) : [...ticked, c.id])}
                className={cn('flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold',
                  on ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:bg-muted')}>
                <PlatformIcon platform={c.platform} size={14} className="rounded-full" />
                {c.name ?? c.platform}
              </button>
            )
          })}
          {ticked.length !== coverChannels.length && (
            <button type="button" onClick={() => setTargets(null)} className="min-h-9 rounded-full px-2 text-[12px] font-semibold text-accent-blue-deep hover:underline">Same for all</button>
          )}
        </div>
      )}
      {saveWords && !locked && <p className="text-[12px] text-muted-foreground">{saveWords}</p>}
      {!locked && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setMode(m => (m === 'frames' ? 'closed' : 'frames'))}
            className={cn(
              'min-h-11 rounded-full border border-border px-3 text-[12px] font-semibold hover:bg-muted disabled:opacity-50',
              mode === 'frames' && 'bg-foreground text-background hover:bg-foreground',
            )}
          >
            Choose a frame
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => file.current?.click()}
            className="flex min-h-11 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-semibold hover:bg-muted disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Upload a picture
          </button>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={e => void usePicture(e.target.files?.[0])}
          />
          {current?.source === 'window' && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => { pick(null); setMode('closed') }}
              className="flex min-h-11 items-center gap-1 rounded-full px-3 text-[12px] font-semibold text-muted-foreground hover:bg-muted"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Remove
            </button>
          )}
        </div>
      )}

      {mode === 'frames' && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {frames.map(f => (
            <button
              key={f.at}
              type="button"
              disabled={busy !== null && busy !== 'Reading the video'}
              onClick={() => void useFrame(f.at)}
              title={`${f.at}s`}
              className="shrink-0 overflow-hidden rounded-tile border border-border hover:outline hover:outline-2 hover:outline-accent-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.still} alt={`Frame at ${f.at} seconds`} className="h-[90px] w-auto" />
            </button>
          ))}
          {frames.length === 0 && !problem && (
            <span className="text-[12px] text-muted-foreground">{busy ?? 'Reading the video'}…</span>
          )}
        </div>
      )}

      {mode === 'frames' && duration > 0 && (
        // BIG, WITH THE CONTROLS BESIDE IT (the owner, 2 Nov 2026: 'can the frame picker be bigger and next to it left … its so small')
        <div className="flex flex-col gap-3 rounded-inner border border-border p-3 sm:flex-row sm:items-start" data-cover-scrub>
          <video ref={live} src={openSrc || playable(videoUrl)} muted playsInline preload="auto" aria-label="The frame at the slider"
            className="mx-auto h-[420px] max-h-[60vh] w-auto shrink-0 rounded-inner border border-border bg-black sm:mx-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold">Scroll through the clip</span>
              <input type="range" min={0} max={Math.max(0.1, Math.round(duration * 10) / 10)} step={0.1} value={scrub?.at ?? 0}
                onChange={e => scrubTo(Number(e.target.value))} aria-label="Scroll through the clip" className="h-8 w-full accent-[var(--dbx-blue)]" />
              <span className="text-[12px] tabular-nums text-muted-foreground">{(scrub?.at ?? 0).toFixed(1)}s of {duration.toFixed(1)}s</span>
            </label>
            <button type="button" disabled={!scrub || (busy !== null && busy !== 'Reading the video')} onClick={() => scrub && void useFrame(scrub.at)}
              className="min-h-11 w-fit rounded-full bg-foreground px-5 text-[13px] font-semibold text-background hover:bg-foreground/90 disabled:opacity-50">
              {scrub ? `Use this frame · ${scrub.at.toFixed(1)}s` : 'Move the slider to pick a frame'}
            </button>
          </div>
        </div>
      )}

      {savedNote && !busy && <p role="status" className="text-[12px] font-semibold text-accent-green-deep" data-cover-saved>✓ {savedNote}</p>}
      {/* SAID WHEREVER THE PERSON IS LOOKING: choosing a frame used to show nothing at all while it saved */}
      {saving
        ? <p role="status" className="text-[12px] font-semibold text-accent-blue-deep" data-cover-saving>{busy}… wait for the tick before you save or schedule.</p>
        : busy && mode !== 'frames' && <p role="status" className="text-[12px] text-muted-foreground">{busy}…</p>}
      {/* the readable red, and said out loud: an upload that was refused has
          to reach somebody who is not looking at this corner of the panel */}
      {problem && <p role="alert" className="text-[12px] font-medium text-accent-red-deep">{problem}</p>}

      <p className="text-[12px] leading-snug text-muted-foreground">
        {takers.map(p => COVER_RULES[p].note).join(' ')}
      </p>
    </div>
  )
}

/* ── helpers ── */

/** Move the hidden player to a moment. It NEVER waits for ever: a read that stalls used to leave 'Saving the cover'
 *  on screen with every button off until the page was refreshed (Karly, 17 Dec 2026). */
function seek(el: HTMLVideoElement, at: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const off = () => { el.removeEventListener('seeked', done); el.removeEventListener('error', bad); clearTimeout(timer) }
    // a 'seeked' left over from a move that was replaced is not this one: the player is still moving, so keep waiting
    const done = () => { if (el.seeking) return; off(); resolve() }
    const bad = () => { off(); reject(new Error('The video could not be read')) }
    const timer = setTimeout(() => { off(); reject(new Error('The video took too long to answer. Try again, or upload a picture instead.')) }, FRAME_WAIT_MS)
    el.addEventListener('seeked', done)
    el.addEventListener('error', bad)
    el.currentTime = at
  })
}

/** a small still for the strip, as a data URL */
function draw(el: HTMLVideoElement, height: number): string {
  const scale = height / (el.videoHeight || height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round((el.videoWidth || height) * scale))
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser could not take a still from the video')
  ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.8)
}

async function send(f: File): Promise<string> {
  const { done } = uploadFiles([f], { group: `cover:${Date.now()}`, purpose: 'social' })
  const url = (await withTimeout(done, SAVE_WAIT_MS * 3, 'The cover upload'))[0]?.url ?? null
  if (!url) throw new Error('The cover picture did not finish uploading')
  return url
}

function words(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return /taint|SecurityError|cross-origin/i.test(m)
    ? 'A frame cannot be taken here — the place the video is stored will not let the page read it. Upload a picture instead.'
    : m || 'That did not work. Try again.'
}
