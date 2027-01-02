'use client'

import { postPath } from '../lib/case-studies-core'
import { useMemo, useState } from 'react'
import Reveal from '../components/lama/Reveal'
import Rule from '../components/lama/Rule'
import SiteMedia from '../components/SiteMedia'
import type { JournalPost } from '../lib/journalPosts'

/**
 * Journal index in the static-pack design: hero with an entry count, one
 * featured post, a topic rail, then thin-line numbered rows.
 *
 * The rail is built from the posts' own topics rather than a fixed list — same
 * reasoning as the /work service chips. A topic typed in the CMS becomes a
 * filter here with nothing else to edit.
 *
 * Labels, chips and buttons are in Inter Tight, not the typewriter face, and
 * the buttons are pills whose colours invert on hover: the client's "the fonts
 * and boxes around the buttons look very AI" (29 Dec 2026), as on the homepage.
 */
const SANS = 'font-[family-name:var(--font-inter-tight),Helvetica,Arial,sans-serif]'
const INVERT = 'transition-[background-color,color,border-color] duration-[350ms] ease-[ease]'

function SubscribeForm() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [message, setMessage] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (state === 'sending') return
    setState('sending')
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? 'Something went wrong')
      setState('done')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Something went wrong')
      setState('error')
    }
  }

  if (state === 'done') {
    return (
      <p className={`mt-6 ${SANS} text-[15px] text-cream`}>
        You&rsquo;re on the list. First field notes coming soon. ✓
      </p>
    )
  }

  return (
    <form onSubmit={submit} className="mt-6">
      <div className="flex flex-wrap gap-3">
        <input
          type="email"
          required
          value={email}
          onChange={e => { setEmail(e.target.value); if (state === 'error') setState('idle') }}
          placeholder="your@email.com"
          aria-label="Email address"
          className={`min-w-0 flex-1 basis-52 rounded-full border border-cream/25 bg-transparent px-6 py-[14px] ${SANS} text-[16px] text-cream placeholder:text-cream/35 focus:border-cream/60 focus:outline-none`}
        />
        <button
          type="submit"
          disabled={state === 'sending'}
          className={`inline-flex items-center justify-center gap-2 rounded-full border border-cream bg-cream px-[26px] py-[14px] ${SANS} text-[15px] font-medium text-ink ${INVERT} hover:bg-transparent hover:text-cream disabled:opacity-50`}
        >
          {state === 'sending' ? 'Subscribing…' : 'Subscribe'} <span aria-hidden="true">&rarr;</span>
        </button>
      </div>
      {state === 'error' && (
        <p className={`mt-3 ${SANS} text-sm text-[#E2725B]`}>{message}</p>
      )}
    </form>
  )
}

export default function JournalIndex({ posts }: { posts: JournalPost[] }) {
  const [topic, setTopic] = useState<string>('all')

  const topics = useMemo(() => {
    const seen = new Map<string, string>()
    for (const p of posts) {
      const label = p.category.trim()
      if (label && !seen.has(label.toLowerCase())) seen.set(label.toLowerCase(), label)
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b))
  }, [posts])

  // a topic that has since been renamed would strand the reader on an empty
  // list with no way back
  const active = topic !== 'all' && topics.includes(topic) ? topic : 'all'

  const featured = posts.find(p => p.featured) ?? posts[0]
  const rest = posts.filter(p => p.slug !== featured?.slug)
  const visible = rest.filter(
    p => active === 'all' || p.category.toLowerCase() === active.toLowerCase(),
  )

  return (
    <main className="relative z-10">
      {/* ── HERO ── */}
      <header className="px-6 pt-32 sm:px-10 sm:pt-36">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <p className={`m-0 ${SANS} text-[13px] font-medium text-cream/55`}>
              The journal / Field notes on getting seen
            </p>
            <h1 className="mt-6 font-lamah font-medium text-cream leading-[0.98] tracking-[-0.04em] text-[clamp(2.8rem,9vw,7rem)]">
              <span className="block overflow-hidden">
                <Reveal gate={false}><span className="block pb-[0.08em]">Journal</span></Reveal>
              </span>
            </h1>
          </div>
          <p className={`max-w-[38ch] ${SANS} text-cream/60 text-[clamp(1rem,1.3vw,1.15rem)] leading-[1.55]`}>
            Writing on content, brand, and visibility for established brands ready to scale.
            <br />
            <span className="text-[13px] font-medium text-cream/40">
              {posts.length} {posts.length === 1 ? 'entry' : 'entries'}
            </span>
          </p>
        </div>
        <div className="mt-12 h-px bg-cream/15" />
      </header>

      {/* ── FEATURED ── */}
      {featured && (
        <section className="px-6 pt-[clamp(40px,6vh,72px)] sm:px-10">
          <a href={postPath(featured)} className="group block text-cream no-underline">
            {featured.coverUrl && (
              <div className="relative overflow-hidden rounded-[14px]">
                <SiteMedia
                  src={featured.coverUrl}
                  alt={featured.title}
                  className="block aspect-[21/9] w-full bg-ink object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
                />
                <span className={`absolute bottom-3 left-4 rounded-full bg-cream px-3 py-1 ${SANS} text-xs font-medium text-ink`}>
                  Featured
                </span>
              </div>
            )}
            <div className={`mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 ${SANS} text-[13px] text-cream/55`}>
              {featured.category && (
                <span className="rounded-full bg-cream/[0.08] px-3 py-1 text-xs font-medium uppercase tracking-[0.04em] text-cream">
                  {featured.category}
                </span>
              )}
              <span>{featured.readMins} min read</span>
              {featured.dateLabel && <span>{featured.dateLabel}</span>}
            </div>
            <h2 className="mt-4 max-w-[22ch] font-lamah font-medium leading-[1.08] tracking-[-0.03em] text-[clamp(1.8rem,4vw,3.2rem)]">
              {featured.title}
            </h2>
            {featured.standfirst && (
              <p className={`mt-4 max-w-[60ch] ${SANS} text-cream/60 text-[1.05rem] leading-[1.55]`}>
                {featured.standfirst}
              </p>
            )}
          </a>
        </section>
      )}

      {/* ── TOPIC RAIL ── */}
      {topics.length > 0 && (
        <section className="px-6 pt-[clamp(48px,8vh,90px)] sm:px-10">
          <div className="h-px bg-cream/15" />
          <div className="flex flex-wrap items-center gap-2.5 py-5">
            <span className={`mr-2 ${SANS} text-[13px] font-medium text-cream/45`}>
              Topics
            </span>
            {['all', ...topics].map(key => (
              <button
                key={key}
                type="button"
                onClick={() => setTopic(key)}
                className={`cursor-pointer appearance-none rounded-full border min-h-[44px] px-4 py-2 ${SANS} text-sm font-medium ${INVERT} ${
                  active === key
                    ? 'border-cream bg-cream text-ink'
                    : 'border-cream/15 bg-cream/[0.06] text-cream/80 hover:border-cream hover:bg-cream hover:text-ink'
                }`}
              >
                {key === 'all' ? 'All' : key}
              </button>
            ))}
          </div>
          <div className="h-px bg-cream/15" />
        </section>
      )}

      {/* ── INDEX ROWS ── */}
      {/* On hover the title dims while the meta brightens, and the rule
          underneath is two layers — a grey one that grows once on arrival,
          with a white one growing over it from the left on hover. The ◆ and
          the 01, 02 counters went with the typewriter labels (29 Dec 2026). */}
      <section className="px-6 pb-[clamp(70px,10vh,120px)] pt-[clamp(24px,4vh,48px)] sm:px-10">
        {visible.length === 0 ? (
          <p className={`py-16 text-center ${SANS} text-cream/50`}>Nothing under that topic yet.</p>
        ) : (
          <ul className="flex flex-col">
            {visible.map(post => (
              <li key={post.slug} className="group">
                <a
                  href={postPath(post)}
                  className={`grid grid-cols-1 items-baseline gap-x-8 gap-y-2 py-6 ${SANS} text-cream no-underline md:grid-cols-[1fr_auto_auto]`}
                >
                  <h3 className="font-lamah font-medium leading-[1.2] tracking-[-0.02em] text-[clamp(1.1rem,2vw,1.6rem)] transition-opacity duration-300 group-hover:opacity-60">
                    {post.title}
                  </h3>
                  {post.category && (
                    <span className="text-xs font-medium uppercase tracking-[0.04em] text-cream/50 transition-colors duration-300 group-hover:text-cream">
                      {post.category}
                    </span>
                  )}
                  <span className="text-[13px] text-cream/45 transition-colors duration-300 group-hover:text-cream md:text-right">
                    {[post.dateLabel, `${post.readMins} min`].filter(Boolean).join(' · ')}
                  </span>
                </a>
                <div className="relative">
                  <Rule once className="bg-cream/25" />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 h-0.5 origin-left scale-x-0 bg-cream transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-x-100"
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── NEWSLETTER ── collects into newsletter_subscribers via /api/subscribe */}
      <section className="border-t border-cream/[0.12] px-6 py-[clamp(70px,11vh,140px)] sm:px-10">
        <div className="grid items-center gap-[clamp(28px,5vw,80px)] lg:grid-cols-[1.1fr_1fr]">
          <h2 className="m-0 font-lamah font-medium text-cream leading-[1.05] tracking-[-0.03em] text-[clamp(1.8rem,4vw,3rem)]">
            Field notes, straight to your inbox.
          </h2>
          <div>
            <p className={`m-0 ${SANS} text-cream/60 text-[1.02rem] leading-[1.55]`}>
              Occasional, practical writing on getting seen, known, and booked. No spam,
              unsubscribe anytime.
            </p>
            <SubscribeForm />
          </div>
        </div>
      </section>
    </main>
  )
}
