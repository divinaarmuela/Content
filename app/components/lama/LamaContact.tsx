import Reveal from './Reveal'
import { Scramble } from './Scramble'
import LamaContactForm from './LamaContactForm'

const CALENDLY = '/book-call?cta=lama-lamacontact'

export default function LamaContact({ gate = true }: { gate?: boolean } = {}) {
  return (
    <section id="contact" data-lama-title="BOOK A CALL" className="px-6 sm:px-10 pt-32 sm:pt-44 pb-40">
      <h2 className="font-lamah font-bold uppercase text-cream leading-[0.92] sm:leading-[0.8] tracking-[-0.02em] text-[clamp(2.4rem,7.5vw,7rem)] max-w-5xl">
        {['Ready to stop being', 'the best-kept secret?'].map((line, i) => (
          <Reveal key={line} gate={gate} delay={i * 120} className="block">
            {line}
          </Reveal>
        ))}
      </h2>
      <div className="mt-16 grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20 items-start">
        <div className="max-w-lg">
          <Scramble text="Get in touch" gate={gate} className="font-[family-name:var(--font-inter-tight),Inter_Tight,Arial,sans-serif] text-[13px] font-medium text-cream-dim" />
          <Reveal gate={gate} delay={100}>
            <p className="mt-6 font-lamah text-cream-dim text-lg leading-relaxed">
              Book a free strategy call. We&rsquo;ll look at where you&rsquo;re invisible, where the
              opportunity is, and exactly what we&rsquo;d do first. No obligation, no hard sell.
            </p>
          </Reveal>
        </div>
        <Reveal gate={gate} delay={150}>
          <LamaContactForm />
        </Reveal>
      </div>
      <Reveal gate={gate} delay={200}>
        <div className="mt-12 flex flex-wrap gap-4">
          <a
            href={CALENDLY}
            className="rounded-full border border-cream/30 bg-white/5 px-[26px] py-[14px] font-[family-name:var(--font-inter-tight),Inter_Tight,Arial,sans-serif] text-[15px] font-medium text-cream visited:text-cream no-underline hover:bg-cream hover:text-ink hover:border-cream transition-[background-color,color,border-color] duration-[350ms] ease-in-out"
          >
            Book a call →
          </a>
        </div>
      </Reveal>
    </section>
  )
}
