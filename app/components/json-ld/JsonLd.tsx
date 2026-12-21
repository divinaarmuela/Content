import { serializeJsonLd, type Graph } from '../../lib/schema-core'

/** One structured-data graph for the page it sits on (see app/lib/schema-core.ts). Server component. */
export default function JsonLd({ graph }: { graph: Graph }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(graph) }} />
}
