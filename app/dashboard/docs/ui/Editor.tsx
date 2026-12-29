'use client'

import '@blocknote/core/fonts/inter.css'
import '@blocknote/mantine/style.css'
import { useEffect, useMemo, useState } from 'react'
import * as Y from 'yjs'
import { BlockNoteEditor, BlockNoteSchema, createCodeBlockSpec, defaultInlineContentSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu, type PartialBlock } from '@blocknote/core'
import { SuggestionMenu } from '@blocknote/core/extensions'
import { blocksToYDoc, withCollaboration } from '@blocknote/core/yjs'
import { FirebaseYProvider, type LiveUser } from './live/firebaseYProvider'
import {
  createReactBlockSpec, createReactInlineContentSpec, getDefaultReactSlashMenuItems, SuggestionMenuController,
  useCreateBlockNote, type DefaultReactSuggestionItem,
} from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import { codeBlockOptions, syntaxHighlighter } from '@blocknote/code-block'
import { FileText, Link2, MessageSquareQuote, FilePlus2, Table2 } from 'lucide-react'
import { useDocs } from './store'
import { useDarkMode } from './bits'
import DatabaseView from './db/DatabaseView'

/**
 * THE BLOCK EDITOR — BlockNote (blocknotejs.org), loaded only in the browser (DocsPage imports this file with
 * next/dynamic, ssr: false, as BlockNote's Next.js guide asks).
 *
 * On top of BlockNote's own blocks (paragraphs, headings, lists, to-dos, toggles, quote, divider, table, image,
 * video, audio, file) it adds: a callout, a code block with a language picker and highlighting, an @-mention of a
 * team member, and a link to another page (@ or "/Link to page"; "/Page" makes a sub-page and links it).
 * Multi-column layouts are NOT here: BlockNote's column package (@blocknote/xl-multi-column) is GPL or paid.
 */

const CALLOUT_EMOJIS = ['💡', '⚠️', '✅', '📌', '❗', '🗒️']

const Callout = createReactBlockSpec(
  {
    type: 'callout',
    propSchema: { emoji: { default: '💡' } },
    content: 'inline',
  },
  {
    render: ({ block, editor, contentRef }) => (
      <div className="docs-callout">
        <button
          type="button"
          contentEditable={false}
          className="docs-callout-emoji"
          title="Change the icon"
          onClick={() => {
            const i = CALLOUT_EMOJIS.indexOf(block.props.emoji)
            editor.updateBlock(block, { props: { emoji: CALLOUT_EMOJIS[(i + 1) % CALLOUT_EMOJIS.length] } })
          }}
        >
          {block.props.emoji}
        </button>
        <div className="docs-callout-text" ref={contentRef} />
      </div>
    ),
  },
)

const Mention = createReactInlineContentSpec(
  { type: 'mention', propSchema: { id: { default: '' }, name: { default: '' } }, content: 'none' },
  { render: ({ inlineContent }) => <span className="docs-mention">@{inlineContent.props.name || 'someone'}</span> },
)

function PageLinkChip({ pageId, title }: { pageId: string; title: string }) {
  const { byId, navigate, prefetch } = useDocs()
  const page = byId.get(pageId)
  const gone = !page || !!page.archived_at
  const label = page ? (page.title || 'Untitled') : title || 'Untitled'
  return (
    <span
      className={`docs-pagelink${gone ? ' is-gone' : ''}`}
      role="link"
      tabIndex={-1}
      onMouseEnter={() => { if (!gone) prefetch(pageId) }}
      onClick={e => { e.preventDefault(); if (!gone) navigate(pageId) }}
      title={gone ? 'This page was moved to the trash' : `Open ${label}`}
    >
      <span className="docs-pagelink-icon">{page?.icon ?? '📄'}</span>
      <span className="docs-pagelink-title">{label}</span>
    </span>
  )
}

const PageLink = createReactInlineContentSpec(
  { type: 'pageLink', propSchema: { pageId: { default: '' }, title: { default: '' } }, content: 'none' },
  { render: ({ inlineContent }) => <PageLinkChip pageId={inlineContent.props.pageId} title={inlineContent.props.title} /> },
)

/** An inline database: a view of a database page, shown inside this page ("/Database"). */
function InlineDatabase({ databaseId }: { databaseId: string }) {
  const { byId } = useDocs()
  const db = byId.get(databaseId)
  if (!db || db.archived_at) return <div className="docs-inline-db rounded border border-dashed border-neutral-200 px-3 py-2 text-[13px] text-neutral-400">This database was moved to the trash</div>
  return <div className="docs-inline-db w-full py-2"><DatabaseView id={databaseId} inline /></div>
}

const DatabaseBlock = createReactBlockSpec(
  { type: 'database', propSchema: { databaseId: { default: '' } }, content: 'none' },
  {
    render: ({ block }) => (
      // the database handles its own clicks and keys; the editor must not take them
      <div className="w-full" contentEditable={false} onKeyDown={e => e.stopPropagation()} onPaste={e => e.stopPropagation()} onDrop={e => { if (e.dataTransfer.types.includes('text/x-docs-row') || e.dataTransfer.types.includes('text/x-docs-col')) e.stopPropagation() }}>
        <InlineDatabase databaseId={block.props.databaseId} />
      </div>
    ),
  },
)

export const docsSchema = BlockNoteSchema.create().extend({
  blockSpecs: {
    codeBlock: createCodeBlockSpec(codeBlockOptions),
    callout: Callout(),
    database: DatabaseBlock(),
  },
  inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention, pageLink: PageLink },
})

/** the Yjs fragment the live editor writes to; the first conversion (seed) fills the same one */
const FRAGMENT = 'document-store'

type EditorProps = {
  pageId: string
  initialContent: unknown[]
  /** called on every change; read the blocks with the getter only when you need them (keeps typing cheap) */
  onChange: (getBlocks: () => unknown[]) => void
  smallText: boolean
  /** a database row's body: no sub-pages or databases inside it */
  isRow?: boolean
  /** LIVE EDITING (29 Dec 2026): others' changes and cursors appear as they type. Absent: edited as before. */
  live?: { epoch: string; user: LiveUser; fresh: () => Promise<unknown[]> } | null
}

export default function Editor(props: EditorProps) {
  return props.live ? <LiveEditor {...props} live={props.live} /> : <EditorInner {...props} collab={null} />
}

type Collab = { fragment: Y.XmlFragment; provider: FirebaseYProvider; user: LiveUser }

/** Opens the shared copy, then shows the editor on it. The very first time, the saved page becomes the shared copy. */
function LiveEditor(props: EditorProps & { live: NonNullable<EditorProps['live']> }) {
  const { pageId } = props
  const { epoch, user, fresh } = props.live
  const [collab, setCollab] = useState<Collab | null>(null)
  useEffect(() => {
    const doc = new Y.Doc()
    // the saved page, read FRESH from the server (never this tab's copy, which may be older), as a Yjs document
    const seed = async () => {
      const blocks = await fresh()
      const tmp = BlockNoteEditor.create({ schema: docsSchema })
      const start = (blocks.length ? blocks : [{ type: 'paragraph' }]) as PartialBlock<typeof docsSchema.blockSchema, typeof docsSchema.inlineContentSchema, typeof docsSchema.styleSchema>[]
      return blocksToYDoc(tmp, start, FRAGMENT)
    }
    const provider = new FirebaseYProvider(doc, pageId, epoch, seed, user)
    let alive = true
    void provider.synced.then(() => { if (alive) setCollab({ fragment: doc.getXmlFragment(FRAGMENT), provider, user }) })
    const onHide = () => { if (document.visibilityState === 'hidden') provider.flush() }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onHide)
      setCollab(null)
      provider.destroy()
      doc.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, epoch])
  if (!collab) return <div className="docs-editor-loading h-24" aria-busy="true" />
  return <EditorInner {...props} collab={collab} />
}

function EditorInner({ pageId, initialContent, onChange, smallText, isRow = false, collab }: EditorProps & { collab: Collab | null }) {
  const { api, ws, byId, createPage } = useDocs()
  const dark = useDarkMode()

  const base = {
    schema: docsSchema,
    extensions: [syntaxHighlighter],
    uploadFile: (file: File) => api.upload(file),
    animations: false,
  }
  // live: the shared copy IS the content (never initialContent, or it would be inserted again); names show by the
  // cursor while that person is typing or moving it
  const editor = useCreateBlockNote(collab
    ? withCollaboration({ ...base, collaboration: { fragment: collab.fragment, provider: collab.provider, user: collab.user, showCursorLabels: 'activity' } })
    : { ...base, initialContent: initialContent.length ? (initialContent as PartialBlock<typeof docsSchema.blockSchema, typeof docsSchema.inlineContentSchema, typeof docsSchema.styleSchema>[]) : undefined },
  [pageId, collab])

  const slashItems = useMemo(() => {
    const extra: DefaultReactSuggestionItem[] = [
      {
        title: 'Callout', subtext: 'A box that stands out', aliases: ['callout', 'note', 'tip', 'info'], group: 'Basic blocks',
        icon: <MessageSquareQuote size={18} />,
        onItemClick: () => { insertOrUpdateBlockForSlashMenu(editor, { type: 'callout' }) },
      },
      {
        title: 'Page', subtext: 'A new page inside this one', aliases: ['page', 'subpage', 'sub-page'], group: 'Pages',
        icon: <FilePlus2 size={18} />,
        onItemClick: () => {
          void createPage(pageId, { open: false }).then(row => {
            if (row) editor.insertInlineContent([{ type: 'pageLink', props: { pageId: row.id, title: '' } }, ' '])
          })
        },
      },
      {
        title: 'Link to page', subtext: 'Link to another page', aliases: ['link', 'mention', 'page'], group: 'Pages',
        icon: <Link2 size={18} />,
        onItemClick: () => { editor.getExtension(SuggestionMenu)?.openSuggestionMenu('@') },
      },
    ]
    // keep BlockNote's groups together: our callout goes in with the basic blocks
    const base = getDefaultReactSlashMenuItems(editor)
    const lastBasic = base.map(i => i.group).lastIndexOf('Basic blocks')
    const database: DefaultReactSuggestionItem = {
      title: 'Database', subtext: 'A table, board, calendar, gallery or list inside this page', aliases: ['database', 'table view', 'board', 'kanban', 'calendar', 'gallery', 'db'], group: 'Pages',
      icon: <Table2 size={18} />,
      onItemClick: () => {
        void createPage(pageId, { open: false, kind: 'database' }).then(row => {
          if (row) insertOrUpdateBlockForSlashMenu(editor, { type: 'database', props: { databaseId: row.id } })
        })
      },
    }
    if (isRow) return [...base.slice(0, lastBasic + 1), extra[0], ...base.slice(lastBasic + 1), extra[2]]
    return [...base.slice(0, lastBasic + 1), extra[0], ...base.slice(lastBasic + 1), extra[1], database, extra[2]]
  }, [editor, createPage, pageId, isRow])

  const mentionItems = useMemo(() => (query: string): DefaultReactSuggestionItem[] => {
    const people = (ws?.people ?? []).map(p => ({
      title: p.name, group: 'People', aliases: [p.name],
      icon: <span className="docs-avatar">{p.name.slice(0, 1).toUpperCase()}</span>,
      onItemClick: () => editor.insertInlineContent([{ type: 'mention', props: { id: p.id, name: p.name } }, ' ']),
    }))
    const pages = [...byId.values()].filter(p => !p.archived_at && p.id !== pageId).map(p => ({
      title: p.title || 'Untitled', group: 'Link to page', aliases: [p.title],
      icon: p.icon ? <span>{p.icon}</span> : <FileText size={16} />,
      onItemClick: () => editor.insertInlineContent([{ type: 'pageLink', props: { pageId: p.id, title: p.title } }, ' ']),
    }))
    return [...filterSuggestionItems(people, query).slice(0, 6), ...filterSuggestionItems(pages, query).slice(0, 8)]
  }, [ws?.people, byId, editor, pageId])

  return (
    <BlockNoteView
      editor={editor}
      theme={dark ? 'dark' : 'light'}
      slashMenu={false}
      className={smallText ? 'docs-editor docs-small' : 'docs-editor'}
      onChange={(_e, ctx) => {
        // live: only the person who typed saves the page; a change that arrived from someone else is theirs to save
        if (collab) { const ch = ctx?.getChanges?.() ?? []; if (ch.length && ch.every(c => c.source.type === 'yjs-remote')) return }
        onChange(() => editor.document)
      }}
    >
      <SuggestionMenuController triggerCharacter="/" getItems={async q => filterSuggestionItems(slashItems, q)} />
      <SuggestionMenuController triggerCharacter="@" getItems={async q => mentionItems(q)} />
    </BlockNoteView>
  )
}
