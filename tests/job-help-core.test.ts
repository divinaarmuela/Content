import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { JOB_HELP, actionHelp } from '../app/lib/job-help-core'

describe('every button on the job page says what it does (the owner, 24 Dec 2026)', () => {
  it('one short plain line each', () => {
    for (const [k, words] of Object.entries(JOB_HELP)) {
      expect(words.length, k).toBeLessThanOrEqual(80)
      expect(words, k).toMatch(/\.$/)
    }
  })
  it('a manager’s button is explained by where it takes the job', () => {
    expect(actionHelp({ kind: 'transition', to: 'client_review' }, 'quality_check')).toBe(JOB_HELP.send_to_client)
    expect(actionHelp({ kind: 'transition', to: 'client_review' }, 'client_changes_requested')).toBe(JOB_HELP.resend)
    expect(actionHelp({ kind: 'transition', to: 'approved_for_scheduling' }, 'client_review')).toBe(JOB_HELP.log_approval)
    expect(actionHelp({ kind: 'transition', to: 'approved_for_scheduling' }, 'quality_check')).toBe(JOB_HELP.approve_no_client)
    expect(actionHelp({ kind: 'send_back', to: 'revision_required' }, 'client_review')).toBe(JOB_HELP.send_back)
    expect(actionHelp({ kind: 'transition', to: 'published' }, 'scheduled')).toBeNull()
    // the part hand-over marks nothing approved: its line says what it does (31 Dec 2026)
    expect(JOB_HELP.hand_part).not.toMatch(/marks it approved/)
  })
  it('"No email is sent" stays true: moving a job to the client never emails them', () => {
    expect(JOB_HELP.send_to_client).toContain('No email is sent')
    expect(readFileSync('app/lib/mailer.ts', 'utf8')).toContain("return true || process.env.PAUSE_CLIENT_NOTIFICATIONS === '1'")
  })
})
