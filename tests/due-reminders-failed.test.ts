import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedDb } from './helpers/fake-db'
import type { Row } from '@/lib/db-types'

/**
 * A POST THAT DID NOT GO OUT IS SAID OUT LOUD.
 *
 * A publish job that fails writes `failed` and a reason on its own row and
 * tells nobody. The item it belongs to sits at `scheduled`, which the due
 * sweep skipped by name — so a post that died in October was discovered by
 * the client, in November, when they asked where it was.
 *
 * Team-facing only: the client is never emailed about this.
 */

let emails: Record<string, unknown>[] = []
vi.mock('../app/lib/mailer', () => ({
  notify: vi.fn(async (m: Record<string, unknown>) => { emails.push(m); return 'sent' }),
  renderEmail: (head: string, body: string, _cta: string, href: string) => `${head}${body}${href}`,
  escapeHtml: (s: string) => s,
}))

const { runDueReminders } = await import('../app/lib/due-reminders')

const item = (over: Record<string, unknown> = {}): Row => ({
  id: 'item-1', title: 'Spring campaign film', client_id: 'c1',
  work_kind_id: 'wk-social', owner_id: 'u-owner', status: 'scheduled',
  // booked for a month ago: nothing about the due date is what makes this
  // worth telling somebody about
  due_date: '2026-08-01',
  created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z',
  ...over,
} as unknown as Row)

const publishJob = (over: Record<string, unknown> = {}): Row => ({
  id: 'pj-1', content_item_id: 'item-1', client_id: 'c1', status: 'failed',
  caption: 'Hello', request_id: 'req-1', media: [], targets: [],
  timezone: 'Australia/Melbourne', scheduled_for: null, attempts: 1,
  error: 'Could not prepare a copy for Instagram — try a smaller export',
  created_at: '2026-09-07T00:00:00.000Z',
  // failed yesterday: the one morning it is told
  updated_at: new Date(Date.now() - 86_400_000).toISOString(),
  ...over,
} as unknown as Row)

const person = (id: string, role: string): Row => ({
  id, email: `${id}@example.invalid`, name: id, role, active_status: true,
} as unknown as Row)

const base = (over: Partial<Record<string, Row[]>> = {}) => seedDb({
  content_items: over.content_items ?? [item()],
  publish_jobs: over.publish_jobs ?? [publishJob()],
  clients: [{ id: 'c1', name: 'Acme' } as unknown as Row],
  work_kinds: [{ id: 'wk-social', slug: 'social' } as unknown as Row],
  team_users: [person('u-owner', 'account_manager'), person('u-sched', 'scheduler')],
  team_user_clients: [{ id: 'tuc-1', team_user_id: 'u-owner', client_id: 'c1' } as unknown as Row],
})

let fake: ReturnType<typeof seedDb>
beforeEach(() => { emails = [] })
afterEach(() => fake?.restore())

describe('the 8 am sweep says NOTHING about a post that did not go out (the owner, 25 Dec 2026)', () => {
  it('a failed post, yesterday or a week ago, is not in the morning email — it was told once, an hour after', async () => {
    for (const days of [1, 5, 20]) {
      emails = []
      fake = base({ publish_jobs: [publishJob({ updated_at: new Date(Date.now() - days * 86_400_000).toISOString() })] })
      expect(await runDueReminders()).toEqual({ items: 0, emails: 0 })
      expect(emails).toEqual([])
      fake.restore()
    }
  })

  it('an overdue card is still reminded as before', async () => {
    fake = base({ content_items: [item({ status: 'in_editing', due_date: '2026-08-01' })] })
    await runDueReminders()
    expect(emails.length).toBeGreaterThan(0)
    expect(emails.every(e => String(e.subject).startsWith('Overdue'))).toBe(true)
  })
})
