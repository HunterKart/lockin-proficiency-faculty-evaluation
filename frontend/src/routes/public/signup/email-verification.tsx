import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import axios from 'axios'

import {
  getPendingManualSignup,
  resumePendingManualSignup,
  verifyManualSignupOtp,
} from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { OtpInput } from '@/components/verification/OtpInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function EmailVerificationRoute(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [otp, setOtp] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [resumeIdentifier, setResumeIdentifier] = useState('')
  const [resumePassword, setResumePassword] = useState('')
  const [resumeError, setResumeError] = useState<string | null>(null)

  const pendingQuery = useQuery({
    queryKey: ['manual-signup-pending'],
    queryFn: getPendingManualSignup,
    retry: false,
  })

  const resumeMutation = useMutation({
    mutationFn: resumePendingManualSignup,
    onSuccess: (data) => {
      queryClient.setQueryData(['manual-signup-pending'], data)
      setResumeError(null)
      setFormError(null)
      setOtp('')
      setResumeIdentifier('')
      setResumePassword('')
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setResumeError(response?.error?.message ?? 'Unable to resume verification.')
      } else {
        setResumeError('Unable to resume verification.')
      }
    },
  })

  const verifyMutation = useMutation({
    mutationFn: verifyManualSignupOtp,
    onSuccess: () => {
      setFormError(null)
      navigate({ to: publicPaths.signupSuccess })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setFormError(response?.error?.message ?? 'Unable to verify the code.')
      } else {
        setFormError('Unable to verify the code.')
      }
    },
  })

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupSetPassword })
  }, [navigate])

  const canVerify = useMemo(() => otp.replace(/[^0-9]/g, '').length === 6, [otp])

  const email = pendingQuery.data?.email ?? 'your email'
  const isLoading = pendingQuery.isLoading
  const isReady = pendingQuery.isSuccess || resumeMutation.isSuccess
  const pendingError = pendingQuery.error
  const resumeRequired =
    !resumeMutation.isSuccess &&
    axios.isAxiosError(pendingError) &&
    pendingError.response?.status === 401
  const pendingLoadError =
    pendingQuery.isError && !resumeRequired ? 'Unable to load verification details.' : null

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
              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={
                  resumeMutation.isPending ||
                  !resumeIdentifier.trim() ||
                  resumePassword.length === 0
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

            {formError ? (
              <p className="text-center text-sm text-destructive" role="status" aria-live="polite">
                {formError}
              </p>
            ) : null}
            {pendingLoadError ? (
              <p className="text-center text-sm text-destructive" role="status" aria-live="polite">
                {pendingLoadError}
              </p>
            ) : null}

            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={!canVerify || verifyMutation.isPending || !isReady}
              onClick={() => verifyMutation.mutate({ code: otp })}
            >
              {verifyMutation.isPending ? 'Verifying...' : 'Verify Code'}
            </Button>

            <div className="text-center">
              <button
                type="button"
                className="text-sm font-semibold text-primary hover:text-primary/90 hover:underline underline-offset-4 disabled:cursor-not-allowed"
                disabled
              >
                Resend Code
              </button>
              <p className="mt-2 text-xs text-muted-foreground">
                Resend will be available after verification throttles are enabled.
              </p>
            </div>

            <div className="pt-4">
              <button
                type="button"
                className="inline-flex w-full items-center justify-center rounded-md bg-transparent px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                disabled
              >
                Change Email
              </button>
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
