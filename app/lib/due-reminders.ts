import 'server-only'
import { table } from '@/lib/db'
import { attachOne } from '@/lib/db-join'
import type {
  ContentItem, PublishJob as PublishJobRow, TeamUser as TeamUserRow, TeamUserClient,
} from '@/lib/db-types'
import { notify, renderEmail } from './mailer'
import { itemPath, STATUS_LABELS, type ItemStatus } from './workflow-core'
import { itemStatusLabel } from './brief-task-core'
import { DASHBOARD_URL } from './app-url'


type DueItem = {
  id: string
  title: string
  status: string
  due_date: string
  client_id: string
  owner_id: string | null
  clients: { name: string } | null
  work_kinds: { slug: string } | null
}
type Person = { id: string; email: string; name: string; role?: string | null }

const melbourneToday = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })

function label(due: string, today: string): string {
  if (due < today) return 'OVERDUE'
  if (due === today) return 'due today'
  return 'due tomorrow'
}

/**
 * One pass over everything with a due date that is tomorrow or earlier and
 * still unfinished — AND everything whose post did not go out. Called by the
 * weekday-morning cron; the notify() dedupe key carries today's date, so
 * re-runs and retries cannot double-send and an overdue item nags exactly
 * once per day.
 *
 * ── Why a failed post belongs in a "due" sweep ──
 *
 * A publish job that fails writes `failed` and a reason on its own row and
 * tells nobody. The item it belongs to sits at `scheduled`, which this sweep
 * used to skip by name, so a post that died in October was discovered by the
 * client. This is the only sweep that already knows how to reach the right
 * people for an item, so the failure is told here rather than in a second
 * mechanism that could be missed as easily.
 *
 * Team-facing only: the client is never emailed about this (client email is
 * off by design), and the words are the ones a scheduler can act on.
 */
/** Each card whose newest publish job failed, with that job — a later job, whatever became of it, supersedes it. */
export function newestFailedByItem<J extends { content_item_id?: unknown; status?: unknown; created_at?: unknown }>(jobs: readonly J[]): Map<string, J> {
  const newest = new Map<string, J>()
  for (const j of jobs) {
    const id = String(j.content_item_id ?? '')
    if (!id) continue
    const cur = newest.get(id)
    if (!cur || String(j.created_at ?? '') > String(cur.created_at ?? '')) newest.set(id, j)
  }
  const out = new Map<string, J>()
  for (const [id, j] of newest) if (j.status === 'failed') out.set(id, j)
  return out
}

export async function runDueReminders(): Promise<{ items: number; emails: number }> {
  const today = melbourneToday()
  const tomorrow = new Date(Date.now() + 86_400_000)
    .toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })

  const dueRows = await table<ContentItem>('content_items').list({
    // an archived card is done with — never "Overdue" again (Karly, 28 Oct 2026); mailer.notify refuses it too
    where: r => r.due_date != null && r.due_date <= tomorrow && !r.archived_at
      && !['scheduled', 'published'].includes(r.status),
    limit: 500,
  })
  const withKinds = await attachOne(
    await attachOne(dueRows, 'client_id', 'clients', ['name']),
    'work_kind_id', 'work_kinds', ['slug'],
  )
  const items = withKinds as unknown as DueItem[]

  // POSTS THAT DID NOT GO OUT ARE NOT IN THIS SWEEP ANY MORE (the owner, 25 Dec 2026: six old failures were emailed
  // every weekday morning). Each is told once, one hour after it failed — sendFailedPostEmails in post-notify.ts.
  const stuck: DueItem[] = []
  if (items.length === 0 && stuck.length === 0) return { items: 0, emails: 0 }

  const everyone = [...items, ...stuck]

  // resolve recipients in bulk: schedulers once, managers per client, owners per id
  const schedulers = (await table<TeamUserRow>('team_users')
    .list({ where: u => u.role === 'scheduler' && u.active_status })) as unknown as Person[]

  const clientIds = [...new Set(everyone.map(i => i.client_id))]
  const mgrLinks = await table<TeamUserClient>('team_user_clients')
    .list({ where: r => clientIds.includes(r.client_id) })
  const mgrRows = await attachOne(mgrLinks, 'team_user_id', 'team_users',
    ['id', 'email', 'name', 'role', 'active_status'])
  const managersByClient = new Map<string, Person[]>()
  for (const row of mgrRows) {
    const u = row.team_users as unknown as (Person & { role: string; active_status: boolean }) | null
    if (!u?.active_status || !['account_manager', 'super_admin'].includes(u.role)) continue
    const list = managersByClient.get(row.client_id) ?? []
    list.push(u)
    managersByClient.set(row.client_id, list)
  }

  const ownerIds = [...new Set(everyone.map(i => i.owner_id).filter(Boolean))] as string[]
  const ownerRows = ownerIds.length
    ? await table<TeamUserRow>('team_users')
        .list({ where: u => ownerIds.includes(u.id) && u.active_status })
    : []
  const owners = new Map((ownerRows as unknown as Person[]).map(o => [o.id, o]))

  let emails = 0
  for (const item of items) {
    const tag = label(item.due_date, today)
    // the stage in the words the dashboard uses — a shoot brief has its own
    // vocabulary, so the kind decides. Never the raw database status.
    const stage = itemStatusLabel(
      item.work_kinds?.slug, item.status as ItemStatus, STATUS_LABELS[item.status as ItemStatus],
    )
    const recipients = new Map<string, Person>()
    if (item.status === 'approved_for_scheduling') {
      // honour the handoff: an item assigned to specific schedulers reminds
      // only them, matching whose queue it actually appears in
      const raw = (item as unknown as { scheduler_ids?: unknown }).scheduler_ids
      const assigned = Array.isArray(raw) ? (raw as string[]) : []
      const pool = assigned.length > 0 ? schedulers.filter(s => assigned.includes(s.id)) : schedulers
      for (const s of (pool.length > 0 ? pool : schedulers)) recipients.set(s.id, s)
    } else {
      const owner = item.owner_id ? owners.get(item.owner_id) : undefined
      if (owner) recipients.set(owner.id, owner)
      for (const m of managersByClient.get(item.client_id) ?? []) recipients.set(m.id, m)
    }
    for (const person of recipients.values()) {
      const result = await notify({
        eventType: 'due_reminder',
        entityType: 'content_item',
        entityId: `${item.id}#${today}`,
        recipientId: person.id,
        recipientEmail: person.email,
        subject: `${tag === 'OVERDUE' ? 'Overdue' : tag === 'due today' ? 'Due today' : 'Due tomorrow'}: ${item.title}`,
        bodyHtml: renderEmail(
          `${item.title} — ${tag}`,
          `<p><strong>${item.title}</strong> for ${item.clients?.name ?? 'a client'} is <strong>${tag}</strong> ` +
          `(due ${item.due_date}) and is still in “${stage}”.</p>` +
          (item.status === 'approved_for_scheduling'
            ? '<p>It is approved and waiting to be scheduled.</p>'
            : '<p>It has not reached scheduling yet.</p>'),
          'Open the item',
          `${DASHBOARD_URL}${itemPath(item, person.role)}`
        ),
      })
      if (result === 'sent') emails++
    }
  }

  return { items: items.length + stuck.length, emails }
}
