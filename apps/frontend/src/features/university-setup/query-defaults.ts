import type { QueryClient } from '@tanstack/react-query'

import {
  getUniversitySetupReadiness,
  type UniversitySetupReadinessItem,
  type UniversitySetupReadinessResponse,
} from '@/api/university-admin/university-setup-imports'

export const UNIVERSITY_SETUP_STALE_TIME_MS = 60_000
export const UNIVERSITY_SETUP_READINESS_QUERY_KEY = ['university-setup', 'readiness'] as const

export const UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS = {
  staleTime: UNIVERSITY_SETUP_STALE_TIME_MS,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const

export function getCachedUniversitySetupReadinessItem(
  queryClient: QueryClient,
  view: string,
): UniversitySetupReadinessItem | null {
  const readiness = queryClient.getQueryData<UniversitySetupReadinessResponse>(
    UNIVERSITY_SETUP_READINESS_QUERY_KEY,
  )
  return readiness?.items.find((item) => item.view === view) ?? null
}

export async function ensureUniversitySetupReadinessItem(
  queryClient: QueryClient,
  view: string,
): Promise<UniversitySetupReadinessItem | null> {
  const readiness = await queryClient.ensureQueryData({
    queryKey: UNIVERSITY_SETUP_READINESS_QUERY_KEY,
    queryFn: getUniversitySetupReadiness,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  return readiness.items.find((item) => item.view === view) ?? null
}
