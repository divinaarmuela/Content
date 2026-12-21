'use client'

import { memo, useState, type DragEvent } from 'react'
import { ChevronRight, FileText, Table2, MoreHorizontal, Plus, Search, Trash2, Star, Clock, Copy, Link as LinkIcon, MoveRight, Pencil, RotateCcw, X, StarOff } from 'lucide-react'
import type { DocMeta, DocNode } from '@/app/lib/docs-core'
import { useDocs } from './store'
import { MenuItem, MovePicker, Popover } from './bits'

/**
 * THE PAGE TREE. Click to open, the arrow to open/close sub-pages, + to add a sub-page, … for the rest; drag a page
 * onto the top or bottom edge of another to put it before or after, onto its middle to put it inside.
 */

type DropPos = 'before' | 'after' | 'inside'

export default function Sidebar({ onSearch, onPicked }: { onSearch: () => void; onPicked?: () => void }) {
  const { tree, ws, byId, recent, createPage, trash } = useDocs()
  const [trashOpen, setTrashOpen] = useState(false)
  const favs = (ws?.favourites ?? []).map(id => byId.get(id)).filter((p): p is DocMeta => !!p && !p.archived_at)
  const recents = recent.map(id => byId.get(id)).filter((p): p is DocMeta => !!p && !p.archived_at).slice(0, 5)

  return (
    <div className="flex h-full flex-col bg-[#F7F7F5] text-[14px] text-neutral-700">
      <div className="space-y-0.5 px-2 pb-2 pt-3">
        <button className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-neutral-500 hover:bg-black/5" onClick={onSearch}>
          <Search className="h-4 w-4" /><span className="flex-1 text-left">Search</span>
          <kbd className="hidden rounded border border-neutral-300 px-1 text-[10px] text-neutral-400 sm:inline">Ctrl K</kbd>
        </button>
        <button className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-neutral-500 hover:bg-black/5" onClick={() => { void createPage(null); onPicked?.() }}>
          <Plus className="h-4 w-4" />New page
        </button>
        <button className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-neutral-500 hover:bg-black/5" onClick={() => { void createPage(null, { kind: 'database' }); onPicked?.() }}>
          <Table2 className="h-4 w-4" />New database
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {favs.length > 0 && (
          <Section title="Favourites">
            {favs.map(p => <FlatRow key={p.id} page={p} icon={<Star className="h-3.5 w-3.5" />} onPicked={onPicked} />)}
          </Section>
        )}
        {recents.length > 0 && (
          <Section title="Recent">
            {recents.map(p => <FlatRow key={p.id} page={p} icon={<Clock className="h-3.5 w-3.5" />} onPicked={onPicked} />)}
          </Section>
        )}
        <Section title="Pages" action={<button className="grid h-5 w-5 place-items-center rounded text-neutral-400 hover:bg-black/5 hover:text-neutral-700" title="Add a page" onClick={() => { void createPage(null); onPicked?.() }}><Plus className="h-3.5 w-3.5" /></button>}>
          {!ws ? (
            <div className="space-y-2 px-2 py-1">{[70, 55, 80].map(w => <div key={w} className="h-3 animate-pulse rounded bg-black/5" style={{ width: `${w}%` }} />)}</div>
          ) : tree.length === 0 ? (
            <button className="w-full rounded-md px-2 py-1 text-left text-neutral-400 hover:bg-black/5" onClick={() => void createPage(null)}>No pages yet. Add one</button>
          ) : (
            <div role="tree">{tree.map(n => <TreeRow key={n.id} node={n} depth={0} onPicked={onPicked} />)}</div>
          )}
        </Section>
      </div>
      <div className="relative border-t border-black/5 px-2 py-2">
        <button className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-neutral-500 hover:bg-black/5" onClick={() => setTrashOpen(o => !o)}>
          <Trash2 className="h-4 w-4" />Trash{trash.length ? <span className="ml-auto text-[12px] text-neutral-400">{trash.length}</span> : null}
        </button>
        {trashOpen && (
          <div className="absolute bottom-full left-2 z-40 mb-1">
            <Popover inline onClose={() => setTrashOpen(false)}><TrashPanel onPicked={() => { setTrashOpen(false); onPicked?.() }} /></Popover>
          </div>
        )}
      </div>
    </div>
  )
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mt-3 first:mt-1">
      <div className="group flex h-6 items-center justify-between px-2 text-[12px] font-medium text-neutral-400">
        {title}
        <span className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100">{action}</span>
      </div>
      {children}
    </div>
  )
}

function PageIcon({ page }: { page: DocMeta }) {
  if (page.icon) return <span className="w-4 text-center text-[15px] leading-none">{page.icon}</span>
  return page.kind === 'database' ? <Table2 className="h-4 w-4 shrink-0 text-neutral-400" /> : <FileText className="h-4 w-4 shrink-0 text-neutral-400" />
}

function FlatRow({ page, icon, onPicked }: { page: DocMeta; icon: React.ReactNode; onPicked?: () => void }) {
  const { navigate, prefetch, currentId } = useDocs()
  return (
    <button
      className={`flex h-[28px] w-full items-center gap-2 rounded-md px-2 text-left hover:bg-black/5 ${currentId === page.id ? 'bg-black/[0.06] font-medium text-neutral-900' : ''}`}
      onMouseEnter={() => prefetch(page.id)}
      onClick={() => { navigate(page.id); onPicked?.() }}
    >
      <span className="text-neutral-400">{icon}</span>
      <PageIcon page={page} />
      <span className="truncate">{page.title || 'Untitled'}</span>
    </button>
  )
}

let dragging: string | null = null

const TreeRow = memo(function TreeRow({ node, depth, onPicked }: { node: DocNode; depth: number; onPicked?: () => void }) {
  const { expanded, toggleExpanded, navigate, prefetch, currentId, createPage, movePage, saveTitle, flushTitle } = useDocs()
  const open = expanded.has(node.id)
  const [drop, setDrop] = useState<DropPos | null>(null)
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const active = currentId === node.id

  const where = (e: DragEvent<HTMLDivElement>): DropPos => {
    const r = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside'
  }

  return (
    <div role="treeitem" aria-expanded={node.children.length ? open : undefined} aria-selected={active}>
      <div
        draggable={!renaming}
        onDragStart={e => { dragging = node.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', node.id) }}
        onDragEnd={() => { dragging = null }}
        onDragOver={e => { if (!dragging || dragging === node.id) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDrop(where(e)) }}
        onDragLeave={() => setDrop(null)}
        onDrop={e => { e.preventDefault(); const id = dragging; const pos = where(e); setDrop(null); dragging = null; if (id && id !== node.id) void movePage(id, node.id, pos) }}
        onMouseEnter={() => prefetch(node.id)}
        className={`group relative flex h-[28px] cursor-pointer items-center gap-1 rounded-md pr-1 transition-colors ${active ? 'bg-black/[0.06] font-medium text-neutral-900' : 'hover:bg-black/5'} ${drop === 'inside' ? 'bg-[#1838E0]/10 ring-1 ring-[#1838E0]/40' : ''}`}
        style={{ paddingLeft: 4 + depth * 14 }}
        onClick={() => { if (!renaming) { navigate(node.id); onPicked?.() } }}
      >
        {drop === 'before' && <span className="pointer-events-none absolute inset-x-1 top-0 h-0.5 rounded bg-[#1838E0]" />}
        {drop === 'after' && <span className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 rounded bg-[#1838E0]" />}
        <button
          className="grid h-5 w-5 shrink-0 place-items-center rounded text-neutral-400 hover:bg-black/10"
          aria-label={open ? 'Hide sub-pages' : 'Show sub-pages'}
          onClick={e => { e.stopPropagation(); toggleExpanded(node.id) }}
        >
          <ChevronRight className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        </button>
        <PageIcon page={node} />
        {renaming ? (
          <input
            autoFocus
            defaultValue={node.title}
            className="min-w-0 flex-1 rounded border border-[#1838E0]/50 bg-white px-1 text-[14px] outline-none"
            onClick={e => e.stopPropagation()}
            onKeyDown={e => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') { setRenaming(false) }
            }}
            onBlur={e => { setRenaming(false); if (e.target.value !== node.title) { saveTitle(node.id, e.target.value); void flushTitle(node.id) } }}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate" onDoubleClick={e => { e.stopPropagation(); setRenaming(true) }}>{node.title || 'Untitled'}</span>
        )}
        <span className={`flex shrink-0 items-center gap-0.5 ${menu ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100'}`}>
          <button className="grid h-5 w-5 place-items-center rounded text-neutral-400 hover:bg-black/10 hover:text-neutral-700" aria-label="Page options" onClick={e => { e.stopPropagation(); setMenu(m => !m) }}>
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
          <button className="grid h-5 w-5 place-items-center rounded text-neutral-400 hover:bg-black/10 hover:text-neutral-700" aria-label="Add a page inside" onClick={e => { e.stopPropagation(); void createPage(node.id); onPicked?.() }}>
            <Plus className="h-3.5 w-3.5" />
          </button>
        </span>
        {menu && <RowMenu page={node} onClose={() => setMenu(false)} onRename={() => { setMenu(false); setRenaming(true) }} />}
      </div>
      {open && (
        node.children.length
          ? node.children.map(c => <TreeRow key={c.id} node={c} depth={depth + 1} onPicked={onPicked} />)
          : <p className="h-[26px] truncate text-[13px] leading-[26px] text-neutral-400" style={{ paddingLeft: 30 + depth * 14 }}>No pages inside</p>
      )}
    </div>
  )
})

function RowMenu({ page, onClose, onRename }: { page: DocMeta; onClose: () => void; onRename: () => void }) {
  const { ws, toggleFavourite, duplicatePage, trashPage, moveTo, setNotice } = useDocs()
  const [moving, setMoving] = useState(false)
  const fav = (ws?.favourites ?? []).includes(page.id)
  return (
    <div className="absolute right-0 top-full z-50" onClick={e => e.stopPropagation()}>
      <Popover inline onClose={onClose}>
        {moving ? <MovePicker id={page.id} onPick={pid => { onClose(); void moveTo(page.id, pid) }} /> : (
          <div className="w-56 py-1">
            <MenuItem icon={fav ? <StarOff className="h-4 w-4" /> : <Star className="h-4 w-4" />} label={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={() => { onClose(); void toggleFavourite(page.id) }} />
            <MenuItem icon={<Pencil className="h-4 w-4" />} label="Rename" onClick={onRename} />
            <MenuItem icon={<Copy className="h-4 w-4" />} label="Duplicate" onClick={() => { onClose(); void duplicatePage(page.id) }} />
            <MenuItem icon={<MoveRight className="h-4 w-4" />} label="Move to" onClick={() => setMoving(true)} />
            <MenuItem icon={<LinkIcon className="h-4 w-4" />} label="Copy link" onClick={() => {
              onClose()
              void navigator.clipboard?.writeText(`${location.origin}/dashboard/docs/${page.id}`).then(() => setNotice('Link copied'))
            }} />
            <div className="my-1 border-t border-neutral-100" />
            <MenuItem icon={<Trash2 className="h-4 w-4" />} label="Move to trash" danger onClick={() => { onClose(); void trashPage(page.id) }} />
          </div>
        )}
      </Popover>
    </div>
  )
}

function TrashPanel({ onPicked }: { onPicked: () => void }) {
  const { trash, restorePage, deleteForever, navigate } = useDocs()
  const [q, setQ] = useState('')
  const list = trash.filter(p => (p.title || 'Untitled').toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="w-[300px] p-1">
      <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find a page in the trash…" className="mb-1 w-full rounded border border-neutral-200 px-2 py-1.5 text-[13px] outline-none focus:border-neutral-400" />
      <div className="max-h-72 overflow-y-auto">
        {!list.length && <p className="px-3 py-4 text-center text-[13px] text-neutral-400">{trash.length ? 'Nothing by that name' : 'The trash is empty'}</p>}
        {list.map(p => (
          <div key={p.id} className="group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-neutral-100">
            <button className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px]" onClick={() => { navigate(p.id); onPicked() }}>
              <PageIcon page={p} /><span className="truncate">{p.title || 'Untitled'}</span>
            </button>
            <button className="grid h-6 w-6 place-items-center rounded text-neutral-500 hover:bg-neutral-200" title="Restore" aria-label="Restore" onClick={() => void restorePage(p.id)}><RotateCcw className="h-3.5 w-3.5" /></button>
            <button className="grid h-6 w-6 place-items-center rounded text-neutral-500 hover:bg-red-100 hover:text-red-600" title="Delete for good" aria-label="Delete for good" onClick={() => {
              if (window.confirm(`Delete "${p.title || 'Untitled'}" and its sub-pages for good? This cannot be undone.`)) void deleteForever(p.id)
            }}><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </div>
  )
}
