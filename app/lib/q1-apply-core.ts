/**
 * THE Q1 2027 APPLICATION'S QUESTIONS, ONE LIST (28 Dec 2026). The homepage form and the website chat both ask these,
 * and both send the same body to /api/submit, so an application reads the same on Leads whichever way it came.
 */
export const Q1_STEPS = [
  { key: 'category', q: 'Category', opts: ['Hospitality & Events', 'Health & Clinics', 'Luxury & Lifestyle', 'Retail & Ecommerce', 'Professional Services'] },
  { key: 'investment', q: 'Monthly Investment', note: '(ex GST)', opts: ['$4.5k to $6k', '$6k to $10k', '$10k+', 'Under $4.5k'] },
  { key: 'outcome', q: 'Primary 2027 Outcome', opts: ['More bookings & enquiries', 'Brand authority & positioning', 'Launch a product or location', 'Scale paid media returns'] },
  { key: 'start', q: 'Target Start Month', opts: ['January 2027', 'February 2027', 'March 2027', 'Q2 2027 or later'] },
] as const
export type Q1Key = (typeof Q1_STEPS)[number]['key']
export const Q1_OPTIONS = Object.fromEntries(Q1_STEPS.map(s => [s.key, s.opts as readonly string[]])) as unknown as Record<Q1Key, readonly string[]>

/** How Leads shows an application: `model` reads as Service there, so the category rides with the goal in Needs. */
export function q1LeadFields(p: Record<Q1Key, string>) {
  return {
    model: null,
    need: [p.outcome, p.category].filter(Boolean).join(' · '),
    budget: `${p.investment} ex GST / month`,
    timeline: p.start,
  }
}
