import { useMemo, useState, type JSX, type ReactNode } from 'react'

import {
  NotificationsOverlayContext,
  type NotificationsOverlayContextValue,
} from '@/features/shell/NotificationsOverlayContext'

export function NotificationsOverlayProvider({ children }: { children: ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [suppressOutsideUntil, setSuppressOutsideUntil] = useState(0)
  const value = useMemo<NotificationsOverlayContextValue>(
    () => ({
      open,
      setOpen,
      openOverlay: () => {
        setSuppressOutsideUntil(Date.now() + 150)
        setOpen(true)
      },
      closeOverlay: () => setOpen(false),
      suppressOutsideUntil,
    }),
    [open, suppressOutsideUntil],
  )

  return (
    <NotificationsOverlayContext.Provider value={value}>
      {children}
    </NotificationsOverlayContext.Provider>
  )
}
