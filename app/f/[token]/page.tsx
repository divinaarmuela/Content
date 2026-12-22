import type { Metadata, Viewport } from 'next'
import { notFound } from 'next/navigation'
import { archivo, sometype } from '../../components/lama/fonts'
import FormFill from '../../components/forms/FormFill'
import { formByToken } from '../../lib/forms'
import type { Question } from '../../lib/forms-core'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'MD Media', robots: 'noindex, nofollow' }
export const viewport: Viewport = { width: 'device-width', initialScale: 1 }

/** PUBLIC: a form's own link (22 Dec 2026) — anyone with it may answer, no login. Drawn as the discovery form is. */
export default async function PublicFormPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const form = await formByToken(token)
  if (!form) notFound()
  return (
    <div className={`${archivo.variable} ${sometype.variable}`}>
      {form.status === 'open'
        ? <FormFill token={form.token} title={form.title} description={form.description} questions={(form.questions ?? []) as Question[]} />
        : (
          <div className="flex min-h-screen flex-col items-center justify-center bg-ink px-6 text-cream">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/MDLogo-trim.png" alt="MD Media" className="mb-10 h-6 w-auto" />
            <p className="max-w-[40ch] text-center font-lamah text-[20px] text-cream-dim">This form is not taking answers any more.</p>
          </div>
        )}
    </div>
  )
}
