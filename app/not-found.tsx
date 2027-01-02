import type { Metadata } from 'next'
import { archivo, sometype, interTight } from './components/lama/fonts'
import MdNav from './components/md-nav/MdNav'
import MdFooter from './components/md-footer/MdFooter'

export const metadata: Metadata = { title: 'Page not found | MD Media', robots: 'noindex' }

/** An address that does not exist: the site's own header and footer, and a way on (mobile audit, 2 Jan 2027). */
export default function NotFound() {
  return (
    <div className={`${archivo.variable} ${sometype.variable} ${interTight.variable} bg-ink min-h-screen`}>
      <MdNav band />
      <main className="mx-auto max-w-[1180px] px-6 pb-28 pt-28 font-[family-name:var(--font-inter-tight),Helvetica,Arial,sans-serif] sm:px-10">
        <h1 className="m-0 max-w-[16ch] font-lamah text-[clamp(2.2rem,5.5vw,4.4rem)] font-medium leading-[1.02] tracking-[-0.035em] text-cream">This page isn’t here.</h1>
        <p className="mt-6 max-w-[48ch] text-[17px] leading-[1.55] text-cream/70">The link may be old or mistyped. If someone sent it to you, ask them for a new one.</p>
        <div className="mt-9 flex flex-wrap gap-3">
          <a href="/" className="inline-flex min-h-[48px] items-center rounded-full bg-cream px-[26px] text-[15px] font-medium text-ink no-underline visited:text-ink">Go to the homepage</a>
          <a href="/book-call" className="inline-flex min-h-[48px] items-center rounded-full border border-solid border-cream/30 px-[26px] text-[15px] font-medium text-cream no-underline visited:text-cream">Book a call</a>
        </div>
      </main>
      <MdFooter cta={false} />
    </div>
  )
}
