import { describe, expect, it } from 'vitest'
import { checkAnswers, cleanQuestions, responsesCsv, tally, FEEDBACK_2026 } from '../app/lib/forms-core'

describe('forms (22 Dec 2026)', () => {
  it('the feedback form is the 23 questions, ids unique, and survives cleaning unchanged in count', () => {
    expect(FEEDBACK_2026.questions).toHaveLength(23)
    expect(new Set(FEEDBACK_2026.questions.map(q => q.id)).size).toBe(23)
    const clean = cleanQuestions(FEEDBACK_2026.questions)
    expect(clean.map(q => q.id)).toEqual(FEEDBACK_2026.questions.map(q => q.id))
    expect(clean.find(q => q.id === 'q_fb3')).toMatchObject({ type: 'scale', min: 0, max: 10 })
    expect(clean.find(q => q.id === 'q_fb8')?.maxPicks).toBe(2)
  })
  it('required answers, scale range, options and the pick limit are enforced', () => {
    const qs = cleanQuestions(FEEDBACK_2026.questions)
    const bad = checkAnswers(qs, { q_fb2: { value: 9 }, q_fb8: { value: ['More followers', 'Stronger engagement', 'Other'] } })
    expect(bad.ok).toBe(false)
    if (!bad.ok) { expect(bad.errors.q_fb1).toBeTruthy(); expect(bad.errors.q_fb2).toBeTruthy(); expect(bad.errors.q_fb8).toBe('Pick up to 2') }
    const good = checkAnswers(qs, { q_fb1: { value: 'Basfoods, Bertan' }, q_fb2: { value: 5 }, q_fb3: { value: 10 }, q_fb6: { value: 'No', comment: 'All good' }, q_fb5: { value: ['Not an option', 'Reliability'] } })
    expect(good.ok).toBe(true)
    if (good.ok) { expect(good.answers.q_fb5.value).toEqual(['Reliability']); expect(good.answers.q_fb6.comment).toBe('All good') }
  })
  it('the spreadsheet has a column per question and per comment box, and the tally counts picks', () => {
    const qs = cleanQuestions(FEEDBACK_2026.questions)
    const rows = [{ submitted_at: '2026-12-22T05:00:00Z', answers: { q_fb1: { value: 'A, "B"' }, q_fb6: { value: 'No', comment: 'x' } } }]
    const csv = responsesCsv(qs, rows)
    expect(csv.split('\r\n')[0].split(',').length).toBeGreaterThan(23)
    expect(csv).toContain('"A, ""B"""')
    expect(tally(qs.find(q => q.id === 'q_fb6')!, rows)?.find(t => t.label === 'No')?.count).toBe(1)
  })
})
