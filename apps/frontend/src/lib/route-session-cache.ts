import type { QueryClient } from '@tanstack/react-query'

import type { SessionResponse } from '@/api/auth'
import { UnauthorizedError } from '@/api/auth'

export const ROUTE_SESSION_STALE_TIME_MS = 1_000

export type RouteSessionSnapshot = {
  promise: Promise<SessionResponse> | null
  session: SessionResponse | null
  sessionAt: number
  unauthorizedError: UnauthorizedError | null
  unauthorizedAt: number
}

const routeSessionSnapshots = new WeakMap<QueryClient, RouteSessionSnapshot>()

export function getRouteSessionSnapshot(queryClient: QueryClient): RouteSessionSnapshot {
  const existing = routeSessionSnapshots.get(queryClient)
  if (existing) {
    return existing
  }

  const snapshot: RouteSessionSnapshot = {
    promise: null,
    session: null,
    sessionAt: 0,
    unauthorizedError: null,
    unauthorizedAt: 0,
  }
  routeSessionSnapshots.set(queryClient, snapshot)
  return snapshot
}

export function isFreshRouteSessionSnapshot(timestamp: number): boolean {
  return timestamp > 0 && Date.now() - timestamp < ROUTE_SESSION_STALE_TIME_MS
}

export function peekRecentRouteSession(queryClient: QueryClient): SessionResponse | undefined {
  const snapshot = routeSessionSnapshots.get(queryClient)
  if (!snapshot?.session || !isFreshRouteSessionSnapshot(snapshot.sessionAt)) {
    return undefined
  }
  return snapshot.session
}
