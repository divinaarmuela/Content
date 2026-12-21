'use client'

import { createContext, useContext } from 'react'

/** What the read-only page needs from the screen around it (kept apart so the list loads without BlockNote). */
export type ReaderCtxValue = { token: string; visible: Map<string, { title: string; icon: string | null }>; open: (id: string) => void; prefetch: (id: string) => void; dark: boolean }
export const ReaderCtx = createContext<ReaderCtxValue | null>(null)
export const useReader = () => useContext(ReaderCtx)!
