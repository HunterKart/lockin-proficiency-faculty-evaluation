import type { JSX, ReactNode } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useSidebar } from '@/components/ui/use-sidebar'
import { useNotificationsOverlay } from '@/features/shell/NotificationsOverlayContext'

type NotificationsOverlayProps = {
  children: ReactNode
  title?: string
  content?: ReactNode
  emptyContent?: ReactNode
}

export default function NotificationsOverlay({
  children,
  title = 'Notifications',
  content,
  emptyContent,
}: NotificationsOverlayProps): JSX.Element {
  const { isMobile } = useSidebar()
  const { open, setOpen, suppressOutsideUntil } = useNotificationsOverlay()
  const body = content ?? emptyContent ?? (
    <p className="text-sm text-muted-foreground">No notifications yet</p>
  )

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{children}</SheetTrigger>
        <SheetContent side="right" aria-label="Notifications">
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-3 text-sm text-foreground">{body}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label="Notifications"
        onInteractOutside={(e: Event) => {
          if (Date.now() < suppressOutsideUntil) e.preventDefault()
        }}
      >
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        <div className="mt-2 space-y-3 text-sm text-foreground">{body}</div>
      </PopoverContent>
    </Popover>
  )
}
