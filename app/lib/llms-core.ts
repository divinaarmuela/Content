/**
 * /llms.txt — a plain markdown map of the site for AI assistants and answer engines (llmstxt.org).
 * Pure: app/llms.txt/route.ts hands it the same records the sitemap uses and each page's own title/description,
 * so nothing here is written twice or invented. Not listed in the sitemap.
 */
import { KEY_FACTS, SITE } from './schema-core'

export type LlmsLink = { title: string; path: string; description: string }

const line = (l: LlmsLink) => {
  const url = l.path === '/' ? `${SITE}/` : `${SITE}${l.path}`
  const d = l.description.replace(/\s+/g, ' ').trim()
  return `- [${l.title.replace(/[[\]]/g, '')}](${url})${d ? `: ${d}` : ''}`
}

export function buildLlmsTxt(input: { summary: string; services: LlmsLink[]; work: LlmsLink[]; journal: LlmsLink[] }): string {
  const section = (name: string, links: LlmsLink[]) => (links.length ? [`## ${name}`, '', ...links.map(line), ''] : [])
  return [
    '# MD Media Marketing',
    '',
    `> ${input.summary}`,
    '',
    KEY_FACTS,
    '',
    'Contact: hello@mdmmarketing.com.au · +61 447 764 477',
    '',
    ...section('Services', input.services),
    ...section('Work', input.work),
    ...section('Journal', input.journal),
  ].join('\n')
}
