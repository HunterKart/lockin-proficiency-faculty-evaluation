import type { FormEvent, JSX } from 'react'
import { useCallback, useMemo, useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function SetPasswordRoute(): JSX.Element {
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupAccountDetails })
  }, [navigate])

  const mismatch = confirmPassword.length > 0 && password !== confirmPassword
  const canContinue = useMemo(() => {
    if (password.trim().length === 0) return false
    if (confirmPassword.trim().length === 0) return false
    return password === confirmPassword
  }, [password, confirmPassword])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canContinue) return
    navigate({ to: publicPaths.signupEmailVerification })
  }

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Account Details', onClick: handleBack }}
      stepLabel="Step 3 of 4"
      title="Set Password"
      description="Create a secure password for your account."
    >
      <form className="space-y-6" onSubmit={handleSubmit} aria-label="Set password">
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
          />
          <p className="text-sm leading-relaxed text-muted-foreground">
            8–25 characters, including a letter, a number, and a symbol
          </p>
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
          />
          {mismatch ? <p className="text-sm text-destructive">Passwords do not match.</p> : null}
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={!canContinue}>
          Create Account
        </Button>
      </form>
    </UniversitySignupShell>
  )
}
