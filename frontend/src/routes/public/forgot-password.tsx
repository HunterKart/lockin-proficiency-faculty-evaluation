import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { requestPasswordReset } from '@/api/auth'
import { AuthFormShell } from '@/components/layout/AuthFormShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

const SUCCESS_MESSAGE = 'If the email is registered, you will receive reset instructions shortly.'
const RATE_LIMIT_MESSAGE = 'Too many requests. Please wait a moment before trying again.'
const GENERIC_ERROR_MESSAGE = 'We could not send reset instructions right now. Please try again.'

export default function ForgotPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) => {
    setEmail(event.target.value)
    setErrorMessage(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setErrorMessage('Email is required.')
      setStatusMessage(null)
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      await requestPasswordReset({ email: trimmedEmail })
      setStatusMessage(SUCCESS_MESSAGE)
    } catch (error) {
      setStatusMessage(SUCCESS_MESSAGE)

      if (typeof error === 'object' && error !== null && 'status' in error) {
        const status = Number((error as { status: number }).status)
        if (status === 429) {
          setErrorMessage(RATE_LIMIT_MESSAGE)
          return
        }
      }

      setErrorMessage(GENERIC_ERROR_MESSAGE)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthFormShell
      className="max-w-md"
      backLink={{ label: 'Back to Log in', onClick: () => navigate({ to: publicPaths.login }) }}
    >
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Forgot Password</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Enter the email address associated with your account. If it matches our records, we will
          send a secure link to choose a new password.
        </p>
        <form className="mt-6 space-y-6" onSubmit={handleSubmit} noValidate>
          <div className="space-y-2">
            <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
              Email
            </label>
            <Input
              id="forgot-email"
              type="email"
              placeholder="you@example.edu"
              autoComplete="email"
              value={email}
              onChange={handleEmailChange}
            />
            {errorMessage ? (
              <p className="text-sm text-destructive" role="alert">
                {errorMessage}
              </p>
            ) : null}
          </div>
          <div className="space-y-3">
            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              Send reset instructions
            </Button>
            {statusMessage ? (
              <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
                {statusMessage}
              </p>
            ) : null}
          </div>
        </form>
      </div>
    </AuthFormShell>
  )
}
