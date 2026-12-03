'use client'

import { useEffect, useState } from 'react'
import { roleSatisfies, type Role } from '@/app/lib/identity-core'

export type Me = {
  id: string
  email: string
  name: string
  role: Role
  /** may pass work out of the quality check (Joy); a super admin always may */
  quality_reviewer?: boolean
  /** the ops contact the blocker ladder copies (Abby) */
  ops_contact?: boolean
  /** grades video edits at Colour grade (Martin, docs/COLOUR_GRADE_SPLIT_SPEC.md) */
  colourist?: boolean
  /** super admins only: is ANYBODY flagged as the quality reviewer? false
   *  means every quality check comes to the super admins until one is set */
  quality_reviewer_set?: boolean
  employment_type: 'employee' | 'contractor'
  timezone: string
  active: boolean
  /**
   * Present ONLY while somebody is acting as this person, and it names the
   * REAL account at the keyboard. Everything else on `me` — the role, the
   * name, the id — is the person being acted as, which is exactly why the
   * rest of the dashboard needs no special case at all.
   */
  acting_for?: { id: string; name: string; email: string } | null
}

const TZ_SYNCED = 'md-tz-synced'

/**
 * Keep the profile's zone in step with where the person actually is.
 *
 * `team_users.timezone` is not decoration: the Team Activity rollup decides
 * what is overdue with it, the assistant tells people the time in it, and the
 * greeting falls back to it. Its default is Melbourne, and nobody ever opens
 * Settings to change a field they did not know existed — so a contractor in
 * Manila was Melbourne to every one of those, for months.
 *
 * The browser knows. Once per session, quietly, if it disagrees with the
 * profile, the profile follows it. Silent by design: this is housekeeping, not
 * something to interrupt somebody's morning with a toast about. It is also
 * best-effort — a failed sync costs nothing, so it is never retried and never
 * surfaced.
 */
function syncTimezone(me: Me): void {
  try {
    if (sessionStorage.getItem(TZ_SYNCED)) return
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    sessionStorage.setItem(TZ_SYNCED, '1')
    if (!zone || zone === me.timezone) return
    void fetch('/api/team/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: zone }),
    }).catch(() => { /* best effort — the greeting reads the browser anyway */ })
  } catch {
    /* no sessionStorage (private mode), no zone — neither is worth a failure */
  }
}

/**
 * The signed-in user's role, from the server.
 *
 * Deliberately starts as `null` (unknown) rather than assuming a role. The
 * previous code defaulted to 'admin' when Clerk metadata was missing, which
 * meant an unknown identity rendered the *most* privileged UI — the failure
 * ran in the dangerous direction. Callers gate on `can(...)`, which is false
 * until the real role arrives.
 */
/**
 * Where the answer got to.
 *
 * `none` is the one that was missing, and it cost a new starter the whole
 * dashboard. A 403 from /api/team/me — "no invitation found for this account"
 * — was mapped to `me = null`, identical to "the answer has not arrived".
 * The layout treats an unknown role as still-loading, correctly, so a user
 * whose role would NEVER arrive sat in front of two skeletons forever. A
 * refusal is an answer, and has to be able to say so.
 */
export type IdentityState = 'loading' | 'ready' | 'none' | 'unreachable'

type Answer = { data: Me | null; state: 'ready' | 'none'; why: string | null }

/**
 * ONE QUESTION, SHARED (the owner, 4 Dec 2026: "why does this page sometimes take so long to load … remove
 * unnecessary fetches"). Every `useRole()` on a page used to ask `/api/team/me` for itself, and they did not ask
 * together: the dashboard frame asked, waited for the answer, and only then drew the page, whose own `useRole()`
 * asked the same question again from the start. Measured on Post approval that day: the first answer at 1.3 s, the
 * page's own at 2.6 s, and the board could not be drawn before the second.
 *
 * Now everything that asks within a few seconds of each other shares the one request and its answer. It is kept
 * only briefly, and only when it is a yes: a page opened later still asks afresh, so a changed role or a removed
 * account is picked up as before. Acting as somebody reloads the whole page (ActAs), which empties this. What a
 * person may DO is decided by the server on every request; this only spares the screen a repeat question.
 */
const SHARED_FOR_MS = 10_000
let sharedAnswer: { at: number; answer: Promise<Answer> } | null = null

function askWhoIAm(): Promise<Answer> {
  if (typeof window !== 'undefined' && sharedAnswer && Date.now() - sharedAnswer.at < SHARED_FOR_MS) return sharedAnswer.answer
  const answer: Promise<Answer> = fetch('/api/team/me')
    .then(async r => {
      if (r.ok) return { data: await r.json() as Me, state: 'ready' as const, why: null }
      // 401/403/404 are answers: this account has no place in the team yet
      const body = await r.json().catch(() => ({})) as { error?: string }
      return {
        data: null,
        state: 'none' as const,
        why: typeof body.error === 'string' && body.error.trim() ? body.error : null,
      }
    })
  if (typeof window !== 'undefined') {
    const mine = { at: Date.now(), answer }
    sharedAnswer = mine
    // a refusal or a dropped connection is never kept: the next one to ask, asks the server
    const forget = () => { if (sharedAnswer === mine) sharedAnswer = null }
    answer.then(a => { if (a.state !== 'ready') forget() }, forget)
  }
  return answer
}

export function useRole() {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [identity, setIdentity] = useState<IdentityState>('loading')
  /** the server's own reason, when it gave one — it is written for a person */
  const [reason, setReason] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    askWhoIAm()
      .then(({ data, state, why }) => {
        if (cancelled) return
        setMe(data)
        setIdentity(data ? state : state)
        setReason(why)
        setLoading(false)
        if (data) syncTimezone(data as Me)
      })
      .catch(() => {
        // a dropped connection is not the same as being turned away, and must
        // not be shown as one
        if (cancelled) return
        setIdentity('unreachable')
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  return {
    me,
    loading,
    identity,
    /** the server answered, and the answer was no */
    noAccount: identity === 'none' || identity === 'unreachable',
    reason,
    role: me?.role ?? null,
    /** Does this user meet a minimum role? False while unknown. */
    can: (required: Role) => (me ? roleSatisfies(me.role, required) : false),
  }
}
