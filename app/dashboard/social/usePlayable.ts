'use client'

import { useCallback } from 'react'
import { useTable } from '@/lib/db-client'
import type { EncodeJob } from '@/lib/db-types'
import { encoderStills, playableUrl } from '../../lib/playable-core'

/**
 * The file a `<video>` on screen should play: the encoder's .mp4 copy of a
 * master when one is finished, the master otherwise (playable-core). Live
 * off `encode_jobs`, so a preview turns playable the moment a copy lands.
 */
export function usePlayable(): (url: string) => string {
  const { rows } = useTable<EncodeJob>('encode_jobs')
  return useCallback((url: string) => playableUrl(url, rows), [rows])
}

/**
 * The same, and the encoder's own POSTER of a clip when it has made one — off ONE read of `encode_jobs`, for a tile
 * that can show a picture and so needs no player at all (Karly, 17 Dec 2026: the media picker froze; its "Used
 * before" list of 63 clips was 63 players, 29 of them on full-size originals).
 */
export function usePlayableAndPoster(): { playable: (url: string) => string; poster: (url: string) => string | null } {
  const { rows } = useTable<EncodeJob>('encode_jobs')
  const playable = useCallback((url: string) => playableUrl(url, rows), [rows])
  const poster = useCallback((url: string) => encoderStills(url, rows)?.poster ?? null, [rows])
  return { playable, poster }
}
