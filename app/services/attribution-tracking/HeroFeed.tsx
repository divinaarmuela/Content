'use client'

import { useEffect, useState } from 'react'

/**
 * The Attribution Tracking hero's moving picture (the owner, 17 Dec 2026: "create a nice hero section … like the ai
 * agents page"), in the manner of /ai-agents' HeroChat: orders arrive one at a time, each tagged with the channel that
 * brought it in, and revenue by channel builds up underneath. It is the promise of the service in one picture: every
 * sale, with where it came from. Example data, labelled as such. Decorative, so hidden from screen readers; with
 * reduced motion it shows the full picture and stays still.
 */
type Ch = 'meta' | 'google' | 'gmail' | 'tiktok'
const CHANNELS: { id: Ch; name: string; icon: string }[] = [
  { id: 'meta', name: 'Meta ads', icon: '/brand-icons/meta.svg' },
  { id: 'google', name: 'Google', icon: '/brand-icons/google.svg' },
  { id: 'gmail', name: 'Email', icon: '/brand-icons/gmail.svg' },
  { id: 'tiktok', name: 'TikTok', icon: '/brand-icons/tiktok.svg' },
]
const ORDERS: { ch: Ch; id: number; via: string; value: number }[] = [
  { ch: 'meta', id: 1042, via: 'Summer campaign · video A', value: 300 },
  { ch: 'google', id: 1043, via: 'Search · "laser clinic near me"', value: 180 },
  { ch: 'gmail', id: 1044, via: 'Winter offer email', value: 95 },
  { ch: 'tiktok', id: 1045, via: 'Spark ad · creator video', value: 140 },
  { ch: 'meta', id: 1046, via: 'Retargeting · carousel', value: 220 },
  { ch: 'google', id: 1047, via: 'Brand search', value: 260 },
]
const icon = (ch: Ch) => CHANNELS.find(c => c.id === ch)!.icon

export default function HeroFeed() {
  const [n, setN] = useState(ORDERS.length) // orders shown so far; the full picture is the server's and reduced motion's
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setN(0)
    let k = 0
    const id = window.setInterval(() => {
      k = k >= ORDERS.length + 2 ? 0 : k + 1 // two beats of rest on the full picture, then start again
      setN(Math.min(k, ORDERS.length))
    }, 1500)
    return () => window.clearInterval(id)
  }, [])

  const shown = ORDERS.slice(0, n)
  const totals = CHANNELS.map(c => ({ ...c, sum: shown.filter(o => o.ch === c.id).reduce((a, o) => a + o.value, 0) }))
  const max = Math.max(...ORDERS.reduce((m, o) => m.set(o.ch, (m.get(o.ch) ?? 0) + o.value), new Map<Ch, number>()).values())
  const revenue = shown.reduce((a, o) => a + o.value, 0)

  return (
    <div className="hf" aria-hidden="true">
      <div className="hf-glow" />
      <div className="hf-card">
        <div className="hf-top">
          <span className="hf-live" />
          <div><b>Sales, by where they came from</b><small>Today · example data</small></div>
          <span className="hf-rev">${revenue.toLocaleString('en-AU')}</span>
        </div>
        <ol className="hf-feed">
          {[...shown].reverse().slice(0, 3).map(o => (
            <li key={o.id}>
              <span className={`hf-logo hf-${o.ch}`}><img src={icon(o.ch)} alt={`${CHANNELS.find(c => c.id === o.ch)?.name ?? o.ch} logo`} width={18} height={18} /></span>
              <div><b>Order #{o.id}</b><small>{o.via}</small></div>
              <span className="hf-val">${o.value}</span>
            </li>
          ))}
          {n === 0 && <li className="hf-wait"><span />Waiting for the first sale…</li>}
        </ol>
        <div className="hf-split">
          {totals.map(c => (
            <div key={c.id} className="hf-row">
              <span className={`hf-logo hf-sm hf-${c.id}`}><img src={c.icon} alt={`${c.name} logo`} width={13} height={13} /></span>
              <span className="hf-name">{c.name}</span>
              <span className="hf-bar"><i className={`hf-${c.id}`} style={{ width: `${(c.sum / max) * 100}%` }} /></span>
              <span className="hf-sum">${c.sum}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
