import type { QueryClient } from '@tanstack/react-query'

import { SESSION_QUERY_KEY } from '@/api/auth'

const LOGOUT_PENDING_KEY = 'proficiency:logoutPending'

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export async function clearAuthSessionCache(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries({ queryKey: SESSION_QUERY_KEY })
  queryClient.removeQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
}

export async function resetAuthEnvironment(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries()
  queryClient.clear()
}

export function markLogoutPending(): void {
  const storage = getSessionStorage()
  storage?.setItem(LOGOUT_PENDING_KEY, 'true')
}

export function clearLogoutPending(): void {
  const storage = getSessionStorage()
  if (!storage) return
  storage.removeItem(LOGOUT_PENDING_KEY)
}

export function isLogoutPending(): boolean {
  const storage = getSessionStorage()
  if (!storage) return false
  return storage.getItem(LOGOUT_PENDING_KEY) === 'true'
}
