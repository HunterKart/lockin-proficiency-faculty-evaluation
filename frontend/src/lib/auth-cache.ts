import type { QueryClient } from '@tanstack/react-query'
import type { Router } from '@tanstack/react-router'

import { SESSION_QUERY_KEY } from '@/api/auth'

export async function clearAuthSessionCache(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries({ queryKey: SESSION_QUERY_KEY })
  queryClient.removeQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
}

export async function resetAuthEnvironment({
  queryClient,
  router,
}: {
  queryClient: QueryClient
  router: Router
}): Promise<void> {
  await queryClient.cancelQueries()
  queryClient.clear()
  router.clearCache()
}
