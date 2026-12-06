'use client'

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import LeadPage from './[id]/LeadPage'

/**
 * ONE LEAD, IN A DRAWER FROM THE RIGHT (the owner, 7 Dec 2026: a clicked
 * contact "should be like the contacts page … where drawer shows from the
 * right"). The same lead view as /dashboard/leads/<id>, so the list stays
 * behind it and the next lead is one click away. The page still exists for
 * links and for the "Open" in a toast.
 */
export default function LeadDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Sheet open={!!id} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side="right" className="w-full overflow-y-auto bg-popover sm:max-w-2xl" data-lead-drawer>
        <SheetTitle className="sr-only">Lead</SheetTitle>
        <SheetDescription className="sr-only">The enquiry, its history and the contact details.</SheetDescription>
        {id && <LeadPage key={id} id={id} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  )
}
