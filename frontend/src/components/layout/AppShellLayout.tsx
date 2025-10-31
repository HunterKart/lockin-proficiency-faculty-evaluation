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
import { publicPaths } from '@/routes/paths'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'
import { Button } from '@/components/ui/button'
import { getMyPreferences, updateMyPreferences, type UserPreferences } from '@/api/users'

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
          <header className="flex h-14 items-center justify-between border-b border-border px-3 sm:px-4">
            <div className="flex items-center gap-2">
              <SidebarTrigger />
            </div>
            <div className="flex items-center gap-2">
              <NotificationsOverlay>
                <Button
                  id="header-notifications-trigger"
                  variant="ghost"
                  size="icon"
                  aria-label="Open notifications"
                  className="cursor-pointer"
                >
                  <Bell className="size-5" />
                </Button>
              </NotificationsOverlay>
              <ThemeToggle />
            </div>
          </header>
          {logoutError ? (
            <p className="mx-3 mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {logoutError}
            </p>
          ) : null}
          {logoutNotice && !logoutError ? (
            <p className="mx-3 mt-3 rounded-lg border border-muted bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
              {logoutNotice}
            </p>
          ) : null}
          <div className="p-3 sm:p-4">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </NotificationsOverlayProvider>
  )
}
