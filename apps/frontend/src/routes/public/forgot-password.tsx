import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import type { ForgotPasswordPolicyHints } from '@/api/auth'
import { requestPasswordReset } from '@/api/auth'
import { requestPendingManualSignupPasswordReset } from '@/api/manual-signup'
import { AuthFormShell } from '@/components/layout/AuthFormShell'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

const SUCCESS_MESSAGE = 'If the email is registered, you will receive reset instructions shortly.'
const GENERIC_ERROR_MESSAGE = 'We could not send reset instructions right now. Please try again.'

const rawSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
const SITE_KEY = rawSiteKey && rawSiteKey !== 'undefined' ? rawSiteKey : undefined
const metaWithVitest = import.meta as ImportMeta & { vitest?: unknown }
const isVitestRuntime = Boolean(metaWithVitest?.vitest)
const nodeProcess =
  typeof globalThis !== 'undefined'
    ? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    : undefined
const isNodeTestEnv = nodeProcess?.env?.VITEST === 'true'
const IS_TEST_ENV =
  isVitestRuntime ||
  isNodeTestEnv ||
  import.meta.env.MODE === 'test' ||
  import.meta.env?.VITEST === 'true'

export default function ForgotPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const { location } = useRouterState()
  const [email, setEmail] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [policy, setPolicy] = useState<ForgotPasswordPolicyHints | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null)

  const flow = useMemo(() => {
    const search: unknown = location.search
    if (typeof search === 'string') {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      return params.get('flow') ?? ''
    }
    const value = (search as Record<string, unknown> | undefined)?.flow
    return typeof value === 'string' ? value : ''
  }, [location.search])
  const isManualSignupFlow = flow === 'manual-signup-pending'

  const requiresVerification = !isManualSignupFlow && policy?.verification.required === true
  const verificationPassed = policy?.verification.passed === true
  const manualSignupRequiresVerification = isManualSignupFlow && Boolean(SITE_KEY) && !IS_TEST_ENV
  const showTurnstile =
    (requiresVerification && !verificationPassed) || manualSignupRequiresVerification
  const hasMeaningfulIdentifier = email.trim().length > 0
  const isIpDeferred = !isManualSignupFlow && policy?.ipBackstop.status === 'deferred'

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
    return `You can request again in ${formatDuration(seconds)}.`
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

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value
    setEmail(nextValue)
    setErrorMessage(null)
    if (nextValue.trim().length === 0) {
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || isIpDeferred) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setErrorMessage(isManualSignupFlow ? 'Email or username is required.' : 'Email is required.')
      setStatusMessage(null)
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      if (isManualSignupFlow) {
        const response = await requestPendingManualSignupPasswordReset({
          identifier: trimmedEmail,
          verificationToken: showTurnstile ? (turnstileToken ?? undefined) : undefined,
        })
        setStatusMessage(response.message ?? SUCCESS_MESSAGE)
        setPolicy(null)
        setRequestId(null)
      } else {
        const response = await requestPasswordReset({
          email: trimmedEmail,
          idempotencyKey,
          verificationToken: showTurnstile ? (turnstileToken ?? undefined) : undefined,
        })
        setStatusMessage(response.message ?? SUCCESS_MESSAGE)
        setPolicy(response.policy)
        setRequestId(response.requestId ?? null)
      }
    } catch (error) {
      setStatusMessage(SUCCESS_MESSAGE)
      setPolicy(null)
      setRequestId(null)

      if (typeof error === 'object' && error !== null && 'status' in error) {
        const status = Number((error as { status: number }).status)
        if (status === 429) {
          setErrorMessage('Too many requests. Please wait a moment before trying again.')
          return
        }
      }

      setErrorMessage(GENERIC_ERROR_MESSAGE)
    } finally {
      setIsSubmitting(false)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      setIdempotencyKey(crypto.randomUUID())
    }
  }

  const submitDisabled =
    isSubmitting ||
    (showTurnstile && hasMeaningfulIdentifier && !turnstileToken) ||
    isIpDeferred ||
    !hasMeaningfulIdentifier

  return (
    <AuthFormShell
      className="max-w-md"
      backLink={
        isManualSignupFlow
          ? {
              label: 'Back to Email Verification',
              onClick: () => navigate({ to: publicPaths.signupEmailVerification }),
            }
          : { label: 'Back to Log in', onClick: () => navigate({ to: publicPaths.login }) }
      }
    >
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Forgot Password</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {isManualSignupFlow
            ? 'Enter the email or username you used for signup. We will send a secure link to reset your pending signup password.'
            : 'Enter the email address associated with your account. If it matches our records, we will send a secure link to choose a new password.'}
        </p>
        <form className="mt-6 space-y-6" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
              {isManualSignupFlow ? 'Email or username' : 'Email'}
            </label>
            <Input
              id="forgot-email"
              type={isManualSignupFlow ? 'text' : 'email'}
              placeholder="you@example.edu"
              autoComplete={isManualSignupFlow ? 'username' : 'email'}
              sensitive
              value={email}
              onChange={handleEmailChange}
            />
            {errorMessage ? (
              <p className="auth-error-in text-sm text-destructive" role="alert">
                {errorMessage}
              </p>
            ) : null}
          </div>
          {showTurnstile && hasMeaningfulIdentifier ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Complete the verification step to send another reset request.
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
          <div className="space-y-3">
            <Button type="submit" size="lg" className="w-full" disabled={submitDisabled}>
              Send reset instructions
            </Button>
            {statusMessage ? (
              <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
                {statusMessage}
              </p>
            ) : null}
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
          </div>
        </form>
      </div>
    </AuthFormShell>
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
