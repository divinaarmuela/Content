'use client'

import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'

/**
 * THE POST'S LOG (the owner, 2 Nov 2026: "can we add a log section in the card … so everyone can see"): each move
 * — what happened, who did it, when, the words they left — and under it who was told and whether the email went.
 * Read from /api/posts/<id>/log when the tab is opened; nothing is fetched while it stays shut.
 */

type Sent = { to: string; email: string | null; subject: string; status: string | null; at: string | null }
type Row = { rev: number; at: string; what: string; by: string; note: string | null; where?: string | null; sent: Sent[] }
type Media = { rev: number; at: string; head: string; what: string; by: string }
type Summary = { made_by: string | null; made_at: string | null; if_no_answer: string | null }

const when = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  : '')

function SentLine({ s }: { s: Sent }) {
  const failed = s.status && !['sent', 'delivered'].includes(s.status)
  return (
    <li className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
      <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        <span className="font-semibold text-foreground">{s.to}</span> — “{s.subject}”
        {failed ? <span className="ml-1 font-semibold text-accent-red-deep">({s.status})</span> : null}
        {s.at ? <span className="ml-1">· {when(s.at)}</span> : null}
      </span>
    </li>
  )
}

export default function PostLog({ postId }: { postId: string }) {
  const [log, setLog] = useState<{ rows: Row[]; other: Sent[]; summary?: Summary | null; media?: Media[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setLog(null); setError(null)
    fetch(`/api/posts/${encodeURIComponent(postId)}/log`, { cache: 'no-store' })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!live) return; if (!r.ok) setError(j.error ?? 'The log could not be read'); else setLog(j) })
      .catch(() => { if (live) setError('The log could not be read') })
    return () => { live = false }
  }, [postId])

  if (error) return <p className="text-[13px] text-muted-foreground">{error}</p>
  if (!log) return <p className="text-[13px] text-muted-foreground">Reading the log…</p>
  const sum = log.summary ?? null
  // ONE LIST, NEWEST FIRST, EVERY ROW THE SAME WHITE (the owner, 8 Dec 2026: "why is this log not in descending order
  // and colours are different — just make it the same white like others and rearranged"). The post being made and the
  // emails that belong to no single move used to sit in grey boxes above and below the moves, out of their time order.
  // They are rows of the same list now, each in its place by its own time. Only the setting, which is how the post
  // stands NOW and not something that happened, stays on top.
  type Entry = { key: string; at: string; node: React.ReactNode }
  const card = 'rounded-inner border border-border bg-surface px-3 py-2'
  const entries: Entry[] = [
    ...log.rows.map(r => ({
      key: `move-${r.rev}`, at: r.at ?? '',
      node: (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <span className="font-semibold">{r.what}</span>
            <span className="text-muted-foreground">by {r.by}</span>
            <span className="ml-auto text-[12px] text-muted-foreground">{when(r.at)}</span>
          </div>
          {r.note && <p className="mt-1 whitespace-pre-wrap text-[13px]">{r.note}</p>}
          {r.where && <p className="mt-1 text-[12px] font-medium text-foreground" data-log-where>{r.where}</p>}
          {r.sent.length > 0
            ? <ul className="mt-1.5 flex flex-col gap-0.5">{r.sent.map((s, i) => <SentLine key={i} s={s} />)}</ul>
            : null}
        </>
      ),
    })),
    // a change to the pictures or videos: what changed, and who (21 Dec 2026) — after its move, so newest-first puts it on top
    ...(log.media ?? []).map(m => ({
      key: `media-${m.rev}-${m.at}`, at: m.at ?? '',
      node: (
        <div data-log-media>
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <span className="font-semibold">{m.head}</span>
            <span className="text-muted-foreground">by {m.by}</span>
            <span className="ml-auto text-[12px] text-muted-foreground">{when(m.at)}</span>
          </div>
          {m.what && !m.head.startsWith('Cover changed') && m.head !== 'Video replaced'
            ? <p className="mt-1 text-[13px]">{m.what[0].toUpperCase() + m.what.slice(1)}</p> : null}
        </div>
      ),
    })),
    ...log.other.map((s, i) => ({
      key: `email-${i}`, at: s.at ?? '',
      node: (
        <>
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <span className="font-semibold">Email</span>
            <span className="text-muted-foreground">about this post or its card</span>
            <span className="ml-auto text-[12px] text-muted-foreground">{when(s.at)}</span>
          </div>
          <ul className="mt-1.5 flex flex-col gap-0.5"><SentLine s={{ ...s, at: null }} /></ul>
        </>
      ),
    })),
    ...(sum && (sum.made_by || sum.made_at) ? [{
      key: 'made', at: sum.made_at ?? '',
      node: (
        <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]" data-log-made>
          <span className="font-semibold">Post made</span>
          <span className="text-muted-foreground">by {sum.made_by ?? 'someone no longer on the team'}</span>
          <span className="ml-auto text-[12px] text-muted-foreground">{when(sum.made_at)}</span>
        </div>
      ),
    }] : []),
  ]
  // newest first; a row with no time on record goes last. Two rows of the same minute keep the order they came in
  // (the moves are handed over oldest first, so the later move stays above the earlier one once reversed).
  const ordered = entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.at && b.e.at ? b.e.at.localeCompare(a.e.at) : a.e.at ? -1 : b.e.at ? 1 : 0) || b.i - a.i)
    .map(x => x.e)
  if (ordered.length === 0 && !sum?.if_no_answer) return <p className="text-[13px] text-muted-foreground">Nothing has happened to this post yet.</p>
  return (
    <div className="flex flex-col gap-3" data-post-log>
      <ol className="flex flex-col gap-2.5">
        {sum?.if_no_answer && (
          <li className={card} data-log-summary>
            <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
              <span className="font-semibold">If the client hasn&rsquo;t approved</span>
              <span className="text-muted-foreground">set now to</span>
              <span className="font-semibold">{sum.if_no_answer}</span>
            </div>
          </li>
        )}
        {ordered.map(e => <li key={e.key} className={card}>{e.node}</li>)}
      </ol>
    </div>
  )
}
