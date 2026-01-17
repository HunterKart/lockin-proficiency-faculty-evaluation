import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import axios from 'axios'

import { getPendingManualSignup, verifyManualSignupOtp } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { OtpInput } from '@/components/verification/OtpInput'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function EmailVerificationRoute(): JSX.Element {
  const navigate = useNavigate()

  const [otp, setOtp] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const pendingQuery = useQuery({
    queryKey: ['manual-signup-pending'],
    queryFn: getPendingManualSignup,
    retry: false,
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
  const isReady = pendingQuery.isSuccess

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Set Password', onClick: handleBack }}
      stepLabel="STEP 4 OF 4"
      title="Email Verification"
      description="Enter the verification code sent to your email address."
    >
      <div className="mx-auto w-full max-w-xl space-y-8">
        {isLoading ? (
          <p className="text-center text-sm text-muted-foreground">Loading verification…</p>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            We sent a 6-digit code to <span className="font-semibold text-foreground">{email}</span>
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
      </div>
    </UniversitySignupShell>
  )
}
