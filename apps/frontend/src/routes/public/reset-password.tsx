import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import { resetPassword, validateResetPasswordToken } from '@/api/auth'
import { confirmPendingManualSignupPasswordReset } from '@/api/manual-signup'
import { requirementsList } from '@/lib/password-policy'
import { parseApiError } from '@/lib/api-error'
import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { publicPaths } from '@/routes/paths'

const TOKEN_ERROR_MESSAGE =
  'This reset link is invalid, expired, or was already used. Please send a new request to reset and change your password.'
const TOKEN_INVALID_VIEW_MESSAGE =
  "We couldn't verify this reset link. It may be expired, already used, or invalid. Request a fresh email to continue."
const TOKEN_ERROR_VIEW_MESSAGE =
  "We couldn't verify this reset link right now. You can request a new email or return to Log in."
const TOKEN_MISSING_VIEW_MESSAGE =
  'This reset link is incomplete. Request a new email to start over.'
const TOKEN_CHECKING_MESSAGE = "Hang tight, we're verifying your reset link."
const GENERIC_ERROR_MESSAGE = 'We could not update the password right now. Please try again.'
const POLICY_ERROR_MESSAGE = 'Password must meet all requirements.'
const CONFIRM_ERROR_MESSAGE = 'Passwords do not match.'
const CONFIRM_REQUIRED_MESSAGE = 'Confirm your new password to continue.'
const TOKEN_ERROR_CODES = new Set(['AUTH_NEUTRAL', 'PENDING_PASSWORD_RESET_INVALID'])
const PASSWORD_ERROR_CODES = new Set([
  'RESET_PASSWORD_REUSED',
  'RESET_PASSWORD_INVALID',
  'PASSWORD_INVALID',
])

function getConfirmError(password: string, confirm: string): string | null {
  if (!confirm) return null
  return password === confirm ? null : CONFIRM_ERROR_MESSAGE
}

// derive requirements using shared password policy (8 to 25 characters)

export default function ResetPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const { location } = useRouterState()
  const token = useMemo(() => {
    const search: unknown = location.search
    if (typeof search === 'string') {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      return params.get('token') ?? ''
    }
    const value = (search as Record<string, unknown> | undefined)?.token
    return typeof value === 'string' ? value : ''
  }, [location.search])
  const flow = useMemo(() => {
    const search: unknown = location.search
    if (typeof search === 'string') {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      return params.get('flow') ?? ''
    }
    const value = (search as Record<string, unknown> | undefined)?.flow
    return typeof value === 'string' ? value : ''
  }, [location.search])
  const isManualSignupFlow = flow === 'manual-signup-pending'
  const tokenMissing = token.length === 0

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formErrorMessage, setFormErrorMessage] = useState<string | null>(null)
  const [confirmErrorMessage, setConfirmErrorMessage] = useState<string | null>(null)
  const [tokenState, setTokenState] = useState<
    | { status: 'missing' }
    | { status: 'checking' }
    | { status: 'valid' }
    | { status: 'invalid'; reason: 'invalid' | 'error' }
  >(() => {
    if (tokenMissing) return { status: 'missing' }
    if (token.length === 0) return { status: 'missing' }
    return { status: 'checking' }
  })

  const requirements = useMemo(() => requirementsList(password), [password])
  const meetsPolicy = requirements.every((requirement) => requirement.met)

  useEffect(() => {
    let cancelled = false

    if (tokenMissing) {
      setTokenState({ status: 'missing' })
      return () => {
        cancelled = true
      }
    }

    if (token.length === 0) {
      setTokenState({ status: 'missing' })
      return () => {
        cancelled = true
      }
    }

    if (isManualSignupFlow) {
      setTokenState({ status: 'valid' })
    } else {
      setTokenState({ status: 'checking' })
      ;(async () => {
        try {
          await validateResetPasswordToken({ token })
          if (!cancelled) {
            setTokenState({ status: 'valid' })
          }
        } catch (error) {
          if (cancelled) return
          if (typeof error === 'object' && error !== null && 'status' in error) {
            const status = Number((error as { status: number }).status)
            if (status === 400) {
              setTokenState({ status: 'invalid', reason: 'invalid' })
              return
            }
          }
          setTokenState({ status: 'invalid', reason: 'error' })
        }
      })()
    }

    return () => {
      cancelled = true
    }
  }, [isManualSignupFlow, token, tokenMissing])

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextPassword = event.target.value
    setPassword(nextPassword)
    setFormErrorMessage(null)
    setConfirmErrorMessage(getConfirmError(nextPassword, confirmPassword))
  }

  const handleConfirmPasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextConfirm = event.target.value
    setConfirmPassword(nextConfirm)
    setFormErrorMessage(null)
    setConfirmErrorMessage(getConfirmError(password, nextConfirm))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || tokenState.status !== 'valid') return

    if (!meetsPolicy) {
      setFormErrorMessage(POLICY_ERROR_MESSAGE)
      return
    }

    if (!confirmPassword) {
      setConfirmErrorMessage(null)
      setFormErrorMessage(CONFIRM_REQUIRED_MESSAGE)
      return
    }

    const mismatchMessage = getConfirmError(password, confirmPassword)
    if (mismatchMessage) {
      setConfirmErrorMessage(mismatchMessage)
      return
    }

    setIsSubmitting(true)
    setFormErrorMessage(null)

    try {
      if (isManualSignupFlow) {
        await confirmPendingManualSignupPasswordReset({
          token,
          newPassword: password,
          confirmPassword,
        })
        navigate({ to: publicPaths.signupEmailVerification, replace: true })
      } else {
        await resetPassword({ token, password })
        navigate({
          to: publicPaths.login,
          replace: true,
          search: (prev) => ({ ...prev, resetSuccess: '1' }),
        })
      }
    } catch (error) {
      const parsedError = parseApiError(error)
      const status =
        typeof error === 'object' && error !== null && 'status' in error
          ? Number((error as { status: number }).status)
          : null

      if (parsedError.code && PASSWORD_ERROR_CODES.has(parsedError.code) && parsedError.message) {
        setFormErrorMessage(parsedError.message)
      } else if (parsedError.code && TOKEN_ERROR_CODES.has(parsedError.code)) {
        setFormErrorMessage(TOKEN_ERROR_MESSAGE)
      } else if (status === 400 && parsedError.message) {
        setFormErrorMessage(parsedError.message)
      } else if (status === 400) {
        setFormErrorMessage(TOKEN_ERROR_MESSAGE)
      } else {
        setFormErrorMessage(GENERIC_ERROR_MESSAGE)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (tokenState.status !== 'valid') {
    let message: string
    let disableActions = false

    if (tokenState.status === 'missing') {
      message = TOKEN_MISSING_VIEW_MESSAGE
    } else if (tokenState.status === 'checking') {
      message = TOKEN_CHECKING_MESSAGE
      disableActions = true
    } else if (tokenState.status === 'invalid') {
      message =
        tokenState.reason === 'error' ? TOKEN_ERROR_VIEW_MESSAGE : TOKEN_INVALID_VIEW_MESSAGE
    } else {
      message = TOKEN_ERROR_VIEW_MESSAGE
    }

    return (
      <AuthShell
        className="max-w-md"
        backLink={
          isManualSignupFlow
            ? {
                label: 'Back to Email Verification',
                onClick: () => navigate({ to: publicPaths.signupEmailVerification }),
              }
            : { label: 'Back to Log in', onClick: () => navigate({ to: publicPaths.login }) }
        }
      >
        <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Reset Password</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{message}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Use the options below to continue.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              className="w-full sm:flex-1"
              disabled={disableActions}
              onClick={() =>
                navigate({
                  to: publicPaths.forgotPassword,
                  search: isManualSignupFlow ? { flow: 'manual-signup-pending' } : undefined,
                })
              }
            >
              {tokenState.status === 'checking' ? 'Verifying...' : 'Request new reset link'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:flex-1"
              disabled={disableActions}
              onClick={() =>
                navigate({
                  to: isManualSignupFlow ? publicPaths.signupEmailVerification : publicPaths.login,
                })
              }
            >
              {isManualSignupFlow ? 'Return to Email Verification' : 'Return to Log in'}
            </Button>
          </div>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      className="max-w-md"
      backLink={
        isManualSignupFlow
          ? {
              label: 'Back to Email Verification',
              onClick: () => navigate({ to: publicPaths.signupEmailVerification }),
            }
          : { label: 'Back to Log in', onClick: () => navigate({ to: publicPaths.login }) }
      }
    >
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          Choose a New Password
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Create a password that meets the security requirements below. Safety first—even small
          changes help keep your account secure.
        </p>
        <form className="mt-6 space-y-6" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <label htmlFor="reset-password" className="text-sm font-medium text-foreground">
              New Password
            </label>
            <PasswordInput
              id="reset-password"
              sensitive
              autoComplete="new-password"
              placeholder="Create a secure password"
              value={password}
              onChange={handlePasswordChange}
              maxLength={25}
            />
            <ul className="mt-2 space-y-1 text-sm" aria-live="polite">
              {requirements.map((requirement) => (
                <li
                  key={requirement.id}
                  data-testid={`password-requirement-${requirement.id}`}
                  className={requirement.met ? 'text-primary' : 'text-muted-foreground'}
                >
                  {requirement.met ? '[x]' : '[ ]'} {requirement.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <label htmlFor="reset-password-confirm" className="text-sm font-medium text-foreground">
              Confirm New Password
            </label>
            <PasswordInput
              id="reset-password-confirm"
              sensitive
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              value={confirmPassword}
              onChange={handleConfirmPasswordChange}
              maxLength={25}
            />
          </div>
          {confirmErrorMessage ? (
            <p className="auth-error-in text-sm text-destructive" role="alert">
              {confirmErrorMessage}
            </p>
          ) : null}
          {formErrorMessage ? (
            <p className="auth-error-in text-sm text-destructive" role="alert">
              {formErrorMessage}
            </p>
          ) : null}
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            Reset password
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
