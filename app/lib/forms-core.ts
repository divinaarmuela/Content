/**
 * FORMS — the pure half (22 Dec 2026, the owner: "create this on the dashboard called forms … ready to share to anyone
 * for submission … similar to intake form but we can create once … a database of answers"). A form is a list of
 * questions; its public link (/f/<token>) takes answers from anyone, no login; every submission is one row.
 * No I/O here: app/lib/forms.ts does the database work.
 */

export type QuestionType = 'short' | 'long' | 'scale' | 'choice' | 'checkbox'

export type Question = {
  id: string
  type: QuestionType
  title: string
  required: boolean
  /** choice / checkbox */
  options?: string[]
  /** checkbox: at most this many picked (0 / unset = any) */
  maxPicks?: number
  /** scale */
  min?: number
  max?: number
  minLabel?: string
  maxLabel?: string
  /** an extra free-text box under the question, with this label ("What happened?") */
  comment?: string
}

export type Answer = { value: string | string[] | number | null; comment?: string }
export type Answers = Record<string, Answer>

export const QUESTION_TYPES: readonly { type: QuestionType; label: string }[] = [
  { type: 'short', label: 'Short answer' },
  { type: 'long', label: 'Long answer' },
  { type: 'scale', label: 'Rating scale' },
  { type: 'choice', label: 'Multiple choice' },
  { type: 'checkbox', label: 'Checkboxes' },
]

const MAX_QUESTIONS = 100
const MAX_TEXT = 5000

export function newQuestionId(): string {
  return `q_${Math.random().toString(36).slice(2, 10)}`
}

export function newToken(): string {
  const a = new Uint8Array(12)
  globalThis.crypto.getRandomValues(a)
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('')
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const isType = (v: unknown): v is QuestionType => QUESTION_TYPES.some(t => t.type === v)

/** What a save may carry: cleaned, ids kept, nothing unknown. */
export function cleanQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw)) return []
  const out: Question[] = []
  const seen = new Set<string>()
  for (const r of raw.slice(0, MAX_QUESTIONS)) {
    if (!r || typeof r !== 'object') continue
    const x = r as Record<string, unknown>
    const type = isType(x.type) ? x.type : 'short'
    let id = str(x.id, 40)
    if (!/^q_[a-z0-9]+$/.test(id) || seen.has(id)) id = newQuestionId()
    seen.add(id)
    const q: Question = { id, type, title: str(x.title, 500) || 'Untitled question', required: x.required === true }
    if (type === 'choice' || type === 'checkbox') {
      const opts = Array.isArray(x.options) ? x.options.map(o => str(o, 200)).filter(Boolean) : []
      q.options = [...new Set(opts)].slice(0, 30)
      if (q.options.length === 0) q.options = ['Option 1']
      if (type === 'checkbox' && typeof x.maxPicks === 'number' && x.maxPicks > 0) q.maxPicks = Math.min(Math.floor(x.maxPicks), q.options.length)
    }
    if (type === 'scale') {
      const min = typeof x.min === 'number' && Number.isFinite(x.min) ? Math.floor(x.min) : 1
      const max = typeof x.max === 'number' && Number.isFinite(x.max) ? Math.floor(x.max) : 5
      q.min = Math.max(0, Math.min(min, 1))
      q.max = Math.max(q.min + 1, Math.min(max, 10))
      const lo = str(x.minLabel, 60), hi = str(x.maxLabel, 60)
      if (lo) q.minLabel = lo
      if (hi) q.maxLabel = hi
    }
    const comment = str(x.comment, 120)
    if (comment && type !== 'short' && type !== 'long') q.comment = comment
    out.push(q)
  }
  return out
}

/** The answers a submission may carry, checked against the form. */
export function checkAnswers(questions: readonly Question[], raw: unknown): { ok: true; answers: Answers } | { ok: false; errors: Record<string, string> } {
  const src = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const answers: Answers = {}
  const errors: Record<string, string> = {}
  for (const q of questions) {
    const a = src[q.id] && typeof src[q.id] === 'object' ? src[q.id] as Record<string, unknown> : {}
    const comment = str(a.comment, MAX_TEXT)
    let value: Answer['value'] = null
    if (q.type === 'short' || q.type === 'long') {
      const v = str(a.value, q.type === 'short' ? 500 : MAX_TEXT)
      value = v || null
    } else if (q.type === 'scale') {
      const n = typeof a.value === 'number' ? a.value : Number(a.value)
      if (a.value !== null && a.value !== undefined && a.value !== '' && Number.isInteger(n) && n >= (q.min ?? 1) && n <= (q.max ?? 5)) value = n
    } else if (q.type === 'choice') {
      const v = str(a.value, 200)
      if (v && (q.options ?? []).includes(v)) value = v
    } else if (q.type === 'checkbox') {
      const picked = Array.isArray(a.value) ? [...new Set(a.value.map(v => str(v, 200)))].filter(v => (q.options ?? []).includes(v)) : []
      if (q.maxPicks && picked.length > q.maxPicks) errors[q.id] = `Pick up to ${q.maxPicks}`
      value = picked.length ? picked : null
    }
    if (q.required && (value === null || (Array.isArray(value) && value.length === 0))) errors[q.id] = errors[q.id] ?? 'This one needs an answer'
    if (value !== null || comment) answers[q.id] = comment ? { value, comment } : { value }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers }
}

/** One answer as words, for the table and the spreadsheet. */
export function answerText(a: Answer | undefined): string {
  if (!a || a.value === null || a.value === undefined) return ''
  return Array.isArray(a.value) ? a.value.join(', ') : String(a.value)
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

/** Every response as a spreadsheet: one row each, a column per question (and per comment box). */
export function responsesCsv(questions: readonly Question[], rows: readonly { submitted_at: string; answers: unknown }[]): string {
  const head = ['Submitted']
  for (const q of questions) { head.push(q.title); if (q.comment) head.push(`${q.title} — ${q.comment}`) }
  const lines = [head.map(csvCell).join(',')]
  for (const r of rows) {
    const ans = (r.answers && typeof r.answers === 'object' ? r.answers : {}) as Answers
    const cells = [r.submitted_at]
    for (const q of questions) { cells.push(answerText(ans[q.id])); if (q.comment) cells.push(ans[q.id]?.comment ?? '') }
    lines.push(cells.map(csvCell).join(','))
  }
  return '\uFEFF' + lines.join('\r\n')
}

/** Per question: how many picked each option / each score (choice, checkbox, scale), for the summary. */
export function tally(q: Question, rows: readonly { answers: unknown }[]): { label: string; count: number }[] | null {
  if (q.type !== 'choice' && q.type !== 'checkbox' && q.type !== 'scale') return null
  const keys = q.type === 'scale' ? Array.from({ length: (q.max ?? 5) - (q.min ?? 1) + 1 }, (_, i) => String((q.min ?? 1) + i)) : (q.options ?? [])
  const counts = new Map(keys.map(k => [k, 0]))
  for (const r of rows) {
    const a = (r.answers as Answers | null)?.[q.id]
    if (!a || a.value === null) continue
    for (const v of Array.isArray(a.value) ? a.value : [String(a.value)]) if (counts.has(v)) counts.set(v, counts.get(v)! + 1)
  }
  return keys.map(k => ({ label: k, count: counts.get(k) ?? 0 }))
}

/* ── the 2026 client feedback form, ready made (the owner's 23 questions, 22 Dec 2026) ───────────────────────────── */

const q = (n: number, type: QuestionType, title: string, extra: Partial<Question> = {}): Question =>
  ({ id: `q_fb${n}`, type, title, required: false, ...extra })

export const FEEDBACK_2026 = {
  title: 'MD Media: 2026 Client Feedback Form',
  description: 'Thank you for working with us this year. This takes about five minutes, and every answer helps us do better for you in 2027.',
  questions: [
    q(1, 'short', 'Business name and your name', { required: true }),
    q(2, 'scale', 'How satisfied are you with MD Media overall this year?', { required: true, min: 1, max: 5, minLabel: 'Very dissatisfied', maxLabel: 'Very satisfied' }),
    q(3, 'scale', 'How likely are you to recommend MD Media to another business?', { required: true, min: 0, max: 10, minLabel: 'Not at all likely', maxLabel: 'Extremely likely' }),
    q(4, 'long', 'What is the main reason for your scores?'),
    q(5, 'checkbox', 'What did we do best this year?', { options: ['Content quality', 'Creative ideas', 'Communication', 'Results', 'Reliability', 'Understanding our brand', 'Other'], comment: 'Anything to add?' }),
    q(6, 'choice', 'Did we fall short of your expectations at any point?', { options: ['No', "Yes, and it was resolved", "Yes, and it wasn't resolved"], comment: 'What happened?' }),
    q(7, 'choice', 'How well do we understand your business and customers?', { options: ['Very well', 'Mostly', 'Somewhat', 'Not well'], comment: 'What are we missing?' }),
    q(8, 'checkbox', 'What does success on social media look like to you? (pick up to 2)', { options: ['More sales or leads', 'More followers', 'Stronger engagement', 'A professional brand image', 'Being known locally', 'Other'], maxPicks: 2, comment: 'Anything to add?' }),
    q(9, 'choice', 'What is the biggest challenge facing your business right now?', { options: ['Finding new customers', 'Keeping existing customers', 'Standing out from competitors', 'Rising costs', 'Staffing or time', 'Other'], comment: 'Tell us more' }),
    q(10, 'choice', 'Has your ideal customer changed this year?', { options: ['No change', 'Slightly changed', 'Changed a lot'], comment: 'Describe your ideal customer' }),
    q(11, 'choice', 'How involved do you like to be in your content?', { options: ['Very hands-on', 'Approve the key pieces', 'Happy for you to run with it'], comment: 'Does our current process suit you?' }),
    q(12, 'choice', 'How do you feel about the content we created?', { options: ['Love it', 'Happy with it', 'Mixed', 'Not happy'], comment: 'Anything to add?' }),
    q(13, 'long', 'Which post, video or campaign was your favourite, and why?'),
    q(14, 'checkbox', 'What would you like more of in 2027?', { options: ['Short-form video', 'Behind the scenes', 'Educational', 'Customer stories', 'Promotions', 'Trends', 'Influencer content', 'Other'], comment: 'Any specific ideas?' }),
    q(15, 'choice', 'How do you find our communication?', { options: ['Excellent', 'Good', 'Inconsistent', 'Needs work'], comment: 'Anything to add?' }),
    q(16, 'checkbox', 'Which parts of working with us could be easier?', { options: ['Planning', 'Shoots', 'Approvals', 'Feedback and edits', 'Reporting', 'Response times', 'Nothing, it works well'], comment: 'How could we fix it?' }),
    q(17, 'checkbox', 'What difference has our work made?', { options: ['More sales or enquiries', 'More foot traffic', 'Stronger brand awareness', 'Better engagement', 'No clear impact', 'Not sure'], comment: 'Any examples?' }),
    q(18, 'choice', 'How useful are your reports?', { options: ['Very useful', 'Somewhat useful', 'Hard to understand', "I don't receive them"], comment: 'What would you add or change?' }),
    q(19, 'choice', 'Do you feel you get good value for money?', { options: ['Yes', 'Mostly', 'Not really', 'No'], comment: 'Why?' }),
    q(20, 'long', 'If you could change one thing about how we work, what would it be?'),
    q(21, 'choice', 'What is your main goal for 2027?', { options: ['More sales or leads', 'Brand awareness', 'Community growth', 'Launching something new', 'Other'], comment: 'How can we support it?' }),
    q(22, 'long', 'Is there anything else you’d like to tell us?'),
    q(23, 'choice', 'May we use your positive comments as a testimonial?', { options: ['Yes, with my name', 'Yes, anonymously', 'No'] }),
  ] as Question[],
}
