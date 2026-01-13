import type { JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { OtpInput } from '@/components/verification/OtpInput'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function EmailVerificationRoute(): JSX.Element {
  const navigate = useNavigate()

  const [otp, setOtp] = useState('')
  const [resendNotice, setResendNotice] = useState<string | null>(null)

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupSetPassword })
  }, [navigate])

  const canVerify = useMemo(() => otp.replace(/[^0-9]/g, '').length === 6, [otp])

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Set Password', onClick: handleBack }}
      stepLabel="STEP 4 OF 4"
      title="Email Verification"
      description="Enter the verification code sent to your email address."
    >
      <div className="mx-auto w-full max-w-xl space-y-8">
        <p className="text-center text-sm text-muted-foreground">
          We sent a 6-digit code to{' '}
          <span className="font-semibold text-foreground">account@gmail.com</span>
        </p>

        <OtpInput value={otp} onChange={setOtp} className="justify-center gap-3" />

        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={!canVerify}
          onClick={() => navigate({ to: publicPaths.signupSuccess })}
        >
          Verify Code
        </Button>

        <div className="text-center">
          <button
            type="button"
            className="text-sm font-semibold text-primary hover:text-primary/90 hover:underline underline-offset-4"
            onClick={() => setResendNotice('New code sent; the previous code is no longer valid.')}
          >
            Resend Code
          </button>
        </div>

        {resendNotice ? (
          <p className="text-center text-sm text-muted-foreground" role="status" aria-live="polite">
            {resendNotice}
          </p>
        ) : null}

        <div className="pt-4">
          <button
            type="button"
            className="inline-flex w-full items-center justify-center rounded-md bg-transparent px-4 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            onClick={() => navigate({ to: publicPaths.signupAccountDetails })}
          >
            Change Email
          </button>
        </div>
      </div>
    </UniversitySignupShell>
  )
}
