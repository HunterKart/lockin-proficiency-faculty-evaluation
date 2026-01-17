import type { FormEvent, JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import axios from 'axios'

import { verifyManualSignupAccessCode } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { resetManualSignupDraft, setManualSignupDraftStep1 } from '@/lib/manual-signup/draft'
import { publicPaths } from '@/routes/paths'

export default function VerifyInvitationRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()

  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ?? publicPaths.signup

  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back'

  const [accessCode, setAccessCode] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: origin })
  }, [navigate, origin])

  const trimmedCode = accessCode.trim()
  const canSubmit = trimmedCode.length > 0

  const verifyMutation = useMutation({
    mutationFn: verifyManualSignupAccessCode,
    onSuccess: (data) => {
      resetManualSignupDraft()
      setManualSignupDraftStep1({
        accessCode: trimmedCode,
        ticket: data.ticket,
        ticketExpiresAt: data.ticketExpiresAt,
        role: data.role,
        university: data.university,
        departments: data.departments,
        programsLookup: data.programsLookup,
      })
      setErrorMessage(null)
      navigate({ to: publicPaths.signupAccountDetails })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setErrorMessage(response?.error?.message ?? 'Unable to verify the access code.')
      } else {
        setErrorMessage('Unable to verify the access code.')
      }
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || verifyMutation.isPending) return
    verifyMutation.mutate({ accessCode: trimmedCode })
  }

  const statusMessage = useMemo(() => {
    if (verifyMutation.isPending) {
      return 'Verifying access code...'
    }
    return errorMessage
  }, [errorMessage, verifyMutation.isPending])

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
          {statusMessage ? (
            <p
              className="text-sm leading-relaxed text-destructive"
              role="status"
              aria-live="polite"
            >
              {statusMessage}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={!canSubmit || verifyMutation.isPending}
        >
          {verifyMutation.isPending ? 'Verifying...' : 'Verify Code'}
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
