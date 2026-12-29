import type { Metadata } from 'next'
import JsonLd from '../components/json-ld/JsonLd'
import { simplePageGraph } from '../lib/schema-core'
import { ogImages } from '../lib/schema-core'

export const metadata: Metadata = {
  title: 'The Room | Founder Networking Events Melbourne | MD Media',
  description:
    'Small, invite-first rooms for Melbourne business owners and operators. No pitches and no panels, just real conversations about growing a business.',
  robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/events' },
  openGraph: { images: ogImages(),
    type: 'website',
    url: 'https://www.mdmmarketing.com.au/events',
    title: 'The Room: Events by MD Media',
    description: 'Small, invite-first rooms for Melbourne business owners and operators.',
    siteName: 'MD Media Marketing',
    locale: 'en_AU',
  },
}

export default function EventsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd graph={simplePageGraph({ path: '/events', title: String(metadata.title), description: String(metadata.description), crumb: 'Events', type: 'CollectionPage' })} />
      {children}
    </>
  )
}
