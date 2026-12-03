'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { LoadFailed } from '../NotSetUp'
import { chatOutcomeWords, chatWhenWords, chatWhoWords, type ChatLogRow } from '../../lib/site-chat-log-core'

/**
 * THE WEBSITE ASSISTANT'S CHATS (the owner, 3 Dec 2026: "there should be a chat logs page here … AI agent logs").
 * Every conversation a visitor had with the assistant on the website: what they said, what it answered, what it did
 * (saved the lead, offered times, booked), and how far it got. Read only.
 *
 * Two places, one component: the "Chat logs" tab on Leads shows them all, newest first; a lead's own page shows only
 * that person's (`email`), and shows nothing at all when they never used the chat.
 */
const TONE: Record<string, string> = {
  booked: 'bg-tint-green text-accent-green-deep',
  lead_saved: 'bg-tint-blue text-accent-blue-deep',
  times_offered: 'bg-tint-blue text-accent-blue-deep',
  team: 'bg-tint-amber text-foreground',
  problem: 'bg-tint-red text-accent-red-deep',
  chatting: 'bg-foreground/[0.06] text-muted-foreground',
}

export default function ChatLogs({ email }: { email?: string | null }) {
  const [chats, setChats] = useState<ChatLogRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const forLead = email !== undefined

  const load = useCallback(async () => {
    if (forLead && !email) { setChats([]); setLoading(false); return }
    setLoading(true); setError(null)
    try {
      const res = await fetch(`/api/leads/chats${email ? `?email=${encodeURIComponent(email)}` : ''}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error ?? 'The chats could not be read')
      setChats((json.chats ?? []) as ChatLogRow[])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The chats could not be read')
    } finally { setLoading(false) }
  }, [email, forLead])
  useEffect(() => { void load() }, [load])

  // on a lead's page this is an extra: it stays out of the way until there is something to show
  if (forLead && (!chats || chats.length === 0)) return null
  if (loading && !chats) return <Card><CardContent className="flex flex-col gap-3 p-6">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</CardContent></Card>
  if (error && !chats) return <LoadFailed what="the website chats" detail={error} onRetry={() => void load()} />

  const list = chats ?? []
  return (
    <section aria-label="Website chat logs" className="flex flex-col gap-3" data-chat-logs>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">{forLead ? 'Their chat with the website assistant' : 'Website assistant chats'}</h2>
          {!forLead && <p className="text-[13px] text-muted-foreground">Every conversation on the website, newest first. Press one to read it.</p>}
        </div>
        {!forLead && (
          <Button variant="outline" onClick={() => void load()} disabled={loading} className="h-10 gap-1.5 rounded-full">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden /> Refresh
          </Button>
        )}
      </div>

      {list.length === 0 && (
        <Card><CardContent className="p-6 text-[14px] text-muted-foreground">No chats yet. Conversations are kept from 3 Dec 2026 onwards; earlier ones were not saved.</CardContent></Card>
      )}

      {list.map(c => {
        const open = openId === c.id || (forLead && list.length === 1)
        return (
          <article key={c.id} className="rounded-card border border-border bg-card" data-chat={c.id}>
            <button type="button" onClick={() => setOpenId(open ? null : c.id)} aria-expanded={open}
              className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left">
              <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${TONE[c.outcome] ?? TONE.chatting}`}>{chatOutcomeWords(c)}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{chatWhoWords(c)}</span>
              <span className="text-[13px] text-muted-foreground">{chatWhenWords(c.updated_at, Date.now())} · {c.turns === 1 ? '1 message' : `${c.turns} messages`}{c.page ? ` · on ${c.page}` : ''}</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {open && (
              <div className="flex flex-col gap-2 border-t border-border px-4 py-4" data-chat-lines>
                {c.messages.map((m, i) => (
                  <div key={i} className={`flex flex-col gap-1 ${m.role === 'visitor' ? 'items-end' : 'items-start'}`}>
                    {m.text && (
                      <p className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[14px] leading-snug ${m.role === 'visitor' ? 'bg-foreground text-background' : 'bg-foreground/[0.06]'}`}>
                        <span className="sr-only">{m.role === 'visitor' ? 'Visitor: ' : 'Assistant: '}</span>{m.text}
                      </p>
                    )}
                    {(m.did ?? []).map((d, k) => (
                      <p key={k} className="max-w-[85%] rounded-md border border-dashed border-border px-2.5 py-1 text-[12px] text-muted-foreground">What it did: {d}</p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </article>
        )
      })}
    </section>
  )
}
