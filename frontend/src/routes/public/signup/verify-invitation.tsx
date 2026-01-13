import type { FormEvent, JSX } from 'react'
import { useCallback, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function VerifyInvitationRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()

  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ?? publicPaths.signup

  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back'

  const [accessCode, setAccessCode] = useState('')

  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: origin })
  }, [navigate, origin])

  const trimmedCode = accessCode.trim()
  const canSubmit = trimmedCode.length > 0

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    navigate({ to: publicPaths.signupAccountDetails })
  }

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: backLabel, onClick: handleBack }}
      stepLabel="Step 1 of 4"
      title="Verify Invitation"
      description="Enter the university-issued access code to verify your eligibility and continue account creation."
    >
      <form className="space-y-6" onSubmit={handleSubmit} aria-label="Verify invitation">
        <div className="space-y-2">
          <label htmlFor="access-code" className="text-sm font-medium text-foreground">
            Access Code
          </label>
          <Input
            id="access-code"
            value={accessCode}
            onChange={(event) => setAccessCode(event.target.value)}
            placeholder="CODE0000"
            autoComplete="one-time-code"
          />
          <p className="text-sm leading-relaxed text-muted-foreground">
            This code was provided by the EDP Section.
          </p>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={!canSubmit}>
          Verify Code
        </Button>

        <p className="text-center text-sm leading-relaxed text-muted-foreground">
          Already have an account?{' '}
          <button
            type="button"
            className="font-semibold text-primary hover:text-primary/90"
            onClick={() => navigate({ to: publicPaths.login })}
          >
            Log in
          </button>
        </p>
      </form>
    </UniversitySignupShell>
  )
}
