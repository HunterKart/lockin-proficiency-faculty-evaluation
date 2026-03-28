import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import type { ForgotPasswordPolicyHints } from '@/api/auth'
import { changePin, type PinChangePayload, type PinChangeResponse } from '@/api/users'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'
import { logout } from '@/api/auth'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

export default function PinChange(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [open, setOpen] = useState(false)
  const [postSuccessOpen, setPostSuccessOpen] = useState(false)
  const [countdown, setCountdown] = useState(5)

  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [policy, setPolicy] = useState<ForgotPasswordPolicyHints | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null)

  const requiresVerification = policy?.verification.required === true
  const verificationPassed = policy?.verification.passed === true
  const showTurnstile = requiresVerification && !verificationPassed
  const hasMeaningfulPinInput =
    currentPin.trim().length > 0 && newPin.trim().length > 0 && confirmPin.trim().length > 0
  const shouldRenderTurnstile = showTurnstile && hasMeaningfulPinInput
  const isIpDeferred = policy?.ipBackstop.status === 'deferred'

  const confirmMismatch = confirmPin.length > 0 && confirmPin !== newPin
  const pinValid = useMemo(() => /^[0-9]{6}$/.test(newPin), [newPin])

  useEffect(() => {
    if (!policy?.cooldown.active || !policy.cooldown.endsAt) {
      setCooldownSeconds(null)
      return
    }
    const expiry = new Date(policy.cooldown.endsAt).getTime()
    const updateCountdown = () => {
      const remaining = Math.max(0, Math.floor((expiry - Date.now()) / 1000))
      setCooldownSeconds(remaining)
    }
    updateCountdown()
    const interval = window.setInterval(updateCountdown, 1000)
    return () => window.clearInterval(interval)
  }, [policy?.cooldown.active, policy?.cooldown.endsAt])

  const cooldownLabel = useMemo(() => {
    if (!policy?.cooldown.active) return null
    if (cooldownSeconds === null && policy.cooldown.secondsRemaining == null) return null
    const seconds = cooldownSeconds ?? policy.cooldown.secondsRemaining ?? 0
    if (seconds <= 0) return null
    return `You can attempt another change in ${formatDuration(seconds)}.`
  }, [policy?.cooldown.active, policy?.cooldown.secondsRemaining, cooldownSeconds])

  const dailyLabel = useMemo(() => {
    if (!policy?.daily.limitReached || !policy.daily.nextAllowedAt) return null
    const date = new Date(policy.daily.nextAllowedAt)
    const formatted = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      day: '2-digit',
    }).format(date)
    return `Daily limit reached. Try again after ${formatted}.`
  }, [policy?.daily.limitReached, policy?.daily.nextAllowedAt])

  const ipBackstopLabel = useMemo(() => {
    if (!policy) return null
    if (policy.ipBackstop.status === 'deferred') {
      const seconds = policy.ipBackstop.retryAfterSeconds ?? 60
      return `We received many requests from your network. Please try again in ${formatDuration(seconds)}.`
    }
    if (policy.ipBackstop.status === 'friction' && showTurnstile) {
      return 'Please complete the verification to continue.'
    }
    return null
  }, [policy, showTurnstile])

  const mutation = useMutation<PinChangeResponse, unknown, PinChangePayload>({
    mutationFn: changePin,
    onError: () => {
      setPolicy(null)
      setSuccess(null)
      setRequestId(null)
      setError('Unable to change PIN. Please check your current PIN and try again.')
    },
    onSuccess: (response) => {
      setPolicy(response.policy)
      setRequestId(response.requestId ?? null)
      setError(null)
      if (response.changed) {
        setSuccess('Your PIN has been changed.')
      } else {
        setSuccess(response.message)
      }
      if (response.changed) {
        if (!import.meta.env.TEST) {
          setPostSuccessOpen(true)
          setCountdown(5)
        }
      }
    },
    onSettled: () => {
      setTurnstileToken(null)
      setTurnstileReset((v) => v + 1)
      setIdempotencyKey(crypto.randomUUID())
    },
  })

  useEffect(() => {
    if (!postSuccessOpen || import.meta.env.TEST) return
    const id = window.setInterval(() => setCountdown((c) => (c > 0 ? c - 1 : 0)), 1000)
    return () => window.clearInterval(id)
  }, [postSuccessOpen])

  useEffect(() => {
    if (import.meta.env.TEST) return
    if (postSuccessOpen && countdown === 0) {
      ;(async () => {
        try {
          await logout()
        } finally {
          markLogoutPending()
          await clearAuthSessionCache(queryClient)
          await resetAuthEnvironment(queryClient)
          await navigate({ to: '/login', replace: true })
        }
      })()
    }
  }, [postSuccessOpen, countdown, navigate, queryClient])

  const submitDisabled =
    mutation.isPending ||
    confirmMismatch ||
    !pinValid ||
    isIpDeferred ||
    (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} variant="secondary">
        Modify PIN Code
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setError(null)
              setSuccess(null)
              if (confirmMismatch) {
                setError('New PIN and confirmation do not match.')
                return
              }
              if (!/^[0-9]{6}$/.test(currentPin) || !/^[0-9]{6}$/.test(newPin)) {
                setError('PINs must be exactly six digits.')
                return
              }
              if (
                isIpDeferred ||
                (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))
              ) {
                return
              }
              try {
                await mutation.mutateAsync({
                  current_pin: currentPin,
                  new_pin: newPin,
                  idempotencyKey,
                  ...(shouldRenderTurnstile && turnstileToken
                    ? { verificationToken: turnstileToken }
                    : {}),
                })
              } catch {
                /* handled by onError */
              }
            }}
            className="grid gap-4"
          >
            <DialogHeader>
              <DialogTitle>Modify PIN Code</DialogTitle>
              <DialogDescription>
                Update your six-digit PIN. You will be logged out to secure your session after the
                change.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="pin-current">Current PIN Code</Label>
              <Input
                id="pin-current"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="Enter current PIN"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                sensitive
                className="placeholder:text-muted-foreground"
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pin-new">New PIN Code</Label>
              <Input
                id="pin-new"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="Enter new PIN"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                sensitive
                className="placeholder:text-muted-foreground"
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pin-confirm">Confirm PIN Code</Label>
              <Input
                id="pin-confirm"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="Confirm new PIN"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                sensitive
                className="placeholder:text-muted-foreground"
                required
              />
            </div>
            {confirmPin.length > 0 && confirmMismatch ? (
              <p className="-mt-2 text-sm text-destructive" role="alert" aria-live="polite">
                PINs do not match
              </p>
            ) : null}
            {shouldRenderTurnstile ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Complete the verification step to continue.
                </p>
                {SITE_KEY ? (
                  <div className="flex justify-center">
                    <CaptchaTurnstile
                      siteKey={SITE_KEY}
                      onVerify={setTurnstileToken}
                      onExpire={() => setTurnstileToken(null)}
                      resetSignal={turnstileReset}
                    />
                  </div>
                ) : (
                  <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                    Verification is temporarily unavailable. Please try again later.
                  </p>
                )}
              </div>
            ) : null}
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            {success ? (
              <p className="text-sm text-foreground" role="status">
                {success}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitDisabled}>
                {mutation.isPending ? 'Changing…' : 'Confirm'}
              </Button>
            </DialogFooter>
            {policy ? (
              <div className="space-y-1 text-sm text-muted-foreground" aria-live="polite">
                {cooldownLabel ? <p>{cooldownLabel}</p> : null}
                {dailyLabel ? <p>{dailyLabel}</p> : null}
                {ipBackstopLabel ? <p>{ipBackstopLabel}</p> : null}
                {policy.verification.required && !policy.verification.passed ? (
                  <p>Please finish the verification step to continue.</p>
                ) : null}
                {requestId ? (
                  <p className="text-xs text-muted-foreground/80">Reference ID: {requestId}</p>
                ) : null}
              </div>
            ) : null}
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={postSuccessOpen} onOpenChange={setPostSuccessOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>PIN updated</DialogTitle>
            <DialogDescription>
              You will be logged out in {countdown} seconds. This helps secure your account.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              onClick={async () => {
                setPostSuccessOpen(false)
                try {
                  await logout()
                } finally {
                  markLogoutPending()
                  await clearAuthSessionCache(queryClient)
                  await resetAuthEnvironment(queryClient)
                  await navigate({ to: '/login', replace: true })
                }
              }}
            >
              Log out now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes <= 0) {
    return `${seconds}s`
  }
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`
}
