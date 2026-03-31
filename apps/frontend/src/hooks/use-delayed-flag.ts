import { useEffect, useState } from 'react'

import { resolveTestUiDelay } from '@/lib/test-environment'

export function useDelayedFlag(active: boolean, delayMs = 250): boolean {
  const [visible, setVisible] = useState(false)
  const effectiveDelayMs = resolveTestUiDelay(delayMs)

  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }

    const timeoutId = globalThis.setTimeout(() => {
      setVisible(true)
    }, effectiveDelayMs)

    return () => {
      globalThis.clearTimeout(timeoutId)
    }
  }, [active, effectiveDelayMs])

  return visible
}
