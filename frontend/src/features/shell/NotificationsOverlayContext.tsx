import { createContext, useContext } from 'react'

export type NotificationsOverlayContextValue = {
  open: boolean
  setOpen: (next: boolean) => void
  openOverlay: () => void
  closeOverlay: () => void
  suppressOutsideUntil: number
}

export const NotificationsOverlayContext = createContext<NotificationsOverlayContextValue | null>(
  null,
)

export function useNotificationsOverlay(): NotificationsOverlayContextValue {
  const ctx = useContext(NotificationsOverlayContext)
  if (!ctx) {
    throw new Error('useNotificationsOverlay must be used within NotificationsOverlayProvider')
  }
  return ctx
}
