'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useRow } from '@/lib/db-client'
import type { DrivePull } from '@/lib/db-types'
import { handInOutdated, driveLinkTarget, handInWords, latestHandIn, pendingHandIn } from '../../lib/drive-handin-core'
import { roundLabel as plainRoundLabel } from '../../lib/edit-round-core'
import { watchDriveCopy } from '../driveCopyWatch'

/**
 * HAND IN FROM GOOGLE DRIVE (the owner, 30 Sep 2026) — drive-handin-core.ts has the rules.
 *
 * "They just need to know they need to submit the Drive link again and all will become Version 2." Paste the link
 * to the finished folder (or one file) and hand it in: everything in it is the version. No picking, no matching —
 * the app matches each file to the card's pieces itself (the same Drive file, then the same name), keeps what did
 * not change, makes a new cut of what did, adds what is new and drops from this version what is no longer there
 * (earlier versions keep it). The copy runs in the background; the card and the progress tray say how far it is.
 */
const primaryBtn = 'h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90 disabled:opacity-50'
const outlineBtn = 'inline-flex h-11 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted disabled:opacity-50'
const field = 'min-h-11 rounded-inner border border-border bg-surface px-3 text-[14px] font-normal'

/** handing a link in, whichever of the two boxes it was pasted into */
function useHandIn(item: { id: string }, round: number, roundLabel: (r: number) => string, onDone: () => void) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const check = url.trim() ? driveLinkTarget(url) : null

  const submit = async () => {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/production/items/${item.id}/drive-handin`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      })
      const json = await res.json().catch(() => ({})) as { error?: string; round?: number; hand_in?: { id: string; pull_id: string; drive_ids?: string[] } }
      if (!res.ok) throw new Error(json.error ?? 'Could not hand the files in')
      // the progress tray watches the copy, on every page, until it is dismissed
      if (json.hand_in) watchDriveCopy({ pullId: json.hand_in.pull_id, handInId: json.hand_in.id, itemId: item.id, title: String((item as { title?: unknown }).title ?? 'A card') })
      const n = json.hand_in?.drive_ids?.length ?? 0
      toast.success(`Copying ${n || 'the'} ${n === 1 ? 'file' : 'files'} from Google Drive as ${roundLabel(json.round ?? round)} — you can close this page, it carries on`)
      setUrl('')
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not hand the files in')
    } finally { setBusy(false) }
  }

  return { url, setUrl, busy, error, setError, check, submit }
}

export function DriveHandInDialog({ open, onOpenChange, item, round, label, replaces = 0 }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  item: { id: string; final_files?: unknown; change_assets?: unknown; status?: unknown }
  round: number
  /** the version as everybody reads it (edit-round-core.versionLabel) */
  label?: string
  /** how many videos are on the job now: this link takes their place */
  replaces?: number
}) {
  const roundLabel = (r: number) => (r === round && label ? label : plainRoundLabel(r))
  const { url, setUrl, busy, error, setError, check, submit } = useHandIn(item, round, roundLabel, () => onOpenChange(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the setters never change
  useEffect(() => { if (!open) { setUrl(''); setError(null) } }, [open])

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{replaces > 0 ? 'Submit a different Drive link' : `Hand in from Google Drive — ${roundLabel(round)}`}</DialogTitle>
          <DialogDescription>
            {replaces > 0
              ? `The videos in the new link become ${roundLabel(round)} and take the place of the ${replaces} here now. A video with the same name is replaced. One that is not in the new link comes off this version. Nothing changes until every file has copied.`
              : `Paste the link to the Drive folder with the finished files. Everything in it becomes ${roundLabel(round)}.`}
          </DialogDescription>
        </DialogHeader>
        <input value={url} onChange={e => { setUrl(e.target.value); setError(null) }} placeholder="https://drive.google.com/…" aria-label="Google Drive link to the finished folder or file" className={field} />
        {check && !check.ok && <p role="alert" className="text-[13px] font-medium text-accent-red-deep">{check.error}</p>}
        {error && <p role="alert" className="text-[13px] font-medium text-accent-red-deep">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)} className={outlineBtn}>Cancel</Button>
          <Button disabled={busy || !check || !check.ok} className={primaryBtn} onClick={() => void submit()}>
            {replaces > 0 ? (busy ? 'Submitting…' : 'Replace the videos') : busy ? 'Handing in…' : 'Hand in'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * SUBMIT THE FINISHED FILES, ON THE JOB ITSELF (the owner, 24 Dec 2026: "the first submission is drive file which they
 * have finished"). Shown where the videos will be, while the job has none. Everything in the link is copied in as
 * Version 1; from there a file that needs changing is replaced on its own.
 */
export function DriveLinkBox({ item, round, label }: { item: { id: string }; round: number; label: string }) {
  const { url, setUrl, busy, error, setError, check, submit } = useHandIn(item, round, () => label, () => undefined)
  return (
    <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (!busy && check?.ok) void submit() }} data-drive-link-box>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={url} onChange={e => { setUrl(e.target.value); setError(null) }} placeholder="Paste the Google Drive link"
          aria-label="Google Drive link to the finished files" inputMode="url"
          className="h-12 min-w-0 flex-1 rounded-full border border-border bg-background px-5 text-[16px] outline-none focus:border-foreground/40 md:text-[14px]" />
        <Button type="submit" disabled={busy || !check?.ok} className="h-12 rounded-full bg-foreground px-6 text-[14px] font-semibold text-background hover:bg-foreground/90">
          {busy ? 'Submitting…' : 'Submit files'}
        </Button>
      </div>
      {check && !check.ok && <p role="alert" className="text-[13px] font-medium text-accent-red-deep">{check.error}</p>}
      {error && <p role="alert" className="text-[13px] font-medium text-accent-red-deep">{error}</p>}
    </form>
  )
}

/** THE LINE ON THE CARD for the newest Drive hand-in: copying (live, from the pull row), done, or what stopped it */
export function DriveHandInStatus({ item, untilDone = false }: { item: { drive_handins?: unknown; change_note_at?: unknown }; /** say nothing once it worked: the videos are right there */ untilDone?: boolean }) {
  const latest = handInOutdated(item) ? null : latestHandIn(item)
  const pending = pendingHandIn(item)
  const { row } = useRow<DrivePull>('drive_pulls', pending ? pending.pull_id : null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!pending) return
    const t = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(t)
  }, [pending])
  const said = handInWords(row as never, latest, now)
  if (!said || (untilDone && said.tone === 'done')) return null
  const tone = said.tone === 'failed' ? 'bg-tint-red' : said.tone === 'done' ? 'bg-tint-green' : 'bg-tint-amber'
  return <p role="status" data-drive-handin-status className={`rounded-inner ${tone} p-2.5 text-[13px] font-semibold`}>{said.words}</p>
}
