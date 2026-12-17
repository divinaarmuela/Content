'use client'

import Link from 'next/link'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { publicUrl } from '@/app/lib/public-url'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Plus, Pencil, Trash2, Link2, Search, ArrowRight } from 'lucide-react'
import SocialChannels from './SocialChannels'
import Deliverables from './Deliverables'
import { friendlyError } from '@/app/lib/support-core'
import PageTitle from '../ui/PageTitle'
import { useRole } from '../useRole'
import { clientsOfMine, listedClients, startsOnMine } from '../../lib/clients-filter-core'

type Client = {
  id: string
  created_at: string
  name: string
  slug: string
  industry: string | null
  contact_name: string | null
  email: string | null
  phone: string | null
  website?: string | null
  source?: string
  share_token?: string
  status: 'prospect' | 'active' | 'paused' | 'archived'
  notes: string | null
  /** who runs this client — from team_user_clients, attached by the list API */
  managers?: { id: string; name: string; email: string }[]
}

/** Initials for the manager chip: "Abby Chen" → AC, else the email's first
 *  two letters, so an invited-but-unnamed manager still reads as somebody. */
const initials = (name: string, email: string) =>
  (name || email).split(/[\s@.]+/).filter(Boolean).slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '').join('')

/** A website as the list shows it: the site and its path — no `https://`, no `www.`, none of the `?utm_…` after it. */
function siteWords(url: string): string {
  const bare = url.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '')
  return bare.split(/[?#]/)[0].replace(/\/+$/, '') || bare
}

const STATUS_ORDER: Record<string, number> = { active: 0, prospect: 1, paused: 2, archived: 3 }

const EMPTY: Partial<Client> = { name: '', industry: '', contact_name: '', email: '', phone: '', website: '', status: 'active', notes: '' }

const STATUS_STYLE: Record<string, string> = {
  prospect: 'bg-tint-blue text-foreground border-accent-blue/25',
  active:   'bg-tint-green text-foreground border-accent-green/30',
  paused:   'bg-tint-amber text-foreground border-accent-amber/35',
  archived: 'bg-foreground/[0.06] text-muted-foreground border-border',
}

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[] | null>(null)
  const [editing, setEditing] = useState<Partial<Client> | null>(null)
  const [deleting, setDeleting] = useState<Client | null>(null)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  // MY CLIENTS / EVERYONE (Manal, 26 Nov 2026: the Overview said 6 of hers and this page showed everyone's; the
  // owner: "for am in clients make sure to show theirs … if 2 am show both"). null = not decided yet: it waits for
  // who is signed in, so an account manager never sees all 66 flash past before their own.
  const { me, loading: findingMe } = useRole()
  // THE DELIVERABLES SHEET IS THIS PAGE'S SECOND TAB (the owner, 17 Dec 2026). It is in the address (?tab=deliverables)
  // so the sheet can be linked to and a refresh stays on it.
  const [tab, setTab] = useState<'clients' | 'deliverables'>('clients')
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'deliverables') setTab('deliverables') }, [])
  const openTab = (next: 'clients' | 'deliverables') => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'deliverables') url.searchParams.set('tab', 'deliverables'); else url.searchParams.delete('tab')
    window.history.replaceState(null, '', url)
  }
  const [mine, setMine] = useState<boolean | null>(null)
  useEffect(() => {
    if (mine !== null || findingMe) return
    // nobody to ask (the account has no place in the team yet): everyone's, as this page always was
    setMine(me ? startsOnMine(me.role, window.location.search) : false)
  }, [me, findingMe, mine])
  const myClients = clientsOfMine(clients ?? [], me?.id)
  const listed = listedClients(clients ?? [], me?.id, mine === true)

  const q = search.trim().toLowerCase()
  // ACTIVE FIRST, ARCHIVED LAST (29 Oct 2026: "active clients on top in alphabetical order and archived clients below
  // all of the active ones") — prospects and paused between, each group A to Z
  const visible = listed.filter(c =>
    !q || [c.name, c.slug, c.industry, c.contact_name, c.email]
      .some(field => (field ?? '').toLowerCase().includes(q)),
  ).sort((a, b) => (STATUS_ORDER[a.status] ?? 2) - (STATUS_ORDER[b.status] ?? 2)
    || String(a.name ?? '').localeCompare(String(b.name ?? ''), 'en', { sensitivity: 'base' }))

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/website/clients')
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to load')
      setClients(await res.json())
    } catch (e) {
      // the raw string may name a .sql file or an env var; that is for the
      // console, never for the account manager reading this page
      console.error('[clients] load failed', e)
      toast.error(friendlyError(e instanceof Error ? e.message : null, 'Clients'))
      setClients([])
    }
  }, [])

  useEffect(() => { load() }, [load])

  const save = async () => {
    if (!editing?.name) return toast.error('Name is required')
    setSaving(true)
    try {
      const isNew = !editing.id
      const res = await fetch(isNew ? '/api/website/clients' : `/api/website/clients/${editing.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Save failed')
      toast.success(isNew ? 'Client added' : 'Client updated')
      setEditing(null)
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    const res = await fetch(`/api/website/clients/${deleting.id}`, { method: 'DELETE' })
    if (!res.ok) return toast.error('Delete failed')
    toast.success(`${deleting.name} deleted`)
    setDeleting(null)
    load()
  }

  const set = (patch: Partial<Client>) => setEditing(e => ({ ...e, ...patch }))

  return (
    <div className="flex flex-col gap-4">
      <PageTitle
        title="Clients"
        summary="Every client we work with. Add one here before booking a shoot or connecting their social accounts."
        actions={<>
          <Dialog open={!!editing} onOpenChange={open => !open && setEditing(null)}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={() => setEditing({ ...EMPTY })}>
                <Plus className="h-4 w-4" /> Add client
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>{editing?.id ? `Edit · ${editing.name}` : 'New client'}</DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label>Name *</Label>
                  <Input value={editing?.name ?? ''} onChange={e => set({ name: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label>Industry</Label>
                  <Input value={editing?.industry ?? ''} onChange={e => set({ industry: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label>Status</Label>
                  <Select value={editing?.status ?? 'active'} onValueChange={v => set({ status: v as Client['status'] })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="prospect">Prospect</SelectItem>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="paused">Paused</SelectItem>
                      <SelectItem value="archived">Archived</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label>Contact name</Label>
                  <Input value={editing?.contact_name ?? ''} onChange={e => set({ contact_name: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label>Phone</Label>
                  <Input value={editing?.phone ?? ''} onChange={e => set({ phone: e.target.value })} />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label>Email</Label>
                  <Input type="email" value={editing?.email ?? ''} onChange={e => set({ email: e.target.value })} />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label>Website</Label>
                  <Input value={editing?.website ?? ''} placeholder="https://…" onChange={e => set({ website: e.target.value })} />
                </div>
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label>Notes</Label>
                  <Textarea rows={3} value={editing?.notes ?? ''} onChange={e => set({ notes: e.target.value })} />
                </div>
              </div>

              {/* Channels need a saved client to attach to — a provider profile
                  is created against the client id on first connect. */}
              {editing?.id ? (
                <div className="border-t border-border pt-4">
                  <SocialChannels clientId={editing.id} />
                </div>
              ) : (
                <p className="border-t border-border pt-4 text-secondary-13 text-muted-foreground">
                  Save the client first, then reopen to connect their social channels.
                </p>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save client'}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>}
      />

      <div role="tablist" aria-label="Clients page" className="flex w-fit rounded-full border border-border bg-surface p-1">
        {([['clients', 'Clients'], ['deliverables', 'Deliverables']] as const).map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => openTab(value)}
            className={`min-h-9 rounded-full px-4 text-[13px] font-semibold transition-colors ${tab === value ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'deliverables' && <Deliverables />}

      {/* Search across the things someone actually remembers about a client —
          the name, the slug, the industry, or whoever they deal with. */}
      {tab === 'clients' && clients !== null && clients.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {/* whose clients are listed — only offered to someone who has clients of their own */}
          {mine !== null && myClients.length > 0 && (
            <div role="group" aria-label="Whose clients" className="flex shrink-0 rounded-full border border-border bg-surface p-1">
              {([[true, `My clients (${myClients.length})`], [false, `Everyone (${clients.length})`]] as const).map(([value, label]) => (
                <button key={String(value)} type="button" aria-pressed={mine === value} onClick={() => setMine(value)}
                  className={`min-h-9 rounded-full px-4 text-[13px] font-semibold transition-colors ${mine === value ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {/* a search bar you see (29 Oct 2026: "and a search bar too") — wide, with its icon, at the top of the list */}
          <div className="relative w-full max-w-md flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search clients by name, industry, contact or email"
              aria-label="Search clients"
              className="h-10 rounded-full bg-surface pl-9 text-[14px]"
            />
          </div>
          {search && (
            <span className="font-mono text-secondary-13 text-muted-foreground">
              {visible.length} of {listed.length}
            </span>
          )}
        </div>
      )}

      {tab !== 'clients' ? null : clients === null || mine === null ? (
        <Card>
          <CardContent className="flex flex-col gap-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
          </CardContent>
        </Card>
      ) : clients.length === 0 ? (
        <Card className="border-dashed shadow-none">
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-inner bg-tint-blue">
              <Plus className="h-5 w-5 text-accent-blue-deep" />
            </div>
            <div>
              <p className="text-body-15 font-medium text-foreground">No clients yet</p>
              <p className="mt-1 max-w-sm text-body-15 text-muted-foreground">
                Add one manually, or import the current site projects from the Website page. It creates a client per project automatically.
              </p>
            </div>
            <div className="mt-1 flex gap-2">
              <Button size="sm" onClick={() => setEditing({ ...EMPTY })}>
                <Plus className="h-4 w-4" /> Add client
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href="/dashboard/website">Go to Website</a>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        /* no `overflow-hidden`: the Table primitive scrolls itself, and an
           overflow-hidden Card outside it CLIPPED the right-hand columns —
           status and the row actions simply were not there on a phone */
        <Card className="py-0">
          <Table>
            <TableHeader>
              {/* the header's tint is on its CELLS, with the card's own corners (5 Oct 2026: "the border issue on
                  the left box extending" — the tint was on the row, square, and poked out past the card's
                  rounded corner; the card cannot clip it, see above) */}
              <TableRow className="hover:bg-transparent [&>th]:bg-foreground/[0.04] [&>th:first-child]:rounded-tl-card [&>th:last-child]:rounded-tr-card">
                <TableHead>Client</TableHead>
                <TableHead>Account manager</TableHead>
                <TableHead className="hidden lg:table-cell">Industry</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(c => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/dashboard/clients/${c.id}`} className="group block">
                      <div className="text-body-15 font-medium group-hover:underline">{c.name}</div>
                      <div className="font-mono text-secondary-13 text-muted-foreground">{c.slug}</div>
                    </Link>
                  </TableCell>
                  <TableCell>
                    {(c.managers?.length ?? 0) === 0 ? (
                      <Link
                        href={`/dashboard/clients/${c.id}`}
                        className="text-secondary-13 text-accent-amber hover:underline"
                      >
                        Unassigned
                      </Link>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.managers!.map(m => (
                          <span
                            key={m.id}
                            title={`${m.name || m.email} · ${m.email}`}
                            className="flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-0.5 pr-2"
                          >
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground font-mono text-[9px] text-background">
                              {initials(m.name, m.email)}
                            </span>
                            <span className="max-w-28 truncate text-secondary-13 text-muted-foreground">
                              {m.name || m.email}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-body-15 text-muted-foreground lg:table-cell">{c.industry || '—'}</TableCell>
                  {/* A LONG LINK NEVER WIDENS THE TABLE (the owner, 5 Oct 2026: "because of url everything is pushed
                      to the left" — The Glass Den's booking link, tracking parameters and all, was one unbroken
                      300-character word, so its column took the row and every name wrapped). The cell has a
                      width; the link shows its site and path, cut with … and whole on hover; it still opens the
                      full address. */}
                  <TableCell className="max-w-[18rem]">
                    <div className="truncate text-body-15">{c.contact_name || '—'}</div>
                    {c.email && <a href={`mailto:${c.email}`} title={c.email} className="block truncate text-secondary-13 text-accent-blue-deep hover:underline">{c.email}</a>}
                    {c.website && (
                      <a href={c.website} target="_blank" rel="noreferrer noopener" title={c.website}
                        className="block truncate text-secondary-13 text-muted-foreground hover:underline">
                        {siteWords(c.website)}
                      </a>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`capitalize ${STATUS_STYLE[c.status] ?? ''}`}>{c.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {c.share_token && (
                        <Button
                          variant="ghost" size="icon" className="h-8 w-8"
                          // the link is NOT read-only: whoever holds it can
                          // approve content and shoot plans
                          aria-label={`Copy client portal link for ${c.name} (they can approve from it)`}
                          title={`Copy client portal link for ${c.name} (they can approve from it)`}
                          onClick={() => {
                            navigator.clipboard.writeText(publicUrl(`/portal/${c.share_token}`))
                            toast.success(`Portal link for ${c.name} copied — anyone with it can approve`)
                          }}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing(c)} aria-label="Edit">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-accent-red hover:text-accent-red" onClick={() => setDeleting(c)} aria-label="Delete">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <AlertDialog open={!!deleting} onOpenChange={open => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              They disappear from every client list, and their website projects stay but lose the link back. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-accent-red hover:bg-accent-red/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
