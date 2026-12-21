'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Monitor, Send, Smartphone, Sparkles, Eye, Shuffle, PenLine, Save, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import PageTitle from '../ui/PageTitle'
import Chip from '../ui/Chip'
import TickBox from '../ui/TickBox'
import ConfirmAction from '../ConfirmAction'
import { defaultSelection, selectedSends, summaryLine, type RecipientClient } from '../../lib/client-email-core'
import {
  BUILT_IN_TEMPLATES, docProblem, renderDesignHtml, sanitizeDoc, type Design, type EmailDoc,
} from '../../lib/email-design-core'
import DesignEditor from './DesignEditor'

/**
 * CLIENT EMAILS (the owner, 21 Dec 2026). One page, three steps: design it (AI, a template, or by hand), check who it
 * goes to, send.
 * The rules — rendering, the cross-check, dedupe — are client-email-core's; the routes enforce them again server-side.
 */

type Stats = { sent: number; delivered: number; opened: number; clicked: number; bounced: number; failed: number; openRate: number | null }
type Campaign = { id: string; subject: string; sent_at: string; sent_by_name: string | null; total: number; stats: Stats }
type RecipientLine = { clientName: string; email: string; stage: string; error: string | null; sentAt: string | null; deliveredAt: string | null; openedAt: string | null; openCount: number; clickedAt: string | null; bounceReason: string | null }
type Template = { id: string; name: string; design: Design; created_by_name?: string | null }
type Loaded = { recipients: RecipientClient[]; campaigns: Campaign[]; templates: Template[]; me: { email: string; name: string } }

const START: EmailDoc = { subject: '', preheader: '', design: BUILT_IN_TEMPLATES[0].design }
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
  const [doc, setDoc] = useState<EmailDoc>(START)
  const [from, setFrom] = useState<string>(BUILT_IN_TEMPLATES[0].id)
  const [aiDesigned, setAiDesigned] = useState(false)
  const [saveName, setSaveName] = useState<string | null>(null)
  /** what the last AI design looked at online, and anything it could not do */
  const [aiInfo, setAiInfo] = useState<{ sources: string[]; notes: string[] } | null>(null)
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<null | 'design' | 'words' | 'test' | 'send' | 'save'>(null)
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
  const clean = useMemo(() => sanitizeDoc(doc), [doc])
  const preview = useMemo(
    () => renderDesignHtml(clean.design, { firstName: sample.firstName, business: sample.clientName, subject: clean.subject, preheader: clean.preheader, unsubscribeUrl: '#unsubscribe', preview: true }),
    [clean, sample.firstName, sample.clientName],
  )
  const problem = docProblem(clean)
  const setDesign = (design: Design) => setDoc(d => ({ ...d, design }))
  const templates = [...BUILT_IN_TEMPLATES.map(t => ({ ...t, builtIn: true })), ...(data?.templates ?? []).map(t => ({ ...t, builtIn: false }))]

  async function design(different: boolean) {
    setBusy('design')
    try {
      const j = await api({ action: 'design', brief, different: different ? clean.design : null })
      setDoc(j.doc); setAiDesigned(true); setFrom(''); setAiInfo({ sources: j.sources ?? [], notes: j.notes ?? [] })
      toast.success(different ? 'Here is a different design.' : 'Designed. Change anything you like.')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The AI could not design it') }
    finally { setBusy(null) }
  }
  async function words() {
    setBusy('words')
    try {
      const j = await api({ action: 'words', brief, design: clean.design })
      setDoc({ subject: j.subject, preheader: j.preheader, design: j.design })
      toast.success('New words, same layout.')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The AI could not write it') }
    finally { setBusy(null) }
  }
  function pickTemplate(id: string) {
    const t = templates.find(x => x.id === id)
    if (!t) return
    setFrom(id); setAiDesigned(false)
    setDoc(d => ({ ...d, design: t.design }))
  }
  async function templateAction(body: Record<string, unknown>, done: string) {
    setBusy('save')
    try { const j = await api(body); setData(d => (d ? { ...d, templates: j.templates } : d)); toast.success(done); return true }
    catch (e) { toast.error(e instanceof Error ? e.message : 'That did not save'); return false }
    finally { setBusy(null) }
  }

  async function test() {
    setBusy('test')
    try { const j = await api({ action: 'test', doc: clean, sample }); toast.success(`Test sent to ${j.to}`) }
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
        const j = await api({ action: 'send', campaignId, doc: clean, totalPlanned: list.length, targets: list.slice(i, i + CHUNK) })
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

      {/* 1. DESIGN */}
      <section className="rounded-xl border bg-card p-4 sm:p-6">
        <h2 className="text-lg font-semibold">1. Design the email</h2>

        <div className="mt-3">
          <p className="mb-2 text-sm font-medium">Start from a template</p>
          <div className="flex flex-wrap gap-2">
            {templates.map(t => (
              <span key={t.id} className={`inline-flex items-center rounded-lg border ${from === t.id ? 'border-[#1838E0] bg-[#1838E0]/10' : ''}`}>
                <button type="button" onClick={() => pickTemplate(t.id)} className={`px-3 py-2 text-sm ${from === t.id ? 'font-medium text-[#1838E0]' : 'hover:bg-muted'}`}>{t.name}</button>
                {!t.builtIn && (
                  <>
                    <button type="button" aria-label={`Rename ${t.name}`} className="px-1 text-muted-foreground hover:text-foreground"
                      onClick={() => { const n = window.prompt('New name for this template', t.name); if (n && n.trim()) templateAction({ action: 'template-rename', id: t.id, name: n }, 'Renamed') }}><Pencil className="h-3.5 w-3.5" /></button>
                    <ConfirmAction title={`Delete the template “${t.name}”?`} body="It is gone for everyone. Emails already sent with it are not affected." confirmLabel="Delete template"
                      onConfirm={() => templateAction({ action: 'template-delete', id: t.id }, 'Template deleted')}>
                      <button type="button" aria-label={`Delete ${t.name}`} className="px-2 text-muted-foreground hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                    </ConfirmAction>
                  </>
                )}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-sm font-medium">What is it about?</p>
          <Textarea value={brief} onChange={e => setBrief(e.target.value)} rows={3} placeholder="e.g. Christmas closure dates 24 Dec – 5 Jan, thank clients for the year. Paste any picture or page links you want used." />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={() => design(false)} disabled={!brief.trim() || busy !== null}><Sparkles className="mr-2 h-4 w-4" />{busy === 'design' ? 'Designing… this can take up to a minute' : 'Design with AI'}</Button>
            {aiDesigned && <Button variant="outline" onClick={() => design(true)} disabled={!brief.trim() || busy !== null}><Shuffle className="mr-2 h-4 w-4" />Change the design</Button>}
            <Button variant="outline" onClick={words} disabled={!brief.trim() || busy !== null} title="Keeps this layout and colours; writes new words for the brief"><PenLine className="mr-2 h-4 w-4" />{busy === 'words' ? 'Writing…' : 'Write the words with AI'}</Button>
          </div>
          {aiInfo && (aiInfo.sources.length > 0 || aiInfo.notes.length > 0) && (
            <div className="mt-2 space-y-1 text-xs text-muted-foreground">
              {aiInfo.sources.length > 0 && <p>Looked at: {aiInfo.sources.join(', ')}</p>}
              {aiInfo.notes.map(n => <p key={n} className="text-amber-700 dark:text-amber-300">{n}</p>)}
            </div>
          )}
          <p className="mt-1 text-xs text-muted-foreground">“Design with AI” makes a whole new layout. “Write the words with AI” keeps the layout you have and only changes the text.</p>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <Field label="Subject"><Input value={doc.subject} onChange={e => setDoc(d => ({ ...d, subject: e.target.value }))} /></Field>
            <Field label="Preview line (shown after the subject in the inbox)"><Input value={doc.preheader} onChange={e => setDoc(d => ({ ...d, preheader: e.target.value }))} /></Field>
            <p className="text-xs text-muted-foreground">Type {'{first_name}'} for the person’s first name and {'{business}'} for their business. The footer with our details and the unsubscribe link is always added.</p>
            <DesignEditor design={doc.design} onChange={setDesign} />
            {saveName === null ? (
              <Button variant="outline" size="sm" onClick={() => setSaveName('')}><Save className="mr-2 h-4 w-4" />Save as template</Button>
            ) : (
              <div className="flex gap-2">
                <Input autoFocus placeholder="Template name, e.g. Monthly newsletter" value={saveName} onChange={e => setSaveName(e.target.value)} />
                <Button size="sm" disabled={!saveName.trim() || busy !== null}
                  onClick={async () => { if (await templateAction({ action: 'template-save', name: saveName, design: clean.design }, 'Saved as a template')) setSaveName(null) }}>Save</Button>
                <Button size="sm" variant="ghost" onClick={() => setSaveName(null)}>Cancel</Button>
              </div>
            )}
          </div>

          <div className="lg:sticky lg:top-4 lg:self-start">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">Preview{sends[0] ? ` — as ${sends[0].firstName || 'there'} at ${sends[0].clientName} sees it` : ''}</span>
              <div className="flex gap-1">
                <Button size="sm" variant={width === 'desktop' ? 'default' : 'outline'} onClick={() => setWidth('desktop')} aria-label="Desktop width"><Monitor className="h-4 w-4" /></Button>
                <Button size="sm" variant={width === 'phone' ? 'default' : 'outline'} onClick={() => setWidth('phone')} aria-label="Phone width"><Smartphone className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="flex justify-center rounded-lg border bg-muted/40 p-2">
              <iframe title="Email preview" srcDoc={preview} sandbox="" className="h-[720px] rounded bg-white" style={{ width: width === 'phone' ? 375 : '100%' }} />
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
            body={`“${clean.subject}” goes to ${summaryLine(sends).replace(/^This goes to /, '')}, one email each. It cannot be taken back once sent.`}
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
