/**
 * TRIAL REELS — the pure half.
 *
 * Instagram can show a Reel to people who do NOT follow the account first,
 * and only later — by hand, or on its own when the trial does well — put it
 * in front of the followers. Zernio carries it as
 * `platformSpecificData.trialParams.graduationStrategy` on the Instagram
 * entry (docs.zernio.com/platforms/instagram); `publish-core` already sends
 * it when the kind is a Reel. This file holds the words and the one rule
 * everything else asks — is this post a trial? — so the post window, the
 * preview, the calendar, the Post approval card, the Posts page and the
 * emails all say the same thing (the owner, 10 Sep 2026: "trial reels, we
 * need to emphasise this feature… per post basis… on the modal").
 */

export type TrialStrategy = 'MANUAL' | 'SS_PERFORMANCE'

export const TRIAL_STRATEGIES: readonly TrialStrategy[] = ['MANUAL', 'SS_PERFORMANCE']

/** The three answers the post window offers, in order. '' is an ordinary Reel. */
export const TRIAL_CHOICES: readonly { value: '' | TrialStrategy; label: string; help: string }[] = [
  {
    value: '',
    label: 'Everyone',
    help: 'An ordinary Reel: followers and non-followers see it from the start.',
  },
  {
    value: 'MANUAL',
    label: 'Non-followers first — we decide',
    help: 'Non-followers see it first. You share it to followers from the Instagram app when ready.',
  },
  {
    value: 'SS_PERFORMANCE',
    label: 'Non-followers first — Instagram decides',
    help: 'Non-followers see it first. Instagram shares it to followers if it does well.',
  },
]

/** The one sentence under the switch. */
export const TRIAL_SENTENCE =
  'A Trial Reel is shown to people who do not follow this account, and stays off the profile and the followers’ feed until it graduates. Instagram reports how it did after about a day.'

/** Instagram's floor for trial reels on a business or creator account, which
 *  is the only kind we post to. The refusal itself says "1,000+" ("Trial Reels
 *  require an Instagram account with 1,000+ followers", 10 Sep 2026), and that
 *  number was believed until the posts were read on 17 Dec 2026: Intersign went
 *  out as a trial twice at 545 followers (15 and 16 Dec), Bare Society Laser
 *  was refused at 165 and at 197. 200 is the figure Instagram's help is quoted
 *  as giving for professional accounts (1,000 is for personal ones). */
export const TRIAL_MIN_FOLLOWERS = 200

export function isTrialStrategy(v: unknown): v is TrialStrategy {
  return v === 'MANUAL' || v === 'SS_PERFORMANCE'
}

/** "Trial Reel · non-followers first, we decide when it goes to followers" — or null. */
export function trialWords(strategy: unknown): string | null {
  if (!isTrialStrategy(strategy)) return null
  return strategy === 'MANUAL'
    ? 'Trial Reel · non-followers first, we decide when it goes to followers'
    : 'Trial Reel · non-followers first, Instagram decides when it goes to followers'
}

/**
 * Is this Instagram target going out as a trial? Only a Reel can be one:
 * the publisher drops the setting on a feed post or a Story, so a tag that
 * said "trial" over one of those would be a lie.
 */
export function isTrialTarget(
  platform: string | null | undefined,
  options: { kind?: string | null; trialGraduation?: unknown } | null | undefined,
): boolean {
  if (String(platform ?? '').toLowerCase() !== 'instagram') return false
  if (!isTrialStrategy(options?.trialGraduation)) return false
  const kind = String(options?.kind ?? 'reel').toLowerCase()
  return kind === 'reel'
}

/**
 * The trial strategy on a post, from its per-channel extras and the client's
 * accounts (an extra is keyed by account id, and only an Instagram account's
 * extra counts). Null when the post is not a trial.
 */
export function postTrial(
  perChannel: Record<string, { kind?: string | null; trialGraduation?: unknown } | null | undefined> | null | undefined,
  accounts: readonly { id: string; platform: string }[],
): TrialStrategy | null {
  if (!perChannel) return null
  for (const a of accounts) {
    const extras = perChannel[a.id]
    if (isTrialTarget(a.platform, extras)) return extras!.trialGraduation as TrialStrategy
  }
  return null
}

/**
 * THE 1,000 FLOOR IS SAID WHERE THE TRIAL IS PICKED, WITH THE ACCOUNT'S OWN NUMBER (the owner, 15 Dec 2026, after
 * Bare Society Laser's Trial Reel of 12 Dec was refused at 196 followers: "put there instagram acc should be more
 * than 1000 in the text there and show current instagram account number"). The count is the newest day in the
 * account's `follower_months` rows — the same daily read the Social page shows.
 */

/** the two `follower_months` months worth asking for, newest first: this one and the one before ('YYYY-MM', Melbourne) */
export function trialFollowerMonths(now: Date): [string, string] {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit' }).formatToParts(now)
  const y = Number(parts.find(p => p.type === 'year')?.value)
  const m = Number(parts.find(p => p.type === 'month')?.value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return [`${y}-${pad(m)}`, m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`]
}

/** the newest follower count in those rows (given newest month first), or null when none holds a number */
export function newestFollowerCount(rows: readonly ({ days?: Record<string, unknown> | null } | null | undefined)[]): number | null {
  for (const row of rows) {
    const days = Object.keys(row?.days ?? {}).filter(d => typeof row!.days![d] === 'number').sort()
    const day = days[days.length - 1]
    if (day) return row!.days![day] as number
  }
  return null
}

/**
 * The sentence under the Trial Reel choices; `short` = our count is under the floor. It only WARNS — the choice stays
 * open, because our count is a daily read and may be behind (the owner, 15 Dec 2026: "still allow them to post …
 * our follower count might not be updated").
 */
export function trialFollowersLine(count: number | null, handle?: string | null): { text: string; short: boolean } {
  const who = handle ? `@${String(handle).replace(/^@/, '')}` : 'This account'
  const rule = `Instagram only allows a Trial Reel on a business or creator account with ${TRIAL_MIN_FOLLOWERS.toLocaleString('en-AU')} or more followers.`
  if (count == null) return { text: `${rule} We do not have a follower count for ${who} yet.`, short: false }
  const has = `${who} had ${count.toLocaleString('en-AU')} at our last count`
  return count < TRIAL_MIN_FOLLOWERS
    ? { text: `${rule} ${has}, so Instagram may refuse it. You can still send it.`, short: true }
    : { text: `${rule} ${has}.`, short: false }
}

/**
 * A FEED PREVIEW LEAVES TRIAL REELS OUT UNLESS ASKED (the owner, 15 Dec 2026: "by default without trial reel to
 * show … a toggle with or without, without by default"). A Trial Reel stays off the profile until it graduates, so
 * the grid without them is the grid a visitor sees. The post being looked at (`keep`) is never taken out of its own
 * preview.
 */
export function withoutTrials<T>(items: readonly T[], show: boolean, isTrial: (item: T) => boolean, keep: (item: T) => boolean = () => false): T[] {
  return show ? [...items] : items.filter(i => keep(i) || !isTrial(i))
}

/** the words beside the tick box: how many are being left out, or that there are none */
export function trialToggleWords(trials: number): string {
  return trials === 0 ? 'Show Trial Reels (none here)' : `Show Trial Reels (${trials})`
}
