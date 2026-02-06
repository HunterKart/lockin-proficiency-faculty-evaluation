import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'
import axios from 'axios'

import { confirmManualSignupDetails, listManualSignupPrograms } from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { getManualSignupDraft, setManualSignupDraftStep2 } from '@/lib/manual-signup/draft'
import { discardManualSignupProgress } from '@/lib/manual-signup/discard'
import { generateUsernameSuggestion, sanitizeUsernameInput } from '@/lib/strings/acronym'
import { publicPaths } from '@/routes/paths'

const USERNAME_PATTERN = /^(?![.-])[a-z0-9.-]{8,25}(?<![.-])$/

function roleLabel(role?: string): string {
  switch (role) {
    case 'faculty':
      return 'Faculty'
    case 'department_head':
      return 'Department Head'
    case 'student':
      return 'Student'
    default:
      return 'Member'
  }
}

export default function AccountDetailsRoute(): JSX.Element {
  const navigate = useNavigate()
  const draft = getManualSignupDraft()
  const step1 = draft.step1
  const step2 = draft.step2

  const [schoolId, setSchoolId] = useState(step2?.schoolId ?? '')
  const [email, setEmail] = useState(step2?.email ?? '')
  const [firstName, setFirstName] = useState(step2?.firstName ?? '')
  const [lastName, setLastName] = useState(step2?.lastName ?? '')
  const [username, setUsername] = useState(step2?.username ?? '')
  const [departmentId, setDepartmentId] = useState<number | ''>(step2?.departmentId ?? '')
  const [programId, setProgramId] = useState<number | ''>(step2?.programId ?? '')
  const [usernameEdited, setUsernameEdited] = useState(Boolean(step2?.username))
  const [formError, setFormError] = useState<string | null>(null)
  const [isDiscarding, setIsDiscarding] = useState(false)

  const role = step1?.role
  const isStudent = role === 'student'
  const draftMissing = !step1?.ticket
  const origin = step1?.origin ?? publicPaths.signup
  const hasActivatedAccessCode = Boolean(step1?.ticket)

  const hasUnsavedProgress =
    !draftMissing &&
    (schoolId.trim().length > 0 ||
      email.trim().length > 0 ||
      firstName.trim().length > 0 ||
      lastName.trim().length > 0 ||
      username.trim().length > 0 ||
      typeof departmentId === 'number' ||
      typeof programId === 'number')

  const shouldBlockNavigation = useCallback<ShouldBlockFn>(
    ({ next }) => {
      if (hasActivatedAccessCode && next.pathname === publicPaths.signupVerifyInvitation) {
        return true
      }
      return !next.pathname.startsWith('/signup/university')
    },
    [hasActivatedAccessCode],
  )

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedProgress || hasActivatedAccessCode,
    enableBlocker: true,
    shouldBlockFn: shouldBlockNavigation,
  })

  useEffect(() => {
    if (!step1) return
    setManualSignupDraftStep2({
      schoolId,
      email,
      firstName,
      lastName,
      username,
      departmentId: typeof departmentId === 'number' ? departmentId : undefined,
      programId: typeof programId === 'number' ? programId : undefined,
    })
  }, [step1, schoolId, email, firstName, lastName, username, departmentId, programId])

  useEffect(() => {
    if (!step1) {
      return
    }
    if (usernameEdited) {
      return
    }
    const suggestion = generateUsernameSuggestion(step1.university?.acronym ?? '', schoolId)
    setUsername(suggestion)
  }, [schoolId, step1, usernameEdited])

  const programsQuery = useQuery({
    queryKey: ['manual-signup-programs', step1?.ticket, departmentId],
    queryFn: () => listManualSignupPrograms(step1?.ticket ?? '', Number(departmentId)),
    enabled: Boolean(step1?.ticket) && isStudent && typeof departmentId === 'number',
    staleTime: 60_000,
  })

  const confirmMutation = useMutation({
    mutationFn: confirmManualSignupDetails,
    onSuccess: () => {
      if (!step1) return
      setManualSignupDraftStep2({
        schoolId,
        email,
        firstName,
        lastName,
        username,
        departmentId: typeof departmentId === 'number' ? departmentId : undefined,
        programId: typeof programId === 'number' ? programId : undefined,
      })
      setFormError(null)
      navigate({ to: publicPaths.signupSetPassword })
    },
    onError: (error) => {
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string } } | undefined
        setFormError(response?.error?.message ?? 'Unable to confirm these details.')
      } else {
        setFormError('Unable to confirm these details.')
      }
    },
  })

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupVerifyInvitation, state: { from: origin } })
  }, [navigate, origin])

  const departments = step1?.departments ?? []
  const programs = programsQuery.data?.programs ?? []

  const canContinue = useMemo(() => {
    if (!step1) return false
    if (schoolId.trim().length === 0) return false
    if (email.trim().length === 0) return false
    if (firstName.trim().length === 0) return false
    if (lastName.trim().length === 0) return false
    if (!USERNAME_PATTERN.test(username)) return false
    if (typeof departmentId !== 'number') return false
    if (isStudent && typeof programId !== 'number') return false
    return true
  }, [step1, schoolId, email, firstName, lastName, username, departmentId, programId, isStudent])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!step1) {
      setFormError('Please verify your access code first.')
      return
    }
    if (!canContinue || confirmMutation.isPending) return
    setFormError(null)
    confirmMutation.mutate({
      ticket: step1.ticket ?? '',
      details: {
        schoolId,
        email,
        firstName,
        lastName,
        username,
        departmentId: Number(departmentId),
        programId: isStudent ? Number(programId) : null,
      },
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

  const isReturningToStepOne =
    navigationGuard.isBlocked &&
    navigationGuard.next?.pathname === publicPaths.signupVerifyInvitation &&
    hasActivatedAccessCode

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Verify Invitation', onClick: handleBack }}
      stepLabel="Step 2 of 4"
      title="Account Details"
      description="This information is required to verify and complete your account activation."
    >
      <form className="space-y-6" onSubmit={handleSubmit} aria-label="Account details">
        {draftMissing ? (
          <div className="rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            We couldn’t find your verification details. Refreshing clears Steps 1–3. Please return
            to Step 1 to verify your access code again.
          </div>
        ) : null}
        <div className={`grid gap-4 ${isStudent ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Role
            </label>
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              {roleLabel(role)}
            </div>
          </div>
          <div className="space-y-2">
            <label
              htmlFor="department"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Department
            </label>
            <select
              id="department"
              className="w-full cursor-pointer rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
              value={departmentId}
              onChange={(event) => {
                const value = event.target.value
                setDepartmentId(value ? Number(value) : '')
                setProgramId('')
              }}
              disabled={draftMissing}
            >
              <option value="">Select department</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>
          {isStudent ? (
            <div className="space-y-2">
              <label
                htmlFor="program"
                className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                Program
              </label>
              <select
                id="program"
                className="w-full cursor-pointer rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                value={programId}
                onChange={(event) =>
                  setProgramId(event.target.value ? Number(event.target.value) : '')
                }
                disabled={
                  draftMissing || typeof departmentId !== 'number' || programsQuery.isLoading
                }
              >
                <option value="">Select program</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.programCode} · {program.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <label htmlFor="university-id" className="text-sm font-medium text-foreground">
            University ID
          </label>
          <Input
            id="university-id"
            value={schoolId}
            onChange={(event) => setSchoolId(event.target.value)}
            placeholder="Enter your School ID No."
            inputMode="numeric"
            disabled={draftMissing}
          />
        </div>

        <div className="space-y-2">
          <label htmlFor="signup-email" className="text-sm font-medium text-foreground">
            Email
          </label>
          <Input
            id="signup-email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            type="email"
            autoComplete="email"
            disabled={draftMissing}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="first-name" className="text-sm font-medium text-foreground">
              First Name
            </label>
            <Input
              id="first-name"
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              autoComplete="given-name"
              disabled={draftMissing}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="last-name" className="text-sm font-medium text-foreground">
              Last Name
            </label>
            <Input
              id="last-name"
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              autoComplete="family-name"
              disabled={draftMissing}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="username" className="text-sm font-medium text-foreground">
            Username
          </label>
          <Input
            id="username"
            value={username}
            onChange={(event) => {
              setUsernameEdited(true)
              setUsername(sanitizeUsernameInput(event.target.value))
            }}
            autoComplete="username"
            disabled={draftMissing}
          />
          <p className="text-sm leading-relaxed text-muted-foreground">
            8–25 characters, lowercase letters, numbers, dots, and hyphens only
          </p>
        </div>

        {isStudent && programsQuery.isError ? (
          <p className="auth-error-in text-sm text-destructive" role="status" aria-live="polite">
            Unable to load programs. Please try again.
          </p>
        ) : null}

        {formError ? (
          <p className="auth-error-in text-sm text-destructive" role="status" aria-live="polite">
            {formError}
          </p>
        ) : null}

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={draftMissing || !canContinue || confirmMutation.isPending}
        >
          {confirmMutation.isPending ? 'Saving...' : 'Continue'}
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
        title={isReturningToStepOne ? 'Discard current signup progress?' : undefined}
        description={
          isReturningToStepOne
            ? 'Returning to Step 1 will clear your current manual signup progress.'
            : undefined
        }
        details={
          isReturningToStepOne
            ? 'Step 1 is only for verifying your access code. If you proceed, your account details and password inputs will be discarded and you will need to start this signup again.'
            : undefined
        }
        continueLabel="Continue Editing"
        leaveLabel={isReturningToStepOne ? 'Discard and go to Step 1' : 'Leave and discard inputs'}
        isLeaveDisabled={isDiscarding}
        isContinueDisabled={isDiscarding}
      />
    </UniversitySignupShell>
  )
}
