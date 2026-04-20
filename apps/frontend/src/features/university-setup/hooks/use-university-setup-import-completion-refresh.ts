import { useEffect, useRef } from 'react'

import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'

import type { UniversitySetupImportStatus } from '@/api/university-admin/university-setup-imports'
import { refreshUniversitySetupImportViews } from '@/features/university-setup/components/import-refresh'
import { isUniversitySetupImportPending } from '@/features/university-setup/components/university-setup-import-status'

type ImportSessionStatusShape = {
  status: UniversitySetupImportStatus
}

const BACKGROUND_IMPORT_STATUS_POLL_INTERVAL_MS = 2000

type UseUniversitySetupImportCompletionRefreshArgs<TSession extends ImportSessionStatusShape> = {
  sessionId: number | null
  sourceQueryKey: QueryKey
  additionalSourceQueryKeys?: QueryKey[]
  sessionQueryKeyPrefix: QueryKey
  getSession: (sessionId: number) => Promise<TSession>
  onTerminalStatus?: (session: TSession) => void
  onSettled?: () => void
}

export function useUniversitySetupImportCompletionRefresh<
  TSession extends ImportSessionStatusShape,
>({
  sessionId,
  sourceQueryKey,
  additionalSourceQueryKeys,
  sessionQueryKeyPrefix,
  getSession,
  onTerminalStatus,
  onSettled,
}: UseUniversitySetupImportCompletionRefreshArgs<TSession>): void {
  const queryClient = useQueryClient()
  const sawPendingStateRef = useRef(false)
  const sessionStatusQuery = useQuery({
    queryKey: [...sessionQueryKeyPrefix, 'background-watch', sessionId],
    queryFn: () => getSession(sessionId as number),
    enabled: sessionId != null,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return isUniversitySetupImportPending(status)
        ? BACKGROUND_IMPORT_STATUS_POLL_INTERVAL_MS
        : false
    },
  })

  useEffect(() => {
    const status = sessionStatusQuery.data?.status
    const session = sessionStatusQuery.data
    if (sessionId == null || status == null || session == null) {
      sawPendingStateRef.current = false
      return
    }
    if (isUniversitySetupImportPending(status)) {
      sawPendingStateRef.current = true
      return
    }
    if (!sawPendingStateRef.current) {
      return
    }
    sawPendingStateRef.current = false
    onTerminalStatus?.(session)
    void refreshUniversitySetupImportViews({
      queryClient,
      sourceQueryKey,
      additionalSourceQueryKeys,
      includeReadiness: true,
    }).finally(() => {
      onSettled?.()
    })
  }, [
    additionalSourceQueryKeys,
    onTerminalStatus,
    onSettled,
    queryClient,
    sessionId,
    sessionStatusQuery.data,
    sessionStatusQuery.data?.status,
    sourceQueryKey,
  ])
}
