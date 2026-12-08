'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import PageTitle from '../ui/PageTitle'
import Chip, { type ChipTone } from '../ui/Chip'
import type { CrmAnswer } from '../../lib/crm'
import type { CrmChannel, CrmEntry } from '../../lib/crm-core'
import { matchesSearch } from '../../lib/pager-core'

/**
 * THE CRM'S FOUR PAGES (the owner, 8 Dec 2026: "I just want CRM"; crm-core.ts has the rules): Inbox, Contacts,
 * Companies, Deals — one component, the page says which. Read only for now: a person's timeline is everything the
 * scanners and the app have already recorded about them, on every channel, in date order.
 */
export type CrmView = 'inbox' | 'contacts' | 'companies' | 'deals'
type Person = CrmAnswer['people'][number]

const TABS: { view: CrmView; href: string; label: string }[] = [
  { view: 'inbox', href: '/dashboard/crm', label: 'Inbox' },
  { view: 'contacts', href: '/dashboard/crm/contacts', label: 'Contacts' },
  { view: 'companies', href: '/dashboard/crm/companies', label: 'Companies' },
  { view: 'deals', href: '/dashboard/crm/deals', label: 'Deals' },
]
const SUMMARY: Record<CrmView, string> = {
  inbox: 'Everyone you are talking to, newest first. Pick a person to read everything said with them, on every channel.',
  contacts: 'Every person: leads and prospects in one list. Press a name to open their timeline.',
  companies: 'The business each person belongs to, so several people sit under one account.',
  deals: 'Everyone by stage. Each card opens the same person and timeline.',
}
const CHANNEL_TONE: Record<CrmChannel, ChipTone> = {
  Email: 'blue', Instagram: 'red', Facebook: 'blue', Call: 'green', Booking: 'amber', Form: 'muted', Note: 'muted',
}
const ZONE = 'Australia/Melbourne'
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-AU', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—'
const shortWhen = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const day = (x: Date) => x.toLocaleDateString('en-AU', { timeZone: ZONE })
  return day(d) === day(new Date())
    ? d.toLocaleTimeString('en-AU', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-AU', { timeZone: ZONE, day: 'numeric', month: 'short' })
}
const money = (n: number | null) => (n == null || n === 0 ? '—' : n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }))
const personHref = (id: string) => `/dashboard/crm?person=${encodeURIComponent(id)}`
/** the scan reads every 5 minutes, but a quiet night has no email to read: the longest gap in a normal week was five
 *  hours (checked 8 Dec 2026), so six hours with nothing read is when the page says so */
const SCAN_STALE_MS = 6 * 60 * 60_000

export default function Crm({ view }: { view: CrmView }) {
  const [data, setData] = useState<CrmAnswer | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [onlyWaiting, setOnlyWaiting] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetch('/api/leads/crm', { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!live) return
        if (!r.ok) setError(r.status === 403 ? 'This page is not open to you.' : (j.error ?? 'The CRM could not be read. Try again in a minute.'))
        else setData(j as CrmAnswer)
      })
      .catch(() => { if (live) setError('The CRM could not be read. Try again in a minute.') })
    return () => { live = false }
  }, [])
  // the person the address names (a name pressed on Contacts, a card on Deals)
  useEffect(() => { setPicked(new URLSearchParams(window.location.search).get('person')) }, [])

  const people = useMemo(() => data?.people ?? [], [data])
  const byId = useMemo(() => new Map(people.map(p => [p.id, p])), [people])
  const found = useMemo(
    () => people.filter(p => (!onlyWaiting || p.needsReply) && matchesSearch([p.name, p.company, p.email, p.instagram, p.lastText], q)),
    [people, q, onlyWaiting])
  const selected = (picked && byId.get(picked)) || (view === 'inbox' ? found[0] ?? null : null)
  const waiting = people.filter(p => p.needsReply).length
  const stale = data?.lastScanAt ? Date.now() - Date.parse(data.lastScanAt) > SCAN_STALE_MS : false

  return (
    <div className="flex flex-col gap-4" data-crm={view}>
      <PageTitle title={TABS.find(t => t.view === view)!.label} summary={SUMMARY[view]}
        actions={<>
          {/* the two jobs the old pages still do, one press away now that they are off the sidebar */}
          <Link href="/dashboard/leads/acquisition/targets" prefetch={false} className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:border-foreground/30">Add a target</Link>
          <Link href="/dashboard/leads/acquisition/scanning" prefetch={false} className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-[13px] font-semibold hover:border-foreground/30">What the scan did</Link>
        </>} />

      <nav aria-label="CRM pages" className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <Link key={t.view} href={t.href} prefetch={false} aria-current={t.view === view ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold ${t.view === view ? 'bg-foreground text-background' : 'border border-border bg-surface text-foreground hover:border-foreground/30'}`}>
            {t.label}
            {t.view === 'inbox' && waiting > 0 && <span className={`rounded-full px-2 py-0.5 text-[12px] ${t.view === view ? 'bg-background text-foreground' : 'bg-tint-amber text-foreground'}`}>{waiting}</span>}
          </Link>
        ))}
      </nav>

      {error && <p role="alert" className="rounded-inner border border-border bg-surface px-4 py-3 text-[14px] font-medium">{error}</p>}
      {!data && !error && <p role="status" className="text-[14px] text-muted-foreground">Reading everyone’s history…</p>}
      {stale && (
        <p role="alert" data-scan-stale className="rounded-inner bg-tint-red px-4 py-3 text-[14px] font-medium">
          The email scan has not read anything since {when(data!.lastScanAt)}. It may have stopped. New messages may be missing here until it runs again.
        </p>
      )}

      {data && view !== 'companies' && view !== 'deals' && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-11 w-full min-w-0 items-center gap-2 rounded-full border border-border bg-surface px-4 sm:w-[300px]">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input type="search" aria-label="Search people" placeholder="Search people" value={q} onChange={e => setQ(e.target.value)}
              className="h-9 w-full min-w-0 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground" />
          </label>
          <button type="button" aria-pressed={onlyWaiting} onClick={() => setOnlyWaiting(v => !v)}
            className={`inline-flex min-h-11 items-center rounded-full px-4 text-[13px] font-semibold ${onlyWaiting ? 'bg-foreground text-background' : 'border border-border bg-surface text-foreground'}`}>
            Needs a reply · {waiting}
          </button>
        </div>
      )}

      {data && view === 'inbox' && (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <ul className="flex max-h-[70vh] w-full shrink-0 flex-col overflow-y-auto rounded-inner border border-border bg-surface lg:w-[340px]" data-crm-people>
            {found.length === 0 && <li className="px-4 py-6 text-[14px] text-muted-foreground">Nobody matches.</li>}
            {found.map(p => (
              <li key={p.id}>
                <button type="button" onClick={() => setPicked(p.id)} aria-current={selected?.id === p.id ? 'true' : undefined}
                  className={`flex w-full flex-col gap-1 border-b border-border px-4 py-3 text-left ${selected?.id === p.id ? 'bg-tint-blue' : 'hover:bg-foreground/[0.04]'}`}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[14px] font-semibold">{p.name}</span>
                    <span className="shrink-0 text-[12px] text-muted-foreground">{shortWhen(p.lastAt)}</span>
                  </span>
                  <span className="truncate text-[12px] text-muted-foreground">{[p.company, p.lastChannel].filter(Boolean).join(' · ') || p.stageLabel}</span>
                  {p.lastText && <span className="line-clamp-2 text-[13px] text-foreground/80">{p.lastText}</span>}
                  {p.needsReply && <Chip tone="amber" className="self-start">Needs a reply</Chip>}
                </button>
              </li>
            ))}
          </ul>
          {selected ? <PersonPanel person={selected} /> : <p className="text-[14px] text-muted-foreground">Pick a person to read their timeline.</p>}
        </div>
      )}

      {data && view === 'contacts' && (
        <div className="overflow-x-auto rounded-inner border border-border bg-surface">
          <table className="w-full min-w-[640px] text-left text-[14px]">
            <thead><tr className="border-b border-border text-[12px] text-muted-foreground">
              <th className="px-4 py-3 font-semibold">Name</th><th className="px-4 py-3 font-semibold">Company</th><th className="px-4 py-3 font-semibold">Stage</th>
              <th className="px-4 py-3 font-semibold">Last contact</th><th className="px-4 py-3 font-semibold">Owner</th>
            </tr></thead>
            <tbody>
              {found.map(p => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3"><Link href={personHref(p.id)} prefetch={false} className="font-semibold underline underline-offset-4">{p.name}</Link>{p.needsReply && <Chip tone="amber" className="ml-2">Needs a reply</Chip>}</td>
                  <td className="px-4 py-3">{p.company ?? '—'}</td>
                  <td className="px-4 py-3">{p.stageLabel}</td>
                  <td className="px-4 py-3 text-muted-foreground">{[p.lastChannel, shortWhen(p.lastAt)].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-4 py-3">{p.owner ?? '—'}</td>
                </tr>
              ))}
              {found.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-muted-foreground">Nobody matches.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {data && view === 'companies' && (
        <div className="overflow-x-auto rounded-inner border border-border bg-surface">
          <table className="w-full min-w-[640px] text-left text-[14px]">
            <thead><tr className="border-b border-border text-[12px] text-muted-foreground">
              <th className="px-4 py-3 font-semibold">Company</th><th className="px-4 py-3 font-semibold">People</th><th className="px-4 py-3 font-semibold">Stage</th>
              <th className="px-4 py-3 font-semibold">Value</th><th className="px-4 py-3 font-semibold">Last activity</th>
            </tr></thead>
            <tbody>
              {data.companies.map(c => (
                <tr key={c.id} className="border-b border-border align-top last:border-0">
                  <td className="px-4 py-3 font-semibold">{c.name}</td>
                  <td className="px-4 py-3">
                    <span className="flex flex-col gap-1">
                      {c.personIds.map(id => byId.get(id)).filter((p): p is Person => !!p).map(p => (
                        <Link key={p.id} href={personHref(p.id)} prefetch={false} className="underline underline-offset-4">{p.name}</Link>
                      ))}
                    </span>
                  </td>
                  <td className="px-4 py-3">{c.stage === 'lost' ? 'Not now' : data.deals.find(d => d.key === c.stage)?.label ?? '—'}</td>
                  <td className="px-4 py-3">{money(c.value)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{shortWhen(c.lastAt) || '—'}</td>
                </tr>
              ))}
              {data.companies.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-muted-foreground">No companies yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {data && view === 'deals' && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {data.deals.map(col => (
            <section key={col.key} aria-label={col.label} className="flex flex-col gap-2.5 rounded-inner bg-foreground/[0.05] p-3">
              <h2 className="flex items-baseline justify-between text-[13px] font-semibold">
                <span>{col.label} · {col.personIds.length}</span>
                <span className="text-muted-foreground">{col.value ? money(col.value) : ''}</span>
              </h2>
              {col.personIds.length === 0 && <p className="px-1 py-3 text-[13px] text-muted-foreground">Nobody here.</p>}
              {col.personIds.map(id => byId.get(id)).filter((p): p is Person => !!p).map(p => (
                <Link key={p.id} href={personHref(p.id)} prefetch={false}
                  className="flex flex-col gap-1 rounded-inner border border-border bg-surface p-3 hover:border-foreground/30">
                  <span className="text-[14px] font-semibold">{p.name}</span>
                  <span className="line-clamp-2 text-[13px] text-muted-foreground">{p.company ?? p.about ?? 'No company'}</span>
                  <span className="flex flex-wrap items-center gap-2 text-[13px]">
                    {p.dealValue ? <span>{money(p.dealValue)}</span> : null}
                    {p.needsReply && <Chip tone="amber">Needs a reply</Chip>}
                  </span>
                </Link>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function PersonPanel({ person }: { person: Person }) {
  // the place a reply is sent from today: the person's own page on the old board, until the Inbox sends itself
  const record = person.prospectId ? `/dashboard/leads/acquisition/${person.prospectId}` : person.leadId ? `/dashboard/leads/${person.leadId}` : null
  const facts: [string, string | null][] = [
    ['Company', person.company], ['Stage', person.stageLabel], ['Value', person.dealValue ? money(person.dealValue) : null], ['Owner', person.owner],
    ['Email', person.email], ['Phone', person.phone], ['Instagram', person.instagram ? `@${person.instagram.replace(/^@/, '')}` : null], ['About', person.about],
  ]
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 xl:flex-row xl:items-start" data-crm-person={person.id}>
      <section aria-label={`${person.name}: timeline`} className="flex min-w-0 flex-1 flex-col gap-3 rounded-inner border border-border bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[20px] font-semibold">{person.name}</h2>
          <span className="text-[13px] text-muted-foreground">One timeline · every channel · oldest first</span>
        </div>
        {person.timeline.length === 0 && <p className="text-[14px] text-muted-foreground">Nothing recorded with them yet.</p>}
        <ol className="flex flex-col gap-2">
          {person.timeline.map(e => <Entry key={e.id} entry={e} />)}
        </ol>
        {record && (
          <p className="border-t border-border pt-3 text-[13px] text-muted-foreground">
            Replying from here is not built yet. <Link href={record} prefetch={false} className="font-semibold text-foreground underline underline-offset-4">Open their record to reply</Link>
          </p>
        )}
      </section>
      <aside aria-label={`${person.name}: details`} className="flex w-full shrink-0 flex-col gap-3 rounded-inner border border-border bg-surface p-4 xl:w-[260px]">
        <h3 className="text-[12px] font-semibold text-muted-foreground">About</h3>
        <dl className="flex flex-col gap-3 text-[14px]">
          {facts.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}><dt className="text-[12px] text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>
          ))}
        </dl>
      </aside>
    </div>
  )
}

function Entry({ entry }: { entry: CrmEntry }) {
  return (
    <li className="flex gap-3 rounded-inner border border-border px-3 py-2.5">
      <Chip tone={CHANNEL_TONE[entry.channel]} className="shrink-0 self-start">{entry.channel}</Chip>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[12px] text-muted-foreground">{entry.who} · {when(entry.at)}</span>
        {entry.text && <span className="whitespace-pre-line break-words text-[14px]">{entry.text}</span>}
        {(entry.filedBy || entry.unconfirmed) && (
          <span className="text-[12px] font-medium text-accent-blue-deep dark:text-cream">{[entry.filedBy, entry.unconfirmed ? 'Waiting on a Confirm' : null].filter(Boolean).join(' · ')}</span>
        )}
      </div>
    </li>
  )
}
