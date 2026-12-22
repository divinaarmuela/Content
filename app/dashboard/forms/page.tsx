'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ClipboardList, Copy, Plus } from 'lucide-react'
import PageTitle from '../ui/PageTitle'
import { publicUrl } from '../../lib/public-url'

type Row = { id: string; title: string; description: string | null; token: string; status: string; responses: number; updated_at: string; created_by_name: string | null; questions: unknown }

/** FORMS (22 Dec 2026): every form the team has made, its link to share, and how many have answered. */
export default function FormsPage() {
  const router = useRouter()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [making, setMaking] = useState(false)

  useEffect(() => {
    fetch('/api/forms', { cache: 'no-store' }).then(async r => {
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Could not load the forms')
      setRows(j.forms)
    }).catch(e => setErr(e instanceof Error ? e.message : 'Could not load the forms'))
  }, [])

  const create = async () => {
    setMaking(true)
    try {
      const r = await fetch('/api/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Could not make the form')
      router.push(`/dashboard/forms/${j.form.id}`)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not make the form'); setMaking(false) }
  }

  const copy = (token: string) => {
    void navigator.clipboard.writeText(publicUrl(`/f/${token}`)).then(() => toast.success('Link copied — anyone with it can answer'))
  }

  return (
    <div className="flex flex-col gap-6">
      <PageTitle title="Forms" summary="Make a form once, share its link with anyone, and every answer lands here."
        actions={<button type="button" onClick={() => void create()} disabled={making}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background hover:bg-foreground/90 disabled:opacity-50">
          <Plus className="h-4 w-4" />{making ? 'Making…' : 'New form'}
        </button>} />
      {err && <p className="rounded-inner border border-border p-4 text-[14px] text-muted-foreground">{err}</p>}
      {!rows && !err && <div className="h-40 animate-pulse rounded-card bg-muted" />}
      {rows && rows.length === 0 && <p className="rounded-card border border-border p-6 text-[15px] text-muted-foreground">No forms yet. Press New form to make one.</p>}
      {rows && rows.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map(f => (
            <li key={f.id} className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
              <Link href={`/dashboard/forms/${f.id}`} className="flex flex-col gap-1 hover:underline-offset-4">
                <span className="flex items-center gap-2 text-[16px] font-semibold"><ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="line-clamp-2">{f.title}</span></span>
                <span className="text-[13px] text-muted-foreground">
                  {Array.isArray(f.questions) ? f.questions.length : 0} questions · {f.responses} {f.responses === 1 ? 'answer' : 'answers'} · {f.status === 'open' ? 'Taking answers' : 'Closed'}
                </span>
              </Link>
              <div className="mt-auto flex flex-wrap gap-2">
                <Link href={`/dashboard/forms/${f.id}`} className="inline-flex min-h-10 items-center rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted">Open</Link>
                <Link href={`/dashboard/forms/${f.id}?tab=answers`} className="inline-flex min-h-10 items-center rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted">Answers</Link>
                <button type="button" onClick={() => copy(f.token)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border px-4 text-[13px] font-semibold hover:bg-muted"><Copy className="h-3.5 w-3.5" />Copy link</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
