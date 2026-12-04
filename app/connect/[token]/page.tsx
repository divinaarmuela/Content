import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Toaster } from 'sonner'
import { table } from '@/lib/db'
import type { Client, SocialAccount } from '@/lib/db-types'
import { isShareToken, parseFor, parseMeta, parseNetworks, parseOff } from '../../lib/connect-link-core'
import { statusFor } from '../../lib/md-app'
import { BarChart3, Check } from 'lucide-react'
import { needsReconnect, readStoredHealth } from '../../lib/account-health-core'

const healthFacts = (raw: unknown) => {
  const h = readStoredHealth(raw)
  return { reconnect: needsReconnect(h), soon: h?.level === 'watch', reason: h?.reason ?? null }
}
import { archivo, sometype } from '../../components/lama/fonts'
import PortalShell from '../../components/portal/PortalShell'
import ConnectNetworks from './ConnectNetworks'

/**
 * THE CLIENT'S CONNECT PAGE — /connect/<token>?networks=…
 *
 * Opened from the link their account manager copied off Social channels.
 * No account of ours, no sign-in of ours: the token in the address is the
 * client's portal token, and the page lists the networks the manager ticked
 * with a Connect button on each. Pressing one runs THAT network's own
 * sign-in (Facebook's, TikTok's…) and comes back here; the accounts land
 * under this client and appear on the team's Schedule bar.
 *
 * Deliberately outside the middleware matcher, like /portal: served on any
 * host, with no Clerk session. `dynamic` because the accounts change the
 * moment the client says yes.
 */
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Connect your social accounts | MD Media',
  robots: { index: false, follow: false },
}

export default async function ConnectPage({ params, searchParams }: {
  params: Promise<{ token: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { token } = await params
  const q = await searchParams
  if (!isShareToken(token)) notFound()
  const client = (await table<Client>('clients').list({ where: r => r.share_token === token, limit: 1 }))[0]
  if (!client) notFound()

  const networksParam = Array.isArray(q.networks) ? q.networks[0] : q.networks
  // who the link is for: one of the client's people, or the business (15 Sep 2026)
  const forParam = parseFor(Array.isArray(q.for) ? q.for[0] : q.for)
  const forPerson = forParam
    ? await table<{ id: string; client_id: string; name: string }>('client_contacts').get(forParam).then(c => c && c.client_id === client.id ? c : null).catch(() => null)
    : null
  const networks = parseNetworks(networksParam ?? null)
  // what the link switched off (16 Oct 2026): off=comments,messaging (and the first links' inbox=0)
  const off = parseOff(Array.isArray(q.off) ? q.off[0] : q.off, Array.isArray(q.inbox) ? q.inbox[0] : q.inbox)
  const accounts = (await table<SocialAccount>('social_accounts').list({ by: { client_id: client.id } }))
    .filter(a => a.active !== false)
    .map(a => ({
      platform: String(a.platform), username: a.username ?? null, name: a.name ?? null,
      ...healthFacts((a as { health?: unknown }).health),
    }))
  // THE MONTHLY REPORT'S OWN CONNECT, on the same page (the owner, 4 Dec 2026): only when the link asks for it, only for
  // the business (never one of their people's own accounts), and said as done once their accounts are linked
  const askMeta = parseMeta(q.meta) && !forPerson
  const metaNow = askMeta ? await statusFor(client.id).catch(() => null) : null
  const metaLinked = !!metaNow?.connection && metaNow.assets.some(a => a.picked && a.kind !== 'ad_account')
  const justConnected = Array.isArray(q.connected) ? q.connected[0] : q.connected
  // the network sent them back with an error instead of an account
  const returnError = Array.isArray(q.error) ? q.error[0] : q.error

  return (
    <PortalShell className={`dbx ${archivo.variable} ${sometype.variable}`}>
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-5 py-10 sm:px-8 sm:py-14">
        <header className="mb-8 flex flex-col gap-2">
          <p className="text-[11px] uppercase tracking-[0.2em] opacity-60" style={{ fontFamily: 'var(--font-sometype), monospace' }}>
            MD Media · {client.name}
          </p>
          <h1 className="text-[28px] font-semibold leading-tight sm:text-[34px]">{forPerson ? `${forPerson.name}, connect your own accounts` : `Connect ${client.name}’s business accounts`}</h1>
          <p className="max-w-prose text-[15px] leading-[1.5] opacity-80">
            Press <strong>Connect</strong> next to each network, sign in to it as you normally would, and
            allow MD Media to post on your behalf. You come straight back here. Nothing is posted
            without your team’s process. This only lets the posts you approve go out.
          </p>
        </header>

        <ConnectNetworks
          token={token}
          networks={networks}
          networksParam={networksParam ?? ''}
          forContact={forPerson?.id ?? null}
          off={off}
          meta={askMeta}
          initial={accounts}
          justConnected={justConnected ?? null}
          returnError={returnError ?? null}
        />

        {askMeta && (
          <section className="mt-8 flex flex-col gap-3" data-meta-step aria-label="For your monthly report">
            <div className="flex flex-col gap-1">
              <h2 className="text-[18px] font-semibold leading-tight">For your monthly report</h2>
              <p className="max-w-prose text-[14px] leading-[1.5] opacity-80">
                One more sign-in, separate from posting. It lets MD Media read your results straight from Facebook and
                Instagram, so your report shows the same numbers you see in your own Insights.
              </p>
            </div>
            <div className="flex flex-col gap-3 rounded-inner border border-border bg-surface px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background"><BarChart3 className="h-5 w-5" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-semibold">Facebook and Instagram insights</p>
                  <p className="text-[13px] leading-snug opacity-70">{metaLinked ? 'Connected. Nothing more to do.' : 'Sign in to Facebook, choose your business, then your Page and its Instagram.'}</p>
                </div>
              </div>
              {metaLinked ? (
                <span className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-emerald-600/40 bg-emerald-600/10 px-5 text-[14px] font-semibold" data-meta-linked><Check className="h-4 w-4" aria-hidden /> Connected</span>
              ) : (
                <a href={`/api/connect/${encodeURIComponent(token)}/meta`} target="_blank" rel="noopener" data-meta-start
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background">
                  Connect for reports
                </a>
              )}
            </div>
            {!metaLinked && <p className="text-[12px] leading-snug opacity-60">It opens in a new tab. When it says Connected, come back to this page.</p>}
            {!metaLinked && (
              <p className="max-w-prose text-[12px] leading-snug opacity-60" data-meta-other>
                Facebook will ask which business your Page belongs to. If your Page is not in a Meta business, or that screen will not let you continue,{' '}
                <a href={`/api/connect/${encodeURIComponent(token)}/meta?kind=person`} target="_blank" rel="noopener" className="font-semibold underline underline-offset-4">connect with your own Facebook login instead</a>.
                That way works too, but Facebook asks you to sign in again every 90 days.
              </p>
            )}
          </section>
        )}

        <footer className="mt-auto pt-12">
          <p className="text-[12px] uppercase tracking-[0.14em] opacity-50" style={{ fontFamily: 'var(--font-sometype), monospace' }}>
            MD Media · get seen · get known · get booked
          </p>
        </footer>
        <Toaster position="top-center" />
      </div>
    </PortalShell>
  )
}
