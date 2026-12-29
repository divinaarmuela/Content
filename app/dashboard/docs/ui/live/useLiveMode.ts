'use client'
import { useEffect, useState } from 'react'
import { getApp, getApps, initializeApp } from 'firebase/app'
import { getDatabase, onValue, ref } from 'firebase/database'
import { firebaseConfig } from '@/lib/firebase-config'
import { LIVE_SWITCH_PATH, liveOn, livePage, type LiveSwitch } from '@/app/lib/docs-collab-core'

/**
 * Is this page edited live, and which generation of its live copy is current? Both followed as they change: the switch
 * going off puts everyone back on the ordinary editor at once, and a restore from history (a new generation) reloads
 * the page for everyone who has it open.
 */
export function useLiveMode(pageId: string): { ready: boolean; on: boolean; epoch: string } {
  const [sw, setSw] = useState<{ v: LiveSwitch } | null>(null)
  const [epoch, setEpoch] = useState<{ id: string; v: string } | null>(null)
  useEffect(() => {
    const db = getDatabase(getApps().length ? getApp() : initializeApp(firebaseConfig()))
    // if the switch cannot be read, the page is edited the ordinary way
    return onValue(ref(db, LIVE_SWITCH_PATH), s => setSw({ v: s.val() }), () => setSw({ v: null }))
  }, [])
  useEffect(() => {
    const db = getDatabase(getApps().length ? getApp() : initializeApp(firebaseConfig()))
    return onValue(ref(db, `${livePage(pageId)}/epoch`), s => setEpoch({ id: pageId, v: typeof s.val() === 'string' ? s.val() : 'e0' }), () => setEpoch({ id: pageId, v: 'e0' }))
  }, [pageId])
  const ready = sw !== null && epoch?.id === pageId
  return { ready, on: ready && liveOn(sw!.v, pageId), epoch: epoch?.v ?? 'e0' }
}
