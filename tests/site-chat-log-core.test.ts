import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chatLogId, chatLogRow, chatOutcomeWords, chatWhenWords, chatWhoWords, chatsForReading, type ChatLogRow } from '../app/lib/site-chat-log-core'

/**
 * THE WEBSITE ASSISTANT'S CHATS ARE KEPT (the owner, 3 Dec 2026: "why don't we save the chat logs"). A test visitor
 * gave every detail, no lead appeared, and there was nothing to read to find out why.
 */
const NOW = '2026-12-03T08:10:00.000Z'
const lead = { first_name: 'Zed', last_name: 'Tester', email: 'ZZ-Test@Example.invalid', phone: '0400000000', business: 'ZZ Test Cafe', service: 'Website', need: 'new site', found: 'Instagram' }
const user = (text: string) => ({ id: 'u' + text.length, role: 'user', parts: [{ type: 'text', text }] })
const bot = (text: string, ...tools: object[]) => ({ id: 'a' + text.length, role: 'assistant', parts: [...tools, { type: 'text', text }] })

describe('what a kept chat holds', () => {
  it('the words on both sides, in order, and nothing for an empty message', () => {
    const row = chatLogRow('chat123', [user('hi i need a website'), bot('Nice, tell me about the business.'), { id: 'x', role: 'assistant', parts: [{ type: 'step-start' }] }], NOW, '/services/custom-websites')
    expect(row.messages).toEqual([{ role: 'visitor', text: 'hi i need a website' }, { role: 'assistant', text: 'Nice, tell me about the business.' }])
    expect(row).toMatchObject({ id: 'chat123', turns: 1, outcome: 'chatting', page: '/services/custom-websites', lead_email: null, started_at: NOW, updated_at: NOW })
  })
  it('a saved lead is said to be saved, with who it was', () => {
    const row = chatLogRow('c', [user('found you on Instagram'), bot('When suits you?', { type: 'tool-book_call', state: 'output-available', input: lead, output: { ok: true, saved: true, mode: 'ask_when' } })], NOW, null)
    expect(row.outcome).toBe('lead_saved')
    expect(row).toMatchObject({ lead_email: 'zz-test@example.invalid', lead_name: 'Zed Tester', lead_business: 'ZZ Test Cafe' })
    expect(row.messages[1].did).toEqual(['saved the lead'])
  })
  it('times offered say what was asked for and whether it was open; a booking says when', () => {
    const offered = { type: 'tool-find_times', state: 'output-available', input: { date: '2026-12-04', part: 'afternoon' }, output: { ok: true, mode: 'times', matched: false, slots: [{ start: 's1', label: 'Fri 4 Dec, 10:00 am' }] } }
    const booked = { type: 'tool-confirm_time', state: 'output-available', input: { ...lead, start_time: '2026-12-03T23:00:00Z' }, output: { ok: true, booked: { start: '2026-12-03T23:00:00Z', label: 'Fri 4 Dec, 10:00 am' } } }
    const a = chatLogRow('c', [user('tomorrow arvo'), bot('That is taken, how about this?', offered)], NOW, null)
    expect(a.outcome).toBe('times_offered')
    expect(a.messages[1].did).toEqual(['offered Fri 4 Dec, 10:00 am (asked for 2026-12-04 afternoon; not open, nearest given)'])
    const b = chatLogRow('c', [user('tomorrow arvo'), bot('How about this?', offered), user('yes'), bot('Booked.', booked)], NOW, null)
    expect(b).toMatchObject({ outcome: 'booked', booked_for: '2026-12-03T23:00:00Z', turns: 2 })
  })
  it('a refused save is kept as a problem with the reason, and a hand-over to the team is kept as that', () => {
    const refused = chatLogRow('c', [user('x'), bot('Could I check that email?', { type: 'tool-book_call', state: 'output-available', input: lead, output: { ok: false, problem: 'That email does not look right.' } })], NOW, null)
    expect(refused.outcome).toBe('problem')
    expect(refused.messages[1].did).toEqual(['book_call: refused (That email does not look right.)'])
    const team = chatLogRow('c', [user('x'), bot('Our team will ring you.', { type: 'tool-confirm_time', state: 'output-available', input: lead, output: { ok: false, mode: 'team' } })], NOW, null)
    expect(team.outcome).toBe('team')
  })
  it('the start of the chat is kept when the row is rewritten', () => {
    const row = chatLogRow('c', [user('hi')], NOW, '/work', { started_at: '2026-12-03T08:00:00.000Z', created_at: '2026-12-03T08:00:00.000Z', page: '/events' })
    expect(row).toMatchObject({ started_at: '2026-12-03T08:00:00.000Z', created_at: '2026-12-03T08:00:00.000Z', page: '/events', updated_at: NOW })
  })
})

describe('the key', () => {
  it('the browser’s own chat id when it is safe for a database path, otherwise one made here', () => {
    expect(chatLogId('AbC123_xyz-9', [])).toBe('AbC123_xyz-9')
    expect(chatLogId('a/b.c', [user('hello')])).toMatch(/^chat_[a-z0-9]+_m$/)
    expect(chatLogId(undefined, [user('hello')])).toBe(chatLogId(null, [user('hello')]))
  })
})

describe('how it is wired', () => {
  const route = readFileSync('app/api/site-agent/route.ts', 'utf8')
  it('written after every reply, even if the visitor closes the tab, and never the reason a reply fails', () => {
    expect(route).toContain('void result.consumeStream()')
    expect(route).toContain("await table('site_chats').claim(chatId, cur => chatLogRow(chatId, all as never, nowIso,")
    expect(route).toContain("catch (e) { console.error('site agent: chat log failed:', e) }")
  })
  it('a local test run keeps nothing', () => {
    expect(route).toContain('if (dry) return')
  })
})

describe('the team reads them (the owner, 3 Dec 2026: "there should be a chat logs page here … AI agent logs")', () => {
  const row = (over: Partial<ChatLogRow>): ChatLogRow => ({ id: 'c1', started_at: NOW, page: null, turns: 1, outcome: 'chatting', lead_email: null, lead_name: null, lead_business: null, booked_for: null, messages: [{ role: 'visitor', text: 'hi' }], created_at: NOW, updated_at: NOW, ...over })
  it('newest first; one person’s only when an email is given, whatever its capitals', () => {
    const rows = [row({ id: 'old', updated_at: '2026-12-01T00:00:00Z' }), row({ id: 'new', updated_at: '2026-12-03T00:00:00Z', lead_email: 'a@b.co' }), row({ id: 'mid', updated_at: '2026-12-02T00:00:00Z' })]
    expect(chatsForReading(rows).map(r => r.id)).toEqual(['new', 'mid', 'old'])
    expect(chatsForReading(rows, ' A@B.co ').map(r => r.id)).toEqual(['new'])
    expect(chatsForReading(rows, 'nobody@x.co')).toEqual([])
  })
  it('says how far it got, who it was and when, in plain words', () => {
    expect(chatOutcomeWords({ outcome: 'lead_saved' })).toBe('Lead saved, no time picked')
    expect(chatOutcomeWords({ outcome: 'booked' })).toBe('Call booked')
    expect(chatWhoWords(row({ lead_name: 'Zed Tester', lead_business: 'ZZ Test Cafe', lead_email: 'zz@x.invalid' }))).toBe('Zed Tester · ZZ Test Cafe · zz@x.invalid')
    expect(chatWhoWords(row({}))).toBe('Visitor: "hi"')
    expect(chatWhenWords('2026-12-03T07:42:00Z', Date.parse('2026-12-03T09:00:00Z'))).toBe('today 6:42 pm')
    expect(chatWhenWords('2026-12-02T07:42:00Z', Date.parse('2026-12-03T09:00:00Z'))).toBe('yesterday 6:42 pm')
    expect(chatWhenWords('2026-11-30T03:10:00Z', Date.parse('2026-12-03T09:00:00Z'))).toBe('Mon 30 Nov 2:10 pm')
  })
  it('the reading route is behind Leads, and both places show the same component', () => {
    const route = readFileSync('app/api/leads/chats/route.ts', 'utf8')
    expect(route).toContain("userMaySeePage(user, '/dashboard/leads')")
    expect(route).not.toMatch(/export async function (POST|PATCH|DELETE)/)
    expect(readFileSync('app/dashboard/leads/page.tsx', 'utf8')).toContain("['chats', 'Chat logs']")
    expect(readFileSync('app/dashboard/leads/[id]/LeadPage.tsx', 'utf8')).toContain('<ChatLogs email={lead.email ?? null} />')
  })
})
