import type { QueryClient } from '@tanstack/react-query'

import { SESSION_QUERY_KEY } from '@/api/auth'

const LOGOUT_PENDING_KEY = 'proficiency:logoutPending'
const LEGACY_SESSION_OBSERVED_KEY = 'proficiency:sessionObserved'
const SESSION_OBSERVED_BROWSER_KEY = 'proficiency:sessionObservedThisBrowser'
const REMEMBER_ME_ENABLED_KEY = 'proficiency:rememberMeEnabled'
const SESSION_ENDED_NOTICE_KEY = 'proficiency:sessionEndedNotice'
const PROTECTED_REDIRECT_SESSION_FAILURE_KEY = 'proficiency:protectedRedirectSessionFailure'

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
  clearSessionObserved()
  clearRememberMeEnabled()
  clearSessionEndedNotice()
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
  const storage = getSessionStorage()
  storage?.setItem(SESSION_OBSERVED_BROWSER_KEY, 'true')
}

export function clearSessionObserved(): void {
  const sessionStorage = getSessionStorage()
  sessionStorage?.removeItem(SESSION_OBSERVED_BROWSER_KEY)

  const localStorage = getLocalStorage()
  localStorage?.removeItem(LEGACY_SESSION_OBSERVED_KEY)
}

export function isSessionLikelyActive(): boolean {
  const sessionStorage = getSessionStorage()
  if (sessionStorage?.getItem(SESSION_OBSERVED_BROWSER_KEY) === 'true') {
    return true
  }
  return isRememberMeEnabled()
}

export function markRememberMeEnabled(): void {
  const storage = getLocalStorage()
  storage?.setItem(REMEMBER_ME_ENABLED_KEY, 'true')
}

export function clearRememberMeEnabled(): void {
  const storage = getLocalStorage()
  storage?.removeItem(REMEMBER_ME_ENABLED_KEY)
}

export function isRememberMeEnabled(): boolean {
  const storage = getLocalStorage()
  if (!storage) return false
  return storage.getItem(REMEMBER_ME_ENABLED_KEY) === 'true'
}

export function markSessionEndedNotice(): void {
  const storage = getSessionStorage()
  storage?.setItem(SESSION_ENDED_NOTICE_KEY, 'true')
}

export function consumeSessionEndedNotice(): boolean {
  const storage = getSessionStorage()
  if (!storage) return false
  const noticeActive = storage.getItem(SESSION_ENDED_NOTICE_KEY) === 'true'
  if (noticeActive) {
    storage.removeItem(SESSION_ENDED_NOTICE_KEY)
  }
  return noticeActive
}

export function clearSessionEndedNotice(): void {
  const storage = getSessionStorage()
  storage?.removeItem(SESSION_ENDED_NOTICE_KEY)
}

export function markProtectedRedirectSessionFailure(): void {
  const storage = getSessionStorage()
  storage?.setItem(PROTECTED_REDIRECT_SESSION_FAILURE_KEY, 'true')
}

export function hasProtectedRedirectSessionFailure(): boolean {
  const storage = getSessionStorage()
  if (!storage) return false
  return storage.getItem(PROTECTED_REDIRECT_SESSION_FAILURE_KEY) === 'true'
}

export function clearProtectedRedirectSessionFailure(): void {
  const storage = getSessionStorage()
  storage?.removeItem(PROTECTED_REDIRECT_SESSION_FAILURE_KEY)
}
