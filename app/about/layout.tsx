import type { Metadata } from 'next'
import JsonLd from '../components/json-ld/JsonLd'
import { simplePageGraph } from '../lib/schema-core'
import { ogImages } from '../lib/schema-core'

export const metadata: Metadata = {
  title: 'About MD Media | Melbourne Creative Marketing Studio',
  description:
    'Founded in 2024 by Divina Armuela and Martin Kormushoski: a Melbourne studio running content for finance, hospitality, real estate, health and personal brands.',
  robots: 'index, follow',
  alternates: { canonical: 'https://www.mdmmarketing.com.au/about' },
  openGraph: { images: ogImages(),
    type: 'website',
    url: 'https://www.mdmmarketing.com.au/about',
    title: 'About MD Media Marketing',
    description: 'The people behind MD Media, and why the studio exists.',
    siteName: 'MD Media Marketing',
    locale: 'en_AU',
  },
}

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd graph={simplePageGraph({ path: '/about', title: String(metadata.title), description: String(metadata.description), crumb: 'About', type: 'AboutPage' })} />
      {children}
    </>
  )
}
