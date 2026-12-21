'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Monitor, Plus, Send, Smartphone, Sparkles, Trash2, Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import PageTitle from '../ui/PageTitle'
import Chip from '../ui/Chip'
import TickBox from '../ui/TickBox'
import ConfirmAction from '../ConfirmAction'
import {
  LOOKS, contentProblem, defaultSelection, renderEmailHtml, selectedSends, summaryLine,
  type EmailContent, type EmailLook, type RecipientClient,
} from '../../lib/client-email-core'

/**
 * CLIENT EMAILS (the owner, 21 Dec 2026). One page, three steps: write it (AI or by hand), check who it goes to, send.
 * The rules — rendering, the cross-check, dedupe — are client-email-core's; the routes enforce them again server-side.
 */

type Stats = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; failed: number; openRate: number | null }
type Campaign = { id: string; subject: string; sent_at: string; sent_by_name: string | null; total: number; stats: Stats }
type RecipientLine = { clientName: string; email: string; stage: string; error: string | null; sentAt: string | null; deliveredAt: string | null; openedAt: string | null; openCount: number; clickedAt: string | null; bounceReason: string | null }
type Loaded = { recipients: RecipientClient[]; campaigns: Campaign[]; me: { email: string; name: string } }

const EMPTY: EmailContent = { subject: '', preheader: '', heading: '', paragraphs: [''], ctaLabel: '', ctaUrl: '', signoff: 'Warm regards,\nThe MD Media team' }
const CHUNK = 50
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

async function api(body: unknown) {
  const res = await fetch('/api/client-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error ?? `Something went wrong (${res.status})`)
  return j
}

export default function ClientEmailsPage() {
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [brief, setBrief] = useState('')
  const [content, setContent] = useState<EmailContent>(EMPTY)
  const [look, setLook] = useState<EmailLook>('clean')
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<null | 'write' | 'test' | 'send'>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [viewing, setViewing] = useState<{ subject: string; html: string; recipients: RecipientLine[] } | null>(null)
  /** a send the sending limit stopped: same campaign id, so Continue skips everyone already sent */
  const [paused, setPaused] = useState<{ campaignId: string; list: typeof sends; left: number } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/client-email', { cache: 'no-store' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error ?? 'Could not load')
      setData(j)
      return j as Loaded
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Could not load'); return null }
  }, [])
  useEffect(() => { load().then(j => { if (j) setPicked(new Set(defaultSelection(j.recipients))) }) }, [load])

  const sends = useMemo(() => (data ? selectedSends(data.recipients, picked) : []), [data, picked])
  const sample = sends[0] ?? { firstName: 'Sarah', clientName: 'Your Business' }
  const preview = useMemo(
    () => renderEmailHtml(content, look, { firstName: sample.firstName, business: sample.clientName, unsubscribeUrl: '#unsubscribe' }),
    [content, look, sample.firstName, sample.clientName],
  )
  const problem = contentProblem(content)
  const set = (patch: Partial<EmailContent>) => setContent(c => ({ ...c, ...patch }))

  async function write() {
    setBusy('write')
    try { const j = await api({ action: 'write', brief }); setContent({ ...EMPTY, ...j.content }); toast.success('Written. Read it through and change anything.') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The AI could not write it') }
    finally { setBusy(null) }
  }
  async function test() {
    setBusy('test')
    try { const j = await api({ action: 'test', content, look, sample }); toast.success(`Test sent to ${j.to}`) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The test did not send') }
    finally { setBusy(null) }
  }
  async function sendAll(resume?: { campaignId: string; list: typeof sends }) {
    const campaignId = resume?.campaignId ?? crypto.randomUUID()
    const list = resume?.list ?? sends
    let sent = 0, failed = 0, skipped = 0
    setBusy('send'); setNotice(null); setPaused(null)
    try {
      for (let i = 0; i < list.length; i += CHUNK) {
        setProgress(`Sending… ${i} of ${list.length}`)
        const j = await api({ action: 'send', campaignId, content, look, totalPlanned: list.length, targets: list.slice(i, i + CHUNK) })
        for (const r of j.results as { status: string }[]) r.status === 'sent' ? sent++ : r.status === 'failed' ? failed++ : skipped++
        if (j.limitHit) {
          const left = list.length - i - (j.results as unknown[]).length
          setPaused({ campaignId, list, left })
          setNotice(`SMTP2GO’s sending limit was hit — ${sent} sent, ${left} still to go. Press Continue later.`)
          return
        }
      }
      toast.success(`Sent to ${sent} ${sent === 1 ? 'person' : 'people'}${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}`)
    } catch (e) {
      setPaused({ campaignId, list, left: list.length - sent - failed - skipped })
      setNotice(`${e instanceof Error ? e.message : 'Sending stopped'} — ${sent} sent before it stopped. Press Continue; nobody gets it twice.`)
    } finally { setBusy(null); setProgress(null); load() }
  }
  async function view(id: string) {
    const res = await fetch(`/api/client-email?campaign=${encodeURIComponent(id)}`)
    const j = await res.json()
    if (res.ok) setViewing({ subject: j.campaign.subject, html: j.campaign.html, recipients: j.campaign.recipients ?? [] }); else toast.error(j.error ?? 'Could not open it')
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <PageTitle title="Client emails" summary="Write one email, check exactly who it goes to, and send it to your clients — one email each, from hello@mdmmarketing.com.au." />

      {/* 1. WRITE */}
      <section className="rounded-xl border bg-card p-4 sm:p-6">
        <h2 className="text-lg font-semibold">1. Write the email</h2>
        <p className="mt-1 text-sm text-muted-foreground">Say what it is about. The AI writes it; you can change every word after.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Textarea value={brief} onChange={e => setBrief(e.target.value)} rows={2} placeholder="e.g. Christmas closure dates 24 Dec – 5 Jan, thank clients for the year" className="flex-1" />
          <Button onClick={write} disabled={!brief.trim() || busy !== null} className="sm:self-start"><Sparkles className="mr-2 h-4 w-4" />{busy === 'write' ? 'Writing…' : 'Write with AI'}</Button>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <Field label="Subject"><Input value={content.subject} onChange={e => set({ subject: e.target.value })} /></Field>
            <Field label="Preview line (shown after the subject in the inbox)"><Input value={content.preheader} onChange={e => set({ preheader: e.target.value })} /></Field>
            <Field label="Heading"><Input value={content.heading} onChange={e => set({ heading: e.target.value })} /></Field>
            <Field label="Body">
              <div className="space-y-2">
                {content.paragraphs.map((p, i) => (
                  <div key={i} className="flex gap-2">
                    <Textarea value={p} rows={3} onChange={e => set({ paragraphs: content.paragraphs.map((x, j) => (j === i ? e.target.value : x)) })} />
                    <Button variant="ghost" size="icon" aria-label="Remove paragraph" disabled={content.paragraphs.length === 1} onClick={() => set({ paragraphs: content.paragraphs.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => set({ paragraphs: [...content.paragraphs, ''] })}><Plus className="mr-1 h-4 w-4" />Add paragraph</Button>
              </div>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Button text (optional)"><Input value={content.ctaLabel ?? ''} onChange={e => set({ ctaLabel: e.target.value })} /></Field>
              <Field label="Button link"><Input value={content.ctaUrl ?? ''} placeholder="https://" onChange={e => set({ ctaUrl: e.target.value })} /></Field>
            </div>
            <Field label="Sign-off"><Textarea rows={2} value={content.signoff} onChange={e => set({ signoff: e.target.value })} /></Field>
            <p className="text-xs text-muted-foreground">Type {'{first_name}'} for the person’s first name and {'{business}'} for their business.</p>
            <Field label="Look">
              <div className="flex flex-wrap gap-2">
                {LOOKS.map(l => (
                  <button key={l.id} type="button" onClick={() => setLook(l.id)} title={l.hint}
                    className={`rounded-lg border px-3 py-2 text-sm ${look === l.id ? 'border-[#1838E0] bg-[#1838E0]/10 font-medium text-[#1838E0]' : 'hover:bg-muted'}`}>{l.label}</button>
                ))}
              </div>
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">Preview{sends[0] ? ` — as ${sends[0].firstName || 'there'} at ${sends[0].clientName} sees it` : ''}</span>
              <div className="flex gap-1">
                <Button size="sm" variant={width === 'desktop' ? 'default' : 'outline'} onClick={() => setWidth('desktop')} aria-label="Desktop width"><Monitor className="h-4 w-4" /></Button>
                <Button size="sm" variant={width === 'phone' ? 'default' : 'outline'} onClick={() => setWidth('phone')} aria-label="Phone width"><Smartphone className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="flex justify-center rounded-lg border bg-muted/40 p-2">
              <iframe title="Email preview" srcDoc={preview} sandbox="" className="h-[640px] rounded bg-white" style={{ width: width === 'phone' ? 375 : '100%' }} />
            </div>
          </div>
        </div>
      </section>

      {/* 2. WHO */}
      <section className="mt-6 rounded-xl border bg-card p-4 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">2. Check who it goes to</h2>
            <p className="mt-1 text-sm font-medium text-[#1838E0]">{data ? summaryLine(sends) : 'Loading…'}</p>
          </div>
          {data && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setPicked(new Set(defaultSelection(data.recipients)))}>Select all</Button>
              <Button size="sm" variant="outline" onClick={() => setPicked(new Set())}>Select none</Button>
            </div>
          )}
        </div>
        {loadError && <p className="mt-3 text-sm text-red-600">{loadError}</p>}
        {!data && !loadError && <Skeleton className="mt-4 h-40" />}
        {data && (
          <div className="mt-4 divide-y rounded-lg border">
            {data.recipients.map(r => (
              <ClientRow key={r.clientId} row={r} picked={picked} setPicked={setPicked}
                onAdded={j => { setData(d => (d ? { ...d, recipients: j } : d)); setPicked(p => new Set([...p, ...defaultSelection(j).filter(k => k.startsWith(`${r.clientId}|`))])) }} />
            ))}
          </div>
        )}
      </section>

      {/* 3. SEND */}
      <section className="mt-6 rounded-xl border bg-card p-4 sm:p-6">
        <h2 className="text-lg font-semibold">3. Send</h2>
        {problem && <p className="mt-1 text-sm text-amber-700">{problem}</p>}
        {notice && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{notice}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={test} disabled={!!problem || busy !== null}><Eye className="mr-2 h-4 w-4" />{busy === 'test' ? 'Sending test…' : 'Send me a test'}</Button>
          <ConfirmAction destructive={false}
            title={`Send this email to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}?`}
            body={`“${content.subject}” goes to ${summaryLine(sends).replace(/^This goes to /, '')}, one email each. It cannot be taken back once sent.`}
            confirmLabel={`Send to ${sends.length}`} onConfirm={() => sendAll()}>
            <Button disabled={!!problem || sends.length === 0 || busy !== null}><Send className="mr-2 h-4 w-4" />{progress ?? `Send to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}`}</Button>
          </ConfirmAction>
          {paused && <Button variant="outline" disabled={busy !== null} onClick={() => sendAll(paused)}>Continue sending ({paused.left} to go)</Button>}
          {data?.me.email && <span className="text-xs text-muted-foreground">The test goes only to {data.me.email}.</span>}
        </div>
      </section>

      {/* SENT */}
      <section className="mt-6 rounded-xl border bg-card p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Sent</h2>
        <p className="mt-1 text-xs text-muted-foreground">Opens are approximate: Apple Mail opens every email for privacy (counts too many), and people who block images are never counted (too few). Clicks and bounces are exact.</p>
        {data && data.campaigns.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Nothing sent yet.</p>}
        {data && data.campaigns.length > 0 && (
          <ul className="mt-3 divide-y">
            {data.campaigns.map(c => (
              <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.subject}</p>
                  <p className="text-xs text-muted-foreground">{when(c.sent_at)}{c.sent_by_name ? ` · ${c.sent_by_name}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone="muted">{c.stats.sent} sent</Chip>
                  <Chip tone="blue">{c.stats.delivered} delivered</Chip>
                  <Chip tone="green">{c.stats.opened} opened{c.stats.openRate != null ? ` (${c.stats.openRate}%)` : ''}</Chip>
                  <Chip tone="green">{c.stats.clicked} clicked</Chip>
                  {c.stats.bounced > 0 && <Chip tone="red">{c.stats.bounced} bounced</Chip>}
                  {c.stats.failed > 0 && <Chip tone="red">{c.stats.failed} failed</Chip>}
                  <Button size="sm" variant="outline" onClick={() => view(c.id)}>View email</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={!!viewing} onOpenChange={o => { if (!o) setViewing(null) }}>
        <DialogContent className="max-w-3xl bg-popover">
          <DialogHeader><DialogTitle>{viewing?.subject}</DialogTitle></DialogHeader>
          {viewing && (
            <div className="max-h-[75vh] space-y-4 overflow-y-auto">
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr><th className="p-2">Client</th><th className="p-2">Email</th><th className="p-2">Status</th><th className="p-2">When (Melbourne)</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {viewing.recipients.map(r => (
                      <tr key={r.email}>
                        <td className="p-2">{r.clientName}</td>
                        <td className="p-2">{r.email}</td>
                        <td className="p-2"><Chip tone={STAGE_TONE[r.stage] ?? 'muted'}>{r.stage}{r.openCount > 1 ? ` ×${r.openCount}` : ''}</Chip>{(r.bounceReason || r.error) && <p className="mt-1 text-xs text-muted-foreground">{r.bounceReason || r.error}</p>}</td>
                        <td className="p-2 text-xs text-muted-foreground">
                          {r.sentAt && <div>Sent {when(r.sentAt)}</div>}
                          {r.deliveredAt && <div>Delivered {when(r.deliveredAt)}</div>}
                          {r.openedAt && <div>First opened {when(r.openedAt)}</div>}
                          {r.clickedAt && <div>Clicked {when(r.clickedAt)}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <iframe title="Sent email" srcDoc={viewing.html} sandbox="" className="h-[60vh] w-full rounded bg-white" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-sm font-medium">{label}</span>{children}</label>
}

const STAGE_TONE: Record<string, 'red' | 'amber' | 'muted' | 'blue' | 'green'> = {
  Sent: 'muted', Delivered: 'blue', Opened: 'green', Clicked: 'green', Bounced: 'red', Rejected: 'red',
  'Marked as spam': 'red', 'Soft bounce': 'amber', Failed: 'red', Skipped: 'muted', Sending: 'amber',
}

const FLAG: Record<string, { tone: 'red' | 'amber' | 'muted'; text: string }> = {
  unsubscribed: { tone: 'muted', text: 'Unsubscribed' },
  bounced: { tone: 'red', text: 'Bounced' },
  spam: { tone: 'red', text: 'Marked as spam' },
  duplicate: { tone: 'amber', text: 'Duplicate' },
  invalid: { tone: 'red', text: 'Looks invalid' },
}

function ClientRow({ row, picked, setPicked, onAdded }: {
  row: RecipientClient; picked: Set<string>; setPicked: (f: (p: Set<string>) => Set<string>) => void; onAdded: (r: RecipientClient[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    setSaving(true)
    try { const j = await api({ action: 'contact', clientId: row.clientId, name, email }); onAdded(j.recipients); setAdding(false); setName(''); setEmail(''); toast.success('Saved on the client') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save') }
    finally { setSaving(false) }
  }
  return (
    <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
      <p className="w-full shrink-0 font-medium sm:w-56">{row.clientName}</p>
      <div className="min-w-0 flex-1 space-y-1.5">
        {row.noEmail && !adding && <Chip tone="red">No email — add one</Chip>}
        {row.addresses.map(a => (
          <div key={a.key} className="flex flex-wrap items-center gap-2 text-sm">
            <TickBox checked={a.flag === 'ok' && picked.has(a.key)} disabled={a.flag !== 'ok'} label={`Send to ${a.email}`}
              onChange={on => setPicked(p => { const n = new Set(p); if (on) n.add(a.key); else n.delete(a.key); return n })} />
            <span className={a.flag === 'ok' ? '' : 'text-muted-foreground line-through'}>{a.name ? `${a.name} · ` : ''}{a.email}</span>
            {a.flag !== 'ok' && <Chip tone={FLAG[a.flag].tone}>{FLAG[a.flag].text}{a.duplicateOf ? ` — already goes via ${a.duplicateOf}` : ''}</Chip>}
          </div>
        ))}
        {adding ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input placeholder="Their name" value={name} onChange={e => setName(e.target.value)} className="sm:w-40" />
            <Input placeholder="name@business.com.au" type="email" value={email} onChange={e => setEmail(e.target.value)} className="sm:w-64" />
            <Button size="sm" onClick={save} disabled={saving || !email.trim()}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        ) : (
          <button type="button" className="text-xs text-[#1838E0] hover:underline" onClick={() => setAdding(true)}>+ Add an email</button>
        )}
      </div>
    </div>
  )
}
