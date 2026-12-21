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
  search: ((system: string, user: string) => Promise<AnyBlock[]>) | null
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

/** "Design with AI": Claude with web search when it can, the plain AI when it cannot; then licensed photos for every
 *  slot the AI gave a search. Errors come back in words. */
export async function designEmail(brief: string, different: Design | null, deps: DesignDeps): Promise<DesignAnswer> {
  const b = brief.trim().slice(0, 4000)
  if (!b) return { ok: false, error: 'Say what the email is about first.' }
  const user = designPrompt(b, different)
  const notes: string[] = []
  let text: string
  let sources: string[] = []
  if (deps.search) {
    const content = await deps.search(DESIGN_SYSTEM, user)
    text = replyText(content)
    sources = replySources(content)
  } else {
    notes.push('Web search is off (no Anthropic key), so the AI designed this without looking online.')
    text = await deps.plain(DESIGN_SYSTEM, user)
  }
  const parsed = parseAiDesign(text, b)
  if (!parsed.ok) return parsed
  let doc = parsed.doc
  const wanted = JSON.stringify(doc.design).includes('"query"')
  if (wanted && deps.photos) {
    const r = await fillPhotos(doc.design, deps.photos)
    doc = { ...doc, design: r.design }
  } else if (wanted) {
    notes.push(`${PHOTOS_NOT_SET_UP}. The picture slots are left for you to fill.`)
  }
  return { ok: true, doc, sources, searched: !!deps.search, notes }
}
