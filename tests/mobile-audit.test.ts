import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOOK_CALL_BUDGETS, BOOK_CALL_SERVICES, CALENDLY_SERVICES, calendlyEmbedUrl, calendlyService, calendlyShare } from '../app/lib/book-call-core'
import { openStartMonths } from '../app/lib/q1-apply-core'

const src = (p: string) => readFileSync(p, 'utf8')

/** The mobile audit of mdmmarketing.com.au (2 Jan 2027). */
describe('mobile audit', () => {
  it('a start month is offered only while it is still ahead, by Melbourne’s calendar', () => {
    expect(openStartMonths(new Date('2026-12-30T00:00:00Z'))[0]).toBe('January 2027')
    expect(openStartMonths(new Date('2027-01-02T00:00:00Z'))).toEqual(['February 2027', 'March 2027', 'Q2 2027 or later'])
    expect(openStartMonths(new Date('2027-01-31T14:00:00Z'))[0]).toBe('March 2027') // already 1 February in Melbourne
    expect(openStartMonths(new Date('2027-06-01T00:00:00Z'))).toEqual(['Q2 2027 or later'])
  })
  it('the old offers are gone from our form, and every service we ask about is one Calendly has', () => {
    expect(BOOK_CALL_SERVICES.join()).not.toMatch(/Podcast|Studio Hire|Subscriptions|Packages/)
    for (const s of BOOK_CALL_SERVICES) expect(CALENDLY_SERVICES as readonly string[]).toContain(calendlyService(s))
    expect(BOOK_CALL_BUDGETS.join()).toContain('$4,500')
  })
  it('what was left out does not make Calendly ask again, and a budget it cannot hold still arrives', () => {
    const u = new URL(calendlyEmbedUrl({ utm: {}, answers: { service: 'Growth Partner Retainer', budget: '$10,000+/month' } }))
    expect(u.searchParams.get('a1')).toBe('Ongoing Marketing Services')
    expect(u.searchParams.get('a2')).toBe('Monthly budget: $10,000+/month')
    expect(u.searchParams.get('a5')).toBeNull()
    expect(u.searchParams.get('a6')).toBe('Not provided')
    expect(calendlyShare('', '')).toBe('Not provided')
    expect(calendlyShare('A cafe', '$8,000+/month')).toBe('A cafe')
  })
  it('an Apply button lands on the form itself', () => {
    expect(src('app/components/site-2027/ApplyForm.tsx')).toContain('className="wizard" id="apply"')
    expect(src('app/page.tsx')).not.toContain('id="apply"')
  })
  it('/contact goes to the booking page', () => {
    expect(src('next.config.ts')).toContain("source: '/contact', destination: '/book-call'")
  })
})
