import { DESIGN_SYSTEM, parseAiDesign, type Design, type EmailDoc } from './email-design-core'
import { PHOTOS_NOT_SET_UP, fillPhotos, type StockDeps } from './email-photos-core'

/**
 * The email designer's AI answer, read (pure). With web search on, Claude's reply is a run of blocks — its searches
 * (server_tool_use), what they found (web_search_tool_result), and text that may be split around citations. The
 * design JSON is in the text AFTER the last search result; sources are the sites the searches returned.
 */

export type AnyBlock = { type?: string; text?: string; content?: unknown }

export function replyText(content: AnyBlock[]): string {
  let lastResult = -1
  content.forEach((b, i) => { if (b?.type === 'web_search_tool_result') lastResult = i })
  const after = content.slice(lastResult + 1).filter(b => b?.type === 'text').map(b => String(b.text ?? '')).join('')
  if (after.includes('{')) return after
  // the JSON came before a later search (rare): the last text block that holds one
  const texts = content.filter(b => b?.type === 'text').map(b => String(b.text ?? ''))
  return [...texts].reverse().find(t => t.includes('{')) ?? texts.join('')
}

/** Up to `max` distinct site names the searches looked at ("reallygoodemails.com"). */
export function replySources(content: AnyBlock[], max = 3): string[] {
  const out: string[] = []
  for (const b of content) {
    if (b?.type !== 'web_search_tool_result' || !Array.isArray(b.content)) continue
    for (const r of b.content as { url?: string }[]) {
      try {
        const host = new URL(String(r.url)).hostname.replace(/^www\./, '')
        if (host && !out.includes(host)) out.push(host)
      } catch { /* not a URL */ }
      if (out.length >= max) return out
    }
  }
  return out
}


export interface DesignDeps {
  /** Claude with web search; null when ANTHROPIC_API_KEY is not set */
  search: ((system: string, user: string, on?: (b: AnyBlock) => void) => Promise<AnyBlock[]>) | null
  /** the plain path (no search) — the app's usual AI */
  plain: (system: string, user: string) => Promise<string>
  /** stock photo search + copy into our storage; null when PIXABAY_API_KEY is not set */
  photos: StockDeps | null
}
export type DesignAnswer =
  | { ok: true; doc: EmailDoc; sources: string[]; searched: boolean; notes: string[] }
  | { ok: false; error: string }

export function designPrompt(brief: string, different: Design | null): string {
  return `What this email is about:\n${brief}` + (different
    ? `\n\nMake it look clearly different from this earlier design (different layout, blocks and feel), still right for the occasion:\n${JSON.stringify(different).slice(0, 6000)}`
    : '')
}

// ---- live progress ------------------------------------------------------------------------------------------

/** One line of the step log the page shows while the AI works. A later step with the same id replaces it. */
export interface Step { id: string; label: string; state: 'running' | 'done' | 'failed'; detail?: string }
export type OnStep = (s: Step) => void

/** The page's log: a step updates the one with its id, otherwise it is added at the end (order = first seen). */
export function applyStep(steps: Step[], s: Step): Step[] {
  const i = steps.findIndex(x => x.id === s.id)
  if (i < 0) return [...steps, s]
  const next = [...steps]
  // a step that only reports its outcome (label '') keeps the words it started with
  next[i] = { ...steps[i], ...s, label: s.label || steps[i].label }
  return next
}

/** A streamed answer: one JSON object per line. Feed it chunks; it returns the complete lines and keeps the rest. */
export function ndjsonReader() {
  let buf = ''
  return (chunk: string): unknown[] => {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    const out: unknown[] = []
    for (const l of lines) { if (l.trim()) { try { out.push(JSON.parse(l)) } catch { /* a broken line is skipped */ } } }
    return out
  }
}

const hostOf = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, '') } catch { return '' } }

/** Turns the AI's blocks, as they finish, into steps: one line per real web search, then what it looked at. */
export function searchStepper(onStep: OnStep) {
  let n = 0
  const seen: string[] = []
  return (b: AnyBlock & { input?: { query?: string }; name?: string }) => {
    if (b.type === 'server_tool_use' && (b.name ?? 'web_search') === 'web_search') {
      n++
      onStep({ id: `search-${n}`, label: `Searching the web: ${String(b.input?.query ?? '').slice(0, 120)}`, state: 'running' })
    } else if (b.type === 'web_search_tool_result') {
      const hosts = Array.isArray(b.content) ? (b.content as { url?: string }[]).map(r => hostOf(r.url)).filter(Boolean) : []
      for (const h of hosts) if (!seen.includes(h)) seen.push(h)
      onStep(Array.isArray(b.content)
        ? { id: `search-${n}`, label: '', state: 'done', detail: hosts.length ? `${hosts.length} results` : 'nothing found' }
        : { id: `search-${n}`, label: '', state: 'failed', detail: 'that search did not work' })
      onStep({ id: 'looked', label: `Looked at ${seen.slice(0, 4).join(', ')}${seen.length > 4 ? '…' : ''}`, state: 'done' })
    }
  }
}

/** "Design with AI": Claude with web search when it can, the plain AI when it cannot; then licensed photos for every
 *  slot the AI gave a search. Errors come back in words. */
export async function designEmail(brief: string, different: Design | null, deps: DesignDeps, onStep: OnStep = () => {}): Promise<DesignAnswer> {
  const step = (id: string, label: string, state: Step['state'] = 'done', detail?: string) => onStep({ id, label, state, ...(detail ? { detail } : {}) })
  const b = brief.trim().slice(0, 4000)
  if (!b) return { ok: false, error: 'Say what the email is about first.' }
  step('brief', different ? 'Reading your brief and the current design' : 'Reading your brief')
  const user = designPrompt(b, different)
  const notes: string[] = []
  let text: string
  let sources: string[] = []
  let searched = false
  let content: AnyBlock[] | null = null
  if (deps.search) {
    step('ask', 'Asking Claude — it may search the web for ideas first', 'running')
    try {
      content = await deps.search(DESIGN_SYSTEM, user, searchStepper(onStep))
      step('ask', 'Asking Claude — it may search the web for ideas first')
    } catch (e) {
      step('ask', 'Asking Claude — it may search the web for ideas first', 'failed', 'it did not answer')
      // no credit, refused tool, timeout…: the plain AI still designs it, and the page says search was skipped
      console.error('email design web search failed, using the plain AI', e instanceof Error ? e.message : e)
      notes.push('Web search could not run this time, so the AI designed this without looking online.')
      step('websearch', 'Web search', 'failed', 'Web search couldn’t run — designing without it')
    }
  } else {
    step('websearch', 'Web search', 'failed', 'Web search is off (no Anthropic key) — designing without it')
  }
  if (!content) step('design', 'Designing the layout', 'running')
  if (content) {
    text = replyText(content)
    sources = replySources(content)
    searched = true
  } else if (deps.search) {
    text = await deps.plain(DESIGN_SYSTEM, user)
  } else {
    notes.push('Web search is off (no Anthropic key), so the AI designed this without looking online.')
    text = await deps.plain(DESIGN_SYSTEM, user)
  }
  const parsed = parseAiDesign(text, b)
  if (!parsed.ok) { step('design', 'Designing the layout', 'failed', parsed.error); return parsed }
  step('design', `Designing the layout — ${parsed.doc.design.blocks.length} blocks`)
  let doc = parsed.doc
  const wanted = JSON.stringify(doc.design).includes('"query"')
  if (wanted && deps.photos) {
    const r = await fillPhotos(doc.design, deps.photos, onStep)
    doc = { ...doc, design: r.design }
  } else if (wanted) {
    notes.push(`${PHOTOS_NOT_SET_UP}. The picture slots are left for you to fill.`)
    step('photos', 'Finding photos', 'failed', PHOTOS_NOT_SET_UP)
  }
  return { ok: true, doc, sources, searched, notes }
}
