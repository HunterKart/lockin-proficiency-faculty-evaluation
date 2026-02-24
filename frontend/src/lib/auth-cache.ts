import type { QueryClient } from '@tanstack/react-query'

import { SESSION_QUERY_KEY } from '@/api/auth'

const LOGOUT_PENDING_KEY = 'proficiency:logoutPending'
const SESSION_OBSERVED_KEY = 'proficiency:sessionObserved'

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

function getLocalStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.localStorage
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

export function markSessionObserved(): void {
  const storage = getLocalStorage()
  storage?.setItem(SESSION_OBSERVED_KEY, 'true')
}

export function clearSessionObserved(): void {
  const storage = getLocalStorage()
  if (!storage) return
  storage.removeItem(SESSION_OBSERVED_KEY)
}

export function isSessionLikelyActive(): boolean {
  const storage = getLocalStorage()
  if (!storage) return false
  return storage.getItem(SESSION_OBSERVED_KEY) === 'true'
}
