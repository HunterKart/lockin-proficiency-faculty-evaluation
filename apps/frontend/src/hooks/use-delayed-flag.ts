import { useEffect, useState } from 'react'

export function useDelayedFlag(active: boolean, delayMs = 250): boolean {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }

    const timeoutId = globalThis.setTimeout(() => {
      setVisible(true)
    }, delayMs)

    return () => {
      globalThis.clearTimeout(timeoutId)
    }
  }, [active, delayMs])

  return visible
}
