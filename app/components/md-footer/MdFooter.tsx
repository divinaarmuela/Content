import '../site-2027/site-2027.css'
import { archivo, sometype, interTight } from '../lama/fonts'
import { Footer2027 } from '../site-2027/Site2027'

/** THE site footer, every public page: the homepage's own (mobile audit, 2 Jan 2027: "use the same footer everywhere").
 *  It brings its own fonts so it looks the same on pages that do not load them. `cta={false}` on /book-call, where the
 *  visitor is already booking. */
export default function MdFooter({ cta = true }: { cta?: boolean }) {
  return (
    <div className={`h27 h27-foot ${archivo.variable} ${sometype.variable} ${interTight.variable}`}>
      <Footer2027 heading={cta ? 'Ready to scale with a partner who owns the outcome?' : undefined} />
    </div>
  )
}
