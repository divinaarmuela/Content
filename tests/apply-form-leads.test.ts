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
  it('never files the category as the Service', () => expect(src).toMatch(/model: null/))
  it('puts the goal and the category in Needs, budget and start in their own columns', () => {
    expect(src).toContain('need: [pick.outcome, pick.category]')
    expect(src).toMatch(/budget: `\$\{pick\.investment\}/)
    expect(src).toContain('timeline: pick.start')
  })
  it('sends the ad, first visit and page like the contact form', () => {
    expect(src).toContain('utm: visitUtm()')
    expect(src).toContain('first_visit: readFirstVisit()')
    expect(src).toContain('page: window.location.pathname')
  })
})
