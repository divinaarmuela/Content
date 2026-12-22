import 'server-only'
import { table } from '@/lib/db'
import type { Form, FormResponse } from '@/lib/db-types'
import type { TeamUser } from './authz'
import { cleanQuestions, checkAnswers, answerText, newToken, FEEDBACK_2026, type Question } from './forms-core'
import type { TeamUser as TeamUserRow } from '@/lib/db-types'
import { escapeHtml, notify, renderEmail } from './mailer'
import { DASHBOARD_URL } from './app-url'

/** FORMS — the server half (pure rules: forms-core.ts). Every team member may make and read forms (requireDocsUser). */

const forms = () => table<Form>('forms')
const responses = () => table<FormResponse>('form_responses')
const now = () => new Date().toISOString()

export type FormSummary = Form & { responses: number }

export async function listForms(): Promise<FormSummary[]> {
  await ensureFeedbackForm()
  const [all, res] = await Promise.all([forms().list({ fresh: true }), responses().list({ fresh: true })])
  const n = new Map<string, number>()
  for (const r of res) n.set(r.form_id, (n.get(r.form_id) ?? 0) + 1)
  return all.map(f => ({ ...f, responses: n.get(f.id) ?? 0 })).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function getForm(id: string): Promise<Form | null> {
  return forms().get(id, { fresh: true })
}

export async function formByToken(token: string): Promise<Form | null> {
  if (!/^[a-f0-9]{24}$/.test(token)) return null
  return (await forms().list({ by: { token } as Partial<Form>, fresh: true }))[0] ?? null
}

export async function createForm(user: TeamUser, input: { title?: unknown; description?: unknown; questions?: unknown }): Promise<Form> {
  const t = now()
  return forms().insert({
    id: crypto.randomUUID(),
    title: (typeof input.title === 'string' && input.title.trim().slice(0, 200)) || 'Untitled form',
    description: typeof input.description === 'string' ? input.description.trim().slice(0, 2000) : null,
    questions: cleanQuestions(input.questions ?? [{ type: 'short', title: 'Your name' }]),
    token: newToken(), status: 'open',
    created_by: user.id, created_by_name: user.name ?? null, created_at: t, updated_at: t,
  } as Form)
}

export async function updateForm(id: string, patch: { title?: unknown; description?: unknown; questions?: unknown; status?: unknown }): Promise<Form | null> {
  const p: Partial<Form> = { updated_at: now() }
  if (typeof patch.title === 'string') p.title = patch.title.trim().slice(0, 200) || 'Untitled form'
  if (typeof patch.description === 'string') p.description = patch.description.trim().slice(0, 2000)
  if (patch.questions !== undefined) p.questions = cleanQuestions(patch.questions)
  if (patch.status === 'open' || patch.status === 'closed') p.status = patch.status
  if (Array.isArray((patch as { notify_ids?: unknown }).notify_ids)) p.notify_ids = [...new Set(((patch as { notify_ids: unknown[] }).notify_ids).map(String).filter(x => /^[\w-]{1,80}$/.test(x)))].slice(0, 50)
  return forms().update(id, p)
}

export async function deleteForm(id: string): Promise<void> {
  await responses().removeWhere(r => r.form_id === id)
  await forms().remove(id)
}

export async function listResponses(formId: string): Promise<FormResponse[]> {
  return (await responses().list({ by: { form_id: formId } as Partial<FormResponse>, fresh: true }))
    .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
}

export async function deleteResponse(id: string): Promise<void> {
  await responses().remove(id)
}

export async function submit(form: Form, raw: unknown): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const checked = checkAnswers((form.questions ?? []) as Question[], raw)
  if (!checked.ok) return checked
  const id = crypto.randomUUID()
  await responses().insert({ id, form_id: form.id, answers: checked.answers, submitted_at: now() } as FormResponse)
  await notifyAnswer(form, id, checked.answers).catch(e => console.warn('[forms] could not notify', e instanceof Error ? e.message : e))
  return { ok: true }
}

/** THE 2026 FEEDBACK FORM, READY MADE: created once (claim on a fixed id, so two first visits make one form). */
const FEEDBACK_ID = 'feedback-2026'
async function ensureFeedbackForm(): Promise<void> {
  const t = now()
  await forms().claim(FEEDBACK_ID, cur => cur ? null : {
    id: FEEDBACK_ID, title: FEEDBACK_2026.title, description: FEEDBACK_2026.description, questions: FEEDBACK_2026.questions,
    token: newToken(), status: 'open', created_by: null, created_by_name: 'MD Media', created_at: t, updated_at: t,
  } as Form).catch(() => undefined)
}

/** WHO HEARS ABOUT IT: the form's chosen people (unset = whoever made it), bell + email through notify, once each. */
export function notifyList(form: Pick<Form, 'notify_ids' | 'created_by'>): string[] {
  return Array.isArray(form.notify_ids) ? (form.notify_ids as unknown[]).map(String) : form.created_by ? [form.created_by] : []
}

async function notifyAnswer(form: Form, responseId: string, answers: Record<string, { value: unknown; comment?: string }>): Promise<void> {
  const ids = notifyList(form)
  if (ids.length === 0) return
  const people = await table<TeamUserRow>('team_users').list({ where: u => ids.includes(String(u.id)) && u.active_status !== false && !!u.email })
  const qs = (form.questions ?? []) as Question[]
  const first = qs[0] ? answerText(answers[qs[0].id] as never) : ''
  const subject = `New answer: ${form.title}${first ? ` — ${first}` : ''}`.slice(0, 180)
  const href = `${DASHBOARD_URL}/dashboard/forms/${encodeURIComponent(form.id)}?tab=answers`
  const lines = qs.slice(0, 6).map(q => { const t = answerText(answers[q.id] as never); return t ? `<li><strong>${escapeHtml(q.title)}</strong><br>${escapeHtml(t.slice(0, 300))}</li>` : '' }).join('')
  for (const p of people) {
    await notify({
      eventType: 'form_answer', entityType: 'form', entityId: `${form.id}#${responseId}`,
      recipientId: String(p.id), recipientEmail: String(p.email), clientId: null, subject,
      bodyHtml: renderEmail(subject, `<p>Someone answered <strong>${escapeHtml(form.title)}</strong>.</p>${lines ? `<ul style="padding-left:18px">${lines}</ul>` : ''}`, 'See the answers', href),
    })
  }
}
