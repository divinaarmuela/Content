import { platformLabel, monthLabel } from '../../../lib/client-report-core'
import { DEFINITIONS, followerProvider, givesWords, hasValue, providerOf, type AccountMetric, type MetricPlatform } from '../../../lib/report-v2/definitions'
import type { MonthMetric, V2Platform } from '../../../lib/report-v2/types'
import FigureCard from './FigureCard'

/** REPORT V2 — one account's month, driven entirely by the definition list and each figure's state */

const LABEL: Record<MonthMetric, string> = {
  views: 'Views', reach: 'Accounts reached', interactions: 'Interactions', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves',
  profileVisits: 'Profile visits', linkTaps: 'Bio link taps', accountsEngaged: 'Accounts engaged', replies: 'Replies', reposts: 'Reposts', websiteClicks: 'Website clicks',
}
const HEADLINE: readonly MonthMetric[] = ['views', 'reach', 'interactions']
const PARTS: readonly MonthMetric[] = ['likes', 'comments', 'shares', 'saves']
const MORE: readonly MonthMetric[] = ['profileVisits', 'linkTaps', 'accountsEngaged', 'replies', 'reposts', 'websiteClicks']
const KIND_WORD = { reel: 'Reels / videos', carousel: 'Carousels', image: 'Images', story: 'Stories', text: 'Text posts' } as const
const MIX_WORD: Record<string, string> = {
  follower: 'Followers', nonFollower: 'Non-followers', newViewer: 'New viewers', returnViewer: 'Returning viewers',
  forYou: 'For You', follow: 'Following', personalProfile: 'Profile', search: 'Search', sound: 'Sound', directMessage: 'Messages', other: 'Other',
}

export default function PlatformSection({ p, month }: { p: V2Platform; month: string }) {
  const name = platformLabel(p.platform)
  const defs = DEFINITIONS[p.platform as MetricPlatform] ?? {}
  const given = (k: AccountMetric) => !!defs[k]
  const byPosts = p.countedAs === 'posts'
  const f = p.followers
  // which count the gain is: Instagram's own follows − unfollows, or the daily follower count (first day → last day)
  const by = (fig: { source?: string | null }) => providerOf(fig.source, p.via, p.livePosts)
  const igOwn = f.follows != null && f.unfollows != null ? `${f.follows.toLocaleString('en-AU')} follows − ${f.unfollows.toLocaleString('en-AU')} unfollows, as ${name} counts them` : null
  const byCount = f.start != null && f.end != null && f.trackedFrom ? `${f.start.toLocaleString('en-AU')} on ${f.trackedFrom} → ${f.end.toLocaleString('en-AU')}, the follower count read once a day` : null
  const gainIsIgOwn = /follows_and_unfollows/.test(String(f.gained.source ?? ''))
  const followerNote = gainIsIgOwn ? igOwn : byCount ? (igOwn ? `${byCount}. Instagram’s own count for the month: ${igOwn}` : byCount) : igOwn
  return (
    <section className="flex flex-col gap-4" data-platform={p.platform}>
      <header className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-[20px] font-semibold">{name}</h2>
        {p.handle && <span className="text-[14px] text-muted-foreground">@{p.handle}</span>}
        <span className="ml-auto text-[13px] text-muted-foreground">{monthLabel(month)} · {p.posts.length} {p.posts.length === 1 ? 'post' : 'posts'}</span>
      </header>
      <div className="rounded-card border border-border bg-muted/40 p-3 text-[13px]">
        <strong>What {name} gives per post: </strong>
        {givesWords(p.platform).map(g => `${KIND_WORD[g.kind]}: ${g.stats.length ? g.stats.join(', ') : 'nothing'}`).join(' · ')}
        {byPosts && <div className="mt-1 text-muted-foreground">These totals are the month&apos;s own posts&apos; numbers, not the whole month — so there is no comparison with last month.</div>}
        {p.notes.map(n => <div key={n} className="mt-1 text-muted-foreground">{n}</div>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* THE COUNT ITSELF, FROM THE ACCOUNT SCRAPE (the owner, 4 Dec 2026: "we can still get the followers count … from the
            account scrape"): what the account's own page says, as last read, beside what it gained */}
        {f.latest && (
          <FigureCard label="Followers now" platformName={name} via={followerProvider(f.latest.source)}
            figure={{ state: 'value', value: f.latest.count, source: f.latest.source === 'm' ? `${name}’s own count, read from Meta on this client’s connection once a day` : f.latest.source === 's' ? `${name}’s public page for the account, read once a day` : `${name}’s own count, read once a day` }}
            note={`as read on ${new Date(`${f.latest.day}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`} />
        )}
        <FigureCard label="Followers gained" figure={f.gained} previous={f.previousGained} platformName={name} note={followerNote} signed via={by(f.gained)} />
        {HEADLINE.filter(given).map(k => (
          <FigureCard key={k} label={byPosts ? `${LABEL[k]} on the month's posts` : `${LABEL[k]} in the month`} figure={p.figures[k]} previous={p.previous[k as 'views']} platformName={name} via={by(p.figures[k])}
            note={k === 'interactions' && p.interactionsOther ? `includes ${p.interactionsOther.toLocaleString('en-AU')} other (${p.platform === 'instagram' ? 'reposts, replies…' : 'clicks, and activity on older posts and ads'}) beyond the parts below` : null} />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PARTS.map(k => <FigureCard key={k} label={LABEL[k]} figure={p.figures[k]} platformName={name} via={by(p.figures[k])} />)}
      </div>
      {MORE.some(given) && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MORE.filter(given).map(k => <FigureCard key={k} label={LABEL[k]} figure={p.figures[k]} platformName={name} via={by(p.figures[k])} />)}
        </div>
      )}
      {p.viewsFromFollowersPct != null && (
        <p className="text-[13px]">Views from followers <strong>{p.viewsFromFollowersPct}%</strong> · from non-followers <strong>{Math.round((100 - p.viewsFromFollowersPct) * 10) / 10}%</strong></p>
      )}
      {p.tiktokMix && (
        <div className="grid gap-3 sm:grid-cols-2">
          {(['audienceTypes', 'impressionSources'] as const).map(k => (
            <div key={k} className="rounded-card border border-border bg-surface p-4 text-[13px]">
              <div className="mb-2 font-medium">{k === 'audienceTypes' ? 'Who watched this month (by views)' : 'Where the views came from (by views)'}</div>
              {Object.entries(p.tiktokMix![k]).sort((a, b) => b[1] - a[1]).map(([key, pct]) => (
                <div key={key} className="flex justify-between"><span>{MIX_WORD[key] ?? key}</span><span className="tabular-nums">{pct}%</span></div>
              ))}
              {!Object.keys(p.tiktokMix![k]).length && <span className="text-muted-foreground">TikTok gave none this month</span>}
            </div>
          ))}
        </div>
      )}
      {!hasValue(f.gained) && hasValue(f.dailyGained) && <p className="text-[12px] text-muted-foreground">Zernio&apos;s daily count says {f.dailyGained.value}.</p>}
    </section>
  )
}
