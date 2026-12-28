import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * THE Q1 2027 APPLICATION LANDS ON LEADS PROPERLY (the owner, 28 Dec 2026: "the questions and answers being recorded
 * properly in the leads page"). Leads shows `model` as Service, so the category never goes there; it rides with the
 * goal in Needs. Budget and Timeline are their own columns. The ad, first visit and page go too, as the contact form
 * sends them, so a lead from an ad keeps its campaign.
 */
const src = readFileSync('app/components/site-2027/ApplyForm.tsx', 'utf8')
describe('the application form', () => {
  it('posts to the one public form route', () => expect(src).toContain("fetch('/api/submit'"))
  it('uses the shared Leads columns the chat uses too', () => expect(src).toContain('...q1LeadFields('))
  it('sends the ad, first visit and page like the contact form', () => {
    expect(src).toContain('utm: visitUtm()')
    expect(src).toContain('first_visit: readFirstVisit()')
    expect(src).toContain('page: window.location.pathname')
  })
})

import { q1Answers } from '../app/lib/lead-page-core'
describe('the lead page shows the four answers (28 Dec 2026: "where is the answer in the dashboard")', () => {
  it('reads an application back as its questions', () => {
    expect(q1Answers({ need: 'More bookings & enquiries · Hospitality & Events', budget: '$4.5k to $6k ex GST / month', timeline: 'January 2027' })).toEqual([
      { q: 'Category', a: 'Hospitality & Events' },
      { q: 'Monthly investment (ex GST)', a: '$4.5k to $6k' },
      { q: 'Primary 2027 outcome', a: 'More bookings & enquiries' },
      { q: 'Target start', a: 'January 2027' },
    ])
  })
  it('leaves every other lead as it was', () => {
    expect(q1Answers({ need: 'A website please', budget: '$2,000 – $3,500/month', timeline: null })).toBeNull()
  })
  it('the lead page draws it', () => expect(readFileSync('app/dashboard/leads/[id]/LeadPage.tsx', 'utf8')).toContain('Q1 2027 application'))
})

describe('every application emails hello and contact (28 Dec 2026)', () => {
  it('names both, never only the sending account', () => {
    const route = readFileSync('app/api/submit/route.ts', 'utf8')
    expect(route).toContain("to: 'hello@mdmmarketing.com.au'")
    expect(route).toContain("cc: 'contact@mdmmarketing.com.au'")
  })
})

describe('the team email names a Q1 application and its four answers (28 Dec 2026)', () => {
  it('says so in the subject and header, and lists the answers by question', () => {
    const route = readFileSync('app/api/submit/route.ts', 'utf8')
    expect(route).toContain("q1 ? 'Q1 2027 application' : 'New Lead'")
    expect(route).toContain('q1Answers({ need, budget, timeline })')
  })
  it('the chat card offers to apply', () => expect(readFileSync('app/components/SiteAgent.tsx', 'utf8')).toContain('Apply for Q1 2027'))
})
