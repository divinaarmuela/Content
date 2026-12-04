import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { table } from '@/lib/db'
import type { Client } from '@/lib/db-types'
import { isShareToken } from '../../../lib/connect-link-core'
import { statusFor } from '../../../lib/md-app'
import { archivo, sometype } from '../../../components/lama/fonts'
import PortalShell from '../../../components/portal/PortalShell'

/**
 * THE CLIENT'S META PAGE — /connect/<token>/meta (the owner, 4 Dec 2026). One button: sign in to Facebook, tick the
 * business's Page and Instagram, come back. It is for the monthly report: the numbers are then read from the
 * client's own Insights. No account of ours and no sign-in of ours; the token is the client's portal token.
 */
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Connect Facebook and Instagram | MD Media', robots: { index: false, follow: false } }

const WORDS: Record<string, { tone: 'good' | 'bad' | 'note'; title: string; body: string }> = {
  connected: { tone: 'good', title: 'Connected. Thank you.', body: 'Your Facebook Page and Instagram are linked. You can close this page.' },
  already: { tone: 'good', title: 'Already connected', body: 'Your accounts are linked. There is nothing more to do.' },
  nomatch: { tone: 'note', title: 'Signed in. One more step on our side.', body: 'We could not tell which of the accounts you shared belong to this business, so your account manager will pick them. You can close this page.' },
  denied: { tone: 'bad', title: 'Nothing was connected', body: 'The Facebook screen was closed before finishing. Press the button to try again.' },
  error: { tone: 'bad', title: 'That did not go through', body: 'Press the button to try again. If it happens twice, tell your account manager.' },
}

export default async function MetaConnectPage({ params, searchParams }: {
  params: Promise<{ token: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { token } = await params
  const q = await searchParams
  if (!isShareToken(token)) notFound()
  const client = (await table<Client>('clients').list({ where: r => r.share_token === token, limit: 1 }))[0]
  if (!client) notFound()
  const now = await statusFor(client.id)
  const linked = !!now.connection && now.assets.some(a => a.picked && a.kind !== 'ad_account')
  const doneParam = String((Array.isArray(q.done) ? q.done[0] : q.done) ?? '')
  const said = WORDS[linked && doneParam !== 'connected' ? 'already' : doneParam] ?? null
  const mono = { fontFamily: 'var(--font-sometype), monospace' }
  return (
    <PortalShell className={`dbx ${archivo.variable} ${sometype.variable}`}>
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-5 py-10 sm:px-8 sm:py-14" data-meta-connect>
        <header className="mb-8 flex flex-col gap-2">
          <p className="text-[11px] uppercase tracking-[0.2em] opacity-60" style={mono}>MD Media · {client.name}</p>
          <h1 className="text-[28px] font-semibold leading-tight sm:text-[34px]">Connect {client.name}&rsquo;s Facebook and Instagram</h1>
          <p className="max-w-prose text-[15px] leading-[1.5] opacity-80">
            This lets MD Media read your results straight from Facebook and Instagram, so your monthly report shows the
            same numbers you see in your own Insights.
          </p>
        </header>

        {said && (
          <div data-meta-done={doneParam || 'already'}
            className={`mb-6 rounded-2xl border p-4 ${said.tone === 'good' ? 'border-emerald-600/40 bg-emerald-600/10' : said.tone === 'bad' ? 'border-red-600/40 bg-red-600/10' : 'border-amber-500/50 bg-amber-400/15'}`}>
            <p className="text-[16px] font-semibold">{said.title}</p>
            <p className="mt-1 text-[14px] leading-[1.5] opacity-80">{said.body}</p>
          </div>
        )}

        {!linked && (
          <>
            <ol className="mb-6 flex flex-col gap-2 text-[15px] leading-[1.5]">
              <li><strong>1.</strong> Press the button and sign in to Facebook as the person who manages the business Page.</li>
              <li><strong>2.</strong> Choose your business, then this business&rsquo;s Facebook Page and its Instagram account.</li>
              <li><strong>3.</strong> Press Save. You come straight back here.</li>
            </ol>
            <a href={`/api/connect/${encodeURIComponent(token)}/meta`} data-meta-start
              className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-foreground px-6 text-[16px] font-semibold text-background sm:w-auto sm:self-start">
              Connect with Facebook
            </a>

            <p className="mt-3 max-w-prose text-[13px] leading-[1.5] opacity-70" data-meta-other>
              Facebook will ask which business your Page belongs to. If your Page is not in a Meta business, or that screen
              will not let you continue, <a href={`/api/connect/${encodeURIComponent(token)}/meta?kind=person`} className="font-semibold underline underline-offset-4">connect with your own Facebook login instead</a>.
              That way works too, but Facebook asks you to sign in again every 90 days.
            </p>
            <p className="mt-4 max-w-prose text-[13px] leading-[1.5] opacity-70">
              Facebook will list what MD Media&rsquo;s app is allowed to do. Nothing is posted or changed from this
              connection without your team&rsquo;s usual approval. You can remove it at any time in Facebook under
              Settings, Business integrations.
            </p>
          </>
        )}

        <footer className="mt-auto pt-12">
          <p className="text-[12px] uppercase tracking-[0.14em] opacity-50" style={mono}>MD Media · get seen · get known · get booked</p>
        </footer>
      </div>
    </PortalShell>
  )
}
