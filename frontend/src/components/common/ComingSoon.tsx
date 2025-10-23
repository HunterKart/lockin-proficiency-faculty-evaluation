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
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(timerRef.current)
      } else {
        clearTimeout(timerRef.current)
      }
      timerRef.current = null
    }
  }, [])

  const trigger = useCallback(() => {
    setState('visible')
    clearTimer()

    const schedule = typeof window !== 'undefined' ? window.setTimeout : setTimeout
    timerRef.current = schedule(() => {
      setState('idle')
      timerRef.current = null
    }, timeoutMs) as number
  }, [clearTimer, timeoutMs])

  useEffect(() => clearTimer, [clearTimer])

  return {
    trigger,
    isVisible: state === 'visible',
    message,
  }
}
