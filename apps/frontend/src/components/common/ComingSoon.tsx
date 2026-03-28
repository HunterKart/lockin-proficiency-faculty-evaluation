import { useCallback, useEffect, useRef, useState } from 'react'

type ComingSoonState = 'idle' | 'visible'

export type ComingSoonOptions = {
  message?: string
  timeoutMs?: number
}

const DEFAULT_MESSAGE = 'Coming soon'
const DEFAULT_TIMEOUT = 3000

export function useComingSoon({
  message = DEFAULT_MESSAGE,
  timeoutMs = DEFAULT_TIMEOUT,
}: ComingSoonOptions = {}) {
  const [state, setState] = useState<ComingSoonState>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const trigger = useCallback(() => {
    setState('visible')
    clearTimer()

    timerRef.current = setTimeout(() => {
      setState('idle')
      timerRef.current = null
    }, timeoutMs)
  }, [clearTimer, timeoutMs])

  useEffect(() => clearTimer, [clearTimer])

  return {
    trigger,
    isVisible: state === 'visible',
    message,
  }
}
