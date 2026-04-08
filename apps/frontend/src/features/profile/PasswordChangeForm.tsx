import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import type { ForgotPasswordPolicyHints } from '@/api/auth'
import { changePassword } from '@/api/users'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { requirementsList, validatePassword } from '@/lib/password-policy'
import { logout } from '@/api/auth'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

export default function PasswordChangeForm(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [preConfirmOpen, setPreConfirmOpen] = useState(false)
  const [postSuccessOpen, setPostSuccessOpen] = useState(false)
  const [countdown, setCountdown] = useState(5)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [policy, setPolicy] = useState<ForgotPasswordPolicyHints | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null)

  const requirements = useMemo(() => requirementsList(newPassword), [newPassword])
  const policyOk = validatePassword(newPassword).isValid
  const confirmMismatch = confirmNewPassword.length > 0 && confirmNewPassword !== newPassword

  const requiresVerification = policy?.verification.required === true
  const verificationPassed = policy?.verification.passed === true
  const showTurnstile = requiresVerification && !verificationPassed
  const hasMeaningfulPasswordInput =
    currentPassword.trim().length > 0 &&
    newPassword.trim().length > 0 &&
    confirmNewPassword.trim().length > 0
  const shouldRenderTurnstile = showTurnstile && hasMeaningfulPasswordInput
  const isIpDeferred = policy?.ipBackstop.status === 'deferred'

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

  const mutation = useMutation({
    mutationFn: changePassword,
    onError: () => {
      setPolicy(null)
      setSuccess(null)
      setRequestId(null)
      setError('Unable to change password. Please check your current password and try again.')
    },
    onSuccess: (response) => {
      setPolicy(response.policy)
      setRequestId(response.requestId ?? null)
      setError(null)
      if (response.changed) {
        setSuccess('Your password has been changed.')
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
      setTurnstileReset((value) => value + 1)
      setIdempotencyKey(crypto.randomUUID())
    },
  })

  const performPasswordChange = async () => {
    await mutation.mutateAsync({
      current_password: currentPassword,
      new_password: newPassword,
      idempotencyKey,
      ...(shouldRenderTurnstile && turnstileToken ? { verificationToken: turnstileToken } : {}),
    })
  }

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (confirmMismatch) {
      setError('New password and confirmation do not match.')
      return
    }
    if (!policyOk) {
      setError('Password must meet all requirements.')
      return
    }
    if (
      isIpDeferred ||
      (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))
    ) {
      return
    }
    if (!import.meta.env.TEST) {
      setPreConfirmOpen(true)
      return
    }
    try {
      await performPasswordChange()
    } catch {
      // handled in onError
    }
  }

  // Post-success countdown (non-test env)
  useEffect(() => {
    if (!postSuccessOpen || import.meta.env.TEST) return
    const id = window.setInterval(() => {
      setCountdown((c) => (c > 0 ? c - 1 : 0))
    }, 1000)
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
    !policyOk ||
    confirmMismatch ||
    confirmNewPassword.length === 0 ||
    isIpDeferred ||
    (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))

  const confirmDisabled =
    mutation.isPending ||
    (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))

  return (
    <>
      <Dialog open={preConfirmOpen} onOpenChange={setPreConfirmOpen}>
        <DialogContent>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              setPreConfirmOpen(false)
              try {
                await performPasswordChange()
              } catch {
                /* handled by onError */
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Confirm password change</DialogTitle>
              <DialogDescription>
                Proceed with changing your password? You will be logged out to secure your session
                after the change.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setPreConfirmOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={confirmDisabled}>
                Proceed
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={postSuccessOpen} onOpenChange={setPostSuccessOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Password updated</DialogTitle>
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
      <form onSubmit={onSubmit} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="password-current">Current password</Label>
          <PasswordInput
            id="password-current"
            name="current_password"
            placeholder="Current password"
            autoComplete="current-password"
            required
            sensitive
            className="placeholder:text-muted-foreground"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password-new">New password</Label>
          <PasswordInput
            id="password-new"
            name="new_password"
            placeholder="New password"
            autoComplete="new-password"
            required
            sensitive
            className="placeholder:text-muted-foreground"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <ul className="mt-1 space-y-0.5 text-xs" aria-live="polite">
            {requirements.map((req) => (
              <li
                key={req.id}
                data-testid={`password-requirement-${req.id}`}
                className={req.met ? 'text-primary' : 'text-muted-foreground'}
              >
                {req.met ? '[x]' : '[ ]'} {req.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password-confirm">Confirm new password</Label>
          <PasswordInput
            id="password-confirm"
            name="confirm_new_password"
            placeholder="Confirm new password"
            autoComplete="new-password"
            required
            sensitive
            className="placeholder:text-muted-foreground"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
          />
        </div>
        {confirmNewPassword.length > 0 && confirmMismatch ? (
          <p className="-mt-2 text-sm text-destructive" role="alert" aria-live="polite">
            Passwords do not match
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
        <div className="mt-2 flex">
          <Button type="submit" disabled={submitDisabled}>
            {mutation.isPending ? 'Changing…' : 'Change password'}
          </Button>
        </div>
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
