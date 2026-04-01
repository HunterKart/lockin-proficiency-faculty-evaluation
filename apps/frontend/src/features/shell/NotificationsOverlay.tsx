import type { JSX, ReactNode } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useSidebar } from '@/components/ui/use-sidebar'
import { useNotificationsOverlay } from '@/features/shell/NotificationsOverlayContext'
import { cn } from '@/lib/utils'

type NotificationsOverlayProps = {
  children: ReactNode
  title?: string
  content?: ReactNode
  emptyContent?: ReactNode
  headerAction?: ReactNode
  contentClassName?: string
  panelClassName?: string
}

export default function NotificationsOverlay({
  children,
  title = 'Notifications',
  content,
  emptyContent,
  headerAction,
  contentClassName,
  panelClassName,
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
        <SheetContent
          side="right"
          aria-label="Notifications"
          className={cn('flex w-full flex-col p-0 sm:max-w-md', panelClassName)}
        >
          <SheetHeader className="border-b border-border px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <SheetTitle>{title}</SheetTitle>
              {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
            </div>
          </SheetHeader>
          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm text-foreground',
              contentClassName,
            )}
          >
            {body}
          </div>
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
        className={cn('w-[24rem] p-0', panelClassName)}
        onInteractOutside={(e: Event) => {
          if (Date.now() < suppressOutsideUntil) e.preventDefault()
        }}
      >
        <div className="flex max-h-[32rem] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <h3 className="text-sm font-medium text-foreground">{title}</h3>
            {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
          </div>
          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm text-foreground',
              contentClassName,
            )}
          >
            {body}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
