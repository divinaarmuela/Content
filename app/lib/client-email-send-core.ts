import { createHmac, timingSafeEqual } from 'node:crypto'
import { normEmail, sendId } from './client-email-core'

/**
 * The server half of client emails that needs no database: the unsubscribe link's signature, and the send loop with
 * its store and transport handed in (so the tests prove "a second attempt never resends" without a network).
 */

const tokenFor = (secret: string, email: string) =>
  createHmac('sha256', `client-email-unsubscribe:${secret}`).update(normEmail(email)).digest('base64url').slice(0, 32)

export function signUnsubscribe(secret: string, email: string): string {
  if (!secret) throw new Error('No signing secret for unsubscribe links (CREDENTIALS_KEY)')
  return tokenFor(secret, email)
}

export function verifyUnsubscribe(secret: string, email: string, token: string): boolean {
  if (!secret || !email || !token) return false
  const want = Buffer.from(tokenFor(secret, email))
  const got = Buffer.from(String(token))
  return want.length === got.length && timingSafeEqual(want, got)
}

export function unsubscribeUrl(base: string, secret: string, email: string): string {
  const e = normEmail(email)
  return `${base.replace(/\/$/, '')}/api/email-unsubscribe?e=${encodeURIComponent(e)}&t=${signUnsubscribe(secret, e)}`
}

export interface SendTarget { clientId: string; clientName: string; email: string; firstName: string }
export type SendOutcome = { email: string; status: 'sent' | 'failed' | 'skipped'; error?: string }
/** the chunk's answer; `limitHit` means SMTP2GO refused for a sending limit and `unsent` addresses were left for later */
export interface ChunkResult { results: SendOutcome[]; limitHit: boolean; unsent: number }

export interface SendDeps {
  /** atomically create the send row if absent; false when it already exists (someone already sent or is sending) */
  claim(id: string, row: { campaign_id: string; client_id: string; client_name: string; email: string; status: 'sending' }): Promise<boolean>
  mark(id: string, patch: { status: 'sent' | 'failed' | 'skipped'; error?: string | null; sent_at?: string | null; provider_id?: string | null }): Promise<void>
  /** undo a claim, so a later Continue can send to this address */
  release(id: string): Promise<void>
  isOptedOut(email: string): Promise<boolean>
  /** resolves to the provider's message id (null when it gave none) */
  send(target: SendTarget): Promise<string | null | void>
  pause(ms: number): Promise<void>
}

/** per request — small enough to finish well inside the function time limit (Martin's blast uses 40–60) */
export const BATCH_CAP = 50
export const PAUSE_EVERY = 10
export const PAUSE_MS = 1000

/** A refusal for volume, not for this address: SMTP2GO's plan/hourly limits, a 429. Sending more now only fails more. */
export function isLimitError(message: string): boolean {
  return /\blimit|quota|rate.?limit|too many|throttl|\b429\b|exceeded/i.test(message)
}

/** One email per address, never twice: each address is claimed before the send; an address already claimed (by a
 *  double-click, a retry, an earlier chunk) is reported skipped and not touched. A sending-limit refusal stops the
 *  chunk at once: that address's claim is released and the rest are left untouched, so Continue picks them all up. */
export async function runSends(campaignId: string, targets: SendTarget[], deps: SendDeps): Promise<ChunkResult> {
  if (targets.length > BATCH_CAP) throw new Error(`At most ${BATCH_CAP} emails per request`)
  const out: SendOutcome[] = []
  let sentSincePause = 0
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    const email = normEmail(t.email)
    const id = sendId(campaignId, email)
    const mine = await deps.claim(id, { campaign_id: campaignId, client_id: t.clientId, client_name: t.clientName, email, status: 'sending' })
    if (!mine) { out.push({ email, status: 'skipped', error: 'Already sent in this email' }); continue }
    if (await deps.isOptedOut(email)) {
      await deps.mark(id, { status: 'skipped', error: 'Unsubscribed' })
      out.push({ email, status: 'skipped', error: 'Unsubscribed' })
      continue
    }
    try {
      const providerId = await deps.send({ ...t, email })
      await deps.mark(id, { status: 'sent', sent_at: new Date().toISOString(), error: null, provider_id: providerId || null })
      out.push({ email, status: 'sent' })
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      if (isLimitError(error)) {
        await deps.release(id)
        return { results: out, limitHit: true, unsent: targets.length - i }
      }
      await deps.mark(id, { status: 'failed', error })
      out.push({ email, status: 'failed', error })
    }
    if (++sentSincePause >= PAUSE_EVERY) { sentSincePause = 0; await deps.pause(PAUSE_MS) }
  }
  return { results: out, limitHit: false, unsent: 0 }
}
