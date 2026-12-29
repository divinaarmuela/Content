import { archivo, sometype, interTight } from '../lama/fonts'
import AutoReveal from '../AutoReveal'
import Nav2027 from '../site-2027/Nav2027'
import '../site-2027/site-2027.css'

/**
 * THE SITE'S TOP BAR, EVERY PAGE (the owner, 28 Dec 2026: "maintain the same navbar across the other pages"): the
 * 2027 nav from the homepage, on a solid dark bar so it reads over light pages as well as dark heroes. Every page
 * that rendered the Oct 2026 bar renders this; the links come from site-nav-core, as before.
 */
/** `solid`: a page with a light top keeps the dark bar in its own space, or cream links vanish on cream. */
export default function MdNav({ solid = false }: { band?: boolean; solid?: boolean } = {}) {
  return (
    <div className={`h27 h27-bar${solid ? ' h27-solid' : ''} ${archivo.variable} ${sometype.variable} ${interTight.variable}`}>
      <Nav2027 />
      <AutoReveal />
    </div>
  )
}
