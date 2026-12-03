/**
 * EVERY CONVERSATION WITH THE WEBSITE'S ASSISTANT IS KEPT (the owner, 3 Dec 2026: "why don't we save the chat logs").
 * On 3 Dec a test visitor gave every detail and no lead appeared, and there was nothing to read to find out why: the
 * chat lived only in the visitor's browser. Now each chat is one row in `site_chats`, rewritten after every reply.
 *
 * What a row holds: the words on both sides, what the assistant DID in each reply (which tool, and what came back,
 * in short), and a one-word outcome so the unfinished ones can be found: "chatting", "lead_saved", "times_offered",
 * "booked", "team" (handed to the team to ring), "problem" (a tool refused what it was given).
 * The chat already tells the visitor "Anything you share goes to the MD Media team", so nothing here is kept unsaid.
 */
type Part = { type?: string; text?: string; state?: string; input?: unknown; output?: unknown }
type Msg = { id?: string; role?: string; parts?: Part[] }

export type ChatLogLine = { role: 'visitor' | 'assistant'; text: string; did?: string[] }
export type ChatOutcome = 'chatting' | 'lead_saved' | 'times_offered' | 'booked' | 'team' | 'problem'
export type ChatLogRow = {
  id: string; started_at: string; page: string | null; turns: number; outcome: ChatOutcome
  lead_email: string | null; lead_name: string | null; lead_business: string | null; booked_for: string | null
  messages: ChatLogLine[]; created_at: string; updated_at: string
}

const TEXT_MAX = 2000
const LINES_MAX = 120
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** The row's key: the id the browser gave this conversation, when it is a safe one; otherwise one made from its first words. */
export function chatLogId(given: unknown, messages: readonly Msg[]): string {
  const g = str(given)
  if (/^[A-Za-z0-9_-]{6,64}$/.test(g)) return g
  const first = str(messages[0]?.id) || str(messages[0]?.parts?.find(p => p.type === 'text')?.text)
  let h = 0
  for (const ch of first) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return `chat_${h.toString(36)}_${messages.length > 0 ? 'm' : 'e'}`
}

/** What one tool call did, in a few words a person can read. */
function did(name: string, p: Part): string {
  const out = (p.output ?? {}) as { ok?: boolean; mode?: string; problem?: string; matched?: boolean; slots?: { label?: string }[]; booked?: { label?: string }; kind?: string }
  const inp = (p.input ?? {}) as { date?: string | null; part?: string | null; start_time?: string }
  if (p.state !== 'output-available') return `${name}: no answer`
  if (name === 'show_options') return `showed the ${out.kind ?? 'option'} buttons`
  if (out.problem && !out.slots) return `${name}: refused (${String(out.problem).slice(0, 160)})`
  if (out.booked) return `booked ${out.booked.label ?? ''}`.trim()
  if (out.mode === 'ask_when') return 'saved the lead'
  if (out.mode === 'team') return `${name}: could not book here, handed to the team`
  if (out.mode === 'times') {
    const asked = [inp.date, inp.part].filter(Boolean).join(' ') || 'any time'
    return `${name === 'book_call' ? 'saved the lead and ' : ''}offered ${(out.slots ?? []).map(s => s.label).join(' | ')} (asked for ${asked}; ${out.matched === false ? 'not open, nearest given' : 'open'})`
  }
  return name
}

/** The row to write after a reply. `prev` is the row already kept for this chat, if any: its start time is kept. */
export function chatLogRow(id: string, messages: readonly Msg[], now: string, page: string | null, prev?: Partial<ChatLogRow> | null): ChatLogRow {
  const lines: ChatLogLine[] = []
  let outcome: ChatOutcome = 'chatting'
  let email: string | null = null, name: string | null = null, business: string | null = null, bookedFor: string | null = null
  for (const m of messages) {
    const parts = Array.isArray(m.parts) ? m.parts : []
    const text = parts.filter(p => p.type === 'text').map(p => str(p.text)).filter(Boolean).join('\n').slice(0, TEXT_MAX)
    const done: string[] = []
    for (const p of parts) {
      if (!p.type?.startsWith('tool-')) continue
      const tool = p.type.slice(5)
      done.push(did(tool, p))
      const inp = (p.input ?? {}) as { email?: string; first_name?: string; last_name?: string; business?: string }
      const out = (p.output ?? {}) as { ok?: boolean; mode?: string; problem?: string; slots?: unknown[]; booked?: { start?: string; label?: string } }
      if (p.state !== 'output-available') continue
      if (tool === 'book_call' || tool === 'confirm_time') {
        if (str(inp.email)) email = str(inp.email).toLowerCase()
        if (str(inp.first_name) || str(inp.last_name)) name = `${str(inp.first_name)} ${str(inp.last_name)}`.trim()
        if (str(inp.business)) business = str(inp.business)
      }
      // the furthest the chat got; a later step never moves it back
      const rank: ChatOutcome[] = ['chatting', 'problem', 'lead_saved', 'times_offered', 'team', 'booked']
      const step: ChatOutcome | null = out.booked ? 'booked' : out.mode === 'team' ? 'team' : out.mode === 'times' ? 'times_offered'
        : out.mode === 'ask_when' ? 'lead_saved' : out.problem ? 'problem' : null
      if (step && rank.indexOf(step) > rank.indexOf(outcome)) outcome = step
      if (out.booked) bookedFor = str(out.booked.start) || str(out.booked.label) || null
    }
    if (!text && done.length === 0) continue
    lines.push({ role: m.role === 'user' ? 'visitor' : 'assistant', text, ...(done.length ? { did: done } : {}) })
  }
  const started = str(prev?.started_at) || now
  return {
    id, started_at: started, page: str(prev?.page) || page || null,
    turns: lines.filter(l => l.role === 'visitor').length, outcome,
    lead_email: email, lead_name: name, lead_business: business, booked_for: bookedFor,
    messages: lines.slice(-LINES_MAX), created_at: str(prev?.created_at) || now, updated_at: now,
  }
}

/** The rows as the dashboard reads them: newest first, one person's only when an email is given, 200 at most. */
export function chatsForReading(rows: readonly ChatLogRow[], email?: string | null): ChatLogRow[] {
  const want = (email ?? '').trim().toLowerCase()
  return rows
    .filter(r => r && typeof r.id === 'string' && Array.isArray(r.messages))
    .filter(r => !want || (r.lead_email ?? '').toLowerCase() === want)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, 200)
}

/** How far a chat got, in the team's words. */
export function chatOutcomeWords(c: Pick<ChatLogRow, 'outcome'>): string {
  return ({ booked: 'Call booked', lead_saved: 'Lead saved, no time picked', times_offered: 'Times offered, none picked',
    team: 'Handed to the team to ring', problem: 'Stopped: details refused', chatting: 'Just chatting' } as Record<string, string>)[c.outcome] ?? 'Just chatting'
}

/** Who it was, as far as the chat learned. */
export function chatWhoWords(c: Pick<ChatLogRow, 'lead_name' | 'lead_business' | 'lead_email' | 'messages'>): string {
  const who = [c.lead_name, c.lead_business].filter(Boolean).join(' · ')
  if (who) return c.lead_email ? `${who} · ${c.lead_email}` : who
  if (c.lead_email) return c.lead_email
  const first = c.messages.find(m => m.role === 'visitor')?.text ?? ''
  return first ? `Visitor: "${first.length > 70 ? first.slice(0, 70) + '…' : first}"` : 'A visitor'
}

/** "today 6:42 pm", "yesterday 9:05 am", "Mon 30 Nov 2:10 pm" — Melbourne time. */
export function chatWhenWords(iso: string, now: number, tz = 'Australia/Melbourne'): string {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return ''
  const day = (t: Date | number) => new Date(t).toLocaleDateString('en-CA', { timeZone: tz })
  const time = d.toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).replace(/[\u202f\u00a0]/g, ' ')
  if (day(d) === day(now)) return `today ${time}`
  if (day(d) === day(now - 86_400_000)) return `yesterday ${time}`
  return `${d.toLocaleDateString('en-AU', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')} ${time}`
}
