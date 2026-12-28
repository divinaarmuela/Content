/**
 * MELBOURNE LASER & SKIN CLINIC, THE RESULTS AS FOUR CARDS (the owner, 29 Dec 2026:
 * "how to showcase it because page is starting to get long"). One compact grid
 * replaces the long list, on the homepage and on /work. Meta-reported numbers.
 */
const CARDS: [string, string, string][] = [
  ['Purchase volume', '+89.7%', '388 → 736'],
  ['Acquisition cost', '−15.8%', 'A$11.14 → A$9.39'],
  ['Conversion value', '+99.5%', 'A$14,625 → A$29,174'],
  ['Return on ad spend', '+24.8%', '3.38x → 4.22x'],
]

export default function ClinicResults() {
  return (
    <div className="cr">
      {CARDS.map(([label, delta, range]) => (
        <div className="cr-card" key={label}>
          <span className="cr-l">{label}</span>
          <b className="cr-d">{delta}</b>
          <span className="cr-r">{range}</span>
        </div>
      ))}
    </div>
  )
}
