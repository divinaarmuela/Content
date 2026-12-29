'use client'
import { useParams } from 'next/navigation'
import DeliverableFilesPanel from '../DeliverableFilesPanel'

export default function ClientDeliverablesPage() {
  const { id } = useParams<{ id: string }>()
  return <DeliverableFilesPanel clientId={id} />
}
