import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ShouldBlockFn } from '@tanstack/react-router'
import axios from 'axios'
import { toast } from 'sonner'

import {
  changeManualSignupEmail,
  getPendingManualSignupDetails,
  getPendingManualSignup,
  listPendingManualSignupPrograms,
  resendManualSignupOtp,
  resumePendingManualSignup,
  updatePendingManualSignupDetails,
  verifyManualSignupOtp,
} from '@/api/manual-signup'
import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { OtpInput } from '@/components/verification/OtpInput'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { findIssueMessageForField, parseApiError } from '@/lib/api-error'
import { discardManualSignupProgress } from '@/lib/manual-signup/discard'
import {
  CHANGE_EMAIL_PASSWORD_MIN_LENGTH,
  isSameChangeEmail,
  shouldShowChangeEmailTurnstile,
} from '@/lib/manual-signup/captcha-rules'
import { generateUsernameSuggestion } from '@/lib/strings/acronym'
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

const SCHOOL_ID_PATTERN = /^[A-Za-z0-9]+$/
const NAME_PATTERN = /^\p{L}+$/u

export default function EmailVerificationRoute(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [otp, setOtp] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [resumeIdentifier, setResumeIdentifier] = useState('')
  const [resumePassword, setResumePassword] = useState('')
  const [resumeError, setResumeError] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)
  const [resendSuccess, setResendSuccess] = useState<string | null>(null)
  const [changeEmail, setChangeEmail] = useState('')
  const [changeEmailPassword, setChangeEmailPassword] = useState('')
  const [changeError, setChangeError] = useState<string | null>(null)
  const [changeSuccess, setChangeSuccess] = useState<string | null>(null)
  const [changeEmailDialogOpen, setChangeEmailDialogOpen] = useState(false)
  const [editDetailsDialogOpen, setEditDetailsDialogOpen] = useState(false)
  const [editSchoolId, setEditSchoolId] = useState('')
  const [editFirstName, setEditFirstName] = useState('')
  const [editLastName, setEditLastName] = useState('')
  const [editDepartmentId, setEditDepartmentId] = useState<number | ''>('')
  const [editProgramId, setEditProgramId] = useState<number | ''>('')
  const [editDetailsError, setEditDetailsError] = useState<string | null>(null)
  const [editFieldErrors, setEditFieldErrors] = useState<
    Partial<Record<'schoolId' | 'firstName' | 'lastName' | 'username', string>>
  >({})
  const [editDetailsSuccess, setEditDetailsSuccess] = useState<string | null>(null)
  const [verifyTurnstileToken, setVerifyTurnstileToken] = useState<string | null>(null)
  const [verifyTurnstileReset, setVerifyTurnstileReset] = useState(0)
  const [changeEmailTurnstileToken, setChangeEmailTurnstileToken] = useState<string | null>(null)
  const [changeEmailTurnstileReset, setChangeEmailTurnstileReset] = useState(0)
  const [resumeTurnstileToken, setResumeTurnstileToken] = useState<string | null>(null)
  const [resumeTurnstileReset, setResumeTurnstileReset] = useState(0)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [isDiscarding, setIsDiscarding] = useState(false)

  const pendingQuery = useQuery({
    queryKey: ['manual-signup-pending'],
    queryFn: getPendingManualSignup,
    retry: false,
  })

  const pendingDetailsQuery = useQuery({
    queryKey: ['manual-signup-pending-details'],
    queryFn: getPendingManualSignupDetails,
    enabled: editDetailsDialogOpen,
    retry: false,
    staleTime: 60_000,
  })

  const editRole = pendingDetailsQuery.data?.role
  const editIsStudent = editRole === 'student'

  const pendingProgramsQuery = useQuery({
    queryKey: ['manual-signup-pending-programs', editDepartmentId],
    queryFn: () => listPendingManualSignupPrograms(Number(editDepartmentId)),
    enabled: editDetailsDialogOpen && editIsStudent && typeof editDepartmentId === 'number',
    staleTime: 60_000,
  })

  const editUsername = useMemo(
    () =>
      generateUsernameSuggestion(pendingDetailsQuery.data?.universityAcronym ?? '', editSchoolId),
    [editSchoolId, pendingDetailsQuery.data?.universityAcronym],
  )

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
      setVerifyTurnstileToken(null)
      setVerifyTurnstileReset((value) => value + 1)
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
      setVerifyTurnstileToken(null)
      setVerifyTurnstileReset((value) => value + 1)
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
      const successMessage =
        'We queued a new verification code. The previous code is now invalid. Please allow a short delay for delivery.'
      setResendError(null)
      setResendSuccess(successMessage)
      setFormError(null)
      toast.success(successMessage)
    },
    onError: (error) => {
      setResendSuccess(null)
      let errorMessage = 'Unable to resend the code.'
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string; meta?: unknown } }
        errorMessage = response?.error?.message ?? errorMessage
        updatePendingWithMeta(response?.error?.meta as Record<string, unknown> | undefined)
      }
      setResendError(errorMessage)
      toast.error(errorMessage)
    },
  })

  const updatePendingDetailsMutation = useMutation({
    mutationFn: updatePendingManualSignupDetails,
    onSuccess: (data) => {
      queryClient.setQueryData(['manual-signup-pending-details'], data)
      setEditDetailsSuccess('Account details updated successfully.')
      setEditDetailsError(null)
      setEditFieldErrors({})
      setEditDetailsDialogOpen(false)
      toast.success('Account details updated successfully.')
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      const nextFieldErrors: Partial<
        Record<'schoolId' | 'firstName' | 'lastName' | 'username', string>
      > = {}
      const fieldMeta = typeof parsed.meta?.field === 'string' ? parsed.meta.field : null
      if (fieldMeta === 'schoolId') {
        nextFieldErrors.schoolId = parsed.message ?? 'This University/School ID is already in use.'
      } else if (fieldMeta === 'username') {
        nextFieldErrors.username =
          parsed.message ?? 'We could not generate a unique username for this University/School ID.'
      }
      if (parsed.code === 'REQUEST_VALIDATION_ERROR') {
        const schoolIdIssue = findIssueMessageForField(parsed.issues, ['schoolId', 'school_id'])
        const firstNameIssue = findIssueMessageForField(parsed.issues, ['firstName', 'first_name'])
        const lastNameIssue = findIssueMessageForField(parsed.issues, ['lastName', 'last_name'])
        if (schoolIdIssue) nextFieldErrors.schoolId = schoolIdIssue
        if (firstNameIssue) nextFieldErrors.firstName = firstNameIssue
        if (lastNameIssue) nextFieldErrors.lastName = lastNameIssue
      }
      setEditFieldErrors(nextFieldErrors)
      const hasFieldErrors = Object.values(nextFieldErrors).some((value) => Boolean(value))
      const errorMessage = hasFieldErrors
        ? null
        : (parsed.message ?? 'Unable to update these details.')
      setEditDetailsSuccess(null)
      setEditDetailsError(errorMessage)
      if (errorMessage) {
        toast.error(errorMessage)
      } else {
        toast.error('Please review the highlighted account details and try again.')
      }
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
      const successMessage =
        'We queued a new verification code to your updated email. Please allow a short delay for delivery.'
      setChangeError(null)
      setChangeSuccess(successMessage)
      setChangeEmail('')
      setChangeEmailPassword('')
      setFormError(null)
      setChangeEmailTurnstileToken(null)
      setChangeEmailTurnstileReset((value) => value + 1)
      toast.success(successMessage)
    },
    onError: (error) => {
      let errorMessage = 'Unable to change the email right now.'
      if (axios.isAxiosError(error)) {
        const response = error.response?.data as { error?: { message?: string; meta?: unknown } }
        errorMessage = response?.error?.message ?? errorMessage
        updatePendingWithMeta(response?.error?.meta as Record<string, unknown> | undefined)
      }
      setChangeError(errorMessage)
      setChangeSuccess(null)
      setChangeEmailTurnstileToken(null)
      setChangeEmailTurnstileReset((value) => value + 1)
      toast.error(errorMessage)
    },
  })

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupSetPassword })
  }, [navigate])

  useEffect(() => {
    if (!resendSuccess) return
    const timer = window.setTimeout(() => setResendSuccess(null), 5000)
    return () => window.clearTimeout(timer)
  }, [resendSuccess])

  useEffect(() => {
    if (!editDetailsSuccess) return
    const timer = window.setTimeout(() => setEditDetailsSuccess(null), 5000)
    return () => window.clearTimeout(timer)
  }, [editDetailsSuccess])

  const canVerify = useMemo(() => otp.replace(/[^0-9]/g, '').length === 6, [otp])
  const shouldRenderVerifyTurnstile = shouldShowTurnstile && canVerify
  const shouldRenderResumeTurnstile =
    shouldShowTurnstile && resumeIdentifier.trim().length > 0 && resumePassword.length > 0

  const pendingData = pendingQuery.data
  const email = pendingData?.email ?? 'your email'
  const isChangeEmailDuplicate = isSameChangeEmail(email, changeEmail)
  const isChangeEmailPasswordTooShort =
    changeEmailPassword.trim().length > 0 &&
    changeEmailPassword.trim().length < CHANGE_EMAIL_PASSWORD_MIN_LENGTH
  const canAttemptChangeEmail = shouldShowChangeEmailTurnstile(
    email,
    changeEmail,
    changeEmailPassword,
  )
  const shouldRenderChangeEmailTurnstile = shouldShowTurnstile && canAttemptChangeEmail
  const isLoading = pendingQuery.isLoading
  const isReady = Boolean(pendingData) || resumeMutation.isSuccess
  const pendingError = pendingQuery.error
  const resumeRequired =
    !resumeMutation.isSuccess &&
    axios.isAxiosError(pendingError) &&
    pendingError.response?.status === 401
  const pendingLoadError =
    pendingQuery.isError && !resumeRequired ? 'Unable to load verification details.' : null
  const hasUnsavedProgress = pendingQuery.isLoading || Boolean(pendingData)

  const shouldBlockNavigation = useCallback<ShouldBlockFn>(
    ({ next }) => !next.pathname.startsWith('/signup/university'),
    [],
  )

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedProgress,
    enableBlocker: true,
    shouldBlockFn: shouldBlockNavigation,
  })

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

  const editPrograms =
    pendingProgramsQuery.data?.programs ?? pendingDetailsQuery.data?.programs ?? []

  const canSaveEditedDetails = useMemo(() => {
    if (!pendingDetailsQuery.data) return false
    const normalizedSchoolId = editSchoolId.trim()
    if (normalizedSchoolId.length === 0 || !SCHOOL_ID_PATTERN.test(normalizedSchoolId)) return false
    const normalizedFirstName = editFirstName.trim()
    if (
      normalizedFirstName.length === 0 ||
      normalizedFirstName.length > 50 ||
      !NAME_PATTERN.test(normalizedFirstName)
    ) {
      return false
    }
    const normalizedLastName = editLastName.trim()
    if (
      normalizedLastName.length === 0 ||
      normalizedLastName.length > 50 ||
      !NAME_PATTERN.test(normalizedLastName)
    ) {
      return false
    }
    if (typeof editDepartmentId !== 'number') return false
    if (editIsStudent && typeof editProgramId !== 'number') return false
    if (updatePendingDetailsMutation.isPending) return false
    return true
  }, [
    editDepartmentId,
    editFirstName,
    editIsStudent,
    editLastName,
    editProgramId,
    editSchoolId,
    pendingDetailsQuery.data,
    updatePendingDetailsMutation.isPending,
  ])

  const editSchoolIdError =
    editFieldErrors.schoolId ??
    (editSchoolId.trim().length > 0 && !SCHOOL_ID_PATTERN.test(editSchoolId.trim())
      ? 'University/School ID must contain letters and numbers only.'
      : null)
  const editFirstNameError =
    editFieldErrors.firstName ??
    (editFirstName.trim().length > 0 &&
    (editFirstName.trim().length > 50 || !NAME_PATTERN.test(editFirstName.trim()))
      ? 'First Name must contain letters only (1–50 characters).'
      : null)
  const editLastNameError =
    editFieldErrors.lastName ??
    (editLastName.trim().length > 0 &&
    (editLastName.trim().length > 50 || !NAME_PATTERN.test(editLastName.trim()))
      ? 'Last Name must contain letters only (1–50 characters).'
      : null)
  const editUsernameError = editFieldErrors.username ?? null

  useEffect(() => {
    if (!editDetailsDialogOpen) return
    if (!pendingDetailsQuery.data) return
    const details = pendingDetailsQuery.data
    setEditDetailsError(null)
    setEditFieldErrors({})
    setEditSchoolId(details.schoolId)
    setEditFirstName(details.firstName)
    setEditLastName(details.lastName)
    setEditDepartmentId(details.departmentId)
    setEditProgramId(typeof details.programId === 'number' ? details.programId : '')
  }, [editDetailsDialogOpen, pendingDetailsQuery.data])

  useEffect(() => {
    if (!changeEmailDialogOpen) return
    setChangeEmail('')
    setChangeEmailPassword('')
    setChangeError(null)
    setChangeSuccess(null)
    setChangeEmailTurnstileToken(null)
    setChangeEmailTurnstileReset((value) => value + 1)
  }, [changeEmailDialogOpen])

  useEffect(() => {
    if (shouldRenderChangeEmailTurnstile) return
    if (changeEmailTurnstileToken !== null) {
      setChangeEmailTurnstileToken(null)
      setChangeEmailTurnstileReset((value) => value + 1)
    }
  }, [changeEmailTurnstileToken, shouldRenderChangeEmailTurnstile])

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
              {shouldRenderResumeTurnstile ? (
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
                  (shouldRenderResumeTurnstile && !resumeTurnstileToken)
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

            {shouldRenderVerifyTurnstile ? (
              <div className="space-y-2 rounded-2xl border border-border bg-muted/30 p-4">
                <p className="text-center text-sm text-muted-foreground">
                  Complete the verification challenge to verify and activate your account.
                </p>
                {SITE_KEY ? (
                  <div className="flex justify-center">
                    <CaptchaTurnstile
                      siteKey={SITE_KEY}
                      onVerify={setVerifyTurnstileToken}
                      onExpire={() => setVerifyTurnstileToken(null)}
                      resetSignal={verifyTurnstileReset}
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
              type="button"
              size="lg"
              className="w-full"
              disabled={
                !canVerify ||
                verifyMutation.isPending ||
                !isReady ||
                verifyLockedRemaining > 0 ||
                (shouldShowTurnstile && !verifyTurnstileToken)
              }
              onClick={() =>
                verifyMutation.mutate({
                  code: otp,
                  verificationToken: shouldShowTurnstile
                    ? (verifyTurnstileToken ?? undefined)
                    : undefined,
                })
              }
            >
              {verifyMutation.isPending ? 'Verifying...' : 'Verify Code'}
            </Button>

            <div className="space-y-4 rounded-2xl border border-border bg-muted/30 p-4">
              <div className="space-y-3 text-center">
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={
                    resendMutation.isPending ||
                    resendLockedRemaining > 0 ||
                    resendCooldownRemaining > 0 ||
                    !isReady
                  }
                  onClick={() => {
                    setResendError(null)
                    setResendSuccess(null)
                    resendMutation.mutate({})
                  }}
                >
                  {resendMutation.isPending ? 'Resending...' : 'Resend Code'}
                </Button>
                <p className="text-xs text-muted-foreground">{resendLabel}</p>
                <div className="min-h-4">
                  {resendSuccess ? (
                    <p
                      className="text-xs text-primary"
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      {resendSuccess}
                    </p>
                  ) : null}
                </div>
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

            {editDetailsSuccess ? (
              <p
                className="text-center text-xs font-medium text-primary"
                role="status"
                aria-live="polite"
              >
                {editDetailsSuccess}
              </p>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-2">
              <Dialog open={changeEmailDialogOpen} onOpenChange={setChangeEmailDialogOpen}>
                <DialogTrigger asChild>
                  <Button type="button" variant="outline" className="w-full">
                    Change email address
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Change email address</DialogTitle>
                    <DialogDescription>
                      Enter your correct email address. We will send a new verification code to this
                      address to complete your account setup.
                    </DialogDescription>
                  </DialogHeader>

                  <div className="space-y-2">
                    <label htmlFor="change-email" className="text-sm font-medium text-foreground">
                      New email address
                    </label>
                    <Input
                      id="change-email"
                      value={changeEmail}
                      onChange={(event) => {
                        setChangeEmail(event.target.value)
                        setChangeError(null)
                        setChangeSuccess(null)
                      }}
                      type="email"
                      autoComplete="email"
                      placeholder={email}
                      className="placeholder:text-muted-foreground"
                    />
                    {emailChangeLabel ? (
                      <p className="text-xs text-muted-foreground">{emailChangeLabel}</p>
                    ) : null}
                    {isChangeEmailDuplicate ? (
                      <p className="text-xs text-destructive" role="status" aria-live="polite">
                        New email must be different from your current email.
                      </p>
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
                      <p
                        className="text-xs font-medium text-primary"
                        role="status"
                        aria-live="polite"
                      >
                        {changeSuccess}
                      </p>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <label
                      htmlFor="change-email-password"
                      className="text-sm font-medium text-foreground"
                    >
                      Current signup password
                    </label>
                    <Input
                      id="change-email-password"
                      type="password"
                      value={changeEmailPassword}
                      onChange={(event) => {
                        setChangeEmailPassword(event.target.value)
                        setChangeError(null)
                      }}
                      autoComplete="current-password"
                      placeholder="Enter the password you set earlier"
                      sensitive
                    />
                    {isChangeEmailPasswordTooShort ? (
                      <p className="text-xs text-muted-foreground">
                        Enter at least {CHANGE_EMAIL_PASSWORD_MIN_LENGTH} characters so we can show
                        the verification challenge.
                      </p>
                    ) : null}
                  </div>

                  {shouldRenderChangeEmailTurnstile ? (
                    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
                      <p className="text-sm text-muted-foreground">
                        Complete the verification challenge to change your email address.
                      </p>
                      {SITE_KEY ? (
                        <div className="flex justify-center">
                          <CaptchaTurnstile
                            siteKey={SITE_KEY}
                            onVerify={setChangeEmailTurnstileToken}
                            onExpire={() => setChangeEmailTurnstileToken(null)}
                            resetSignal={changeEmailTurnstileReset}
                          />
                        </div>
                      ) : (
                        <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                          Verification is temporarily unavailable. Please try again later.
                        </p>
                      )}
                    </div>
                  ) : null}

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setChangeEmailDialogOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      disabled={
                        !changeEmail.trim() ||
                        changeEmailPassword.trim().length < CHANGE_EMAIL_PASSWORD_MIN_LENGTH ||
                        !canAttemptChangeEmail ||
                        emailChangeLockedRemaining > 0 ||
                        changeEmailMutation.isPending ||
                        !isReady ||
                        (shouldRenderChangeEmailTurnstile && !changeEmailTurnstileToken)
                      }
                      onClick={() =>
                        changeEmailMutation.mutate({
                          oldEmail: email,
                          newEmail: changeEmail.trim(),
                          password: changeEmailPassword,
                          verificationToken: shouldShowTurnstile
                            ? (changeEmailTurnstileToken ?? undefined)
                            : undefined,
                        })
                      }
                    >
                      {changeEmailMutation.isPending ? 'Updating...' : 'Update email'}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Dialog open={editDetailsDialogOpen} onOpenChange={setEditDetailsDialogOpen}>
                <DialogTrigger asChild>
                  <Button type="button" variant="outline" className="w-full">
                    Edit account details
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Edit account details</DialogTitle>
                    <DialogDescription>
                      Update your information below. This may require re-verification.
                    </DialogDescription>
                  </DialogHeader>

                  {pendingDetailsQuery.isLoading ? (
                    <p className="text-sm text-muted-foreground">Loading details…</p>
                  ) : pendingDetailsQuery.isError ? (
                    <p className="text-sm text-destructive" role="status" aria-live="polite">
                      Unable to load account details.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label
                          htmlFor="edit-school-id"
                          className="text-sm font-medium text-foreground"
                        >
                          University/School ID
                        </label>
                        <Input
                          id="edit-school-id"
                          value={editSchoolId}
                          onChange={(event) => {
                            setEditSchoolId(event.target.value)
                            setEditFieldErrors((current) => ({
                              ...current,
                              schoolId: undefined,
                              username: undefined,
                            }))
                            setEditDetailsError(null)
                          }}
                          inputMode="text"
                        />
                        {editSchoolIdError ? (
                          <p
                            className="auth-error-in text-sm text-destructive"
                            role="status"
                            aria-live="polite"
                          >
                            {editSchoolIdError}
                          </p>
                        ) : null}
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <label
                            htmlFor="edit-first-name"
                            className="text-sm font-medium text-foreground"
                          >
                            First Name
                          </label>
                          <Input
                            id="edit-first-name"
                            value={editFirstName}
                            onChange={(event) => {
                              setEditFirstName(event.target.value)
                              setEditFieldErrors((current) => ({
                                ...current,
                                firstName: undefined,
                              }))
                              setEditDetailsError(null)
                            }}
                            autoComplete="given-name"
                          />
                          {editFirstNameError ? (
                            <p
                              className="auth-error-in text-sm text-destructive"
                              role="status"
                              aria-live="polite"
                            >
                              {editFirstNameError}
                            </p>
                          ) : null}
                        </div>
                        <div className="space-y-2">
                          <label
                            htmlFor="edit-last-name"
                            className="text-sm font-medium text-foreground"
                          >
                            Last Name
                          </label>
                          <Input
                            id="edit-last-name"
                            value={editLastName}
                            onChange={(event) => {
                              setEditLastName(event.target.value)
                              setEditFieldErrors((current) => ({
                                ...current,
                                lastName: undefined,
                              }))
                              setEditDetailsError(null)
                            }}
                            autoComplete="family-name"
                          />
                          {editLastNameError ? (
                            <p
                              className="auth-error-in text-sm text-destructive"
                              role="status"
                              aria-live="polite"
                            >
                              {editLastNameError}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="edit-username"
                          className="text-sm font-medium text-foreground"
                        >
                          Username
                        </label>
                        <Input
                          id="edit-username"
                          value={editUsername}
                          readOnly
                          aria-readonly="true"
                          autoComplete="username"
                        />
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          This username is automatically generated from your University/School ID
                          and cannot be edited.
                        </p>
                        {editUsernameError ? (
                          <p
                            className="auth-error-in text-sm text-destructive"
                            role="status"
                            aria-live="polite"
                          >
                            {editUsernameError}
                          </p>
                        ) : null}
                      </div>

                      <div
                        className={`grid gap-4 ${editIsStudent ? 'sm:grid-cols-2' : 'sm:grid-cols-1'}`}
                      >
                        <div className="space-y-2">
                          <label
                            htmlFor="edit-department"
                            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                          >
                            Department
                          </label>
                          <select
                            id="edit-department"
                            className="w-full cursor-pointer rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                            value={editDepartmentId}
                            onChange={(event) => {
                              const value = event.target.value
                              setEditDepartmentId(value ? Number(value) : '')
                              setEditProgramId('')
                              setEditDetailsError(null)
                            }}
                          >
                            <option value="">Select department</option>
                            {(pendingDetailsQuery.data?.departments ?? []).map((department) => (
                              <option key={department.id} value={department.id}>
                                {department.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {editIsStudent ? (
                          <div className="space-y-2">
                            <label
                              htmlFor="edit-program"
                              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                            >
                              Program
                            </label>
                            <select
                              id="edit-program"
                              className="w-full cursor-pointer rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
                              value={editProgramId}
                              onChange={(event) => {
                                setEditProgramId(
                                  event.target.value ? Number(event.target.value) : '',
                                )
                                setEditDetailsError(null)
                              }}
                              disabled={
                                typeof editDepartmentId !== 'number' ||
                                pendingProgramsQuery.isLoading
                              }
                            >
                              <option value="">Select program</option>
                              {editPrograms.map((program) => (
                                <option key={program.id} value={program.id}>
                                  {program.programCode} · {program.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : null}
                      </div>

                      {editIsStudent && pendingProgramsQuery.isError ? (
                        <p
                          className="auth-error-in text-sm text-destructive"
                          role="status"
                          aria-live="polite"
                        >
                          Unable to load programs. Please try again.
                        </p>
                      ) : null}

                      {editDetailsError ? (
                        <p
                          className="auth-error-in text-sm text-destructive"
                          role="status"
                          aria-live="polite"
                        >
                          {editDetailsError}
                        </p>
                      ) : null}
                    </div>
                  )}

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditDetailsError(null)
                        setEditDetailsDialogOpen(false)
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      disabled={!canSaveEditedDetails}
                      onClick={() => {
                        if (typeof editDepartmentId !== 'number') return
                        updatePendingDetailsMutation.mutate({
                          schoolId: editSchoolId.trim(),
                          firstName: editFirstName.trim(),
                          lastName: editLastName.trim(),
                          departmentId: editDepartmentId,
                          programId: editIsStudent
                            ? typeof editProgramId === 'number'
                              ? editProgramId
                              : null
                            : null,
                        })
                      }}
                    >
                      {updatePendingDetailsMutation.isPending ? 'Saving...' : 'Save Changes'}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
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

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes <= 0) {
    return `${seconds}s`
  }
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`
}
