import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import axios from 'axios'

import {
  changeManualSignupEmail,
  getPendingManualSignup,
  resendManualSignupOtp,
  resumePendingManualSignup,
  verifyManualSignupOtp,
} from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { OtpInput } from '@/components/verification/OtpInput'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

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

export default function EmailVerificationRoute(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [otp, setOtp] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [resumeIdentifier, setResumeIdentifier] = useState('')
  const [resumePassword, setResumePassword] = useState('')
  const [resumeError, setResumeError] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)
  const [changeEmail, setChangeEmail] = useState('')
  const [changeError, setChangeError] = useState<string | null>(null)
  const [changeSuccess, setChangeSuccess] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [resumeTurnstileToken, setResumeTurnstileToken] = useState<string | null>(null)
  const [resumeTurnstileReset, setResumeTurnstileReset] = useState(0)
  const [nowTick, setNowTick] = useState(() => Date.now())

  const pendingQuery = useQuery({
    queryKey: ['manual-signup-pending'],
    queryFn: getPendingManualSignup,
    retry: false,
  })

  const shouldShowTurnstile = Boolean(SITE_KEY) && !IS_TEST_ENV

  const updatePendingWithMeta = useCallback(
    (meta?: Record<string, unknown>) => {
      if (!meta) return
      queryClient.setQueryData(['manual-signup-pending'], (current) => {
        if (!current) return current
        const data = current as {
          verifyLockedUntil?: string | null
          resendAvailableAt?: string | null
          resendLockedUntil?: string | null
          emailChangeLockedUntil?: string | null
        }
        return {
          ...data,
          verifyLockedUntil:
            (meta.verifyLockedUntil as string | null | undefined) ?? data.verifyLockedUntil,
          resendAvailableAt:
            (meta.resendAvailableAt as string | null | undefined) ?? data.resendAvailableAt,
          resendLockedUntil:
            (meta.resendLockedUntil as string | null | undefined) ?? data.resendLockedUntil,
          emailChangeLockedUntil:
            (meta.emailChangeLockedUntil as string | null | undefined) ??
            data.emailChangeLockedUntil,
        }
      })
    },
    [queryClient],
  )

  useEffect(() => {
    if (!pendingQuery.data) return
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [pendingQuery.data])

  const resumeMutation = useMutation({
    mutationFn: resumePendingManualSignup,
    onSuccess: (data) => {
      queryClient.setQueryData(['manual-signup-pending'], data)
      setResumeError(null)
      setFormError(null)
      setOtp('')
      setResumeIdentifier('')
      setResumePassword('')
      setResumeTurnstileToken(null)
      setResumeTurnstileReset((value) => value + 1)
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setResumeError(response?.error?.message ?? 'Unable to resume verification.')
      } else {
        setResumeError('Unable to resume verification.')
      }
      setResumeTurnstileToken(null)
      setResumeTurnstileReset((value) => value + 1)
    },
  })

  const verifyMutation = useMutation({
    mutationFn: verifyManualSignupOtp,
    onSuccess: () => {
      setFormError(null)
      setResendError(null)
      setChangeError(null)
      setChangeSuccess(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      navigate({ to: publicPaths.signupSuccess })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as
          | {
              error?: { message?: string; meta?: unknown }
            }
          | undefined
        setFormError(response?.error?.message ?? 'Unable to verify the code.')
        updatePendingWithMeta(response?.error?.meta as Record<string, unknown> | undefined)
      } else {
        setFormError('Unable to verify the code.')
      }
    },
  })

  const resendMutation = useMutation({
    mutationFn: resendManualSignupOtp,
    onSuccess: (data) => {
      queryClient.setQueryData(['manual-signup-pending'], (current) => {
        if (!current) return current
        const pending = current as {
          email: string
          otpExpiresAt: string
          resendAvailableAt: string
          verifyLockedUntil?: string | null
          resendLockedUntil?: string | null
          emailChangeLockedUntil?: string | null
          emailChangeRemaining?: number | null
        }
        return {
          ...pending,
          otpExpiresAt: data.otpExpiresAt,
          resendAvailableAt: data.resendAvailableAt,
          resendLockedUntil: data.resendLockedUntil ?? null,
        }
      })
      setResendError(null)
      setFormError(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      setOtp('')
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string; meta?: unknown } }
        setResendError(response?.error?.message ?? 'Unable to resend the code.')
        updatePendingWithMeta(response?.error?.meta as Record<string, unknown> | undefined)
      } else {
        setResendError('Unable to resend the code.')
      }
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    },
  })

  const changeEmailMutation = useMutation({
    mutationFn: changeManualSignupEmail,
    onSuccess: (data) => {
      queryClient.setQueryData(['manual-signup-pending'], (current) => {
        if (!current) return current
        const pending = current as {
          email: string
          otpExpiresAt: string
          resendAvailableAt: string
          verifyLockedUntil?: string | null
          resendLockedUntil?: string | null
          emailChangeLockedUntil?: string | null
          emailChangeRemaining?: number | null
        }
        const remaining =
          typeof pending.emailChangeRemaining === 'number'
            ? Math.max(0, pending.emailChangeRemaining - 1)
            : pending.emailChangeRemaining
        return {
          ...pending,
          email: data.email,
          otpExpiresAt: data.otpExpiresAt,
          resendAvailableAt: data.resendAvailableAt,
          emailChangeLockedUntil: data.emailChangeLockedUntil ?? null,
          emailChangeRemaining: remaining,
        }
      })
      setChangeError(null)
      setChangeSuccess('We sent a new verification code to your updated email.')
      setChangeEmail('')
      setFormError(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string; meta?: unknown } }
        setChangeError(response?.error?.message ?? 'Unable to change the email right now.')
        updatePendingWithMeta(response?.error?.meta as Record<string, unknown> | undefined)
      } else {
        setChangeError('Unable to change the email right now.')
      }
      setChangeSuccess(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    },
  })

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupSetPassword })
  }, [navigate])

  const canVerify = useMemo(() => otp.replace(/[^0-9]/g, '').length === 6, [otp])

  const pendingData = pendingQuery.data
  const email = pendingData?.email ?? 'your email'
  const isLoading = pendingQuery.isLoading
  const isReady = Boolean(pendingData) || resumeMutation.isSuccess
  const pendingError = pendingQuery.error
  const resumeRequired =
    !resumeMutation.isSuccess &&
    axios.isAxiosError(pendingError) &&
    pendingError.response?.status === 401
  const pendingLoadError =
    pendingQuery.isError && !resumeRequired ? 'Unable to load verification details.' : null

  const parseTimestamp = useCallback((value?: string | null) => {
    if (!value) return null
    const parsed = new Date(value).getTime()
    return Number.isNaN(parsed) ? null : parsed
  }, [])

  const verifyLockedUntilMs = parseTimestamp(pendingData?.verifyLockedUntil)
  const resendLockedUntilMs = parseTimestamp(pendingData?.resendLockedUntil)
  const resendAvailableAtMs = parseTimestamp(pendingData?.resendAvailableAt)
  const emailChangeLockedUntilMs = parseTimestamp(pendingData?.emailChangeLockedUntil)

  const verifyLockedRemaining = verifyLockedUntilMs
    ? Math.max(0, Math.ceil((verifyLockedUntilMs - nowTick) / 1000))
    : 0
  const resendLockedRemaining = resendLockedUntilMs
    ? Math.max(0, Math.ceil((resendLockedUntilMs - nowTick) / 1000))
    : 0
  const resendCooldownRemaining =
    resendLockedRemaining > 0
      ? 0
      : resendAvailableAtMs
        ? Math.max(0, Math.ceil((resendAvailableAtMs - nowTick) / 1000))
        : 0
  const emailChangeLockedRemaining = emailChangeLockedUntilMs
    ? Math.max(0, Math.ceil((emailChangeLockedUntilMs - nowTick) / 1000))
    : 0

  const resendLabel = useMemo(() => {
    if (resendLockedRemaining > 0) {
      return `Resend locked. Try again in ${formatDuration(resendLockedRemaining)}.`
    }
    if (resendCooldownRemaining > 0) {
      return `Resend available in ${formatDuration(resendCooldownRemaining)}.`
    }
    return 'Didn’t receive a code? You can request a new one.'
  }, [resendLockedRemaining, resendCooldownRemaining])

  const emailChangeLabel = useMemo(() => {
    if (emailChangeLockedRemaining > 0) {
      return `Email changes locked. Try again in ${formatDuration(emailChangeLockedRemaining)}.`
    }
    if (typeof pendingData?.emailChangeRemaining === 'number') {
      return `${pendingData.emailChangeRemaining} email change${
        pendingData.emailChangeRemaining === 1 ? '' : 's'
      } remaining for this signup.`
    }
    return null
  }, [emailChangeLockedRemaining, pendingData?.emailChangeRemaining])

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Set Password', onClick: handleBack }}
      stepLabel="STEP 4 OF 4"
      title="Email Verification"
      description="Enter the verification code sent to your email address."
    >
      <div className="mx-auto w-full max-w-xl space-y-8">
        {resumeRequired ? (
          <div className="space-y-6">
            <div className="rounded-2xl border border-border bg-muted/40 p-5 text-sm text-muted-foreground">
              We couldn’t find your pending signup session. Enter your email or username and the
              password you set to continue verification.
            </div>
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                setResumeError(null)
                resumeMutation.mutate({
                  identifier: resumeIdentifier.trim(),
                  password: resumePassword,
                  verificationToken: shouldShowTurnstile
                    ? (resumeTurnstileToken ?? undefined)
                    : undefined,
                })
              }}
            >
              <div className="space-y-2">
                <label htmlFor="resume-identifier" className="text-sm font-medium text-foreground">
                  Email or username
                </label>
                <Input
                  id="resume-identifier"
                  value={resumeIdentifier}
                  onChange={(event) => setResumeIdentifier(event.target.value)}
                  placeholder="you@example.edu"
                  autoComplete="username"
                  sensitive
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="resume-password" className="text-sm font-medium text-foreground">
                  Password
                </label>
                <Input
                  id="resume-password"
                  type="password"
                  value={resumePassword}
                  onChange={(event) => setResumePassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  sensitive
                />
              </div>
              {resumeError ? (
                <p className="text-sm text-destructive" role="status" aria-live="polite">
                  {resumeError}
                </p>
              ) : null}
              {shouldShowTurnstile ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Complete the verification challenge to resume your signup.
                  </p>
                  {SITE_KEY ? (
                    <div className="flex justify-center">
                      <CaptchaTurnstile
                        siteKey={SITE_KEY}
                        onVerify={setResumeTurnstileToken}
                        onExpire={() => setResumeTurnstileToken(null)}
                        resetSignal={resumeTurnstileReset}
                      />
                    </div>
                  ) : (
                    <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                      Verification is temporarily unavailable. Please try again later.
                    </p>
                  )}
                </div>
              ) : null}
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={
                  resumeMutation.isPending ||
                  !resumeIdentifier.trim() ||
                  resumePassword.length === 0 ||
                  (shouldShowTurnstile && !resumeTurnstileToken)
                }
              >
                {resumeMutation.isPending ? 'Resuming...' : 'Resume Verification'}
              </Button>
              <div className="text-center text-sm text-muted-foreground">
                <button
                  type="button"
                  className="font-semibold text-primary hover:text-primary/90 hover:underline underline-offset-4"
                  onClick={() =>
                    navigate({
                      to: publicPaths.forgotPassword,
                      search: { flow: 'manual-signup-pending' },
                    })
                  }
                >
                  Forgot password?
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            {isLoading ? (
              <p className="text-center text-sm text-muted-foreground">Loading verification…</p>
            ) : (
              <p className="text-center text-sm text-muted-foreground">
                We sent a 6-digit code to{' '}
                <span className="font-semibold text-foreground">{email}</span>
              </p>
            )}

            <OtpInput
              value={otp}
              onChange={setOtp}
              className="justify-center gap-3"
              disabled={!isReady}
            />

            {verifyLockedRemaining > 0 ? (
              <p
                className="auth-error-in text-center text-sm text-destructive"
                role="status"
                aria-live="polite"
              >
                Too many incorrect attempts. Try again in {formatDuration(verifyLockedRemaining)}.
              </p>
            ) : null}
            {formError ? (
              <p
                className="auth-error-in text-center text-sm text-destructive"
                role="status"
                aria-live="polite"
              >
                {formError}
              </p>
            ) : null}
            {pendingLoadError ? (
              <p
                className="auth-error-in text-center text-sm text-destructive"
                role="status"
                aria-live="polite"
              >
                {pendingLoadError}
              </p>
            ) : null}

            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={
                !canVerify || verifyMutation.isPending || !isReady || verifyLockedRemaining > 0
              }
              onClick={() => verifyMutation.mutate({ code: otp })}
            >
              {verifyMutation.isPending ? 'Verifying...' : 'Verify Code'}
            </Button>

            <div className="space-y-4 rounded-2xl border border-border bg-muted/30 p-4">
              {shouldShowTurnstile ? (
                <p className="text-center text-sm text-muted-foreground">
                  Complete the verification challenge to resend or change your email.
                </p>
              ) : null}
              {shouldShowTurnstile ? (
                SITE_KEY ? (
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
                )
              ) : null}

              <div className="space-y-3 text-center">
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={
                    resendMutation.isPending ||
                    resendLockedRemaining > 0 ||
                    resendCooldownRemaining > 0 ||
                    !isReady ||
                    (shouldShowTurnstile && !turnstileToken)
                  }
                  onClick={() =>
                    resendMutation.mutate({
                      verificationToken: shouldShowTurnstile
                        ? (turnstileToken ?? undefined)
                        : undefined,
                    })
                  }
                >
                  {resendMutation.isPending ? 'Resending...' : 'Resend Code'}
                </Button>
                <p className="text-xs text-muted-foreground">{resendLabel}</p>
                {resendError ? (
                  <p
                    className="auth-error-in text-xs text-destructive"
                    role="status"
                    aria-live="polite"
                  >
                    {resendError}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-border bg-muted/20 p-4">
              <div className="space-y-1 text-sm">
                <p className="font-medium text-foreground">Use a different email?</p>
                <p className="text-muted-foreground">
                  Current email: <span className="font-semibold text-foreground">{email}</span>
                </p>
              </div>
              <Input
                value={changeEmail}
                onChange={(event) => {
                  setChangeEmail(event.target.value)
                  setChangeError(null)
                  setChangeSuccess(null)
                }}
                placeholder="new-email@example.edu"
                type="email"
                autoComplete="email"
                className="placeholder:text-muted-foreground"
              />
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={
                  !changeEmail.trim() ||
                  changeEmail.trim().toLowerCase() === email.toLowerCase() ||
                  emailChangeLockedRemaining > 0 ||
                  changeEmailMutation.isPending ||
                  !isReady ||
                  (shouldShowTurnstile && !turnstileToken)
                }
                onClick={() =>
                  changeEmailMutation.mutate({
                    oldEmail: email,
                    newEmail: changeEmail.trim(),
                    verificationToken: shouldShowTurnstile
                      ? (turnstileToken ?? undefined)
                      : undefined,
                  })
                }
              >
                {changeEmailMutation.isPending ? 'Updating...' : 'Change Email'}
              </Button>
              {emailChangeLabel ? (
                <p className="text-xs text-muted-foreground">{emailChangeLabel}</p>
              ) : null}
              {changeError ? (
                <p
                  className="auth-error-in text-xs text-destructive"
                  role="status"
                  aria-live="polite"
                >
                  {changeError}
                </p>
              ) : null}
              {changeSuccess ? (
                <p className="text-xs font-medium text-primary" role="status" aria-live="polite">
                  {changeSuccess}
                </p>
              ) : null}
            </div>

            <div className="text-center text-sm text-muted-foreground">
              <button
                type="button"
                className="font-semibold text-primary hover:text-primary/90 hover:underline underline-offset-4"
                onClick={() =>
                  navigate({
                    to: publicPaths.forgotPassword,
                    search: { flow: 'manual-signup-pending' },
                  })
                }
              >
                Forgot password?
              </button>
            </div>
          </>
        )}
      </div>
    </UniversitySignupShell>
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
