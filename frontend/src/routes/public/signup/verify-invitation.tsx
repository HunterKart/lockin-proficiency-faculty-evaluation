import type { FormEvent, JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import axios from 'axios'

import { verifyManualSignupAccessCode } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import {
  getManualSignupDraft,
  resetManualSignupDraft,
  setManualSignupDraftStep1,
} from '@/lib/manual-signup/draft'
import { discardManualSignupProgress } from '@/lib/manual-signup/discard'
import { publicPaths } from '@/routes/paths'

export default function VerifyInvitationRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()

  const draft = getManualSignupDraft()
  const draftOrigin = draft.step1?.origin
  const [accessCode, setAccessCode] = useState(draft.step1?.accessCode ?? '')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [isDiscarding, setIsDiscarding] = useState(false)

  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ??
    draftOrigin ??
    publicPaths.signup
  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back'

  const handleBack = useCallback(() => {
    navigate({ to: origin })
  }, [navigate, origin])

  const trimmedCode = accessCode.trim()
  const canSubmit = trimmedCode.length > 0
  const hasUnsavedProgress = trimmedCode.length > 0

  const shouldBlockNavigation = useCallback<ShouldBlockFn>(
    ({ next }) => !next.pathname.startsWith('/signup/university'),
    [],
  )

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedProgress,
    enableBlocker: true,
    shouldBlockFn: shouldBlockNavigation,
  })

  const verifyMutation = useMutation({
    mutationFn: verifyManualSignupAccessCode,
    onSuccess: (data) => {
      resetManualSignupDraft()
      setManualSignupDraftStep1({
        accessCode: trimmedCode,
        origin,
        ticket: data.ticket,
        ticketExpiresAt: data.ticketExpiresAt,
        role: data.role,
        university: data.university,
        departments: data.departments,
        programsLookup: data.programsLookup,
      })
      setErrorMessage(null)
      setErrorCode(null)
      navigate({ to: publicPaths.signupAccountDetails })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as
          | { error?: { message?: string; code?: string } }
          | undefined
        setErrorMessage(response?.error?.message ?? 'Unable to verify the access code.')
        setErrorCode(response?.error?.code ?? null)
      } else {
        setErrorMessage('Unable to verify the access code.')
        setErrorCode(null)
      }
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || verifyMutation.isPending) return
    verifyMutation.mutate({
      accessCode: trimmedCode,
    })
  }

  const statusMessage = useMemo(() => {
    if (verifyMutation.isPending) {
      return 'Verifying access code...'
    }
    return errorMessage
  }, [errorMessage, verifyMutation.isPending])

  const handleDiscardAndLeave = useCallback(async () => {
    if (isDiscarding) {
      return
    }
    setIsDiscarding(true)
    await discardManualSignupProgress()
    setIsDiscarding(false)
    navigationGuard.proceed?.()
  }, [isDiscarding, navigationGuard])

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
            onChange={(event) => {
              const nextValue = event.target.value
              setAccessCode(nextValue)
              setErrorMessage(null)
              setErrorCode(null)
              const existing = getManualSignupDraft().step1
              setManualSignupDraftStep1({
                ...existing,
                accessCode: nextValue,
                origin: existing?.origin ?? origin,
              })
            }}
            placeholder="CODE0000"
            autoComplete="one-time-code"
          />
          <p className="text-sm leading-relaxed text-muted-foreground">
            The following code above is or will be provided by your university's EDP or related
            department/section.
          </p>
          {statusMessage ? (
            <p
              className="auth-error-in text-sm leading-relaxed text-destructive"
              role="status"
              aria-live="polite"
            >
              {statusMessage}
            </p>
          ) : null}
          {errorCode === 'ACCESS_CODE_EXHAUSTED' ? (
            <div className="mt-3 rounded-xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
              <p className="leading-relaxed">
                If you already created your account, continue to Email Verification and use Resume
                Verification to continue.
              </p>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                onClick={() => navigate({ to: publicPaths.signupEmailVerification })}
              >
                Resume Pending Signup
              </Button>
            </div>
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
      <UnsavedChangesDialog
        open={navigationGuard.isBlocked}
        onOpenChange={(open) => {
          if (!open) {
            navigationGuard.reset?.()
          }
        }}
        onContinue={() => navigationGuard.reset?.()}
        onLeave={() => {
          void handleDiscardAndLeave()
        }}
        continueLabel="Continue Editing"
        leaveLabel="Leave and discard inputs"
        isLeaveDisabled={isDiscarding}
        isContinueDisabled={isDiscarding}
      />
    </UniversitySignupShell>
  )
}
