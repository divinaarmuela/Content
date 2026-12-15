'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { EyeOff, Eye, Heart, ImagePlus, MessageCircle, Send, Trash2, Video, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import TickBox from '../ui/TickBox'
import PlatformIcon from '../social/PlatformIcon'
import { useRole } from '../useRole'
import { uploadMedia } from '../uploadMedia'
import {
  CAPTION_MAX, COMMENT_REPLY_MAX, PHOTO_TITLE_MAX, PRIVACY_WORDS, SAMPLE_NOTE, TIKTOK_SAMPLE, applySampleComment, validateTikTokPublish,
  type CommentAction, type PrivacyLevel, type Promotion, type PublishStatus, type TikTokComment, type TikTokPost, type TikTokProfile,
  type TikTokPublishRequest, type TikTokSettings,
} from '@/app/lib/tiktok-core'

/**
 * TIKTOK, DIRECT — the card on a client's Social tab (15 Dec 2026; the owner: "like how we have done for Meta").
 * Connect the client's TikTok account straight with TikTok, then three screens: Publish, Insights, Comments. It sits
 * beside Zernio and changes nothing about how a client's posts go out today.
 *
 * SAMPLE DATA. TikTok gives no access until it has approved the app, so until then a super admin can open the three
 * screens on sample data. In that mode nothing is read from or sent to TikTok or saved anywhere, and every screen
 * says so (`SAMPLE_NOTE`).
 */

type Connection = { username: string | null; display_name: string | null; avatar_url: string | null; connected_at: string; last_error: string | null }
type State = { configured: boolean; reason: string | null; connection: Connection | null; live: { id: string; line: string; at: string }[] } | { error: string }
type Tab = 'publish' | 'insights' | 'comments'

const when = (t: string | null) => (t ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' }) : '')
const count = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-AU'))

export default function TikTokDirect({ clientId }: { clientId: string }) {
  const { can } = useRole()
  const superAdmin = can('super_admin')
  const mayConnect = can('account_manager')
  const [state, setState] = useState<State | null>(null)
  const [sample, setSample] = useState(false)
  const [tab, setTab] = useState<Tab>('publish')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/tiktok?clientId=${encodeURIComponent(clientId)}`)
      const json = await res.json().catch(() => ({}))
      setState(res.ok ? json as State : { error: (json as { error?: string }).error ?? 'Could not load' })
    } catch { setState({ error: 'Could not reach the server' }) }
  }, [clientId])

  useEffect(() => { if (mayConnect) void load() }, [mayConnect, load])

  // back from TikTok's permission screen
  useEffect(() => {
    if (!mayConnect) return
    const params = new URLSearchParams(window.location.search)
    const result = params.get('tiktok')
    if (!result) return
    if (result === 'connected') toast.success('TikTok is connected')
    else if (result === 'denied') toast.error('Connect was cancelled')
    else toast.error(`Connect failed: ${params.get('reason') ?? 'unknown reason'}`)
    for (const k of ['tiktok', 'reason']) params.delete(k)
    const qs = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''))
  }, [mayConnect])

  if (!mayConnect) return null

  const disconnect = async () => {
    if (!confirm('Disconnect TikTok from this client?')) return
    setBusy(true)
    try {
      const res = await fetch('/api/tiktok', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, action: 'disconnect' }) })
      const json = await res.json().catch(() => ({})) as { error?: string; revoked?: boolean }
      if (res.ok) toast.success(json.revoked ? 'Disconnected, and TikTok has removed our access' : 'Disconnected here. Remove MD App in the TikTok app too, under Settings and privacy.')
      else toast.error(json.error ?? 'That did not work')
    } finally { setBusy(false); void load() }
  }

  const loaded = state && !('error' in state) ? state : null
  // UNTIL TIKTOK HAS APPROVED THE APP the card is a super admin's to look at: for everyone else it would be a box on
  // every client's page that can do nothing yet.
  if (loaded && !loaded.configured && !loaded.connection && !superAdmin) return null
  const connected = !!loaded?.connection
  const showTabs = connected || sample
  const handle = sample ? TIKTOK_SAMPLE.account.username : loaded?.connection?.username ?? null

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4" data-tiktok-card>
      <div className="flex items-start gap-3">
        <PlatformIcon platform="tiktok" size={22} />
        <div className="min-w-0">
          <h2 className="text-base font-semibold">TikTok</h2>
          <p className="text-sm text-muted-foreground">Connect this client&apos;s TikTok account to publish, read results and answer comments.</p>
        </div>
      </div>

      {!state ? <p className="text-sm text-muted-foreground">Loading…</p>
        : 'error' in state ? <p className="text-sm text-destructive">{state.error}</p>
        : (
          <>
            {!state.configured && !sample && <p className="text-sm text-muted-foreground" data-tiktok-not-ready>{state.reason}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {state.configured && (
                <Button asChild size="sm">
                  <a href={`/api/tiktok/connect?clientId=${encodeURIComponent(clientId)}`}>{connected ? 'Connect again' : 'Connect with TikTok'}</a>
                </Button>
              )}
              {connected && superAdmin && <Button size="sm" variant="outline" disabled={busy} onClick={() => void disconnect()}>Disconnect</Button>}
              {/* sample data: only while there is no real connection to show, and only for a super admin */}
              {!connected && superAdmin && (
                <Button size="sm" variant="outline" data-tiktok-sample onClick={() => setSample(s => !s)}>
                  {sample ? 'Close the sample' : 'See how it works, with sample data'}
                </Button>
              )}
            </div>

            {sample && <p role="note" data-tiktok-sample-note className="rounded-md border border-amber-400/60 bg-amber-100/60 px-3 py-2 text-[13px] font-medium text-amber-950 dark:bg-amber-400/10 dark:text-amber-200">{SAMPLE_NOTE}</p>}

            {connected && !sample && (
              <p className="text-sm">
                Connected{handle ? ` · @${handle}` : ''}
                <span className="text-muted-foreground"> · since {when(state.connection!.connected_at)}</span>
              </p>
            )}
            {connected && !sample && state.connection!.last_error && <p className="text-[13px] text-destructive">{state.connection!.last_error}</p>}

            {connected && !sample && state.live.length > 0 && (
              <ul className="space-y-0.5 rounded-md border border-border p-3 text-[13px]" data-tiktok-live>
                <li className="font-medium">Latest from TikTok</li>
                {state.live.slice(0, 4).map(l => <li key={l.id} className="text-muted-foreground">{l.line} <span className="opacity-70">{when(l.at)}</span></li>)}
              </ul>
            )}

            {showTabs && (
              <div className="space-y-3">
                <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border">
                  {([['publish', 'Publish'], ['insights', 'Insights'], ['comments', 'Comments']] as const).map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)}
                      className={`-mb-px min-h-11 shrink-0 border-b-2 px-4 text-[14px] font-medium transition-colors ${tab === k ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                {tab === 'publish' && <PublishTab clientId={clientId} sample={sample} handle={handle} />}
                {tab === 'insights' && <InsightsTab clientId={clientId} sample={sample} />}
                {tab === 'comments' && <CommentsTab clientId={clientId} sample={sample} />}
              </div>
            )}
          </>
        )}
    </section>
  )
}

/* ── Publish ──────────────────────────────────────────────────────────── */

const PROMOTION_WORDS: Record<Promotion, string> = { none: 'No', own_brand: 'Yes, my own business', paid_partnership: 'Yes, a paid partnership' }
const pill = (on: boolean) => `min-h-10 rounded-full border px-3.5 text-[13px] font-semibold ${on ? 'border-foreground bg-foreground text-background' : 'border-border bg-surface hover:bg-muted'}`

function PublishTab({ clientId, sample, handle }: { clientId: string; sample: boolean; handle: string | null }) {
  const [kind, setKind] = useState<'video' | 'photo'>('video')
  const [media, setMedia] = useState<{ url: string; preview: string }[]>([])
  const [cover, setCover] = useState(0)
  const [title, setTitle] = useState('')
  const [caption, setCaption] = useState('')
  const [privacy, setPrivacy] = useState<PrivacyLevel | null>(null) // no default: the person chooses who sees it
  const [promotion, setPromotion] = useState<Promotion>('none')
  const [comments, setComments] = useState(false)
  const [duet, setDuet] = useState(false)
  const [stitch, setStitch] = useState(false)
  const [draft, setDraft] = useState(false)
  const [consent, setConsent] = useState(false)
  const [settings, setSettings] = useState<TikTokSettings | null>(sample ? TIKTOK_SAMPLE.settings : null)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState<PublishStatus | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // the account's own posting settings, read each time the tab opens
  useEffect(() => {
    if (sample) { setSettings(TIKTOK_SAMPLE.settings); setSettingsError(null); return }
    let alive = true
    setSettings(null); setSettingsError(null)
    void fetch(`/api/tiktok/publish?clientId=${encodeURIComponent(clientId)}`, { cache: 'no-store' })
      .then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) as { settings?: TikTokSettings; error?: string } }))
      .then(({ ok, j }) => { if (!alive) return; if (ok && j.settings) setSettings(j.settings); else setSettingsError(j.error ?? 'Could not read this account’s settings') })
      .catch(() => { if (alive) setSettingsError('Could not reach the server') })
    return () => { alive = false }
  }, [clientId, sample])

  const changeKind = (k: 'video' | 'photo') => { setKind(k); setMedia([]); setCover(0); setStatus(null) }

  const pick = async (files: FileList | null) => {
    const list = [...(files ?? [])]
    if (!list.length) return
    const wrong = list.find(f => (kind === 'video' ? !/^video\/(mp4|quicktime|webm)$/.test(f.type) : !/^image\/(jpeg|webp)$/.test(f.type)))
    if (wrong) { toast.error(kind === 'video' ? 'Use an .mp4, .mov or .webm video' : 'Use JPG or WebP pictures. Save PNG pictures as JPG first.'); return }
    setUploading(true)
    try {
      const added: { url: string; preview: string }[] = []
      for (const f of list) {
        // sample data: the file stays in this browser — nothing is uploaded
        if (sample) { const local = URL.createObjectURL(f); added.push({ url: `https://sample.invalid/${encodeURIComponent(f.name)}`, preview: local }); continue }
        const up = await uploadMedia(f, { purpose: 'production' })
        added.push({ url: up.url, preview: up.url })
      }
      setMedia(m => (kind === 'video' ? added.slice(0, 1) : [...m, ...added]))
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed') }
    finally { setUploading(false); if (file.current) file.current.value = '' }
  }

  const request: TikTokPublishRequest = kind === 'video'
    ? { kind: 'video', videoUrl: media[0]?.url ?? '', caption, promotion, allowComments: comments, allowDuet: duet, allowStitch: stitch, draft }
    : { kind: 'photo', photoUrls: media.map(m => m.url), coverIndex: cover, title, caption, privacy, promotion, allowComments: comments, draft }
  const problem = validateTikTokPublish(request, settings)

  const follow = (publishId: string, tries = 0) => {
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/tiktok/publish?clientId=${encodeURIComponent(clientId)}&publishId=${encodeURIComponent(publishId)}`, { cache: 'no-store' }).catch(() => null)
      const json = res ? await res.json().catch(() => ({})) as { status?: PublishStatus } : {}
      if (json.status) setStatus(json.status)
      const done = json.status && ['live', 'draft', 'failed'].includes(json.status.state)
      if (!done && tries < 40) follow(publishId, tries + 1)
    }, tries < 6 ? 5000 : 15000)
  }

  const post = async () => {
    if (problem) { toast.error(problem); return }
    if (!consent) { toast.error('Tick the box to confirm before posting.'); return }
    setSending(true); setStatus({ state: 'working', words: 'Sending to TikTok…', postIds: [], reason: null })
    try {
      if (sample) {
        // sample data: the same three steps a real post goes through, on a timer, with nothing sent
        timer.current = setTimeout(() => {
          setStatus({ state: 'working', words: 'Posted. TikTok is still checking it — it can take a few minutes to appear.', postIds: [], reason: null })
          timer.current = setTimeout(() => setStatus(draft
            ? { state: 'draft', words: 'Sent as a draft. It is waiting in the TikTok app’s inbox.', postIds: [], reason: null }
            : { state: 'live', words: 'It is live on TikTok.', postIds: ['sample'], reason: null }), 2500)
        }, 1500)
        return
      }
      const res = await fetch('/api/tiktok/publish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, post: request, consent: true }) })
      const json = await res.json().catch(() => ({})) as { publishId?: string; error?: string }
      if (!res.ok || !json.publishId) { setStatus({ state: 'failed', words: json.error ?? 'That did not work', postIds: [], reason: null }); return }
      setStatus({ state: 'working', words: 'TikTok has it. It can take a few minutes to appear.', postIds: [], reason: null })
      follow(json.publishId)
    } finally { setSending(false) }
  }

  const options = settings?.privacyOptions ?? []
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]" data-tiktok-publish>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="What kind of post">
          <button type="button" aria-pressed={kind === 'video'} onClick={() => changeKind('video')} className={pill(kind === 'video')}>Video</button>
          <button type="button" aria-pressed={kind === 'photo'} onClick={() => changeKind('photo')} className={pill(kind === 'photo')}>Photo post</button>
        </div>

        <input ref={file} type="file" hidden multiple={kind === 'photo'} accept={kind === 'video' ? 'video/mp4,video/quicktime,video/webm' : 'image/jpeg,image/webp'} onChange={e => void pick(e.target.files)} />
        <div className="flex flex-wrap items-center gap-2">
          {media.map((m, i) => (
            <div key={m.preview} className={`relative h-24 w-[72px] overflow-hidden rounded-md border ${kind === 'photo' && i === cover ? 'border-foreground ring-2 ring-foreground' : 'border-border'}`}>
              {kind === 'video'
                ? <video src={`${m.preview}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={m.preview} alt="" className="h-full w-full object-cover" />}
              {kind === 'photo' && (
                <button type="button" onClick={() => setCover(i)} className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-[10px] font-semibold text-white">{i === cover ? 'Cover' : 'Make cover'}</button>
              )}
              <button type="button" aria-label="Remove" onClick={() => { setMedia(list => list.filter((_, j) => j !== i)); setCover(0) }}
                className="absolute right-0.5 top-0.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          {(kind === 'photo' || media.length === 0) && (
            <button type="button" onClick={() => file.current?.click()} disabled={uploading}
              className="flex h-24 min-w-[132px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border px-3 text-muted-foreground hover:bg-muted">
              {kind === 'video' ? <Video className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
              <span className="text-[13px]">{uploading ? 'Uploading…' : kind === 'video' ? 'Choose a video' : media.length ? 'Add pictures' : 'Choose pictures'}</span>
            </button>
          )}
        </div>

        {kind === 'photo' && (
          <label className="block text-[13px] font-medium">Title
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={PHOTO_TITLE_MAX}
              className="mt-1 block h-11 w-full rounded-md border border-border bg-surface px-3 text-[14px] font-normal" />
            <span className="mt-0.5 block text-right text-[11px] font-normal text-muted-foreground">{title.length}/{PHOTO_TITLE_MAX}</span>
          </label>
        )}
        <label className="block text-[13px] font-medium">Caption
          <textarea value={caption} onChange={e => setCaption(e.target.value)} rows={4} maxLength={CAPTION_MAX}
            className="mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-[14px] font-normal" />
          <span className="mt-0.5 block text-right text-[11px] font-normal text-muted-foreground">{caption.length}/{CAPTION_MAX.toLocaleString('en-AU')}</span>
        </label>

        {settingsError && <p className="text-[13px] text-destructive">{settingsError}</p>}

        {kind === 'photo' && (
          <div className="space-y-1.5" role="group" aria-label="Who can see this post">
            <p className="text-[13px] font-medium">Who can see this post</p>
            {options.length === 0 ? <p className="text-[13px] text-muted-foreground">{settings ? 'This account gave no options.' : 'Reading this account’s options…'}</p> : (
              <div className="flex flex-wrap gap-1.5">
                {options.map(o => <button key={o} type="button" aria-pressed={privacy === o} disabled={draft} onClick={() => setPrivacy(o)} className={`${pill(privacy === o)} disabled:opacity-50`}>{PRIVACY_WORDS[o]}</button>)}
              </div>
            )}
          </div>
        )}
        {kind === 'video' && <p className="text-[13px] text-muted-foreground">A video posted from here goes to everyone, as TikTok publishes it publicly. Send it as a draft to choose in the TikTok app instead.</p>}

        <div className="space-y-2" role="group" aria-label="What people can do">
          <p className="text-[13px] font-medium">Allow</p>
          <AllowRow label="Comments" on={comments} set={setComments} off={settings?.commentsOff === true} disabled={draft} />
          {kind === 'video' && <AllowRow label="Duet" on={duet} set={setDuet} off={settings?.duetOff === true} disabled={draft} />}
          {kind === 'video' && <AllowRow label="Stitch" on={stitch} set={setStitch} off={settings?.stitchOff === true} disabled={draft} />}
        </div>

        <div className="space-y-1.5" role="group" aria-label="Is this a promotion">
          <p className="text-[13px] font-medium">Is this post promoting a business or a product?</p>
          <div className="flex flex-wrap gap-1.5">
            {(['none', 'own_brand', 'paid_partnership'] as const).map(p => <button key={p} type="button" aria-pressed={promotion === p} disabled={draft} onClick={() => setPromotion(p)} className={`${pill(promotion === p)} disabled:opacity-50`}>{PROMOTION_WORDS[p]}</button>)}
          </div>
          {promotion === 'own_brand' && <p className="text-[12px] text-muted-foreground">TikTok will label it &ldquo;Promotional content&rdquo;.</p>}
          {promotion === 'paid_partnership' && <p className="text-[12px] text-muted-foreground">TikTok will label it &ldquo;Paid partnership&rdquo;. It cannot be set to &ldquo;Only you&rdquo;.</p>}
        </div>

        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-[13px] font-medium">
          <TickBox checked={draft} onChange={setDraft} />
          <span>Send it as a draft to the TikTok app instead of posting</span>
        </label>

        <label className="flex min-h-11 cursor-pointer items-start gap-2 text-[13px]">
          <TickBox checked={consent} onChange={setConsent} className="mt-0.5" />
          <span>I confirm this is the client&apos;s own content, they have approved it, and I am posting it to {handle ? `@${handle}` : 'their account'} for them.</span>
        </label>

        {problem && media.length > 0 && <p className="text-[13px] text-destructive" role="alert">{problem}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={sending || uploading || !!problem || !consent} onClick={() => void post()}>
            <Send className="mr-1.5 h-4 w-4" />{draft ? 'Send as a draft' : 'Post to TikTok'}
          </Button>
          {status && (
            <p data-tiktok-status={status.state} className={`text-[13px] font-medium ${status.state === 'failed' ? 'text-destructive' : status.state === 'live' || status.state === 'draft' ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}>
              {status.words}
              {status.state === 'live' && !sample && handle && <> <a className="underline" href={`https://www.tiktok.com/@${handle}`} target="_blank" rel="noopener noreferrer">See it on TikTok</a></>}
            </p>
          )}
        </div>
      </div>

      {/* how it will read, before it is posted */}
      <aside className="space-y-2" aria-label="Preview">
        <p className="text-[13px] font-medium">Preview</p>
        <div className="mx-auto w-full max-w-[260px] overflow-hidden rounded-xl border border-border bg-black text-white">
          <div className="relative aspect-[9/16] w-full bg-neutral-900">
            {media[0]
              ? kind === 'video'
                ? <video src={media[0].preview} muted playsInline controls className="absolute inset-0 h-full w-full object-cover" />
                // eslint-disable-next-line @next/next/no-img-element
                : <img src={media[cover]?.preview ?? media[0].preview} alt="" className="absolute inset-0 h-full w-full object-cover" />
              : <p className="absolute inset-0 grid place-items-center px-4 text-center text-[12px] text-white/60">Choose {kind === 'video' ? 'a video' : 'pictures'} to see it here</p>}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 space-y-0.5 bg-gradient-to-t from-black/80 to-transparent p-3 text-[12px]">
              <p className="font-semibold">@{handle ?? 'account'}</p>
              {kind === 'photo' && title && <p className="font-semibold">{title}</p>}
              <p className="line-clamp-3 whitespace-pre-line break-words">{caption || 'The caption shows here.'}</p>
              {promotion !== 'none' && !draft && <p className="w-fit rounded bg-white/20 px-1.5 py-0.5 text-[10px]">{promotion === 'own_brand' ? 'Promotional content' : 'Paid partnership'}</p>}
            </div>
          </div>
        </div>
        {kind === 'photo' && media.length > 1 && <p className="text-center text-[12px] text-muted-foreground">{media.length} pictures · the cover is shown</p>}
      </aside>
    </div>
  )
}

function AllowRow({ label, on, set, off, disabled }: { label: string; on: boolean; set: (v: boolean) => void; off: boolean; disabled: boolean }) {
  return (
    <label className={`flex min-h-10 items-center gap-3 text-[13px] ${off || disabled ? 'opacity-60' : ''}`}>
      <Switch checked={on && !off} disabled={off || disabled} onCheckedChange={set} />
      <span>{label}{off ? ' · switched off for this account in TikTok' : ''}</span>
    </label>
  )
}

/* ── Insights ─────────────────────────────────────────────────────────── */

function useInsights(clientId: string, sample: boolean) {
  const [data, setData] = useState<{ profile: TikTokProfile; posts: TikTokPost[] } | null>(sample ? { profile: TIKTOK_SAMPLE.profile, posts: TIKTOK_SAMPLE.posts } : null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (sample) { setData({ profile: TIKTOK_SAMPLE.profile, posts: TIKTOK_SAMPLE.posts }); setError(null); return }
    let alive = true
    setData(null); setError(null)
    void fetch(`/api/tiktok/insights?clientId=${encodeURIComponent(clientId)}`, { cache: 'no-store' })
      .then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) as { profile?: TikTokProfile; posts?: TikTokPost[]; error?: string } }))
      .then(({ ok, j }) => { if (!alive) return; if (ok && j.profile) setData({ profile: j.profile, posts: j.posts ?? [] }); else setError(j.error ?? 'Could not read the results') })
      .catch(() => { if (alive) setError('Could not reach the server') })
    return () => { alive = false }
  }, [clientId, sample])
  return { data, error }
}

function InsightsTab({ clientId, sample }: { clientId: string; sample: boolean }) {
  const { data, error } = useInsights(clientId, sample)
  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!data) return <p className="text-sm text-muted-foreground">Reading the results from TikTok…</p>
  const p = data.profile
  const figures: [string, number | null][] = [
    ['Followers', p.followers], ['Likes, all time', p.totalLikes], ['Posts', p.videos],
    [`Video views, last ${p.period.days || 7} days`, p.period.videoViews], [`Profile views, last ${p.period.days || 7} days`, p.period.profileViews],
    [`Likes, last ${p.period.days || 7} days`, p.period.likes], [`Comments, last ${p.period.days || 7} days`, p.period.comments], [`Shares, last ${p.period.days || 7} days`, p.period.shares],
  ]
  return (
    <div className="space-y-4" data-tiktok-insights>
      <p className="text-sm font-medium">{p.displayName ?? p.username ?? 'TikTok account'}{p.username ? <span className="font-normal text-muted-foreground"> · @{p.username}</span> : null}</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {figures.map(([label, value]) => (
          <div key={label} className="rounded-md border border-border p-3">
            <dt className="text-[12px] text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{count(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[12px] text-muted-foreground">TikTok updates the daily figures a day or two behind.</p>
      <PostList posts={data.posts} />
    </div>
  )
}

function PostList({ posts, picked, onPick }: { posts: TikTokPost[]; picked?: string | null; onPick?: (id: string) => void }) {
  if (posts.length === 0) return <p className="text-sm text-muted-foreground">This account has no public posts yet.</p>
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
      {posts.map(post => {
        const body = (
          <>
            <span className="grid h-14 w-10 shrink-0 place-items-center overflow-hidden rounded bg-foreground/[0.08] text-[10px] text-muted-foreground">
              {post.thumbnailUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={post.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                : post.kind === 'photo' ? 'Photo' : 'Video'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1 text-[14px]">{post.caption || 'No caption'}</span>
              <span className="block text-[12px] text-muted-foreground">
                {when(post.postedAt)} · {count(post.views)} views · {count(post.likes)} likes · {count(post.comments)} comments · {count(post.shares)} shares
              </span>
            </span>
          </>
        )
        return (
          <li key={post.id}>
            {onPick
              ? <button type="button" aria-pressed={picked === post.id} onClick={() => onPick(post.id)} className={`flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left ${picked === post.id ? 'bg-muted' : 'hover:bg-muted/60'}`}>{body}</button>
              : <div className="flex items-center gap-3 px-3 py-2">{body}{post.shareUrl && <a href={post.shareUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[13px] font-semibold underline underline-offset-4">Open</a>}</div>}
          </li>
        )
      })}
    </ul>
  )
}

/* ── Comments ─────────────────────────────────────────────────────────── */

function CommentsTab({ clientId, sample }: { clientId: string; sample: boolean }) {
  const { data, error } = useInsights(clientId, sample)
  const [videoId, setVideoId] = useState<string | null>(null)
  const [list, setList] = useState<TikTokComment[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  // sample data: each post's comments as this browser has changed them
  const [sampleLists, setSampleLists] = useState(TIKTOK_SAMPLE.comments)

  useEffect(() => { if (!videoId && data?.posts[0]) setVideoId(data.posts[0].id) }, [data, videoId])

  const read = useCallback(async (id: string) => {
    if (sample) return
    setList(null); setListError(null)
    const res = await fetch(`/api/tiktok/comments?clientId=${encodeURIComponent(clientId)}&videoId=${encodeURIComponent(id)}`, { cache: 'no-store' }).catch(() => null)
    const json = res ? await res.json().catch(() => ({})) as { comments?: TikTokComment[]; error?: string } : {}
    if (res?.ok && json.comments) setList(json.comments); else setListError(json.error ?? 'Could not read the comments')
  }, [clientId, sample])
  useEffect(() => { if (videoId) void read(videoId) }, [videoId, read])

  const shown = sample ? (videoId ? sampleLists[videoId] ?? [] : []) : list

  const act = async (c: TikTokComment, action: CommentAction, text?: string) => {
    if (!videoId) return
    if (action === 'delete' && !confirm('Delete this comment?')) return
    setBusy(`${c.id}:${action}`)
    try {
      if (sample) {
        setSampleLists(all => ({ ...all, [videoId]: applySampleComment(all[videoId] ?? [], { action, commentId: c.id, text }, Date.now()) }))
      } else {
        const res = await fetch('/api/tiktok/comments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, action, videoId, commentId: c.id, text, ours: c.ours }) })
        const json = await res.json().catch(() => ({})) as { error?: string }
        if (!res.ok) { toast.error(json.error ?? 'That did not work'); return }
        await read(videoId)
      }
      if (action === 'reply') { setReply(''); setReplyTo(null); toast.success('Reply sent') }
    } finally { setBusy(null) }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (!data) return <p className="text-sm text-muted-foreground">Reading the posts from TikTok…</p>
  if (data.posts.length === 0) return <p className="text-sm text-muted-foreground">This account has no public posts yet, so there are no comments to answer.</p>

  const row = (c: TikTokComment, isReply: boolean) => (
    <li key={c.id} className={`space-y-1.5 px-3 py-2.5 ${isReply ? 'ml-6 border-l-2 border-border' : ''} ${c.hidden ? 'bg-muted/50' : ''}`} data-tiktok-comment={c.hidden ? 'hidden' : 'public'}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
        <span className="font-semibold">{c.displayName ?? c.username ?? 'Someone'}</span>
        {c.username && <span className="text-muted-foreground">@{c.username}</span>}
        <span className="text-muted-foreground">{when(c.at)}</span>
        {c.ours && <span className="rounded-full bg-foreground px-2 py-0.5 text-[10px] font-semibold text-background">This account</span>}
        {c.hidden && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-semibold text-black">Hidden</span>}
      </div>
      <p className="whitespace-pre-line break-words text-[14px]">{c.text}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {!isReply && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => { setReplyTo(replyTo === c.id ? null : c.id); setReply('') }}><MessageCircle className="mr-1 h-3.5 w-3.5" />Reply</Button>}
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act(c, c.likedByUs ? 'unlike' : 'like')}>
          <Heart className={`mr-1 h-3.5 w-3.5 ${c.likedByUs ? 'fill-current' : ''}`} />{c.likedByUs ? 'Liked' : 'Like'}{c.likes ? ` · ${c.likes}` : ''}
        </Button>
        {/* TikTok lets an account delete its own comments only — anybody else's can be hidden */}
        {c.ours
          ? <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act(c, 'delete')}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete</Button>
          : <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void act(c, c.hidden ? 'unhide' : 'hide')}>
              {c.hidden ? <><Eye className="mr-1 h-3.5 w-3.5" />Show</> : <><EyeOff className="mr-1 h-3.5 w-3.5" />Hide</>}
            </Button>}
      </div>
      {replyTo === c.id && (
        <div className="space-y-1.5 pt-1">
          <textarea autoFocus value={reply} onChange={e => setReply(e.target.value)} rows={2} maxLength={COMMENT_REPLY_MAX} aria-label="Your reply"
            className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-[14px]" />
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!!busy || !reply.trim()} onClick={() => void act(c, 'reply', reply)}>Send reply</Button>
            <Button size="sm" variant="ghost" onClick={() => setReplyTo(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </li>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]" data-tiktok-comments>
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium">Choose a post</p>
        <PostList posts={data.posts} picked={videoId} onPick={id => { setVideoId(id); setReplyTo(null) }} />
      </div>
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium">Comments</p>
        {listError ? <p className="text-sm text-destructive">{listError}</p>
          : !shown ? <p className="text-sm text-muted-foreground">Reading the comments…</p>
          : shown.length === 0 ? <p className="text-sm text-muted-foreground">No comments on this post yet.</p>
          : <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">{shown.flatMap(c => [row(c, false), ...c.replies.map(r => row(r, true))])}</ul>}
      </div>
    </div>
  )
}
