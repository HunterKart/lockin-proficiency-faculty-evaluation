import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import { resetPassword } from '@/api/auth'
import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

const TOKEN_ERROR_MESSAGE =
  'This reset link is invalid, expired, or was already used. Please send a new request to reset and change your password.'
const GENERIC_ERROR_MESSAGE = 'We could not update the password right now. Please try again.'
const POLICY_ERROR_MESSAGE = 'Password must meet all requirements.'

type PasswordRequirement = {
  id: string
  label: string
  met: boolean
}

function deriveRequirements(password: string): PasswordRequirement[] {
  const hasLetter = /[A-Za-z]/.test(password)
  const hasNumber = /[0-9]/.test(password)
  const hasSymbol = /[^A-Za-z0-9]/.test(password)
  const withinLength = password.length >= 8 && password.length <= 16

  return [
    { id: 'length', label: '8 to 16 characters', met: withinLength },
    { id: 'letter', label: 'At least one letter', met: hasLetter },
    { id: 'number', label: 'At least one number', met: hasNumber },
    { id: 'symbol', label: 'At least one symbol', met: hasSymbol },
  ]
}

export default function ResetPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const { location } = useRouterState()
  const token = useMemo(() => {
    const search = location.search
    if (typeof search === 'string') {
      const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
      return params.get('token') ?? ''
    }
    const value = (search as Record<string, unknown> | undefined)?.token
    return typeof value === 'string' ? value : ''
  }, [location.search])
  const tokenMissing = token.length === 0

  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const requirements = useMemo(() => deriveRequirements(password), [password])
  const meetsPolicy = requirements.every((requirement) => requirement.met)

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) => {
    setPassword(event.target.value)
    setErrorMessage(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || tokenMissing) return

    if (!meetsPolicy) {
      setErrorMessage(POLICY_ERROR_MESSAGE)
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      await resetPassword({ token, password })
      navigate({
        to: publicPaths.login,
        replace: true,
        search: (prev) => ({ ...prev, resetSuccess: '1' }),
      })
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error) {
        const status = Number((error as { status: number }).status)
        if (status === 400) {
          setErrorMessage(TOKEN_ERROR_MESSAGE)
        } else {
          setErrorMessage(GENERIC_ERROR_MESSAGE)
        }
      } else {
        setErrorMessage(GENERIC_ERROR_MESSAGE)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  if (tokenMissing) {
    return (
      <AuthShell
        className="max-w-md"
        backLink={{ label: 'Back to Forgot Password', to: publicPaths.forgotPassword }}
      >
        <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Reset Password</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            The reset link is invalid or has expired. Request a new email to continue.
          </p>
          <Button
            type="button"
            className="mt-6 w-full"
            onClick={() => navigate({ to: publicPaths.forgotPassword })}
          >
            Request new reset link
          </Button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      className="max-w-md"
      backLink={{ label: 'Back to Log in', onClick: () => navigate({ to: publicPaths.login }) }}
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
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              placeholder="Create a secure password"
              value={password}
              onChange={handlePasswordChange}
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
            {errorMessage ? (
              <p className="text-sm text-destructive" role="alert">
                {errorMessage}
              </p>
            ) : null}
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            Reset password
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
