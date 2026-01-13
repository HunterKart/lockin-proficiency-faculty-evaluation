import type { FormEvent, JSX } from 'react'
import { useCallback, useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { UniversitySignupShell } from '@/components/layout/UniversitySignupShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function AccountDetailsRoute(): JSX.Element {
  const navigate = useNavigate()

  const [universityId, setUniversityId] = useState('')
  const [email, setEmail] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')

  const handleBack = useCallback(() => {
    navigate({ to: publicPaths.signupVerifyInvitation })
  }, [navigate])

  const canContinue =
    universityId.trim().length > 0 &&
    email.trim().length > 0 &&
    firstName.trim().length > 0 &&
    lastName.trim().length > 0

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canContinue) return
    navigate({ to: publicPaths.signupSetPassword })
  }

  return (
    <UniversitySignupShell
      className="max-w-3xl"
      backLink={{ label: 'Back to Verify Invitation', onClick: handleBack }}
      stepLabel="Step 2 of 4"
      title="Account Details"
      description="This information is required to verify and complete your account activation."
    >
      <form className="space-y-6" onSubmit={handleSubmit} aria-label="Account details">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Role
            </label>
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              Student
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Department
            </label>
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              College of Computer Studies
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Program
            </label>
            <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              BSIT
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="university-id" className="text-sm font-medium text-foreground">
            University ID
          </label>
          <Input
            id="university-id"
            value={universityId}
            onChange={(event) => setUniversityId(event.target.value)}
            placeholder="000000000"
            inputMode="numeric"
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
            placeholder="account@gmail.com"
            type="email"
            autoComplete="email"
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
              placeholder="John"
              autoComplete="given-name"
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
              placeholder="Doe"
              autoComplete="family-name"
            />
          </div>
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={!canContinue}>
          Continue
        </Button>
      </form>
    </UniversitySignupShell>
  )
}
