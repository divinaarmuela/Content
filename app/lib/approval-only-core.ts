/**
 * APPROVAL ONLY — pure rules, no I/O (the owner, 8 Dec 2026: "allow the card to be made even though it's disconnected,
 * it's fine, we just want approval … add a tag in the card, then when they choose in the dropdown the socials allow
 * them to still pick it … say approvals only, but once it's connected it will post").
 *
 * A post may be aimed at an account that WAS connected and is not now (its `social_accounts` row is kept, `active`
 * false — so the team still sees which account it was). Such a post is made, checked, booked in and shown to the
 * client for approval like any other, and wears the tag below. What changes is only its publish job:
 *
 *   - the job WAITS in the queue instead of being handed to the provider, which would refuse it and send the post
 *     back to Ready to post before the client ever saw it (`accountHold`);
 *   - a reconnect keeps the account's row (publish.syncSocialAccounts), so the moment it is connected again the job
 *     is handed over for its time, as if it had always been connected;
 *   - 30 minutes before its time the waiting stops whatever the account says, so the networks that ARE connected
 *     still go out on time. A network still disconnected then is refused by the provider and reported the way any
 *     failed network is ("Posted in part", or back to Ready to post with the reason). Nothing is ever posted late on
 *     its own: a time that has passed needs a person to pick a new one.
 *
 * A post whose accounts are all connected is untouched by every rule in this file.
 */

import { networkName } from './publish-core'
import type { AccountRef, PostState } from './post-stage-core'

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/** The networks of this post whose account is on file but not connected, by name, once each. */
export function disconnectedNetworks(channels: readonly string[], accounts: readonly AccountRef[]): string[] {
  const byId = new Map(accounts.map(a => [a.id, a]))
  const out: string[] = []
  for (const id of channels) {
    const a = byId.get(id)
    if (!a || a.live !== false) continue
    const name = networkName(a.platform)
    if (!out.includes(name)) out.push(name)
  }
  return out
}

/** The stages a post can still be "approval only" in: it has not gone out, and has not been cancelled. */
const OPEN_STAGES: readonly string[] = ['draft', 'quality_check', 'with_client', 'ready', 'booked']

/**
 * THE TAG, and the one sentence under it — null when every account is connected, when the accounts have not been
 * loaded (nothing is said on a guess), or once the post is out or cancelled.
 */
export function approvalOnly(
  post: Pick<PostState, 'stage' | 'channels'>,
  accounts: readonly AccountRef[] | null | undefined,
): { label: string; line: string } | null {
  if (!accounts || !OPEN_STAGES.includes(post.stage)) return null
  const off = disconnectedNetworks(post.channels, accounts)
  if (off.length === 0) return null
  const all = off.length === new Set(post.channels).size
  const names = joinNames(off)
  return {
    label: 'Approval only',
    line: off.length === 1 && all
      ? `${names} is not connected, so this post is for approval only. It goes out at its time once ${names} is connected again.`
      : off.length === 1
        ? `${names} is not connected, so this post is for approval only there. It goes out there at its time once ${names} is connected again.`
        : `${names} are not connected, so this post is for approval only on those. It goes out there at its time once they are connected again.`,
  }
}

/* ── the publish job ────────────────────────────────────────────────────── */

/** How long before its time a waiting job is let go: the dispatcher runs every 10 minutes and the provider needs 15
 *  minutes' notice, so the connected networks of a post still make their time (as one-portal's PARTIAL_HOLD_LEAD_MS). */
export const ACCOUNT_HOLD_LEAD_MS = 30 * 60 * 1000

/** What the waiting job's row says, so the Posts page and the Log read why nothing has been sent yet. */
export const ACCOUNT_WAITING = 'Waiting for the account to be connected again — approved posts go out at their time once it is.'

/**
 * SHOULD THIS QUEUED JOB WAIT FOR ITS ACCOUNT? True while one of the networks it goes to has an account on file for
 * this client and NONE of that network's accounts is connected — and its time is still more than 30 minutes off.
 * A network with no account row at all is not judged here (the booking rules refused that long before a job was made).
 * A job with no time (Post now) never waits, and neither does one on our own Meta connection, which has its own lane.
 */
export function accountHold(input: {
  provider?: string | null
  scheduledFor: string | null | undefined
  platforms: readonly string[]
  accounts: readonly { platform?: unknown; active?: unknown }[]
  nowMs: number
}): boolean {
  if (input.provider) return false
  const t = Date.parse(String(input.scheduledFor ?? ''))
  if (!Number.isFinite(t) || t - input.nowMs <= ACCOUNT_HOLD_LEAD_MS) return false
  for (const raw of new Set(input.platforms.map(p => String(p).toLowerCase()))) {
    const mine = input.accounts.filter(a => String(a.platform ?? '').toLowerCase() === raw)
    if (mine.length > 0 && mine.every(a => a.active === false)) return true
  }
  return false
}

/**
 * THE DISPATCHER LEAVES A WAITING JOB ALONE until its time is near — so jobs that wait for weeks never fill the fifty
 * places each ten-minute run has. A reconnect clears the mark (publish.syncSocialAccounts), and the job is then taken
 * on the next run like any other.
 */
export function skipWaitingJob(job: { waiting_on_account?: unknown; scheduled_for?: unknown }, nowMs: number): boolean {
  if (job.waiting_on_account !== true) return false
  const t = Date.parse(String(job.scheduled_for ?? ''))
  return Number.isFinite(t) && t - nowMs > ACCOUNT_HOLD_LEAD_MS
}
