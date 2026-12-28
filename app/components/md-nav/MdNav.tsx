import { archivo, sometype, interTight } from '../lama/fonts'
import Nav2027 from '../site-2027/Nav2027'
import '../site-2027/site-2027.css'

/**
 * THE SITE'S TOP BAR, EVERY PAGE (the owner, 28 Dec 2026: "maintain the same navbar across the other pages"): the
 * 2027 nav from the homepage, on a solid dark bar so it reads over light pages as well as dark heroes. Every page
 * that rendered the Oct 2026 bar renders this; the links come from site-nav-core, as before.
 */
export default function MdNav(_props: { band?: boolean } = {}) {
  return (
    <div className={`h27 h27-bar ${archivo.variable} ${sometype.variable} ${interTight.variable}`}>
      <Nav2027 />
    </div>
  )
}
