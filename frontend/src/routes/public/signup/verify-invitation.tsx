import type { FormEvent, JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'
import { useMutation } from '@tanstack/react-query'
import axios from 'axios'

import { verifyManualSignupAccessCode } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import {
  getManualSignupDraft,
  resetManualSignupDraft,
  setManualSignupDraftStep1,
} from '@/lib/manual-signup/draft'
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

export default function VerifyInvitationRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()

  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ?? publicPaths.signup

  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back'

  const draft = getManualSignupDraft()
  const [accessCode, setAccessCode] = useState(draft.step1?.accessCode ?? '')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)

  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: origin })
  }, [navigate, origin])

  const trimmedCode = accessCode.trim()
  const shouldShowTurnstile = Boolean(SITE_KEY) && !IS_TEST_ENV
  const canSubmit = trimmedCode.length > 0 && (!shouldShowTurnstile || turnstileToken)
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
        ticket: data.ticket,
        ticketExpiresAt: data.ticketExpiresAt,
        role: data.role,
        university: data.university,
        departments: data.departments,
        programsLookup: data.programsLookup,
      })
      setErrorMessage(null)
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      navigate({ to: publicPaths.signupAccountDetails })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setErrorMessage(response?.error?.message ?? 'Unable to verify the access code.')
      } else {
        setErrorMessage('Unable to verify the access code.')
      }
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || verifyMutation.isPending) return
    verifyMutation.mutate({
      accessCode: trimmedCode,
      verificationToken: shouldShowTurnstile ? (turnstileToken ?? undefined) : undefined,
    })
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
            onChange={(event) => {
              const nextValue = event.target.value
              setAccessCode(nextValue)
              setErrorMessage(null)
              const existing = getManualSignupDraft().step1
              setManualSignupDraftStep1({ ...existing, accessCode: nextValue })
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
        </div>

        {shouldShowTurnstile ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Complete the verification challenge before continuing.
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
          resetManualSignupDraft()
          navigationGuard.proceed?.()
        }}
        continueLabel="Continue Editing"
        leaveLabel="Leave and discard inputs"
      />
    </UniversitySignupShell>
  )
}
