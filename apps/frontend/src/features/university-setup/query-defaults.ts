export const UNIVERSITY_SETUP_STALE_TIME_MS = 60_000
export const UNIVERSITY_SETUP_READINESS_QUERY_KEY = ['university-setup', 'readiness'] as const

export const UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS = {
  staleTime: UNIVERSITY_SETUP_STALE_TIME_MS,
  refetchOnMount: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const
