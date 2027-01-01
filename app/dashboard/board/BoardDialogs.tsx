'use client'

import { useEffect, useRef, useState, useMemo } from 'react'
import { NETWORK_LABEL } from '../../lib/publish-core'
import BrandCard from '../production/BrandCard'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PRIORITIES, PRIORITY_LABELS, type Priority } from '../../lib/priority-core'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { useTable } from '@/lib/db-client'
import type { TeamUser } from '@/lib/db-types'
import {
  SCHEDULING_HAND_TO_ORDER, briefAfterHandover, handToGroups, personLabel, whoMakesIt, type HandTo,
} from '../../lib/hand-over-core'
import { roleLabel } from '../../lib/identity-core'
import { linkKindOf } from '../../lib/card-link-core'
import { handoverNotice, partApproved, partHandedWords } from '../../lib/post-batch-core'
import { contactIdOf, ownerChoices } from '../../lib/account-owner-core'
import { findKindByName, kindIdForContentType, normaliseKindName } from '../../lib/work-kinds-core'
import { canReadClientComments } from '../../lib/comment-access-core'
import { friendlyError } from '../../lib/support-core'
import type { BoardViewCard, BoardViewer } from '../../lib/board-view-core'
import { uploadFiles } from '../uploadQueue'
import { UploadRows, useUploadGroup } from '../UploadRows'
import { assetIdOf, currentFiles, needsAdoption } from '../../lib/final-files-core'
import { versionLabel } from '../../lib/edit-round-core'
import { clipApprovalsOf } from '../../lib/clip-approvals-core'

/**
 * THE FEW THINGS A CARD ASKS FOR.
 *
 * Every dialog here is one box and one button. The server decides whether
 * the person may do it — these only collect the words the route needs and
 * say what happened. Nothing here touches Google Drive: a pasted link is a
 * link (CLAUDE.md trap 13).
 */

export type KindRow = { id: string; name: string; slug: string; color?: string; active?: boolean }

const field = 'h-11 rounded-full border-border bg-surface px-4'
const primary = 'h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90'
const quiet = 'h-11 rounded-full border-border bg-surface px-5 text-[14px] font-semibold'

async function readError(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => ({})) as { error?: string }
  return friendlyError(body.error ?? fallback, 'this page')
}

/** Paste where the work lives. The label is detected as they type. */
export function LinkDialog({ card, onClose, onSaved }: {
  card: BoardViewCard | null
  onClose: () => void
  onSaved?: () => void
}) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setUrl(card?.link_url ?? '') }, [card])
  const check = linkKindOf(url)

  const save = async () => {
    if (!card || !check.ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/production/items/${card.id}/link`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
      })
      if (!res.ok) throw new Error(await readError(res, 'Could not save the link'))
      const json = await res.json() as { version?: number; already?: boolean }
      toast.success(json.already ? 'That link is already on the card' : `Link saved — version ${json.version ?? 1}`)
      onSaved?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the link')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!card) return
    setBusy(true)
    try {
      const res = await fetch(`/api/production/items/${card.id}/link`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await readError(res, 'Could not remove the link'))
      toast.success('Link removed')
      onSaved?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove the link')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={card !== null} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{card?.link_url ? 'Change the source working folder' : 'Source working folder'}</DialogTitle>
          <DialogDescription>
            Paste the Google Drive or Dropbox folder the scheduler posts from.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="card-link">Link</Label>
          <Input id="card-link" value={url} onChange={e => setUrl(e.target.value)}
            placeholder="https://drive.google.com/…" className={field} autoFocus
            onKeyDown={e => { if (e.key === 'Enter') void save() }} />
          <p className="text-[13px] text-muted-foreground">
            {url.trim() === '' ? 'Drive and Dropbox links are labelled for you.' : check.ok ? `This is a ${check.label} link.` : check.reason}
          </p>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {card?.link_url ? (
            <Button variant="outline" disabled={busy} onClick={remove} className={quiet}>Remove link</Button>
          ) : <span />}
          <Button disabled={busy || !check.ok} onClick={save} className={primary}>
            {busy ? 'Saving…' : 'Save link'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Turn a typed kind into a `work_kinds` id — adopting the one that exists,
 *  or creating it. The route decides; this is the one call. */
export async function adoptKind(name: string, kinds: readonly KindRow[]): Promise<KindRow> {
  const tidy = normaliseKindName(name)
  const existing = findKindByName(kinds, tidy)
  if (existing && existing.active !== false) return existing
  const res = await fetch('/api/production/work-kinds/adopt', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: tidy }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Could not save that kind of work'))
  const json = await res.json() as { kind: KindRow; created?: boolean }
  return json.kind
}

/** A free-text box with the kinds so far as suggestions. */
export function KindInput({ id, value, onChange, kinds, autoFocus }: {
  id: string
  value: string
  onChange: (v: string) => void
  kinds: readonly KindRow[]
  autoFocus?: boolean
}) {
  const listId = `${id}-kinds`
  return (
    <>
      <Input id={id} list={listId} value={value} onChange={e => onChange(e.target.value)}
        placeholder="Reel, media, copy — or type a new one" className={field} autoFocus={autoFocus} />
      <datalist id={listId}>
        {kinds.filter(k => k.active !== false).map(k => <option key={k.id} value={k.name} />)}
      </datalist>
    </>
  )
}

/** Change what kind of work a card is. A kind that does not exist is created. */
export function KindDialog({ card, kinds, onClose, onSaved }: {
  card: (BoardViewCard & { work_kinds?: { name: string } | null }) | null
  kinds: readonly KindRow[]
  onClose: () => void
  onSaved?: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setName(card?.work_kinds?.name ?? '') }, [card])

  const save = async () => {
    if (!card || !normaliseKindName(name)) return
    setBusy(true)
    try {
      const kind = await adoptKind(name, kinds)
      const res = await fetch(`/api/production/items/${card.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ work_kind_id: kind.id }),
      })
      if (!res.ok) throw new Error(await readError(res, 'Could not change the kind'))
      toast.success(`Now "${kind.name}"`)
      onSaved?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not change the kind')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={card !== null} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kind of work</DialogTitle>
          <DialogDescription>Type anything. A new word is kept for next time.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="card-kind">Kind</Label>
          <KindInput id="card-kind" value={name} onChange={setName} kinds={kinds} autoFocus />
        </div>
        <DialogFooter>
          <Button disabled={busy || !normaliseKindName(name)} onClick={save} className={primary}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type ClientComment = { id: string; created_at: string; body: string; author_name: string | null; file_name?: string | null }
/** a client's note as the send-back carries it: the file it was left on, then their words */
const clientLine = (c: ClientComment) => (c.file_name ? `On ${c.file_name}: ${c.body.trim()}` : c.body.trim())

/**
 * Send a card back with what needs changing. The client's own words are
 * shown to the manager and pre-filled, editable; the assignee gets the
 * manager's words, by bell and email, from the route.
 */
export function SendBackDialog({ card, viewer, onClose, onSent }: {
  card: BoardViewCard | null
  viewer: BoardViewer
  onClose: () => void
  onSent?: () => void
}) {
  const [note, setNote] = useState('')
  const [clientWords, setClientWords] = useState<ClientComment[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setNote('')
    setClientWords([])
    if (!card || !canReadClientComments(viewer.role)) return
    let cancelled = false
    fetch(`/api/production/items/${card.id}/client-comments`)
      .then(r => (r.ok ? r.json() : { comments: [] }))
      .then((json: { comments?: ClientComment[]; change_note_at?: string | null }) => {
        if (cancelled) return
        // ONLY WHAT THEY SAID SINCE THE LAST SEND-BACK (1 Oct 2026, the walk: the popup listed the notes on Version 1,
        // already answered by Version 2, above the one new note) — the rest is in the card's Comments
        const since = json.change_note_at ?? ''
        const words = (json.comments ?? []).filter(c => c.body?.trim() && String(c.created_at ?? '') > since)
        setClientWords(words)
        // what they asked for this time, as the start of the note
        if (words.length) setNote(words.map(clientLine).join('\n'))
      })
      .catch(() => { /* the box still works without them */ })
    return () => { cancelled = true }
  }, [card, viewer.role])

  // WHICH ASSETS NEED CHANGING (22 Sep 2026; final-files-core.ts). The card's files as they stand; the ones
  // the client approved are shown approved and start unticked, the rest start ticked when anything was approved
  const [adopted, setAdopted] = useState<unknown[] | null>(null)
  useEffect(() => {
    setAdopted(null)
    if (!card || !needsAdoption(card as never)) return
    let gone = false
    fetch(`/api/production/items/${card.id}/adopt-clips`, { method: 'POST' }).then(r => (r.ok ? r.json() : null)).then((j: { files?: unknown[] } | null) => { if (!gone && j?.files) setAdopted(j.files) }).catch(() => {})
    return () => { gone = true }
  }, [card])
  const assets = useMemo(() => (card ? currentFiles({ final_files: adopted ?? (card as { final_files?: unknown }).final_files }).filter(f => !f.retired_round) : []), [card, adopted])
  const approved = useMemo(() => new Set(card ? clipApprovalsOf(card as never).map(a => a.file_id) : []), [card])
  const [picked, setPicked] = useState<Record<string, string | undefined>>({})
  useEffect(() => {
    const someApproved = assets.some(f => approved.has(f.id))
    setPicked(Object.fromEntries(assets.filter(f => someApproved && !approved.has(f.id)).map(f => [assetIdOf(f), ''])))
  }, [assets, approved])
  const named = Object.keys(picked).filter(k => picked[k] !== undefined)
  const canSend = note.trim() !== ''

  const send = async () => {
    if (!card || !canSend) return
    setBusy(true)
    try {
      const res = await fetch(`/api/production/items/${card.id}/send-back`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // THE WHOLE CARD GOES BACK (the owner, 30 Sep 2026: "no option, we can just send it back") — the editor hands
        // the Drive link in again and the whole folder is the next cut; nothing is ticked, nothing is left behind
        body: JSON.stringify({ note, assets: [] }),
      })
      if (!res.ok) throw new Error(await readError(res, 'Could not send it back'))
      const json = await res.json() as { notified?: { name: string } | null }
      toast.success(json.notified ? `Sent back — ${json.notified.name} has been told what to change` : 'Sent back for changes')
      onSent?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send it back')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={card !== null} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send back for changes</DialogTitle>
          <DialogDescription>
            Say what needs changing. The person on this card is told, in your words.
          </DialogDescription>
        </DialogHeader>
        {clientWords.length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-inner bg-paper p-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.02em] text-muted-foreground">The client said</span>
            {clientWords.slice(-3).map(c => (
              <p key={c.id} className="text-[14px]">{clientLine(c)}</p>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="send-back-note">What needs changing</Label>
          <Textarea id="send-back-note" value={note} onChange={e => setNote(e.target.value)}
            rows={4} autoFocus className="rounded-inner border-border bg-surface" />
        </div>
        <DialogFooter>
          <Button disabled={busy || !canSend} onClick={send} className={primary}>
            {busy ? 'Sending…' : 'Send back'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * HAND TO… — giving a card to somebody on purpose.
 *
 * Changing the Who dropdown moves a card silently. This is the deliberate
 * act: pick the person, say what you want them to do, press one button. The
 * words are APPENDED to the card's "what needs doing" — never written over
 * what is already there — so the person who takes it reads them on the board
 * card, in the side panel and in the email, without anybody having to repeat
 * themselves.
 *
 * The picker is everyone who can carry a card, grouped by what they do, with
 * the role beside the name: a scheduler is an ordinary choice here, which is
 * how work reaches the Scheduler page. It opens on nobody, so nothing is
 * handed over by an accidental press of Enter.
 *
 * One PATCH: `owner_id` and the new `brief` together, with `hand_over`
 * telling the route this was a handover, so the receiver hears about it in
 * those words rather than getting the ordinary "assigned to you".
 */
export function HandToDialog({ card, viewer, viewerName, onClose, onHanded, approve = false }: {
  card: BoardViewCard | null
  viewer: BoardViewer
  /** the card is not approved yet: this hand-over approves it and lands it
   *  in the scheduler's Draft in one move — never through Ready to post
   *  (the owner, 15 Sep 2026) */
  approve?: boolean
  /** the person handing it over, as the note will sign it */
  viewerName?: string | null
  onClose: () => void
  onHanded?: () => void
}) {
  const open = card !== null
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  // SOME APPROVED, NOT ALL (31 Dec 2026): only the approved ones go, unless the person says the client approved the lot
  const part = useMemo(() => partApproved(card as never), [card])
  const [all, setAll] = useState(false)
  const some = part !== null && !all
  // the people who can carry a card, live off the same table the pages read.
  // Only while the dialog is open: a listener nobody is looking at is cost
  // without a reader.
  const { rows: team } = useTable<TeamUser>('team_users', { enabled: open })

  // NO "DRIVE FOLDER THEY POST FROM" any more (the owner, 1 Oct 2026): the approved files are on the
  // card, and the hand-over makes the scheduler's draft posts out of them — one per file
  // a live update of the same card (one more video approved) never clears what was picked
  const cardId = card?.id ?? null
  useEffect(() => { setTo(''); setNote(''); setAll(false) }, [cardId])

  // A CARD IS HANDED TO A SCHEDULER (the owner, 14 Sep 2026: "the AM or
  // super admin hands over to a scheduler, who picks the files from the link
  // and uploads them for approval"): the picker offers the scheduler users
  const people: HandTo[] = team
    .filter(u => u.active_status !== false && (SCHEDULING_HAND_TO_ORDER as readonly string[]).includes(String(u.role)))
    .map(u => ({ id: u.id, name: u.name || u.email, email: u.email, role: u.role }))
  // schedulers first, then super admins, then account managers (19 Oct 2026)
  const groups = handToGroups(people, SCHEDULING_HAND_TO_ORDER)
  const chosen = people.find(p => p.id === to) ?? null

  const hand = async () => {
    if (!card || !chosen) return
    setBusy(true)
    try {
      // only the approved videos: the card, its editor and its place with the client stay as they are
      if (some) {
        const res = await fetch(`/api/production/items/${card.id}/handoff`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scheduler_ids: [chosen.id], only_approved: true, note: note.trim() }),
        })
        if (!res.ok) throw new Error(await readError(res, 'Could not hand them over'))
        const j = await res.json() as { posts?: number; post_problem?: string }
        if (j.post_problem) toast.error(`The posts could not be made: ${j.post_problem}`)
        else toast.success(partHandedWords(personLabel(chosen), j.posts ?? 0))
        onHanded?.()
        onClose()
        return
      }
      // APPROVE AND HAND, ONE ROUTE: the hand-over route performs the
      // approval (its history, the client's decision recorded) and lands the
      // card in this scheduler's Draft — it is never in Ready to post
      // what the hand-over made: how many draft posts — one per approved file (1 Oct 2026) — or why none
      const seatSaid: { problem: string | null; posts: number | null; inFolders: boolean } = { problem: null, posts: null, inFolders: false }
      const readSeat = async (seat: Response) => {
        const j = (await seat.json().catch(() => ({}))) as { post_problem?: string; posts?: number; in_folders?: boolean }
        seatSaid.problem = j.post_problem ?? null
        seatSaid.posts = typeof j.posts === 'number' ? j.posts : null
        seatSaid.inFolders = j.in_folders === true
      }
      if (approve) {
        const seat = await fetch(`/api/production/items/${card.id}/handoff`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scheduler_ids: [chosen.id], approve: true }),
        })
        if (!seat.ok) throw new Error(await readError(seat, 'Could not approve and hand it over'))
        await readSeat(seat)
      }
      const words = note.trim()
      const brief = briefAfterHandover(
        card.brief ?? null,
        personLabel({ name: viewerName ?? null }),
        words,
        new Date().toISOString(),
      )
      const res = await fetch(`/api/production/items/${card.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner_id: chosen.id,
          // no words typed is not an empty brief — the field is left alone
          ...(brief === null ? {} : { brief }),
          hand_over: words || true,
        }),
      })
      if (!res.ok) throw new Error(await readError(res, 'Could not hand it over'))
      // AN APPROVED CARD HANDED TO A SCHEDULER (15 Sep 2026: "it's the AM's
      // or super admin's duty to hand it over to a scheduler for posting"):
      // the posting seat is theirs and the card lands in their Draft, so they
      // work from the files — every card, not only an uploaded post. Before
      // approval the owner move above is the whole hand-over.
      if (!approve && (card.status === 'approved_for_scheduling' || card.status === 'scheduled')) {
        const seat = await fetch(`/api/production/items/${card.id}/handoff`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scheduler_ids: [chosen.id] }),
        })
        if (!seat.ok) throw new Error(await readError(seat, 'Could not hand the posting over'))
        await readSeat(seat)
      }
      // the hand-over makes the card's draft POSTS from the edit's files, on Post approval — one per
      // approved file (1 Oct 2026): "Handed to Test Scheduler — 8 draft posts on Post approval"
      if (seatSaid.problem) toast.error(`Handed to ${personLabel(chosen)}, but the posts could not be made: ${seatSaid.problem}`)
      else toast.success(handoverNotice(personLabel(chosen), approve || card.status === 'approved_for_scheduling' ? (seatSaid.posts ?? 0) : 0, seatSaid.inFolders))
      onHanded?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not hand it over')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{some ? 'Hand over the approved videos' : approve ? 'Approve and hand it over for posting' : 'Hand this to someone'}</DialogTitle>
          <DialogDescription>
            {some
              ? 'They get a draft post for each approved video on Post approval. The job stays with the client.'
              : approve
              ? 'The approval is logged and a draft post is made for each approved file, waiting for them on Post approval. Close this without picking anyone and nothing changes.'
              : 'They become the person on it, and they are told — with whatever you write here.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {part && (
            <fieldset className="flex flex-col gap-2" data-hand-part>
              <legend className="mb-2 text-[14px] font-medium">{part.approved.length} of {part.approved.length + part.waiting.length} videos are approved</legend>
              {[
                { on: false, title: `Only the ${part.approved.length} approved`, line: 'The rest go to the same person as the client approves them.' },
                { on: true, title: `All ${part.approved.length + part.waiting.length}`, line: `Only if the client also said yes to the other ${part.waiting.length}.` },
              ].map(o => (
                <label key={String(o.on)} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-[20px] border px-4 py-3 ${all === o.on ? 'border-foreground' : 'border-border'}`}>
                  <input type="radio" name="hand-part" className="mt-0.5 h-4 w-4 accent-foreground" checked={all === o.on} disabled={busy} onChange={() => setAll(o.on)} />
                  <span className="text-[14px]"><span className="block font-semibold">{o.title}</span><span className="block text-[13px] text-muted-foreground">{o.line}</span></span>
                </label>
              ))}
              <details className="text-[13px] text-muted-foreground">
                <summary className="min-h-8 cursor-pointer">Not approved yet ({part.waiting.length})</summary>
                <ul className="max-h-32 overflow-y-auto">{part.waiting.map(f => <li key={f.id} className="break-words">{f.name}</li>)}</ul>
              </details>
            </fieldset>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="hand-to-who">Who</Label>
            <Select value={to} onValueChange={v => v && setTo(v)}>
              <SelectTrigger id="hand-to-who" className={field}>
                <SelectValue placeholder="Pick a person" />
              </SelectTrigger>
              <SelectContent>
                {groups.map(g => (
                  <SelectGroup key={g.role}>
                    <SelectLabel>{g.label}</SelectLabel>
                    {g.people.map(p => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.id === viewer.id ? 'Me' : personLabel(p)} · {roleLabel(p.role)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            {groups.length === 0 && (
              <p className="text-[13px] text-muted-foreground">Nobody to hand it to yet.</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="hand-to-note">What you want them to do (optional)</Label>
            <Textarea id="hand-to-note" rows={4} value={note} onChange={e => setNote(e.target.value)}
              placeholder="What you want them to do — post one a day from Monday…"
              className="rounded-[20px] border-border bg-surface px-4 py-3" />
            <p className="text-[13px] text-muted-foreground">
              {some ? 'They read this in the email that tells them.' : 'This is added to “what needs doing” on the card. Nothing already there is replaced.'}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={busy || !chosen} onClick={hand} className={primary}>
            {busy ? (approve && !some ? 'Approving…' : 'Handing over…') : some ? `Hand over ${part.approved.length} approved` : (approve ? 'Approve and hand it over' : 'Hand it over')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export type ClientChoice = { id: string; name: string }
export type PersonChoice = { id: string; name: string; email: string; role?: string | null }

/**
 * A new card: one deliverable, one client, one link. Kind is free text.
 * Managers can hand it to somebody; everyone else makes it their own.
 */
export function NewCardDialog({ open, onOpenChange, clients, kinds, team, viewer, defaultClientId, onCreated, simple = false, forPosting = false, defaultKind, filesOnly = false }: {
  /** the Designer page (17 Sep 2026): every card it makes is this kind */
  defaultKind?: string
  /** the Designer page (17 Sep 2026): the files to work from go on with the
   *  card, whoever makes it, and there is no Drive folder line */
  filesOnly?: boolean
  open: boolean
  /** Post approval's New post for a manager (13 Sep 2026): no shoot
   *  question, "Hand to" instead of "Who", and the folder becomes the card's
   *  link so the scheduler sees "Folder to work from" */
  forPosting?: boolean
  /** the Editor page's popup: no "Kind of work" to pick — a card for an
   *  editor is a video edit, or graphics when the files are stills (the
   *  owner, 11 Sep 2026: "Kind of work, what's this") */
  simple?: boolean
  onOpenChange: (o: boolean) => void
  clients: readonly ClientChoice[]
  kinds: readonly KindRow[]
  team: readonly PersonChoice[]
  viewer: BoardViewer & { name?: string }
  defaultClientId?: string
  onCreated?: (id: string) => void
}) {
  const isManager = viewer.role === 'account_manager' || viewer.role === 'super_admin'
  // A POST IS HANDED TO A SCHEDULER (the owner, 14 Sep 2026: "the option
  // should be the scheduler users"): they pick the files from the folder
  // and upload them for approval. A card for editing can go to anyone.
  // the editors and designers first, then everyone else (17 Sep 2026)
  // …and a card for POSTING goes to a scheduler, a super admin or an account manager, in that order (19 Oct 2026)
  const handTo = forPosting
    ? handToGroups((team as HandTo[]).filter(p => (SCHEDULING_HAND_TO_ORDER as readonly string[]).includes(String(p.role))), SCHEDULING_HAND_TO_ORDER).flatMap(g => g.people)
    : whoMakesIt(team as HandTo[])
  const [clientId, setClientId] = useState(defaultClientId ?? '')
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('')
  const [link, setLink] = useState('')
  const [brief, setBrief] = useState('')
  const [due, setDue] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  // a post starts unassigned so the manager picks the scheduler on purpose
  const [owner, setOwner] = useState(forPosting ? '' : viewer.id)
  const [busy, setBusy] = useState(false)
  /** WHICH SHOOT THIS IS FROM (the owner, 11 Sep 2026: "make sure editing
   *  we can choose from which shoot") — the client's shoots, and the
   *  deliverable on that shoot the card answers for, when the shoot has them */
  const [shootId, setShootId] = useState('')
  const [groupId, setGroupId] = useState('')
  /** A SHOOT NOT PLANNED HERE, BY NAME ONLY (the owner, 14 Sep 2026: "make
   *  sure I can type, or the editor can type, but don't create a card in
   *  shoot plan"): the name goes on the card as its first line; no shoot
   *  is ever made */
  const [shootText, setShootText] = useState('')
  /** FILES TO WORK FROM (the owner, 11 Sep 2026: "she will show the files
   *  there"): a manager hands the editor the footage, stills or references
   *  with the card, and/or the folder they live in */
  const [workFiles, setWorkFiles] = useState<File[]>([])
  /** the upload in flight, so its rows — bytes, speed, time left — sit in this
   *  window where the person making the card is looking (17 Sep 2026) */
  const [uploadGroup, setUploadGroup] = useState<string | null>(null)
  const uploading = useUploadGroup(uploadGroup)
  const stillUploading = uploading.some(u => !u.url && !u.error)
  const [folder, setFolder] = useState('')
  /** THE FINISHED WORK, READY FOR THE CLIENT (the owner, 26 Oct 2026): a Drive link whose videos go on the card as
   *  Version 1 — the card then goes past In progress and the quality check straight to With client */
  const [readyLink, setReadyLink] = useState('')
  const readyOk = readyLink.trim() === '' || /^https:\/\/drive\.google\.com\//i.test(readyLink.trim())
  /** DELIVER ONLY (the playbook, 11 Sep 2026): the client posts this
   *  themselves — the card ends at their approval, no scheduler */
  const [deliverOnlyCard, setDeliverOnlyCard] = useState(false)
  // INCLUDE THE SHOOT'S BRIEF, PLAN AND BOARD? (the owner, 16 Sep 2026) — asked
  // the moment a real shoot is picked; off unless they say yes
  const [includePlan, setIncludePlan] = useState(false)
  const workInput = useRef<HTMLInputElement | null>(null)
  /** WHOM THE POST IS FOR (the owner, 15 Sep 2026: "it's either Turnkey, or a
   *  client account that's been connected"): the business, or a person on
   *  the client who has an account connected */
  const [postFor, setPostFor] = useState('company')
  const { rows: contactRows } = useTable<{ id: string; client_id: string; name: string; role?: string | null; is_primary?: boolean | null }>('client_contacts')
  const { rows: accountRows } = useTable<{ id: string; client_id: string | null; contact_id?: string | null; active?: boolean }>('social_accounts')
  // a POST: only people with an account connected (the owner, 15 Sep 2026:
  // "the options should be the ones connected"). An EDITING card: anyone on
  // the client — the work can be for them before they connect ("we might be
  // editing for the client"); the post window refuses to fall back to the
  // business's accounts when theirs are not there yet
  const postForChoices = ownerChoices(
    clients.find(c => c.id === clientId)?.name ?? 'The business',
    contactRows.filter(c => c.client_id === clientId && (!forPosting || accountRows.some(a => a.client_id === clientId && a.active !== false && a.contact_id === c.id))),
  )
  const { rows: shootRows } = useTable<{ id: string; client_id: string; title: string; status?: string; archived_at?: string | null }>('batches')
  const { rows: groupRows } = useTable<{ id: string; client_id: string; batch_id?: string | null; title: string; target?: number }>('deliverable_groups')
  // an archived shoot is put away — never offered for a new card (20 Oct 2026)
  const shoots = shootRows.filter(b => b.client_id === clientId && b.status !== 'wrapped' && !b.archived_at)
  const groups = groupRows.filter(g => g.batch_id === shootId)
  // RESET ONCE, WHEN THE DIALOG OPENS — never on a data tick (the owner, 14
  // Sep 2026: "I assigned the editor in Who, made the card, but the editor
  // was not notified"). `clients` is live data with a new array reference on
  // every realtime update; when this effect depended on it, an update while
  // the dialog was open silently reset every field, putting "Who" back to
  // Me — so the card was owned by the creator and nobody was told.
  const openedRef = useRef(false)
  useEffect(() => {
    if (!open) { openedRef.current = false; return }
    if (openedRef.current) return
    openedRef.current = true
    // NO CLIENT PICKED FOR YOU (1 Oct 2026, the walk: it opened on a real client the person was not even on): the
    // page's own client, or the only one there is — otherwise the person chooses
    setClientId(defaultClientId && defaultClientId !== 'all' ? defaultClientId : (clients.length === 1 ? clients[0].id : ''))
    setTitle(''); setKind(''); setLink(''); setBrief(''); setDue(''); setOwner(forPosting ? '' : viewer.id)
    setShootId(''); setGroupId(''); setShootText(''); setWorkFiles([]); setUploadGroup(null); setFolder(''); setReadyLink('')
  }, [open, defaultClientId, clients, viewer.id, forPosting])
  // a late clients load still seeds the picker, without clobbering a choice
  useEffect(() => {
    if (open && !clientId && !defaultClientId && clients.length === 1) setClientId(clients[0].id)
  }, [open, clientId, defaultClientId, clients])
  useEffect(() => { setShootId(''); setGroupId(''); setShootText(''); setPostFor('company') }, [clientId])
  useEffect(() => { setGroupId('') }, [shootId])

  const linkCheck = linkKindOf(link)
  const folderCheck = linkKindOf(folder)
  const canSave = !!clientId && !!title.trim() && (simple || !!normaliseKindName(kind)) && (link.trim() === '' || linkCheck.ok) && (folder.trim() === '' || folderCheck.ok)
    && (!forPosting || !!owner) && readyOk

  const save = async () => {
    if (!canSave) return
    setBusy(true)
    try {
      // an editor's card: graphics when every file is a still, else a video edit
      const derived = simple
        ? kindIdForContentType(kinds as never, workFiles.length > 0 && workFiles.every(f => f.type.startsWith('image/')) ? 'static' : 'video')
        : null
      const kindRow = defaultKind ? await adoptKind(defaultKind, kinds) : simple && derived ? { id: derived } : await adoptKind(simple ? 'Video edit' : kind, kinds)
      // the files go up first, so the card is made with them on it and the
      // editor's "yours to make" email lists them
      let rawAssets: { url: string; name: string }[] = []
      if (workFiles.length > 0) {
        const up = uploadFiles(workFiles, { purpose: 'social' })
        setUploadGroup(up.group)
        rawAssets = (await up.done).map(({ file, url }) => ({ url, name: file.name }))
      }
      // A CARD NEVER MAKES A SHOOT (the owner, 13 Sep 2026: "why does just
      // an editing card end up creating a card on the Shoots page? It
      // shouldn't do that, at all"): a card is from one of the client's
      // planned shoots, or from no shoot
      const batchId = shootId === 'typed' ? '' : shootId
      const briefText = [shootId === 'typed' && shootText.trim() ? `From the shoot: ${shootText.trim()}` : '', brief.trim()].filter(Boolean).join('\n\n')
      const res = await fetch('/api/production/items', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          title: title.trim(),
          work_kind_id: kindRow.id,
          owner_id: owner || null,
          ...(briefText ? { brief: briefText } : {}),
          ...(due ? { due_date: due } : {}),
          priority,
          ...(batchId ? { batch_id: batchId } : {}),
          ...(groupId ? { group_id: groupId } : {}),
          ...(rawAssets.length > 0 ? { raw_assets: rawAssets } : {}),
          // a maker's pasted link is the folder to work from (the owner, 15 Sep
          // 2026: "I added the drive link when making the card — it did not show
          // it in the card"): it landed as the finished edit, under the wrong
          // heading. The finished edit is added on the card, later, when it is done.
          ...(folder.trim() ? { raw_assets_url: folder.trim() } : !isManager && !forPosting && link.trim() ? { raw_assets_url: link.trim() } : {}),
          ...(deliverOnlyCard ? { deliver_only: true } : {}),
          ...(batchId && includePlan ? { include_plan: true } : {}),
          // a New post is a posting job: Post approval board only, never the Editor page
          ...(forPosting ? { adhoc_post: true } : {}),
          ...(contactIdOf(postFor) ? { for_contact_id: contactIdOf(postFor) } : {}),
          content_type: 'other',
          // a card made straight from a link has no shoot behind it — the
          // link is where the work is from
          adhoc_reason: link.trim() ? `The work is at ${link.trim()}` : 'Made on the board',
        }),
      })
      if (!res.ok) throw new Error(await readError(res, 'Could not make the card'))
      const made = await res.json() as { id?: string }[] | { id?: string }
      const id = Array.isArray(made) ? made[0]?.id : made.id
      // the card's link: the pasted link, or — for a post handed to a
      // scheduler — the folder, so the Schedule page shows "Folder to work from"
      const cardLink = forPosting ? (link.trim() || folder.trim()) : isManager ? link.trim() : ''
      if (id && cardLink) {
        // THE MAKER'S OWN LINK IS THEIR WORK (the owner, 14 Sep 2026: "I'm an
        // editor, I created a card, where is the option to add a link"): it
        // is the same link the card's "Your finished edit" box saves, so it
        // never reads as a footage folder
        const put = await fetch(`/api/production/items/${id}/link`, {
          // the folder to work from, whoever made the card — finished work is uploaded as files (25 Sep 2026)
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: cardLink }),
        })
        if (!put.ok) toast.error('The card is made, but the link did not save — add it from the card')
      }
      // the finished work's link: its videos are copied onto the card, then it goes straight to With client
      if (id && !forPosting && readyLink.trim()) {
        const ready = await fetch(`/api/production/items/${id}/ready-for-client`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: readyLink.trim() }),
        })
        const j = await ready.json().catch(() => ({}))
        if (ready.ok) {
          toast.success('Card made — its videos are copying in from Drive, then it goes straight to With client')
          if (id) onCreated?.(id)
          onOpenChange(false)
          return
        }
        toast.error(`The card is made, but the Drive link could not be used: ${j.error ?? 'try again from the card'}`)
      }
      toast.success(forPosting ? 'Card made' : 'Card made — it is in the In Progress column')
      if (id) onCreated?.(id)
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the card')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{forPosting ? 'New post' : 'New card'}</DialogTitle>
          <DialogDescription>{forPosting
            ? 'Say what needs doing, add the folder link, and hand it to a scheduler — they pick the files from it and upload them for approval.'
            : isManager
              ? 'One card for one client. Say what needs doing and attach the files to work from.'
              : 'One card for one client. Say what needs doing and add the source working folder (Drive or Dropbox) if you have one.'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Client</Label>
            <Select value={clientId} onValueChange={v => v && setClientId(v)}>
              <SelectTrigger className={field}><SelectValue placeholder="Pick a client" /></SelectTrigger>
              <SelectContent>
                {clients.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* the client's brand, the moment they are picked — so the card is
              made with the colours, fonts and voice in view (9 Sep 2026) */}
          {clientId && <BrandCard clientId={clientId} />}
          {clientId && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-post-for">{forPosting ? 'Posting for' : 'This work is for'}</Label>
              <Select value={postFor} onValueChange={v => v && setPostFor(v)}>
                <SelectTrigger id="new-post-for" className={field}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {postForChoices.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[12px] text-muted-foreground">{forPosting
                ? 'The business, or one of their people with an account connected — the Schedule window opens on those channels.'
                : 'The business, or one of their people — it lands on their own portal.'}</p>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {/* a post and a card are different things to name (the owner, 14 Sep
                2026: "why is the title and what needs doing for Post approval
                the same as Editor?") */}
            <Label htmlFor="new-title">{forPosting ? 'What is the post' : 'Title'}</Label>
            <Input id="new-title" value={title} onChange={e => setTitle(e.target.value)} placeholder={forPosting ? 'Spring reel — Instagram and TikTok' : filesOnly ? 'Spring sale — feed graphics' : 'Spring reel 2'} className={field} autoFocus />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-brief">{forPosting ? 'Notes for the scheduler' : 'What needs doing'}</Label>
            <Textarea id="new-brief" rows={3} value={brief} onChange={e => setBrief(e.target.value)}
              placeholder={forPosting
                ? 'Which files to post, where, when, and the caption if you have one — it goes to them.'
                : 'What the person making this needs to know — it goes to them.'}
              className="rounded-[20px] border-border bg-surface px-4 py-3" />
          </div>
          {!simple && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-kind">Kind of work</Label>
              <KindInput id="new-kind" value={kind} onChange={setKind} kinds={kinds} />
            </div>
          )}
          {(shoots.length > 0 || simple) && !forPosting && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="new-shoot">Which shoot is this from?</Label>
                <Select value={shootId || 'none'} onValueChange={v => setShootId(v && v !== 'none' ? v : '')}>
                  <SelectTrigger id="new-shoot" className={field}><SelectValue placeholder="No shoot" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not from a shoot</SelectItem>
                    {shoots.map(b => <SelectItem key={b.id} value={b.id}>{b.title}</SelectItem>)}
                    {simple && <SelectItem value="typed">Another shoot — I’ll type its name</SelectItem>}
                  </SelectContent>
                </Select>
                {shootId === 'typed' && (
                  <Input value={shootText} onChange={e => setShootText(e.target.value)} placeholder="e.g. Clinic open day, 3 Sept" className={field} aria-label="The shoot’s name" />
                )}
                {shootId && shootId !== 'typed' && (
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 text-[14px]">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-foreground" checked={includePlan} onChange={e => setIncludePlan(e.target.checked)} />
                    <span>Include this shoot’s brief, plan and board on the card<span className="block text-[12px] text-muted-foreground">Yes: the objective, deliverables, shot list, scripts, footage folder and the board show on the card. No: the card keeps only what you write here.</span></span>
                  </label>
                )}
              </div>
              {!simple && groups.length > 0 && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="new-group">Which deliverable?</Label>
                  <Select value={groupId || 'none'} onValueChange={v => setGroupId(v && v !== 'none' ? v : '')}>
                    <SelectTrigger id="new-group" className={field}><SelectValue placeholder="Any" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not one in particular</SelectItem>
                      {groups.map(g => <SelectItem key={g.id} value={g.id}>{g.title}{g.target ? ` (${g.target})` : ''}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
          {/* THE MAKER'S LINK (the owner, 14 Sep 2026: "I'm an editor, I created
              a card, where is the option to add a link"): an editor or a
              general user making their own card pastes the Drive or Dropbox
              link here — the same box the card shows under Your finished edit */}
          {!isManager && !filesOnly && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-link">Source working folder — Drive or Dropbox (optional)</Label>
              <Input id="new-link" value={link} onChange={e => setLink(e.target.value)} placeholder="https://drive.google.com/… or https://www.dropbox.com/…" className={field} />
              <p className="text-[13px] text-muted-foreground">{link.trim() === ''
                ? 'The footage or files this is made from. The card lists what is in it; your finished edit is added on the card when it is done.'
                : linkCheck.ok ? `This is a ${linkCheck.label} link.` : linkCheck.reason}</p>
            </div>
          )}
          {(isManager || filesOnly) && (
            <div className="flex flex-col gap-2 rounded-[20px] border border-border p-3">
              <Label htmlFor="new-work-files">{forPosting ? 'The files to post (optional)' : 'Files to work from (optional)'}</Label>
              <p className="text-[13px] text-muted-foreground">{forPosting
                ? 'The finished pieces the scheduler posts from. They are told when the post lands.'
                : 'Footage, stills or references for the person making this. They are told when the card lands.'}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" className="h-11 rounded-full px-4 text-[13px] font-semibold" disabled={busy}
                  onClick={() => workInput.current?.click()}>
                  Choose files
                </Button>
                <input id="new-work-files" ref={workInput} type="file" multiple accept="image/*,video/*" className="hidden"
                  onChange={e => {
                    // read the files NOW: the updater runs later, after the clear below has emptied the list
                    // (1 Oct 2026, the designer walk: New card's files to work from came out empty)
                    const picked = Array.from(e.target.files ?? [])
                    setWorkFiles(w => [...w, ...picked]); e.target.value = ''
                  }} />
                {workFiles.length > 0 && (
                  <span className="text-[13px] text-muted-foreground">{workFiles.length} {workFiles.length === 1 ? 'file' : 'files'} chosen</span>
                )}
              </div>
              {uploading.length > 0 && <UploadRows uploads={uploading} compact />}
              {workFiles.length > 0 && uploading.length === 0 && (
                <ul className="flex flex-col gap-1">
                  {workFiles.map((f, i) => (
                    <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate">{f.name}</span>
                      <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setWorkFiles(w => w.filter((_, k) => k !== i))}
                        className="inline-flex min-h-11 shrink-0 items-center px-2 text-muted-foreground underline-offset-4 hover:underline">Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              {!filesOnly && (
                <>
                  <Label htmlFor="new-folder">{forPosting ? 'Or the folder they are in — the scheduler picks from it' : 'Or the folder they live in'}</Label>
                  <Input id="new-folder" value={folder} onChange={e => setFolder(e.target.value)} placeholder="https://drive.google.com/… or Dropbox" className={field} />
                  {folder.trim() !== '' && (
                    <p className="text-[13px] text-muted-foreground">{folderCheck.ok ? `This is a ${folderCheck.label} link.` : folderCheck.reason}</p>
                  )}
                </>
              )}
            </div>
          )}
          {!forPosting && !filesOnly && (
            <div className="flex flex-col gap-2 rounded-[20px] border border-border p-3">
              <Label htmlFor="new-ready-link">Drive link that's ready for the client (optional)</Label>
              <Input id="new-ready-link" value={readyLink} onChange={e => setReadyLink(e.target.value)} placeholder="https://drive.google.com/…" className={field} />
              <p className="text-[13px] text-muted-foreground">{readyLink.trim() === ''
                ? 'Already finished? Paste the folder here: its videos go on the card as Version 1 and the card goes straight to With client — no editing, no quality check.'
                : readyOk ? 'Its videos are copied onto the card, then it goes straight to With client. The folder must be shared with anyone who has the link.' : 'This must be a Google Drive link.'}</p>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-due">Due (optional)</Label>
              <Input id="new-due" type="date" value={due} onChange={e => setDue(e.target.value)} className={field} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-priority">Priority</Label>
              <select id="new-priority" value={priority} onChange={e => setPriority(e.target.value as Priority)} className={`${field} border text-[14px]`}>
                {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
              </select>
            </div>
            {isManager && !simple && (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px] sm:col-span-2">
                <input type="checkbox" className="h-4 w-4 accent-foreground" checked={deliverOnlyCard} onChange={e => setDeliverOnlyCard(e.target.checked)} />
                <span>Deliver only — the client posts this themselves, nobody here schedules it</span>
              </label>
            )}
            {isManager && handTo.length > 0 && (
              <div className="flex flex-col gap-2">
                <Label>{forPosting ? 'Hand to' : 'Who'}</Label>
                <Select value={owner} onValueChange={v => v && setOwner(v)}>
                  <SelectTrigger className={field}><SelectValue placeholder={forPosting ? 'Pick who posts it' : 'Pick a person'} /></SelectTrigger>
                  <SelectContent>
                    {handTo.map(p => <SelectItem key={p.id} value={p.id}>{p.id === viewer.id ? 'Me' : p.name || p.email}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {isManager && forPosting && handTo.length === 0 && (
              <p className="text-[13px] text-muted-foreground" role="status">No scheduler on the Team page yet — add one there, then hand this post to them.</p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button disabled={busy || !canSave} onClick={save} className={primary}>
            {busy ? (stillUploading ? 'Uploading the files…' : 'Making…') : 'Make the card'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Delete one card. Asks first, names the card, and says what goes with it:
 * the DELETE route removes its versions, comments, approvals and posting
 * times and cancels any posting still queued. Never more than one card.
 * If the route refuses, its own sentence is shown.
 */
export function DeleteDialog({ card, onClose, onDeleted }: {
  card: BoardViewCard | null
  onClose: () => void
  onDeleted?: () => void
}) {
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (!card) return
    setBusy(true)
    try {
      const res = await fetch(`/api/production/items/${card.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await readError(res, 'Could not delete this card'))
      toast.success(`Deleted “${card.title}”`)
      onDeleted?.()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete this card')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={card !== null} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{card?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone. Its link, versions, comments and any booked posting
            time go with it — for everyone, including the client&rsquo;s portal.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className={quiet}>Keep it</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); void remove() }}
            className="h-11 rounded-full bg-accent-red px-5 text-[14px] font-semibold text-white hover:bg-accent-red/90">
            {busy ? 'Deleting…' : 'Delete this card'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}


/**
 * POSTED ELSEWHERE — a piece that went out by hand, marked so on the board.
 *
 * Owner, 8 Sep 2026: "sometimes approved assets don't post through here, it's
 * posted through a different source — make sure it can be tagged and posted,
 * and once things are posted the column should be updated too."
 *
 * The board's "Posted" move used to go straight to the transition, which
 * refuses unless a platform is already marked posted ("Add a live link, or
 * mark a platform posted in-app, before publishing") — so the press that
 * looked like the answer was a dead end. This asks the two things the
 * machine needs first: which network, and the link if there is one (a Story
 * has none), writes the platform row through the same schedule route the
 * item page uses, and THEN makes the move. Card lands in Posted.
 */
export function PostedElsewhereDialog({ card, onClose, onPosted }: {
  card: BoardViewCard | null
  onClose: () => void
  onPosted?: () => void
}) {
  const [platform, setPlatform] = useState('instagram')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setLink(''); setPlatform('instagram') }, [card])

  const post = async () => {
    if (!card) return
    setBusy(true)
    try {
      const url = link.trim()
      const entry = await fetch(`/api/production/items/${card.id}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          scheduled_at: new Date().toISOString(),
          ...(url ? { live_url: url } : { mark_posted: true }),
        }),
      })
      if (!entry.ok) throw new Error(await readError(entry, 'Could not record where it went out'))
      const moved = await fetch(`/api/production/items/${card.id}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'published' }),
      })
      if (!moved.ok) throw new Error(await readError(moved, 'Could not mark it posted'))
      toast.success(`Marked posted on ${NETWORK_LABEL[platform] ?? platform} — now in Posted`)
      onClose()
      onPosted?.()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark it posted')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={card !== null} onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>It went out — where?</DialogTitle>
          <DialogDescription>
            For a piece posted by hand or through another tool. Pick the network and paste the link if there is one; a Story has none, and that is fine.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="posted-platform">Network</Label>
            <select
              id="posted-platform"
              value={platform}
              onChange={e => setPlatform(e.target.value)}
              className="min-h-11 rounded-inner border border-border bg-surface px-3 text-[14px]"
            >
              {Object.entries(NETWORK_LABEL).filter(([k]) => k !== 'x').map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="posted-link">Link to the live post <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input id="posted-link" value={link} onChange={e => setLink(e.target.value)} placeholder="https://www.instagram.com/p/…"
              className="rounded-inner border-border bg-surface" />
            <p className="text-[12px] text-muted-foreground">
              With a link, the post’s numbers and who liked it are read the same way as one we posted ourselves.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button disabled={busy} onClick={post} className={primary}>
            {busy ? 'Marking…' : 'It’s posted'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
