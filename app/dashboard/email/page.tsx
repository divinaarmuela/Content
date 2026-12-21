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

type Campaign = { id: string; subject: string; sent_at: string; sent_by_name: string | null; total: number; sent_count: number; failed_count: number; skipped_count: number }
type Loaded = { recipients: RecipientClient[]; campaigns: Campaign[]; me: { email: string; name: string } }

const EMPTY: EmailContent = { subject: '', preheader: '', heading: '', paragraphs: [''], ctaLabel: '', ctaUrl: '', signoff: 'Warm regards,\nThe MD Media team' }
const CHUNK = 200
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
  const [viewing, setViewing] = useState<{ subject: string; html: string } | null>(null)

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
  async function sendAll() {
    const campaignId = crypto.randomUUID()
    const list = sends
    let sent = 0, failed = 0, skipped = 0
    setBusy('send')
    try {
      for (let i = 0; i < list.length; i += CHUNK) {
        setProgress(`Sending… ${i} of ${list.length}`)
        const j = await api({ action: 'send', campaignId, content, look, totalPlanned: list.length, targets: list.slice(i, i + CHUNK) })
        for (const r of j.results as { status: string }[]) r.status === 'sent' ? sent++ : r.status === 'failed' ? failed++ : skipped++
      }
      toast.success(`Sent to ${sent} ${sent === 1 ? 'person' : 'people'}${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}`)
    } catch (e) {
      toast.error(`${e instanceof Error ? e.message : 'Sending stopped'} — ${sent} sent before it stopped. Nobody gets it twice if you press Send again.`)
    } finally { setBusy(null); setProgress(null); load() }
  }
  async function view(id: string) {
    const res = await fetch(`/api/client-email?campaign=${encodeURIComponent(id)}`)
    const j = await res.json()
    if (res.ok) setViewing({ subject: j.campaign.subject, html: j.campaign.html }); else toast.error(j.error ?? 'Could not open it')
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={test} disabled={!!problem || busy !== null}><Eye className="mr-2 h-4 w-4" />{busy === 'test' ? 'Sending test…' : 'Send me a test'}</Button>
          <ConfirmAction destructive={false}
            title={`Send this email to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}?`}
            body={`“${content.subject}” goes to ${summaryLine(sends).replace(/^This goes to /, '')}, one email each. It cannot be taken back once sent.`}
            confirmLabel={`Send to ${sends.length}`} onConfirm={sendAll}>
            <Button disabled={!!problem || sends.length === 0 || busy !== null}><Send className="mr-2 h-4 w-4" />{progress ?? `Send to ${sends.length} ${sends.length === 1 ? 'person' : 'people'}`}</Button>
          </ConfirmAction>
          {data?.me.email && <span className="text-xs text-muted-foreground">The test goes only to {data.me.email}.</span>}
        </div>
      </section>

      {/* SENT */}
      <section className="mt-6 rounded-xl border bg-card p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Sent</h2>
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
                  <Chip tone="green">{c.sent_count} sent</Chip>
                  {c.failed_count > 0 && <Chip tone="red">{c.failed_count} failed</Chip>}
                  {c.skipped_count > 0 && <Chip tone="muted">{c.skipped_count} skipped</Chip>}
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
          {viewing && <iframe title="Sent email" srcDoc={viewing.html} sandbox="" className="h-[70vh] w-full rounded bg-white" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-sm font-medium">{label}</span>{children}</label>
}

const FLAG: Record<string, { tone: 'red' | 'amber' | 'muted'; text: string }> = {
  unsubscribed: { tone: 'muted', text: 'Unsubscribed' },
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
