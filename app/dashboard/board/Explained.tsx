import type { ReactNode } from 'react'

/** a button with its one line underneath, always there (the owner, 24 Dec 2026); the words live in job-help-core */
export default function Explained({ words, children }: { words: string | null; children: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-col items-stretch gap-1.5 sm:w-min sm:min-w-[170px] sm:items-start [&>a]:justify-center [&>button]:h-auto [&>button]:min-h-11 [&>button]:justify-center [&>button]:whitespace-normal sm:[&>a]:whitespace-nowrap sm:[&>button]:whitespace-nowrap" data-explained>
      {children}
      {words && <span className="px-1 text-[13px] leading-snug text-muted-foreground">{words}</span>}
    </span>
  )
}
