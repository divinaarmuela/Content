'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import type { Step } from '../../lib/email-ai-core'

/** The AI's work as it happens: one line per step — a spinner while it runs, a tick when done, a cross with the
 *  reason when it failed — and the seconds so far. */
export default function StepLog({ steps, startedAt, running, title }: { steps: Step[]; startedAt: number | null; running: boolean; title: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [running])
  if (!steps.length && !running) return null
  const secs = startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0
  return (
    <div className="rounded-inner border border-border bg-paper p-3" role="status" aria-live="polite">
      <div className="mb-2 flex items-center justify-between text-[13px]">
        <span className="font-medium">{title}</span>
        <span className="tabular-nums text-muted-foreground">{running ? `${secs}s` : `took ${secs}s`}</span>
      </div>
      <ol className="space-y-1.5">
        {steps.map(s => (
          <li key={s.id} className="flex items-start gap-2 text-[13px] leading-5">
            <span className="mt-0.5 shrink-0">
              {s.state === 'running' ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                : s.state === 'done' ? <Check className="h-4 w-4 text-emerald-600" />
                  : <X className="h-4 w-4 text-red-600" />}
            </span>
            <span className="min-w-0 break-words">
              {s.label}
              {s.detail && <span className={s.state === 'failed' ? ' text-red-700 dark:text-red-300' : ' text-muted-foreground'}> — {s.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
