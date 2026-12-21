'use client'

import '@blocknote/core/fonts/inter.css'
import '@blocknote/mantine/style.css'
import { useEffect, useState } from 'react'
import { BlockNoteSchema, createCodeBlockSpec, defaultInlineContentSpecs, type PartialBlock } from '@blocknote/core'
import { createReactBlockSpec, createReactInlineContentSpec, useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import { codeBlockOptions } from '@blocknote/code-block'
import { useReader } from './readerCtx'
import type { PortalTable } from '@/app/lib/docs-share'

/**
 * A SHARED PAGE, READ ONLY, for the client — BlockNote in read-only mode, with the same blocks Docs writes (callout,
 * code, mention, page link, database) drawn for a reader: a link to a page they cannot open is plain words, a
 * database is its first view as a plain table.
 */


const Callout = createReactBlockSpec(
  { type: 'callout', propSchema: { emoji: { default: '💡' } }, content: 'inline' },
  { render: ({ block, contentRef }) => (
    <div className="docs-callout"><span className="docs-callout-emoji" contentEditable={false}>{block.props.emoji}</span><div className="docs-callout-text" ref={contentRef} /></div>
  ) },
)
const Mention = createReactInlineContentSpec(
  { type: 'mention', propSchema: { id: { default: '' }, name: { default: '' } }, content: 'none' },
  { render: ({ inlineContent }) => <span className="docs-mention">@{inlineContent.props.name || 'someone'}</span> },
)
function LinkChip({ pageId, title }: { pageId: string; title: string }) {
  const r = useReader()
  const v = r.visible.get(pageId)
  if (!v) return <span className="docs-pagelink-title" style={{ textDecoration: 'none' }}>{title || 'a page'}</span>
  return (
    <span className="docs-pagelink" role="link" tabIndex={0} onMouseEnter={() => r.prefetch(pageId)} onClick={e => { e.preventDefault(); r.open(pageId) }}
      onKeyDown={e => { if (e.key === 'Enter') r.open(pageId) }}>
      <span>{v.icon ?? '📄'}</span><span className="docs-pagelink-title">{v.title}</span>
    </span>
  )
}
const PageLink = createReactInlineContentSpec(
  { type: 'pageLink', propSchema: { pageId: { default: '' }, title: { default: '' } }, content: 'none' },
  { render: ({ inlineContent }) => <LinkChip pageId={inlineContent.props.pageId} title={inlineContent.props.title} /> },
)

const tables = new Map<string, Promise<PortalTable | null>>()
export function loadTable(token: string, id: string): Promise<PortalTable | null> {
  let p = tables.get(id)
  if (!p) {
    p = fetch(`/api/portal/docs?token=${encodeURIComponent(token)}&db=${encodeURIComponent(id)}`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    tables.set(id, p)
  }
  return p
}

export function ReadOnlyTable({ id }: { id: string }) {
  const r = useReader()
  const [t, setT] = useState<PortalTable | null | undefined>(undefined)
  useEffect(() => { let alive = true; loadTable(r.token, id).then(v => { if (alive) setT(v) }); return () => { alive = false } }, [r.token, id])
  if (t === undefined) return <div className="my-2 h-24 animate-pulse rounded-lg bg-neutral-100" />
  if (!t) return null
  return (
    <div className="my-2 w-full overflow-x-auto rounded-lg border border-neutral-200" contentEditable={false}>
      <p className="border-b border-neutral-200 px-3 py-2 text-[13px] font-semibold text-neutral-800">{t.title}<span className="ml-2 font-normal text-neutral-400">{t.view}</span></p>
      <table className="w-full min-w-[480px] text-left text-[13px]">
        <thead><tr className="text-neutral-500">
          <th className="px-3 py-1.5 font-medium">Name</th>
          {t.columns.map((c, i) => <th key={i} className="border-l border-neutral-100 px-3 py-1.5 font-medium">{c}</th>)}
        </tr></thead>
        <tbody>
          {t.rows.map(row => (
            <tr key={row.id} className="border-t border-neutral-100 text-neutral-700">
              <td className="px-3 py-1.5 font-medium text-neutral-800">{row.icon ? `${row.icon} ` : ''}{row.title}</td>
              {row.cells.map((c, i) => <td key={i} className="border-l border-neutral-100 px-3 py-1.5">{c}</td>)}
            </tr>
          ))}
          {!t.rows.length && <tr><td className="px-3 py-3 text-neutral-400" colSpan={t.columns.length + 1}>Nothing here yet</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

const DatabaseBlock = createReactBlockSpec(
  { type: 'database', propSchema: { databaseId: { default: '' } }, content: 'none' },
  { render: ({ block }) => <ReadOnlyTable id={block.props.databaseId} /> },
)

const schema = BlockNoteSchema.create().extend({
  blockSpecs: { codeBlock: createCodeBlockSpec(codeBlockOptions), callout: Callout(), database: DatabaseBlock() },
  inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention, pageLink: PageLink },
})

export default function PortalReader({ pageId, content, smallText, dark }: { pageId: string; content: unknown[]; smallText: boolean; dark: boolean }) {
  const editor = useCreateBlockNote({
    schema,
    initialContent: content.length ? (content as PartialBlock<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>[]) : undefined,
    animations: false,
  }, [pageId])
  return <BlockNoteView editor={editor} editable={false} theme={dark ? 'dark' : 'light'} sideMenu={false} formattingToolbar={false} slashMenu={false}
    className={smallText ? 'docs-editor docs-small' : 'docs-editor'} />
}
