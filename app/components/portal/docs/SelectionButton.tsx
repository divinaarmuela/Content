'use client'

import { MessageSquarePlus } from 'lucide-react'

/** The floating "Comment" button over selected words (the portal's copy: no Docs store here). */
export function SelectionCommentButton({ rect, onClick }: { rect: DOMRect; onClick: () => void }) {
  return (
    <button
      className="docs-root docs-floating fixed z-[70] flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[12px] font-medium text-neutral-700 shadow-md hover:bg-neutral-50"
      style={{ top: Math.max(8, rect.top - 38), left: Math.max(8, rect.left + rect.width / 2 - 44) }}
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
    >
      <MessageSquarePlus className="h-3.5 w-3.5" />Comment
    </button>
  )
}
