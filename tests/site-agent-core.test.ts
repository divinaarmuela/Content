import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SITE_AGENT_CHOICES, SITE_AGENT_FACTS, applicationProblem, applicationBodyFor, SITE_AGENT_LIMITS, SITE_AGENT_LINKS, SITE_AGENT_SERVICES, linkParts, noLongDashes, raisesSiteAgent, newChatId, readSavedChat, savedChatText, SAVED_CHAT_DAYS, workingWords, calendarFor, countVisit, fullAgentPhone, leadProblem, overLimit, showsSiteAgent,
  siteAgentInstructions, submitBodyFor, type AgentLead,
} from '../app/lib/site-agent-core'
import { BOOK_CALL_BUDGETS, BOOK_CALL_SERVICES, calendlyEmbedUrl } from '../app/lib/book-call-core'

/**
 * THE WEBSITE'S AGENT (the owner, 3 Dec 2026: "an agent badge sitting bottom right … keep asking questions, new lead
 * and call booked fills out"). It is /book-call as a conversation, so these pin that it sends what /book-call sends.
 */
const lead: AgentLead = {
  first_name: 'Sam', last_name: 'Carter', email: 'sam@example.com', phone: '0400 000 000', business: 'Carter Cafe',
  service: 'Growth Partner Retainer', need: 'Reels for Instagram', found: 'Instagram', budget: '$6,000 to $10,000/month', goal: 'More weekday bookings',
}

describe('where the badge shows', () => {
  it('on the public marketing pages', () => {
    for (const p of ['/', '/services', '/services/strategy', '/about', '/work', '/journal/some-post', '/content', '/branding', '/events', '/campaign-shoots']) expect(showsSiteAgent(p), p).toBe(true)
  })
  it('never on the dashboard, a portal, a form, sign-in, or /book-call itself', () => {
    for (const p of ['/dashboard', '/dashboard/leads', '/portal/abc/home', '/client', '/book-call', '/book/x', '/intake/abc', '/connect/abc', '/sign-in', '/shoot-plan/abc', '/servicesx', null, undefined]) expect(showsSiteAgent(p as never), String(p)).toBe(false)
  })
})

describe('the navbar\'s pages', () => {
  it('the home card lists the REAL navbar: the eight under Services, then Work, Journal, Events, About, Contact, Book a call', () => {
    // MdNav draws from the same list, so the two cannot drift
    // (28 Dec 2026) every page's bar is the 2027 nav, and its Services menu is the same shared list
    expect(readFileSync('app/components/md-nav/MdNav.tsx', 'utf8')).toContain('<Nav2027 />')
    const nav = readFileSync('app/components/site-2027/Nav2027.tsx', 'utf8')
    expect(nav).toContain('MD_NAV_SERVICES.map')
    expect(SITE_AGENT_SERVICES.map(l => l.label)).toEqual(['Strategy & Consulting', 'Branding Suite', 'Custom Websites', 'Content & Visibility', 'Campaign Shoots', 'Hospitality', 'Attribution Tracking', 'AI Agents'])
    expect(SITE_AGENT_LINKS.map(l => l.label)).toEqual(['Work', 'Journal', 'Events', 'About', 'Contact', 'Book a call'])
    expect(SITE_AGENT_LINKS.at(-1)).toEqual({ label: 'Book a call', href: '/book-call?cta=chat' })
    // the old navbar's /services page is not a link the chat offers
    expect([...SITE_AGENT_SERVICES, ...SITE_AGENT_LINKS].some(l => l.href === '/services')).toBe(false)
  })
  it('a page the agent names becomes a link; anything else stays words', () => {
    expect(linkParts('Have a look at /work and /services/hospitality.')).toEqual([
      { text: 'Have a look at ' }, { text: '/work', href: '/work' }, { text: ' and ' }, { text: '/services/hospitality', href: '/services/hospitality' }, { text: '.' },
    ])
    expect(linkParts('See /dashboard or https://evil.example/work')).toEqual([{ text: 'See /dashboard or https://evil.example' }, { text: '/work', href: '/work' }])
    expect(linkParts('/services is not a page we send people to, /events and /campaign-shoots are')).toEqual([
      { text: '/services is not a page we send people to, ' }, { text: '/events', href: '/events' }, { text: ' and ' }, { text: '/campaign-shoots', href: '/campaign-shoots' }, { text: ' are' },
    ])
    expect(linkParts('no pages here')).toEqual([{ text: 'no pages here' }])
  })
  it('a reply never shows a long dash, whatever the model wrote (the owner, 3 Dec 2026)', () => {
    expect(noLongDashes('content creation and websites—basically everything')).toBe('content creation and websites, basically everything')
    expect(noLongDashes('We do branding — and websites – too')).toBe('We do branding, and websites, too')
    expect(noLongDashes('Open 9–5, call us')).toBe('Open 9–5, call us')
    expect(linkParts('See /work—it is good')).toEqual([{ text: 'See ' }, { text: '/work', href: '/work' }, { text: ', it is good' }])
    expect(siteAgentInstructions('now')).toContain('NEVER write a long dash')
  })
  it('says yes to chatbots and automations (the owner, 3 Dec 2026, of "We don\'t build chatbots, nah": "please say yes")', () => {
    const words = siteAgentInstructions('now')
    expect(words).toContain('Chatbots, AI assistants and automations')
    expect(words).toContain('YES, we build these')
    for (const tool of ['Next.js', 'headless Shopify', 'Klaviyo', 'GoHighLevel', 'Acuity Scheduling']) expect(words, tool).toContain(tool)
    for (const site of ['Releeph', 'Capila Finance', 'Alia Fragrance', 'Cutter & Co']) expect(words, site).toContain(site)
  })
  it('never asks for the service a visitor already named (the owner, 3 Dec 2026: "why asking the pill again?")', () => {
    const words = siteAgentInstructions('now')
    expect(words).toContain('you ALREADY HAVE this')
    expect(words).toContain('do NOT call show_options for it')
    expect(words).toContain('Never show the service buttons twice in one chat.')
    expect(readFileSync('app/api/site-agent/route.ts', 'utf8')).toContain('NEVER call it for something the visitor has already told you')
  })
  it('asks when they are free and books in the conversation: no calendar, no form (the owner, 3 Dec 2026)', () => {
    const words = siteAgentInstructions('now')
    expect(words).toContain('THE MOMENT you have 1 to 6 and 8, call book_call ONCE with everything, in that same turn, BEFORE asking about times.')
    expect(words).toContain('when suits them for the call')
    // the lead is saved before the time is asked (the owner, 3 Dec 2026: "why no new lead")
    const route = readFileSync('app/api/site-agent/route.ts', 'utf8')
    expect(route.indexOf("JSON.stringify(submitBodyFor(lead, tracking))")).toBeLessThan(route.indexOf("mode: 'ask_when' as const"))
    expect(route).toContain("if (!date && (!part || part === 'any')) return { ok: true as const, saved: true as const, mode: 'ask_when' as const")
    expect(words).toContain('There is NO calendar and NO form in this chat.')
    expect(words).toContain('call find_times with the new date and part')
    expect(words).toContain('our team will ring them to lock in a time')
    expect(words).not.toContain('a calendar has opened in this chat. Tell them')
    expect(words).not.toContain('start_time "other"')
  })
  it('knows every service page, not only the websites one (the owner, 3 Dec 2026: "did you go through other pages too")', () => {
    const words = siteAgentInstructions('now')
    for (const fact of ['market and competitor audit', 'Not logo-only', 'founder-led content', 'release drops or collections', 'scheduled for Instagram and Facebook', 'booked on /events', 'the client owns their website']) expect(words.toLowerCase(), fact).toContain(fact.toLowerCase())
    expect(words).toContain('Never tell a visitor "we don\'t do that" about digital work near what we do')
  })
})

describe('the visitor’s chat stays with them from page to page (the owner, 3 Dec 2026)', () => {
  const NOW = Date.parse('2026-12-03T08:30:00Z')
  const msgs = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }, { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Hey!' }] }]
  it('what is written is read back whole: same id, same messages', () => {
    const text = savedChatText('c12345678', msgs, NOW)!
    expect(readSavedChat(text, NOW + 60_000)).toEqual({ id: 'c12345678', at: NOW, messages: msgs })
  })
  it('nothing to keep before the first message; nothing read from junk, an empty chat, a bad id or a broken message', () => {
    expect(savedChatText('c12345678', [], NOW)).toBeNull()
    for (const raw of [null, '', 'not json', '{}', JSON.stringify({ id: 'c12345678', at: NOW, messages: [] }), JSON.stringify({ id: 'a/b', at: NOW, messages: msgs }), JSON.stringify({ id: 'c12345678', at: NOW, messages: [{ role: 'user' }] })]) expect(readSavedChat(raw, NOW), String(raw)).toBeNull()
  })
  it('a chat older than a week starts fresh', () => {
    const text = savedChatText('c12345678', msgs, NOW)!
    expect(readSavedChat(text, NOW + SAVED_CHAT_DAYS * 86_400_000 - 1000)).not.toBeNull()
    expect(readSavedChat(text, NOW + SAVED_CHAT_DAYS * 86_400_000 + 1000)).toBeNull()
  })
  it('a new chat gets an id the log can key on, and the visitor can start one', () => {
    expect(newChatId()).toMatch(/^[A-Za-z0-9_-]{6,64}$/)
    expect(newChatId(() => 0.1)).not.toBe(newChatId(() => 0.9))
    const ui = readFileSync('app/components/SiteAgent.tsx', 'utf8')
    expect(ui).toContain('data-new-chat>New chat</button>')
    expect(ui).toContain('useChat({ id: chat.id, messages: chat.messages, transport })')
    expect(ui).toContain('window.localStorage.removeItem(SAVED_CHAT_KEY)')
  })
})

describe('it says what it is doing while it works (the owner, 3 Dec 2026)', () => {
  const user = { role: 'user', parts: [{ type: 'text', text: 'found you on Instagram' }] }
  const bot = (...parts: object[]) => ({ role: 'assistant', parts })
  it('dots before the first word; nothing once words are arriving; nothing when idle', () => {
    expect(workingWords('submitted', [user])).toBe('')
    expect(workingWords('streaming', [user])).toBe('')
    expect(workingWords('streaming', [user, bot({ type: 'text', text: 'Sure' })])).toBeNull()
    expect(workingWords('ready', [user, bot({ type: 'text', text: 'Sure' })])).toBeNull()
  })
  it('a line for each slow job while it runs', () => {
    expect(workingWords('streaming', [user, bot({ type: 'step-start' }, { type: 'tool-book_call', state: 'input-available' })])).toBe('Saving your details…')
    expect(workingWords('streaming', [user, bot({ type: 'tool-find_times', state: 'input-streaming' })])).toBe('Looking up our availability…')
    expect(workingWords('streaming', [user, bot({ type: 'tool-confirm_time', state: 'input-available' })])).toBe('Booking your call…')
    expect(workingWords('streaming', [user, bot({ type: 'tool-show_options', state: 'input-available' })])).toBe('')
  })
  it('the gap after a job finishes, before the words about it start, still shows the dots', () => {
    expect(workingWords('streaming', [user, bot({ type: 'tool-book_call', state: 'output-available' }, { type: 'step-start' })])).toBe('')
    expect(workingWords('streaming', [user, bot({ type: 'tool-book_call', state: 'output-available' }, { type: 'text', text: '' })])).toBe('')
    expect(workingWords('streaming', [user, bot({ type: 'tool-book_call', state: 'output-available' }, { type: 'text', text: 'When suits' })])).toBeNull()
  })
  it('the booked card keeps the visitor in the chat: no link out to Calendly (the owner, 3 Dec 2026)', () => {
    const ui = readFileSync('app/components/SiteAgent.tsx', 'utf8')
    expect(ui).not.toContain('href={out.booked.reschedule_url}')
    expect(ui).toContain('Use the link in the invite we’ve emailed you.')
  })
  it('the chat window draws it', () => {
    const ui = readFileSync('app/components/SiteAgent.tsx', 'utf8')
    expect(ui).toContain('const working = workingWords(status, messages as never)')
    expect(ui).toContain('{working && <em>{working}</em>}')
  })
})

describe('a phone keyboard never covers the message box (the owner, 3 Dec 2026)', () => {
  it('the open chat is sized to the visible screen, and re-sized when the keyboard comes and goes', () => {
    const ui = readFileSync('app/components/SiteAgent.tsx', 'utf8')
    expect(ui).toContain("vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit)")
    expect(ui).toContain("root.style.setProperty('--sa-vh'")
    const css = readFileSync('app/components/site-agent.css', 'utf8')
    expect(css).toContain('height: var(--sa-vh, 100dvh);')
    expect(css).toContain('top: var(--sa-top, 0px);')
  })
  it('and it does not open by itself: on a phone the box is not focused when the chat opens', () => {
    expect(readFileSync('app/components/SiteAgent.tsx', 'utf8')).toContain('if (!phone) inputRef.current?.focus()')
  })
})

describe('the chat scrolls with the wheel', () => {
  it("the panel is exempt from the site’s smooth scrolling, which otherwise takes every wheel turn", () => {
    expect(readFileSync('app/components/SiteAgent.tsx', 'utf8')).toContain('aria-label="Chat with MD Media" data-lenis-prevent>')
    expect(readFileSync('node_modules/lenis/dist/lenis.mjs', 'utf8')).toContain('data-lenis-prevent')
  })
})

describe('pages with their own corner button', () => {
  it('the badge sits above "Secure your room" on Events, and nowhere else', () => {
    expect(raisesSiteAgent('/events')).toBe(true)
    expect(raisesSiteAgent('/events/')).toBe(true)
    for (const p of ['/', '/work', '/services/strategy', '/eventsx', null]) expect(raisesSiteAgent(p as never), String(p)).toBe(false)
    expect(readFileSync('app/events/FloatingCta.tsx', 'utf8')).toContain('Secure your room')
  })
})

describe('what it may save', () => {
  it('a complete lead has nothing wrong with it; budget and the two extras may be left out', () => {
    expect(leadProblem(lead)).toBeNull()
    expect(leadProblem({ ...lead, budget: null, goal: undefined })).toBeNull()
  })
  it('says what to ask again, one thing at a time', () => {
    expect(leadProblem({ ...lead, last_name: '' })).toMatch(/first and last name/)
    expect(leadProblem({ ...lead, business: ' ' })).toMatch(/business name/)
    expect(leadProblem({ ...lead, email: 'sam at example' })).toMatch(/email/)
    expect(leadProblem({ ...lead, phone: '12345' })).toMatch(/phone/)
    expect(leadProblem({ ...lead, service: 'Websites' })).toMatch(/must be one of/)
    expect(leadProblem({ ...lead, need: '' })).toMatch(/help with/)
    expect(leadProblem({ ...lead, found: '' })).toMatch(/found MD Media/)
    expect(leadProblem({ ...lead, budget: 'about 3k' })).toMatch(/budget must be one of/)
  })
  it('the tappable options are the site’s own, as /book-call asks them', () => {
    expect(SITE_AGENT_CHOICES.service).toBe(BOOK_CALL_SERVICES)
    expect(SITE_AGENT_CHOICES.budget).toBe(BOOK_CALL_BUDGETS)
  })
  it('an Australian number typed the local way gets its country code; one with a code is left alone', () => {
    expect(fullAgentPhone('0400 000 000')).toBe('+61 400 000 000')
    expect(fullAgentPhone('+64 21 123 456')).toBe('+64 21 123 456')
    expect(fullAgentPhone('61400000000')).toBe('+61400000000')
  })
})

describe('the lead it sends is the lead /book-call sends', () => {
  const body = submitBodyFor(lead, { utm: { utm_source: 'ig' }, first_visit: { at: 'x' }, page: '/services' })
  it('the fields /api/submit requires, the ad, the page, and "via book-call" so the reply does not ask them to book again', () => {
    expect(body).toMatchObject({ fname: 'Sam', lname: 'Carter', email: 'sam@example.com', phone: '+61 400 000 000', biz: 'Carter Cafe', model: 'Growth Partner Retainer', budget: '$6,000 to $10,000/month', via: 'book-call', page: '/services', utm: { utm_source: 'ig' } })
    expect(body.need).toContain('Reels for Instagram')
    expect(body.need).toContain('#1 goal in 90 days: More weekday bookings')
    expect(body.need).toContain('Found us: Instagram')
    expect(body.need).toContain('Booked through the website chat')
  })
  it('a page that is not a path is not passed on', () => {
    expect(submitBodyFor(lead, { page: 'https://evil.example' }).page).toBe('/')
  })
  it('/api/submit still takes exactly these names', () => {
    const route = readFileSync('app/api/submit/route.ts', 'utf8')
    expect(route).toContain('const { fname, lname, email, phone, biz, model, need, budget, timeline } = body')
    expect(route).toContain("body.via === 'book-call'")
    // the person who enquired is not emailed any more (the owner, 3 Dec 2026); the team still is
    expect(route).toContain('const SEND_CONFIRMATION_TO_LEAD: boolean = false')
    expect(route).toContain("subject: `${q1 ? 'Q1 2027 application' : 'New Lead'} — ${fname} ${lname} · ${biz}`")
  })
})

describe('the calendar opens with every answer in', () => {
  it('fills Calendly’s name, email, phone and its own questions', () => {
    const cal = calendarFor(lead)
    const url = new URL(calendlyEmbedUrl({ utm: {}, prefill: cal.prefill, answers: cal.answers }))
    expect(url.searchParams.get('name')).toBe('Sam Carter')
    expect(url.searchParams.get('email')).toBe('sam@example.com')
    expect(url.searchParams.get('location')).toBe('+61 400 000 000')
    expect(url.searchParams.get('a1')).toBe('Ongoing Marketing Services')
    expect(url.searchParams.get('a2')).toBe('Reels for Instagram\nMonthly budget: $6,000 to $10,000/month')
    expect(url.searchParams.get('a5')).toBeNull() // Calendly has no such band: it rides in a2
    expect(url.searchParams.get('a6')).toBe('Instagram')
  })
})

describe('the ceilings on a public chat', () => {
  const msg = (role: string, text: string) => ({ role, parts: [{ type: 'text', text }] })
  it('a normal conversation is inside them', () => {
    expect(overLimit([msg('user', 'hi'), msg('assistant', 'hello'), msg('user', 'websites?')])).toBeNull()
  })
  it('too long a conversation and too long a message are refused, with the way to book anyway', () => {
    expect(overLimit(Array.from({ length: SITE_AGENT_LIMITS.messages + 1 }, () => msg('user', 'x')))).toMatch(/\/book-call/)
    expect(overLimit([msg('user', 'x'.repeat(SITE_AGENT_LIMITS.input + 1))])).toMatch(/too long/)
  })
  it('one visitor’s day is counted up to the ceiling and then refused', () => {
    expect(countVisit(null)).toEqual({ count: 1 })
    expect(countVisit({ count: SITE_AGENT_LIMITS.perDay - 1 })).toEqual({ count: SITE_AGENT_LIMITS.perDay })
    expect(countVisit({ count: SITE_AGENT_LIMITS.perDay })).toBeNull()
  })
})

describe('what it is told', () => {
  const words = siteAgentInstructions('Thursday 3 December 2026 at 1:00 pm')
  it('says it is an AI, never quotes a price, asks one thing at a time, and offers /book-call when it fails', () => {
    expect(words).toMatch(/You are an AI assistant/)
    expect(words).toMatch(/never quote a price/)
    expect(words).toMatch(/One question at a time/)
    expect(words).toMatch(/\/book-call/)
  })
  it('the route is public by design and has no tool that reads the dashboard', () => {
    const route = readFileSync('app/api/site-agent/route.ts', 'utf8')
    expect(route).not.toMatch(/requireRole|table\('(clients|leads|content_items|team_users)'\)/)
    expect([...route.matchAll(/^\s{6}(\w+): tool\(/gm)].map(m => m[1])).toEqual(['show_options', 'book_call', 'apply_q1', 'find_times', 'confirm_time'])
    // the chat is public; only its read-only check sits behind sign-in
    expect(readFileSync('middleware.ts', 'utf8')).not.toContain("'/api/site-agent(.*)'")
    expect(readFileSync('middleware.ts', 'utf8')).toContain("'/api/site-agent/check(.*)'")
  })
})

describe('which model answers the website chat (the owner, 8 Dec 2026: "test this with our site … power it through Groq")', () => {
  it('stays on Claude unless Groq is asked for AND has a key; a missing key never switches the chat off', async () => {
    const { siteAgentModel, SITE_AGENT_MODEL, SITE_AGENT_GROQ_MODEL } = await import('../app/lib/site-agent-core')
    expect(siteAgentModel({ ANTHROPIC_API_KEY: 'a' })).toEqual({ provider: 'anthropic', model: SITE_AGENT_MODEL })
    expect(siteAgentModel({ ANTHROPIC_API_KEY: 'a', GROQ_API_KEY: 'g' })).toEqual({ provider: 'anthropic', model: SITE_AGENT_MODEL })
    expect(siteAgentModel({ ANTHROPIC_API_KEY: 'a', GROQ_API_KEY: 'g', SITE_AGENT_PROVIDER: 'groq' })).toEqual({ provider: 'groq', model: SITE_AGENT_GROQ_MODEL })
    expect(siteAgentModel({ GROQ_API_KEY: 'g', SITE_AGENT_PROVIDER: ' Groq ' })).toEqual({ provider: 'groq', model: SITE_AGENT_GROQ_MODEL })
    // asked for Groq with no key: Claude answers, as before
    expect(siteAgentModel({ ANTHROPIC_API_KEY: 'a', SITE_AGENT_PROVIDER: 'groq' })).toEqual({ provider: 'anthropic', model: SITE_AGENT_MODEL })
    // another Groq model can be tried without a deploy
    expect(siteAgentModel({ GROQ_API_KEY: 'g', SITE_AGENT_PROVIDER: 'groq', SITE_AGENT_GROQ_MODEL: 'qwen/qwen3-32b' })).toEqual({ provider: 'groq', model: 'qwen/qwen3-32b' })
    // no key at all: the chat is not switched on
    expect(siteAgentModel({})).toBeNull()
    expect(siteAgentModel({ SITE_AGENT_PROVIDER: 'groq' })).toBeNull()
  })
})

describe('the Q1 2027 intake (the owner, 28 Dec 2026)', () => {
  it('knows the intake, the price and the fit, and sends applicants to the form', () => {
    expect(SITE_AGENT_FACTS).toContain('Q1 2027')
    expect(SITE_AGENT_FACTS).toContain('$4,500+ ex GST a month')
    expect(SITE_AGENT_FACTS).toContain('apply in this chat')
  })
  it('draws /#apply as a link', () => {
    expect(linkParts('Apply at /#apply.')).toEqual([{ text: 'Apply at ' }, { text: '/#apply', href: '/#apply' }, { text: '.' }])
  })
})

describe('a Q1 2027 application taken in the chat (the owner, 28 Dec 2026)', () => {
  const app = { first_name: 'Test', last_name: 'Person', email: 'test@example.com', phone: '0412 345 678', business: 'Test Co',
    category: 'Health & Clinics', investment: '$6k to $10k', outcome: 'More bookings & enquiries', start: 'February 2027' }
  const jan = new Date('2027-01-02T00:00:00Z')
  it('only takes a start month still ahead, and is told which those are (2 Jan 2027)', () => {
    expect(applicationProblem({ ...app, start: 'January 2027' }, jan)).toMatch(/start must be one of: February 2027/)
    expect(siteAgentInstructions('x', jan)).toContain('Start months still open: February 2027, March 2027, Q2 2027 or later.')
  })
  it('knows what the homepage says about Q1: the three ways, the fit, the team, how to reach us', () => {
    for (const t of ['Growth Partner Retainer', 'Flagship Campaign & Documentary', 'Brand & Conversion Web', '$4,500 to $15,000', 'senior team of 14', '0447 764 477', '27 Ascot Vale Rd', '736 purchases']) expect(SITE_AGENT_FACTS).toContain(t)
    expect(linkParts('See /case-studies.')[1]).toEqual({ text: '/case-studies', href: '/case-studies' })
  })
  it('the agent is told to take it and make the tool call', () => {
    const s = siteAgentInstructions('2026-12-28')
    expect(s).toContain('APPLYING FOR Q1 2027')
    expect(s).toContain('call apply_q1 ONCE')
  })
  it('offers the four questions as tappable options', () => {
    expect(SITE_AGENT_CHOICES.investment).toContain('$4.5k to $6k')
    expect(SITE_AGENT_CHOICES.start).toContain('Q2 2027 or later')
  })
  it('refuses an answer that is not one of the options, or missing contact details', () => {
    expect(applicationProblem(app, jan)).toBeNull()
    expect(applicationProblem({ ...app, investment: 'lots' }, jan)).toMatch(/investment must be one of/)
    expect(applicationProblem({ ...app, email: 'nope' }, jan)).toMatch(/email/)
    expect(applicationProblem({ ...app, phone: '12' }, jan)).toMatch(/phone/)
  })
  it('sends what the homepage form sends, so Leads reads the same', () => {
    const b = applicationBodyFor(app, { page: '/work' })
    expect(b).toMatchObject({ fname: 'Test', lname: 'Person', biz: 'Test Co', model: null,
      need: 'More bookings & enquiries · Health & Clinics', budget: '$6k to $10k ex GST / month', timeline: 'February 2027', page: '/work' })
    expect(b.phone).toBe('+61 412 345 678')
  })
})
