import { useEffect, useRef } from 'react'

import { useMutation } from '@tanstack/react-query'

import { heartbeatRegistrationClaim } from '@/api/admin/registration'
import { parseApiError } from '@/lib/api-error'

type UseClaimHeartbeatOptions = {
  requestId: number | null
  enabled: boolean
  intervalMs?: number
  onClaimLost: () => void
  onHeartbeat?: (claimExpiresAt: string | null) => void
}

const CLAIM_CONFLICT_CODES = new Set([
  'CLAIM_REQUIRED',
  'CLAIM_OWNERSHIP_REQUIRED',
  'CLAIM_ALREADY_ACTIVE',
])

export function useClaimHeartbeat({
  requestId,
  enabled,
  intervalMs = 55_000,
  onClaimLost,
  onHeartbeat,
}: UseClaimHeartbeatOptions): { isPinging: boolean } {
  const lostClaimRef = useRef(false)
  const heartbeatMutation = useMutation({
    mutationFn: async () => heartbeatRegistrationClaim(requestId as number),
  })
  const mutateHeartbeat = heartbeatMutation.mutateAsync

  useEffect(() => {
    if (!enabled || requestId == null) {
      lostClaimRef.current = false
      return
    }

    let disposed = false
    let timer: number | null = null
    let inFlight = false

    const runHeartbeat = async () => {
      if (disposed || inFlight || lostClaimRef.current) {
        return
      }
      inFlight = true
      try {
        const response = await mutateHeartbeat()
        onHeartbeat?.(response.claimExpiresAt)
      } catch (error) {
        const parsed = parseApiError(error)
        if (parsed.code && CLAIM_CONFLICT_CODES.has(parsed.code)) {
          lostClaimRef.current = true
          onClaimLost()
        }
      } finally {
        inFlight = false
      }

      if (!disposed && !lostClaimRef.current) {
        timer = window.setTimeout(runHeartbeat, intervalMs)
      }
    }

    void runHeartbeat()

    return () => {
      disposed = true
      if (timer !== null) {
        window.clearTimeout(timer)
      }
    }
  }, [enabled, intervalMs, mutateHeartbeat, onClaimLost, onHeartbeat, requestId])

  return {
    isPinging: heartbeatMutation.isPending,
  }
}
