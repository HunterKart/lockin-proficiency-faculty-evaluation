import { useEffect, useRef } from 'react'

import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile'

type CaptchaTurnstileProps = {
  siteKey: string
  onVerify: (token: string) => void
  onExpire?: () => void
  resetSignal?: number
}

export function CaptchaTurnstile({
  siteKey,
  onVerify,
  onExpire,
  resetSignal,
}: CaptchaTurnstileProps) {
  const turnstileRef = useRef<TurnstileInstance | null>(null)

  useEffect(() => {
    if (resetSignal !== undefined) {
      turnstileRef.current?.reset()
    }
  }, [resetSignal])

  return (
    <Turnstile
      ref={turnstileRef}
      siteKey={siteKey}
      options={{ appearance: 'always' }}
      onSuccess={(token) => onVerify(token)}
      onExpire={() => {
        onExpire?.()
        turnstileRef.current?.reset()
      }}
    />
  )
}
