import type { JSX, ReactNode } from 'react'
import { useMemo, useState } from 'react'
import { Bell } from 'lucide-react'

import { useNavigate, useRouter } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { logout, type LogoutResult, type SessionResponse } from '@/api/auth'
import RoleSidebar from '@/components/layout/RoleSidebar'
import {
  SidebarProvider,
  Sidebar,
  SidebarInset,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import ThemeToggle from '@/features/shell/ThemeToggle'
import NotificationsOverlay from '@/features/shell/NotificationsOverlay'
import { NotificationsOverlayProvider } from '@/features/shell/NotificationsOverlayProvider'
import NotificationsPanel from '@/features/shell/NotificationsPanel'
import { publicPaths } from '@/routes/paths'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'
import { Button } from '@/components/ui/button'
import { getMyPreferences, updateMyPreferences, type UserPreferences } from '@/api/users'
import { cn } from '@/lib/utils'
import {
  useAcknowledgeAllNotifications as useAcknowledgeAllUserNotifications,
  useAcknowledgeNotification as useAcknowledgeUserNotification,
  useNotifications,
  useUserNotificationToasts,
} from '@/features/shell/use-notifications'
import {
  useAcknowledgeAllSuperAdminNotifications,
  useAcknowledgeNotification,
  useSuperAdminNotificationToasts,
  useSuperAdminNotifications,
} from '@/features/super-admin/notifications/use-super-admin-notifications'

type AppShellLayoutProps = {
  session: SessionResponse
  children: ReactNode
}

export default function AppShellLayout({ session, children }: AppShellLayoutProps): JSX.Element {
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null)

  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const router = useRouter()
  const isSuperAdmin = session.role === 'platform_admin'

  const { data: prefs } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const open = useMemo(() => {
    // Default to expanded when not yet loaded
    return !(prefs?.panel_collapsed ?? false)
  }, [prefs?.panel_collapsed])

  const { mutate: persistPanelCollapsed } = useMutation({
    mutationFn: async (nextOpen: boolean) => {
      const nextCollapsed = !nextOpen
      const updated = await updateMyPreferences({ panel_collapsed: nextCollapsed })
      // Optimistically update cache
      queryClient.setQueryData<UserPreferences>(['users', 'preferences'], updated)
    },
  })

  const handleLogout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    setLogoutError(null)
    setLogoutNotice(null)

    try {
      const outcome: LogoutResult = await logout()
      if (outcome === 'expired') {
        setLogoutNotice(
          'Your session already ended. We cleared the previous session before signing you out.',
        )
      }

      markLogoutPending()
      await clearAuthSessionCache(queryClient)
      await resetAuthEnvironment(queryClient)
      await navigate({ to: publicPaths.login, replace: true })
      router.clearCache()
    } catch {
      setLogoutError('We could not log you out. Please try again.')
    } finally {
      setIsLoggingOut(false)
    }
  }

  const {
    data: notificationsResponse,
    isLoading: notificationsLoading,
    isError: notificationsError,
  } = useSuperAdminNotifications(20, { enabled: isSuperAdmin })
  const { mutate: acknowledgeNotification, isPending: acknowledgingNotification } =
    useAcknowledgeNotification()
  const {
    mutate: acknowledgeAllSuperAdminNotifications,
    isPending: acknowledgingAllSuperAdminNotifications,
  } = useAcknowledgeAllSuperAdminNotifications()
  const {
    data: userNotificationsResponse,
    isLoading: userNotificationsLoading,
    isError: userNotificationsError,
  } = useNotifications(20, { enabled: !isSuperAdmin })
  const {
    mutate: acknowledgeUserNotification,
    isPending: acknowledgingUserNotification,
    isError: acknowledgeUserNotificationFailed,
  } = useAcknowledgeUserNotification()
  const { mutate: acknowledgeAllUserNotifications, isPending: acknowledgingAllUserNotifications } =
    useAcknowledgeAllUserNotifications()
  useSuperAdminNotificationToasts(isSuperAdmin ? notificationsResponse : undefined)
  useUserNotificationToasts(!isSuperAdmin ? userNotificationsResponse : undefined)
  const unreadCount = isSuperAdmin
    ? (notificationsResponse?.unreadCount ?? 0)
    : (userNotificationsResponse?.unreadCount ?? 0)
  const acknowledgingAllNotifications = isSuperAdmin
    ? acknowledgingAllSuperAdminNotifications
    : acknowledgingAllUserNotifications

  const handleMarkAllNotificationsRead = () => {
    if (unreadCount === 0) return
    if (isSuperAdmin) {
      acknowledgeAllSuperAdminNotifications()
      return
    }
    acknowledgeAllUserNotifications()
  }

  const notificationsContent = (
    <NotificationsPanel
      response={isSuperAdmin ? notificationsResponse : userNotificationsResponse}
      isLoading={isSuperAdmin ? notificationsLoading : userNotificationsLoading}
      isError={isSuperAdmin ? notificationsError : userNotificationsError}
      acknowledging={isSuperAdmin ? acknowledgingNotification : acknowledgingUserNotification}
      acknowledgeFailed={!isSuperAdmin && acknowledgeUserNotificationFailed}
      acknowledge={(id) => {
        if (isSuperAdmin) {
          acknowledgeNotification(id)
          return
        }
        acknowledgeUserNotification(id)
      }}
    />
  )

  const bellHasUnread = unreadCount > 0
  const notificationsLabel = bellHasUnread
    ? `Open notifications (${unreadCount} unread)`
    : 'Open notifications'

  return (
    <NotificationsOverlayProvider>
      <SidebarProvider
        open={open}
        onOpenChange={(next) => persistPanelCollapsed(next)}
        className="[--sidebar-width:19rem] [--sidebar-width-icon:4.5rem]"
      >
        <Sidebar collapsible="icon" variant="sidebar" side="left">
          <RoleSidebar role={session.role} onLogout={handleLogout} />
          <SidebarRail className="before:absolute before:top-1/2 before:-translate-y-1/2 before:right-1 before:h-8 before:w-2.5 before:rounded-md before:bg-sidebar-border hover:before:bg-sidebar-accent" />
        </Sidebar>
        <SidebarInset>
          <header className="flex h-14 items-center justify-between border-b border-border px-3 sm:px-4 lg:px-6">
            <div className="flex items-center gap-2">
              <SidebarTrigger />
            </div>
            <div className="flex items-center gap-2">
              <NotificationsOverlay
                title="Notifications"
                content={notificationsContent}
                headerAction={
                  unreadCount > 0 ? (
                    <button
                      type="button"
                      className="cursor-pointer text-sm font-semibold text-primary transition-colors duration-150 hover:text-primary/80 disabled:cursor-not-allowed disabled:text-muted-foreground"
                      disabled={acknowledgingAllNotifications}
                      onClick={handleMarkAllNotificationsRead}
                    >
                      Mark all as read
                    </button>
                  ) : undefined
                }
                contentClassName="flex min-h-0 flex-col overflow-hidden p-0"
                panelClassName="md:w-[32rem]"
              >
                <Button
                  id="header-notifications-trigger"
                  variant="ghost"
                  size="icon"
                  aria-label={notificationsLabel}
                  className={cn(
                    'relative cursor-pointer',
                    bellHasUnread &&
                      'text-destructive ring-1 ring-destructive/30 ring-offset-2 ring-offset-background',
                  )}
                >
                  <Bell className="size-5" />
                  {bellHasUnread ? (
                    <span
                      aria-hidden="true"
                      className="absolute right-1 top-1 inline-flex size-2 rounded-full bg-destructive"
                    />
                  ) : null}
                </Button>
              </NotificationsOverlay>
              <ThemeToggle />
            </div>
          </header>
          {logoutError ? (
            <div className="px-3 pt-4 sm:px-4 lg:px-6">
              <p className="mx-auto w-full max-w-screen-2xl rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {logoutError}
              </p>
            </div>
          ) : null}
          {logoutNotice && !logoutError ? (
            <div className="px-3 pt-4 sm:px-4 lg:px-6">
              <p className="mx-auto w-full max-w-screen-2xl rounded-lg border border-muted bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                {logoutNotice}
              </p>
            </div>
          ) : null}
          <div className="px-3 py-4 sm:px-4 sm:py-5 lg:px-6">
            <div className="mx-auto w-full max-w-screen-2xl">{children}</div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </NotificationsOverlayProvider>
  )
}
