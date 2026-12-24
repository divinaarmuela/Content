'use client'

import { memo, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { EDITING_ROLES, transferRefusal } from '../../lib/editor-transfer-core'
import { groupPeople, personWords } from '../../lib/people-groups-core'
import { friendlyError } from '../../lib/support-core'

export type SelectPerson = { id: string; name?: string | null; email?: string | null; role?: string | null; active_status?: boolean | null }

/**
 * WHO EDITS THIS JOB, CHANGED IN ONE PRESS (the owner, 24 Dec 2026: "we can reassign the cards to an editor, anyone can
 * do it, make it easy to use with no breaks"). The same route the Transfer window uses, so everything on the job goes
 * with it and both editors are told. A plain select: a phone draws its own list, and a page of a hundred jobs stays quick.
 */
function EditorSelect({ item, team, viewer, className, label }: {
  item: { id: string; title?: string | null; owner_id?: string | null; status?: unknown; client_id?: string | null; adhoc_post?: boolean | null }
  team: readonly SelectPerson[]
  viewer: { id: string; role: string }
  className?: string
  /** the job page writes "Editor" beside it */
  label?: string
}) {
  const owner = item.owner_id ?? ''
  const [saving, setSaving] = useState<string | null>(null)
  const groups = useMemo(() => groupPeople(
    team.filter(t => t.active_status !== false && EDITING_ROLES.includes(String(t.role)))
      .map(t => ({ id: t.id, name: t.name || String(t.email ?? ''), email: t.email, role: String(t.role) })), 'editor'), [team])
  const holder = team.find(t => t.id === owner)
  // a scheduler, or somebody who has left: still named, so the box never says nobody has it
  const listed = groups.some(g => g.people.some(p => p.id === owner))
  const refused = transferRefusal(viewer, item as never)

  const give = async (to: string) => {
    if (!to || to === owner) return
    setSaving(to)
    try {
      const res = await fetch(`/api/production/items/${item.id}/transfer-editing`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editor_id: to, from: item.owner_id ?? null }),
      })
      const json = await res.json().catch(() => ({})) as { error?: string; editor?: { name?: string } }
      if (!res.ok) throw new Error(friendlyError(json.error ?? 'Could not change the editor', 'this page'))
      toast.success(to === viewer.id ? `${item.title ?? 'This job'} is yours now` : `${json.editor?.name ?? 'They'} has ${item.title ?? 'this job'} now, and has been told`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not change the editor')
    } finally { setSaving(null) }
  }

  return (
    <select
      aria-label={label ?? `Editor for ${item.title ?? 'this job'}`}
      value={saving ?? owner}
      disabled={saving !== null || refused !== null}
      title={refused ?? undefined}
      onChange={e => void give(e.target.value)}
      data-editor-select
      className={cn('h-11 w-full min-w-0 cursor-pointer truncate rounded-full border border-border bg-surface px-3.5 text-[16px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60 md:h-10 md:text-[13px]',
        !owner && 'border-accent-amber bg-tint-amber', className)}
    >
      {!owner && <option value="">Choose an editor</option>}
      {owner && !listed && <option value={owner}>{holder ? (holder.name || holder.email) : 'Someone'}</option>}
      {groups.map(g => (
        <optgroup key={g.role} label={g.label}>
          {g.people.map(p => <option key={p.id} value={p.id}>{personWords(p)}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

export default memo(EditorSelect)
