import type { JSX } from 'react'
import { useState } from 'react'

import { Outlet, useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { logout, type LogoutResult, SESSION_QUERY_KEY, sessionQueryOptions } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'
import { dashboardRoute } from '@/routes/router'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'

export default function DashboardLayout(): JSX.Element {
  const initialSession = dashboardRoute.useLoaderData()
  const { data: session = initialSession } = useQuery({
    ...sessionQueryOptions(),
    initialData: initialSession,
    enabled: false,
  })
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const router = useRouter()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null)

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
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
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
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 space-y-6">
      <header className="flex flex-col gap-4 rounded-3xl border border-border bg-background p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Signed in as</p>
          <p className="text-xl font-semibold text-foreground">
            {session.role.replace('_', ' ')} · Tenant #{session.tenantId}
          </p>
        </div>
        <Button variant="outline" onClick={handleLogout} disabled={isLoggingOut}>
          {isLoggingOut ? 'Logging out…' : 'Log out'}
        </Button>
      </header>
      {logoutError ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {logoutError}
        </p>
      ) : null}
      {logoutNotice && !logoutError ? (
        <p className="rounded-lg border border-muted bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          {logoutNotice}
        </p>
      ) : null}
      <Outlet />
    </div>
  )
}
