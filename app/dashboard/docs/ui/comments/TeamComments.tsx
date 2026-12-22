'use client'

import { publicUrl } from '@/app/lib/public-url'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Globe2, Loader2, MessageSquare } from 'lucide-react'
import { openCount, type CommentRow } from '@/app/lib/docs-share-core'
import type { ShareState } from '../api'
import { useDocs } from '../store'
import { Popover } from '../bits'
import type { CommentsAdapter } from './CommentsPanel'

/** A page's comments on the team's side: loaded when the page opens, kept in step as they are posted. */
export function useTeamComments(pageId: string) {
  const { api, ws } = useDocs()
  const [list, setList] = useState<CommentRow[]>([])
  useEffect(() => {
    let alive = true
    setList([])
    api.comments(pageId).then(l => { if (alive) setList(l) }, () => {})
    return () => { alive = false }
  }, [api, pageId])
  const upsert = useCallback((c: CommentRow) => setList(l => (l.some(x => x.id === c.id) ? l.map(x => (x.id === c.id ? c : x)) : [...l, c])), [])
  const me = useMemo(() => ({ name: ws?.me.name ?? 'Me', kind: 'team' as const }), [ws?.me.name])
  const adapter: CommentsAdapter = useMemo(() => ({
    me, canComment: true, canResolve: true, canInternal: true,
    post: input => api.addComment(pageId, input),
    resolve: (id, resolved) => api.resolveComment(pageId, id, resolved),
  }), [api, pageId, me])
  return { list, upsert, adapter, open: openCount(list) }
}

export function CommentsButton({ count, onClick, active }: { count: number; onClick: () => void; active: boolean }) {
  return (
    <button className={`relative grid h-8 w-8 place-items-center rounded hover:bg-neutral-100 ${active ? 'bg-neutral-100 text-neutral-800' : 'text-neutral-500'}`} onClick={onClick} aria-label={`Comments${count ? ` (${count} open)` : ''}`} title="Comments">
      <MessageSquare className="h-4 w-4" />
      {count > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#1838E0] px-1 text-[10px] font-semibold leading-none text-white">{count}</span>}
    </button>
  )
}

export { SelectionCommentButton } from '@/app/components/portal/docs/SelectionButton'

/** "Share" in the page header: Off / Can view / Can comment with the page's client, and its sub-pages. */
export function ShareButton({ pageId, clientId, onPickClient }: { pageId: string; clientId: string | null; onPickClient: () => void }) {
  const { api, ws, setNotice, byId } = useDocs()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<ShareState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    setState(null)
    api.getShare(pageId).then(s => { if (alive) setState(s) }, () => {})
    return () => { alive = false }
  }, [api, pageId, clientId])
  const client = clientId ? ws?.clients.find(c => c.id === clientId) : null
  const on = !!state && state.access !== 'off' && state.client_id === clientId
  const viaParent = state?.inherited_from ? byId.get(state.inherited_from) : null
  const set = async (access: ShareState['access'], include = state?.include_subpages ?? true) => {
    setBusy(true)
    try { setState(await api.setShare(pageId, { access, include_subpages: include })); if (access !== 'off') setNotice(`Shared with ${client?.name ?? 'the client'}`) }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Could not share') } finally { setBusy(false) }
  }
  return (
    <div className="relative flex items-center">
      {(on || viaParent) && client && (
        <span className="docs-sharechip mr-1 hidden items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium lg:inline-flex">
          <Globe2 className="h-3 w-3" />Shared with {client.name}
        </span>
      )}
      <button className={`h-8 rounded px-2 text-[13px] font-medium hover:bg-neutral-100 ${on ? 'text-[#2383E2]' : 'text-neutral-700'}`} onClick={() => setOpen(o => !o)}>Share</button>
      {open && (
        <Popover onClose={() => setOpen(false)} align="right">
          <div className="w-72 p-3 text-[13px]">
            <p className="font-semibold text-neutral-800">Share to the client portal</p>
            {!client ? (
              <div className="mt-2 space-y-2">
                <p className="text-neutral-500">Pick which client this page is for first. Only that client will see it.</p>
                <button className="flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50" onClick={() => { setOpen(false); onPickClient() }}>
                  <Building2 className="h-3.5 w-3.5" />Pick a client
                </button>
              </div>
            ) : !state ? (
              <div className="grid h-24 place-items-center"><Loader2 className="h-4 w-4 animate-spin text-neutral-400" /></div>
            ) : (
              <div className="mt-2 space-y-3">
                <p className="text-neutral-500">{client.name} sees it in their portal, under Documents.</p>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-neutral-100 p-1" role="radiogroup" aria-label="Who can do what">
                  {([['off', 'Off'], ['view', 'Can view'], ['comment', 'Can comment']] as const).map(([k, label]) => (
                    <button key={k} role="radio" aria-checked={state.access === k} disabled={busy}
                      className={`rounded-md px-1 py-1.5 text-[12px] font-medium ${state.access === k ? 'docs-seg-on bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}
                      onClick={() => void set(k)}>{label}</button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-neutral-700">
                  <input type="checkbox" checked={state.include_subpages} disabled={busy || state.access === 'off'}
                    onChange={e => void set(state.access, e.target.checked)} />
                  Include sub-pages
                </label>
                {viaParent && state.access === 'off' && <p className="text-[12px] text-neutral-500">Already shared through “{viaParent.title || 'Untitled'}”.</p>}
                {state.access !== 'off' && state.shared_by_name && <p className="text-[12px] text-neutral-400">Shared by {state.shared_by_name}</p>}
                {(state.access !== 'off' || viaParent) && client.share_token && (
                  <button type="button"
                    onClick={() => { void navigator.clipboard.writeText(publicUrl(`/portal/${client.share_token}/home?tab=documents&id=${pageId}`)).then(() => setNotice('Portal link copied')) }}
                    className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-[13px] font-medium text-neutral-800 hover:bg-neutral-50">
                    Copy portal link
                  </button>
                )}
              </div>
            )}
          </div>
        </Popover>
      )}
    </div>
  )
}
