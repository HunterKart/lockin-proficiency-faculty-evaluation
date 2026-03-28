import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'
import axios from 'axios'

import { createManualSignupAccount } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { getManualSignupDraft, setManualSignupDraftStep3 } from '@/lib/manual-signup/draft'
import { discardManualSignupProgress } from '@/lib/manual-signup/discard'
import { requirementsList, validatePassword } from '@/lib/password-policy'
import { publicPaths } from '@/routes/paths'

export default function SetPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const draft = getManualSignupDraft()
  const step1 = draft.step1
  const step2 = draft.step2

  const [password, setPassword] = useState(draft.step3?.password ?? '')
  const [confirmPassword, setConfirmPassword] = useState(draft.step3?.confirmPassword ?? '')
  const [formError, setFormError] = useState<string | null>(null)
  const [isDiscarding, setIsDiscarding] = useState(false)
  const draftMissing = !step1 || !step2

  const hasUnsavedProgress = !draftMissing

  const shouldBlockNavigation = useCallback<ShouldBlockFn>(
    ({ next }) => !next.pathname.startsWith('/signup/university'),
    [],
  )

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedProgress,
    enableBlocker: true,
    shouldBlockFn: shouldBlockNavigation,
  })

  useEffect(() => {
    if (!step1 || !step2) return
    setManualSignupDraftStep3({ password, confirmPassword })
  }, [step1, step2, password, confirmPassword])

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupAccountDetails })
  }, [navigate])

  const mismatch = confirmPassword.length > 0 && password !== confirmPassword
  const passwordRequirements = useMemo(() => requirementsList(password), [password])
  const passwordPolicyOk = validatePassword(password).isValid
  const canContinue = useMemo(() => {
    if (password.trim().length === 0) return false
    if (confirmPassword.trim().length === 0) return false
    if (!passwordPolicyOk) return false
    return password === confirmPassword
  }, [confirmPassword, password, passwordPolicyOk])

  const createAccountMutation = useMutation({
    mutationFn: createManualSignupAccount,
    onSuccess: () => {
      setManualSignupDraftStep3({ password, confirmPassword })
      setFormError(null)
      navigate({ to: publicPaths.signupEmailVerification })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setFormError(response?.error?.message ?? 'Unable to create your account.')
      } else {
        setFormError('Unable to create your account.')
      }
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!step1 || !step2) {
      setFormError('Please complete the previous steps first.')
      return
    }
    if (!passwordPolicyOk) {
      setFormError('Password must meet all requirements.')
      return
    }
    if (!canContinue || createAccountMutation.isPending) return
    setFormError(null)
    createAccountMutation.mutate({
      ticket: step1.ticket ?? '',
      details: {
        schoolId: step2.schoolId,
        email: step2.email,
        firstName: step2.firstName,
        lastName: step2.lastName,
        departmentId: step2.departmentId ?? 0,
        programId: step1.role === 'student' ? (step2.programId ?? null) : null,
      },
      password,
      confirmPassword,
    })
  }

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
      backLink={{ label: 'Back to Account Details', onClick: handleBack }}
      stepLabel="Step 3 of 4"
      title="Set Password"
      description="Create a secure password for your account."
    >
      <form className="space-y-6" onSubmit={handleSubmit} aria-label="Set password">
        {draftMissing ? (
          <div className="rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            We couldn’t find your previous steps. Refreshing clears Steps 1–3. Please return to Step
            1 to verify your access code again.
          </div>
        ) : null}
        <div className="space-y-2">
          <label htmlFor="signup-password" className="text-sm font-medium text-foreground">
            Password
          </label>
          <Input
            id="signup-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            disabled={draftMissing}
            maxLength={25}
          />
          <p className="text-sm leading-relaxed text-muted-foreground">
            8–25 characters, including a letter, a number, and a symbol
          </p>
          <ul className="mt-1 space-y-0.5 text-xs" aria-live="polite">
            {passwordRequirements.map((requirement) => (
              <li
                key={requirement.id}
                data-testid={`signup-password-requirement-${requirement.id}`}
                className={requirement.met ? 'text-primary' : 'text-muted-foreground'}
              >
                {requirement.met ? '[x]' : '[ ]'} {requirement.label}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <label htmlFor="signup-confirm-password" className="text-sm font-medium text-foreground">
            Confirm Password
          </label>
          <Input
            id="signup-confirm-password"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            disabled={draftMissing}
            maxLength={25}
          />
          {mismatch ? (
            <p className="auth-error-in text-sm text-destructive">Passwords do not match.</p>
          ) : null}
        </div>

        {formError ? (
          <p className="auth-error-in text-sm text-destructive" role="status" aria-live="polite">
            {formError}
          </p>
        ) : null}

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={draftMissing || !canContinue || createAccountMutation.isPending}
        >
          {createAccountMutation.isPending ? 'Creating...' : 'Create Account'}
        </Button>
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
