import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Toaster } from 'sonner'
import PortalShell from '../../components/portal/PortalShell'
import { archivo, sometype } from '../../components/lama/fonts'
import FormFill from '../../components/forms/FormFill'
import { formByToken } from '../../lib/forms'
import type { Question } from '../../lib/forms-core'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'MD Media', robots: 'noindex, nofollow' }

/** PUBLIC: a form's own link (22 Dec 2026) — anyone with it may answer, no login. */
export default async function PublicFormPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const form = await formByToken(token)
  if (!form) notFound()
  return (
    <PortalShell className={`dbx ${archivo.variable} ${sometype.variable}`}>
      <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: 'var(--font-archivo), Helvetica, Arial, sans-serif' }}>
        <header className="border-b border-border">
          <div className="mx-auto flex min-h-14 max-w-[760px] items-center px-5 pr-14">
            <span className="flex items-center rounded-md bg-gradient-to-b from-zinc-800 to-zinc-950 px-2 py-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/MDLogo-trim.png" alt="MD Media" className="h-2.5 w-auto" />
            </span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[760px] px-5 py-8 sm:py-12">
          {form.status === 'open'
            ? <FormFill token={form.token} title={form.title} description={form.description} questions={(form.questions ?? []) as Question[]} />
            : <p className="rounded-card border border-border bg-card p-8 text-center text-[15px] text-muted-foreground">This form is not taking answers any more.</p>}
        </main>
        <Toaster position="top-center" />
      </div>
    </PortalShell>
  )
}
