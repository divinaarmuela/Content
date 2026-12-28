'use client'

import { useEffect } from 'react'

/**
 * A FILM THAT FROZE WHILE YOU WERE AWAY STARTS AGAIN (the owner, 29 Dec 2026: "when I leave the browser and come
 * back the video freezes"). Browsers pause background videos to save power and do not always restart them, so on
 * coming back to the tab (or back to the page from the history) every silent looping film that should be playing
 * and is not is asked to play. Only muted autoplay films: never one a person paused or one with sound.
 */
export default function ResumeVideos() {
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      document.querySelectorAll('video').forEach(v => {
        if (v.autoplay && v.muted && v.paused && !v.ended) v.play().catch(() => {})
      })
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('pageshow', wake)
    window.addEventListener('focus', wake)
    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('pageshow', wake)
      window.removeEventListener('focus', wake)
    }
  }, [])
  return null
}
