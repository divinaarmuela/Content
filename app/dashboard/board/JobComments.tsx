'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LinkedText } from '../../components/LinkedText'
import type { CardPerson } from '../../lib/card-people-core'
import { versionLabel } from '../../lib/edit-round-core'
import { finalFilesOf } from '../../lib/final-files-core'
import { commentPlace } from '../../lib/job-list-core'
import { formatStamp, reviewPath } from '../../lib/video-review-core'
import MentionBox from '../MentionBox'
import CommentReactions from './CommentReactions'

/**
 * EVERY COMMENT ON THE JOB, IN ONE LIST (the owner, 24 Dec 2026: "i thought we would know the comments too which video
 * its comment and which version right"; "make sure editors can also see client comments"). The team's and the client's
 * together, newest first, each saying which video, which second, which version and when. Pressing the place opens that
 * video, on that version, at that second. The panel owns the data and the send; this owns the look.
 */
export type JobComment = {
  id: string
  author_id?: string | null
  body?: string | null
  created_at?: string | null
  visibility?: string | null
  video_file_id?: string | null
  video_file_name?: string | null
  video_timestamp_sec?: number | null
  reactions?: unknown
}

const TABS = [{ key: 'all', label: 'All' }, { key: 'team', label: 'Team' }, { key: 'client', label: 'Client' }] as const

export default function JobComments({
  rows, item, nameOf, roleOf, meId, when, isManager, clientName, readsClient,
  draft, setDraft, sending, onSend, toClient, setToClient, mentionable, placeholder,
}: {
  rows: readonly JobComment[]
  item: { id: string; final_files?: unknown; edit_round?: unknown; client_round?: unknown; client_rounds?: unknown; status?: unknown }
  nameOf: (uid: string | null | undefined) => string | null
  roleOf: (uid: string | null | undefined) => string | null
  meId: string | null | undefined
  when: (iso: string) => string
  isManager: boolean
  clientName: string | null | undefined
  readsClient: boolean
  draft: string
  setDraft: (v: string) => void
  sending: boolean
  onSend: () => void
  toClient: boolean
  setToClient: (v: boolean) => void
  mentionable: CardPerson[]
  placeholder: string
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('all')
  const files = finalFilesOf(item)
  const client = rows.filter(c => c.visibility === 'client'), team = rows.filter(c => c.visibility !== 'client')
  const lists = { all: rows, team, client }
  const shown = [...lists[tab]].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
  return (
    <div className="flex flex-col gap-4 px-5 py-4" data-job-comments>
      <div className="flex flex-col gap-2">
        <MentionBox showTagButton={false} value={draft} onChange={setDraft} rows={3} disabled={sending} onSubmit={onSend}
          members={isManager && toClient ? [] : mentionable}
          placeholder={isManager && toClient ? `Write to ${clientName ?? 'the client'}. They see this on their portal` : placeholder}
          className="min-h-11 w-full resize-none rounded-inner border border-border bg-surface p-3 text-[16px] outline-none placeholder:text-muted-foreground focus:border-foreground/40 md:text-[14px]" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {isManager ? (
            <div role="group" aria-label="Who sees this comment" className="flex rounded-full border border-border bg-surface p-1 text-[13px] font-semibold">
              {([[false, 'Team only'], [true, 'Client can see']] as const).map(([v, words]) => (
                <button key={words} type="button" aria-pressed={toClient === v} onClick={() => setToClient(v)}
                  className={cn('inline-flex min-h-9 items-center rounded-full px-3', toClient === v ? (v ? 'bg-accent-blue text-white' : 'bg-foreground text-background') : 'text-muted-foreground hover:text-foreground')}>{words}</button>
              ))}
            </div>
          ) : <span className="text-[13px] text-muted-foreground">Team only. Clients never see this.</span>}
          <Button disabled={sending || !draft.trim()} onClick={onSend} className="h-11 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90">
            <Send className="mr-1.5 h-4 w-4" aria-hidden /> {sending ? 'Sending…' : 'Comment'}
          </Button>
        </div>
      </div>

      {readsClient && rows.length > 0 && (
        <div role="group" aria-label="Whose comments" className="flex gap-1.5">
          {TABS.map(t => (
            <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}
              className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold', tab === t.key ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground')}>
              {t.label} <span className="tabular-nums opacity-60">{lists[t.key].length}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 && <p className="py-4 text-[14px] text-muted-foreground">{tab === 'client' ? 'The client has not said anything yet.' : 'No comments yet.'}</p>}
      <ul className="flex flex-col gap-2.5">
        {shown.map(c => {
          const byClient = roleOf(c.author_id) === 'client'
          const place = commentPlace(c, files)
          const where = place && [place.name, place.at !== null ? `at ${formatStamp(place.at)}` : null, place.version !== null ? versionLabel(item, place.version) : null].filter(Boolean).join(' · ')
          return (
            <li key={c.id} className={cn('rounded-inner p-3.5 text-[14px]', byClient ? 'bg-tint-blue' : 'bg-foreground/[0.045]')}>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{c.author_id === meId ? 'You' : (nameOf(c.author_id) ?? 'Someone').replace(/ \(client portal\)$/, '')}</span>
                {byClient && <span className="rounded-full bg-accent-blue px-2 py-0.5 text-[11px] font-semibold text-white">Client</span>}
                {!byClient && c.visibility === 'client' && <span className="rounded-full bg-tint-blue px-2 py-0.5 text-[11px] font-semibold text-accent-blue-deep">Client can see</span>}
                <span className="ml-auto text-[12px] text-muted-foreground">{c.created_at ? when(String(c.created_at)) : ''}</span>
              </p>
              <p className="mt-1.5 whitespace-pre-wrap break-words"><LinkedText text={String(c.body ?? '')} /></p>
              {place
                ? <Link href={reviewPath(item.id, place.file_id, place.name, place.at)} className="mt-1.5 inline-flex min-h-9 max-w-full items-center break-words text-[13px] font-semibold underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground">{where}</Link>
                : <p className="mt-1.5 text-[13px] text-muted-foreground">Whole job</p>}
              <CommentReactions itemId={item.id} commentId={c.id} reactions={c.reactions} meId={meId} nameOf={uid => nameOf(uid)} />
            </li>
          )
        })}
      </ul>
    </div>
  )
}
