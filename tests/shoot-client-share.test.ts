import { describe, expect, it } from 'vitest'
import { clientShareReady } from '../app/lib/shoot-sop-core'

// Manal, 14 Dec 2026: put a shoot plan on the client portal without a review or the team named
describe('putting a shoot plan on the client portal', () => {
  const blank = { id: 's1', client_id: 'c1', status: 'brief' } as never
  it('an account manager or super admin may, whatever is filled in', () => {
    expect(clientShareReady(blank, {}, 'account_manager')).toEqual({ ok: true })
    expect(clientShareReady(blank, {}, 'super_admin')).toEqual({ ok: true })
  })
  it('anyone else still needs the plan filled in, and a closed shoot is never shared', () => {
    expect(clientShareReady(blank, {}, 'scheduler')).toMatchObject({ ok: false, reason: 'Fill in the plan first.' })
    expect(clientShareReady({ ...(blank as object), status: 'wrapped' } as never, {}, 'super_admin')).toMatchObject({ ok: false })
  })
})
