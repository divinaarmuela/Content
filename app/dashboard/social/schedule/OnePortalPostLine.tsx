'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { useRow } from '@/lib/db-client'
import { postAct } from '@/app/lib/post-act-contract'
import { NotifyClientButton } from '@/app/dashboard/board/NotifyClientDialog'
import type { PostState } from '@/app/lib/post-stage-core'
import {
  IF_NO_ANSWER_CHOICES, IF_NO_ANSWER_SAID, IF_NO_ANSWER_WORDS, REVIEW_WORDS, changedSinceApproval, clientIsAsked, clientStandingWords, earlierNo, ifNoAnswerOf, isAgencyClient, onePortal, onePortalPath, postPortalPath, readClientReview, reviewState,
  type IfNoAnswer,
} from '@/app/lib/one-portal-core'

/**
 * THE ONE PORTAL ON A POST (docs/ONE_PORTAL_SPEC.md §5), in the post window under its header, for a client on
 * the one portal only:
 *   - where the client's word stands — Approved, Not reviewed yet, Not approved with their note — and
 *     "Changed since the client approved" (R9: the approval stands; the team is shown);
 *   - the team's choice "If the client hasn't approved: Post anyway / Wait for the client" (R5);
 *   - "Copy the client's portal link" — this post's own page on their one link (the owner, 5 Oct 2026: "the
 *     post approval schedule and schedule don't have the portal link"). The edit, design, shoot and board cards
 *     already had it; a post did not. Shown once the post is booked, which is when the client can see it.
 * Nothing is drawn for any other client.
 */
export default function OnePortalPostLine({ post, editable, onMoved, onOwnChange, inline = false }: {
  post: PostState
  /** ON THE CHANNEL BAR (the laptop window, 27 Oct 2026 — the owner: "this should be immediately shown … the 'The
   *  client' tag is the wrong thing"): the choice in plain sight, no box; the client's word only once there is one */
  inline?: boolean
  /** the person may change the post's settings (the window's own rule) */
  editable: boolean
  onMoved?: () => void
  /**
   * THIS CHOICE IS THE PERSON'S OWN WRITE, and it moves the post's rev. The window is told when it starts and
   * the post as the server answered (null = refused), so it is never read as "someone else changed this post" (5 Oct 2026,
   * Karly's Capila draft: she picked "Wait for the client", kept typing, and was told somebody else had changed it).
   */
  onOwnChange?: (phase: 'start' | 'end', answered: PostState | null) => void
}) {
  const { row: client } = useRow<{ id: string; portal_one?: boolean | null; share_token?: string | null }>('clients', post.client_id)
  const [busy, setBusy] = useState(false)
  // MD Media posting for itself: nobody to wait for, it goes at its time (one-portal-core.isAgencyClient)
  if (!onePortal(client) || isAgencyClient(post.client_id)) return null
  if (post.stage === 'posted' || post.stage === 'cancelled') return null

  const review = readClientReview(post.client_review)
  const state = reviewState(post as never)
  const choice = ifNoAnswerOf(post)
  const set = async (next: IfNoAnswer) => {
    if (next === choice) return
    setBusy(true)
    onOwnChange?.('start', null)
    const r = await postAct(post.id, { action: 'set_if_no_answer', expect_rev: post.rev, if_no_answer: next })
    setBusy(false)
    onOwnChange?.('end', r.ok ? r.post : null)
    if (!r.ok) { toast.error(r.reason); return }
    toast.success(IF_NO_ANSWER_SAID[next])
    onMoved?.()
  }

  // the same address the client's emails open: their Scheduling tab, on this post
  const portalLink = client?.share_token && post.stage === 'booked' && typeof window !== 'undefined'
    // …and for a post that needs no approval, their Scheduling tab itself (the owner, 25 Nov 2026: "the general
    // scheduling portal link")
    ? `${window.location.origin}${postPortalPath(client.share_token, post)}`
    : null
  const copyLink = () => {
    if (!portalLink) return
    void navigator.clipboard.writeText(portalLink)
      .then(() => toast.success('Link to this post copied — send it to the client'))
      .catch(() => toast.error('Could not copy — the link is: ' + portalLink))
  }
  // …and the link to ALL their posts — their Scheduling tab (the owner, 1 Dec 2026: "also copy portal link for all
  // posts which takes them to the scheduling page")
  const allLink = client?.share_token && typeof window !== 'undefined' ? `${window.location.origin}${onePortalPath(client.share_token, 'scheduling')}` : null
  const copyAll = () => {
    if (!allLink) return
    void navigator.clipboard.writeText(allLink)
      .then(() => toast.success('Link to all their posts copied — send it to the client'))
      .catch(() => toast.error('Could not copy — the link is: ' + allLink))
  }
  /** this post has a page of its own on the portal: booked, and the client is asked about it */
  const ownPage = !!portalLink && clientIsAsked(post)

  const select = (
    <select value={choice} disabled={!editable || busy} onChange={e => void set(e.target.value as IfNoAnswer)}
      className="min-h-9 rounded-full border border-border bg-surface px-3 text-[13px] font-semibold" aria-label="If the client hasn't approved">
      {IF_NO_ANSWER_CHOICES.map(k => <option key={k} value={k}>{IF_NO_ANSWER_WORDS[k]}</option>)}
    </select>
  )

  if (inline) {
    // a post that needs no approval is not "Not reviewed yet" — nobody was asked
    // one sentence, the same as the feed tile's (30 Nov 2026): a no names its version, and a newer version sent
    // after a no says both what is waited for and what they said no to
    const word = clientStandingWords(post as never)
    const before = earlierNo(post as never)
    return (
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 text-[13px]" data-one-portal-line>
        {(post.stage === 'booked' || review) && (
          <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${state === 'approved' ? 'bg-tint-green' : state === 'not_approved' ? 'bg-tint-red' : before != null ? 'bg-tint-amber' : 'bg-foreground/[0.06]'}`}
            title={(state === 'not_approved' || state === 'approved' || before != null) && review?.note ? `“${review.note}”` : undefined}>
            {word}{state === 'approved' && review?.by && review.by !== 'the client' ? ` by ${review.by}` : ''}{state === 'approved' && review?.note ? ', with a comment' : ''}
          </span>
        )}
        {changedSinceApproval(post as never) && (
          <span className="rounded-full bg-tint-amber px-2.5 py-1 text-[12px] font-semibold" title="Their approval stands; send them the preview if they should look again.">Changed since approved</span>
        )}
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">If the client hasn&apos;t approved:</span>
          {select}
        </label>
        {portalLink && (
          <>
            {ownPage && (
              <button type="button" onClick={copyLink} data-copy-portal-link title="The client's page for this post"
                className="inline-flex min-h-9 items-center rounded-full border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-muted">
                Copy link · this post
              </button>
            )}
            <button type="button" onClick={copyAll} data-copy-portal-link-all title="The client's Scheduling page, with every post"
              className="inline-flex min-h-9 items-center rounded-full border border-border bg-surface px-3 text-[13px] font-semibold hover:bg-muted">
              Copy link · all posts
            </button>
            <NotifyClientButton clientId={post.client_id} tab="scheduling" id={post.id} className="h-9 rounded-full px-3 text-[13px] font-semibold" />
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-inner border border-border p-2.5 text-[13px]" data-one-portal-line>
      {post.stage === 'booked' || review ? (
        <p>
          <span className="font-semibold">The client:</span>{' '}
          {state === 'not_approved' && review
            // on a Draft the note is already the header's "The client asked for a change" line — not twice
            ? <>Not approved{review.by && review.by !== 'the client' ? ` by ${review.by}` : ''}{review.note && post.stage !== 'draft' ? ` — “${review.note}”` : ''}</>
            : choice === 'none' && state === 'not_reviewed' ? 'Not asked — this post needs no approval' : REVIEW_WORDS[state]}
          {state === 'approved' && review?.by && review.by !== 'the client' ? ` by ${review.by}` : ''}
          {state === 'approved' && review?.note ? `, with a comment — “${review.note}”` : ''}
        </p>
      ) : (
        <p className="text-muted-foreground">The client sees it on their portal once it is booked.</p>
      )}
      {changedSinceApproval(post as never) && (
        <p className="font-medium text-amber-700 dark:text-amber-300">Changed since the client approved — their approval stands; send them the preview if they should look again.</p>
      )}
      <label className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">If the client hasn&apos;t approved:</span>
        {select}
      </label>
      {portalLink && (
        <div className="flex flex-wrap items-center gap-2">
          {ownPage && (
            <button type="button" onClick={copyLink} data-copy-portal-link title="The client's page for this post"
              className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted">
              Copy portal link · this post
            </button>
          )}
          <button type="button" onClick={copyAll} data-copy-portal-link-all title="The client's Scheduling page, with every post"
            className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:bg-muted">
            Copy portal link · all posts
          </button>
          {/* the deliberate press that emails them this post's page — nothing is emailed until it is pressed */}
          <NotifyClientButton clientId={post.client_id} tab="scheduling" id={post.id} className="h-11 rounded-full px-4 text-[13px] font-semibold" />
        </div>
      )}
    </div>
  )
}
