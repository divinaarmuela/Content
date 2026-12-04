'use client'

import { useEffect, useMemo, useState } from 'react'
import { BarChart3, Check, Copy, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { publicUrl } from '@/app/lib/public-url'
import { CONNECTABLE, connectLinkPath } from '@/app/lib/connect-link-core'
import { contactIdOf, ownerChoices } from '@/app/lib/account-owner-core'
import { useTable } from '@/lib/db-client'
import type { ClientContact } from '@/lib/db-types'
import type { Platform } from '@/app/lib/publish-core'
import PlatformIcon, { brandFor } from './PlatformIcon'

/**
 * THE LINK YOU SEND THE CLIENT (the owner, 9 Sep 2026): "on Social channels
 * create a universal link that I can send to clients … we will pick which
 * platforms we want them to login from, like a checkbox … and then they
 * can sign in from there."
 *
 * Tick the networks, copy the link. The ticks travel IN the link, so a
 * different set of ticks is a different link and nothing is stored; the
 * client's page (/connect/<token>) shows exactly those networks with a
 * Connect button on each. The token is the client's portal token — the
 * same door the portal link opens — so only their managers see this.
 */
export default function ClientConnectLink({ token, clientId, clientName, connected }: {
  token: string
  clientId: string
  clientName: string
  /** the networks already connected — ticked off by default, since asking
   *  the client for those again is asking twice */
  connected: readonly string[]
}) {
  const [picked, setPicked] = useState<Platform[]>(() =>
    CONNECTABLE.filter(p => !connected.includes(p)).slice(0, 3))
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  /** META, FOR THE MONTHLY REPORT (the owner, 4 Dec 2026): ticked unless the client's Facebook and Instagram are
   *  already connected to our Meta app, read when the panel opens. null = not read yet. */
  const [metaLinked, setMetaLinked] = useState<boolean | null>(null)
  const [meta, setMeta] = useState(true)
  useEffect(() => {
    if (!open || metaLinked !== null) return
    let live = true
    void fetch(`/api/meta/md-app?clientId=${encodeURIComponent(clientId)}`).then(r => r.json()).then(j => {
      if (!live) return
      const linked = !!j?.connection && Array.isArray(j?.assets) && j.assets.some((a: { picked?: boolean; kind?: string }) => a.picked && a.kind !== 'ad_account')
      setMetaLinked(linked); if (linked) setMeta(false)
    }).catch(() => { if (live) setMetaLinked(false) })
    return () => { live = false }
  }, [open, clientId, metaLinked])
  /** WHO THE LINK IS FOR (the owner, 15 Sep 2026: "say it's for their
   *  business — we send them the link; the other option is the client's
   *  personal one"): 'company', or one of the client's contacts */
  const [linkFor, setLinkFor] = useState('company')
  /** ADD A PERSON ON THE SPOT (the owner, 15 Sep 2026: "if no name appears
   *  we can simply add a name and share the link") */
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [savingPerson, setSavingPerson] = useState(false)
  const addPerson = async () => {
    const name = newName.trim()
    if (!name) { toast.error('Give the person a name'); return }
    setSavingPerson(true)
    try {
      const res = await fetch(`/api/website/clients/${clientId}/contacts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(json?.error ?? 'Could not add them'))
      const made = (json?.contact ?? json?.data ?? json) as { id?: string }
      if (made?.id) setLinkFor(made.id)
      setAdding(false); setNewName('')
      toast.success(`${name} added. The link is now theirs.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add them')
    } finally {
      setSavingPerson(false)
    }
  }
  const contacts = useTable<ClientContact>('client_contacts', { by: useMemo(() => ({ client_id: clientId }), [clientId]) }).rows

  // every link asks for everything (the owner, 16 Oct 2026, on the permission ticks: "can you remove this")
  // the report's connect is the business's own: it is not offered on a link made for one of their people
  const forBusiness = linkFor === 'company'
  // ONLY THE REPORT'S TICK (the owner, 4 Dec 2026: 'I had to still pick Instagram and FB then choose the insights thing'):
  // a client whose networks are already connected for posting needs the one step, so with no network ticked the link is
  // the report's own page, one button and nothing else
  const metaOnly = picked.length === 0 && meta && forBusiness
  const link = useMemo(() => publicUrl(metaOnly ? `/connect/${encodeURIComponent(token)}/meta` : connectLinkPath(token, picked, contactIdOf(linkFor), [], meta && forBusiness)), [token, picked, linkFor, meta, forBusiness, metaOnly])

  const toggle = (p: Platform) =>
    setPicked(cur => cur.includes(p) ? cur.filter(x => x !== p) : CONNECTABLE.filter(x => x === p || cur.includes(x)))

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      toast.success('Link copied. Send it to the client.')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy. Select the link and copy it by hand.')
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-inner border border-dashed border-border p-3">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 text-left text-[13px] font-semibold">
        <Link2 className="h-4 w-4" aria-hidden />
        Connect link: for the business, or for one of their people
        <span className="ml-auto text-[12px] font-normal text-muted-foreground">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <>
          <p className="text-[12px] text-muted-foreground">
            Tick the networks they should sign in to, copy the link, send it. They press Connect on each, sign
            in to the network, and the account lands here. No account of ours needed.
          </p>
          <div className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-muted-foreground">This link is for</span>
            <Select value={linkFor} onValueChange={setLinkFor}>
              <SelectTrigger aria-label="Who the link is for"
                className="h-10 w-full max-w-[420px] rounded-full border-border bg-background px-4 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ownerChoices(clientName, contacts).map(c => (
                  <SelectItem key={c.value} value={c.value} className="min-h-10 text-[13px]">{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-[12px] text-muted-foreground">Accounts connected from this link land under that name. Copy the link and send it yourself. Nothing is emailed from here.</span>
            {!adding ? (
              <button type="button" onClick={() => setAdding(true)} className="w-fit text-[12px] font-semibold underline underline-offset-4">+ Add a person</button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Their name" aria-label="The person’s name"
                  className="min-h-10 rounded-full border border-border bg-background px-3 text-[13px]" />
                <button type="button" onClick={addPerson} disabled={savingPerson}
                  className="inline-flex min-h-10 items-center rounded-full bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-50">{savingPerson ? 'Adding…' : 'Add'}</button>
                <button type="button" onClick={() => setAdding(false)} className="min-h-10 px-2 text-[13px] text-muted-foreground">Cancel</button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Networks on the link">
            {CONNECTABLE.map(p => {
              const on = picked.includes(p)
              const have = connected.includes(p)
              return (
                <label key={p} className={`flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium ${on ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground'}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(p)} />
                  <PlatformIcon platform={p} size={16} className="rounded-full" />
                  {brandFor(p).label}
                  {have && <span className="opacity-70">· connected</span>}
                </label>
              )
            })}
          </div>
          {forBusiness && (
            <div className="flex flex-col gap-1.5 rounded-inner border border-border bg-background p-3" data-meta-tick>
              <span className="text-[12px] font-semibold text-muted-foreground">Also on this link, for the monthly report</span>
              <label className={`flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium ${meta ? 'border-foreground bg-foreground text-background' : 'border-border bg-surface hover:bg-muted'}`}>
                <input type="checkbox" className="sr-only" checked={meta} onChange={() => setMeta(m => !m)} />
                <BarChart3 className="h-4 w-4" aria-hidden />
                Facebook and Instagram insights
                {metaLinked && <span className="opacity-70">· connected</span>}
              </label>
              <span className="text-[12px] leading-snug text-muted-foreground">
                The scheduler posts through the networks above. This one lets the monthly report read the client&rsquo;s own Facebook and Instagram numbers, the same ones they see in Insights. It is a second sign-in to Facebook on the same page.
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly value={link} onFocus={e => e.currentTarget.select()}
              aria-label="The client's connect link"
              className="min-h-10 min-w-0 flex-1 rounded-full border border-border bg-background px-3 text-[12px] text-foreground" />
            <button type="button" onClick={copy} disabled={picked.length === 0 && !metaOnly}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background disabled:opacity-50">
              {copied ? <><Check className="h-4 w-4" aria-hidden /> Copied</> : <><Copy className="h-4 w-4" aria-hidden /> Copy link</>}
            </button>
          </div>
          {picked.length === 0 && !metaOnly && (
            <p className="text-[12px] text-accent-red">Tick at least one network, or the insights for the monthly report.</p>
          )}
          {metaOnly && (
            <p className="text-[12px] text-muted-foreground" data-meta-only>This link asks only for the monthly report&rsquo;s insights: one button, no networks.</p>
          )}
        </>
      )}
    </div>
  )
}
