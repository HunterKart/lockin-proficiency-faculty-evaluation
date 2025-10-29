import { useEffect, useState, type JSX } from 'react'

import { Bell } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'

let setOpenRef: ((v: boolean) => void) | null = null

export function openNotificationsOverlay(): void {
  setOpenRef?.(true)
}

export function closeNotificationsOverlay(): void {
  setOpenRef?.(false)
}

export default function NotificationsOverlay(): JSX.Element {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    setOpenRef = setOpen
    return () => {
      if (setOpenRef === setOpen) setOpenRef = null
    }
  }, [])

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {/* Hidden trigger for accessibility parity; header/footer use programmatic open */}
      <SheetTrigger asChild>
        <Button className="sr-only" aria-hidden>
          <Bell className="size-4" />
          <span className="ml-2">Notifications</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" aria-label="Notifications">
        <SheetHeader>
          <SheetTitle>Notifications</SheetTitle>
        </SheetHeader>
        <div className="mt-4 text-sm text-muted-foreground">No notifications yet</div>
      </SheetContent>
    </Sheet>
  )
}
