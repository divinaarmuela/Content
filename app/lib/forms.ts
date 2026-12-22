import 'server-only'
import { table } from '@/lib/db'
import type { Form, FormResponse } from '@/lib/db-types'
import type { TeamUser } from './authz'
import { cleanQuestions, checkAnswers, newToken, FEEDBACK_2026, type Question } from './forms-core'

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
  await responses().insert({ id: crypto.randomUUID(), form_id: form.id, answers: checked.answers, submitted_at: now() } as FormResponse)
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
