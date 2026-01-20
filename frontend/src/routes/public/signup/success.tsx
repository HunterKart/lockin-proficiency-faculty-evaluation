import type { JSX } from 'react'
import { useEffect, useState } from 'react'

import { Check } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { resetManualSignupDraft } from '@/lib/manual-signup/draft'
import { publicPaths } from '@/routes/paths'

export default function SignupSuccessRoute(): JSX.Element {
  const navigate = useNavigate()
  const [countdown, setCountdown] = useState<number | null>(5)

  useEffect(() => {
    resetManualSignupDraft()
    if (import.meta.env.TEST) return
    if (countdown === null) return
    if (countdown <= 0) {
      navigate({ to: publicPaths.login, replace: true })
      return
    }
    const id = window.setTimeout(() => setCountdown((v) => (v === null ? null : v - 1)), 1000)
    return () => window.clearTimeout(id)
  }, [countdown, navigate])

  return (
    <AuthShell className="max-w-2xl">
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-10 text-center shadow-sm sm:px-8 sm:py-14">
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-primary/10">
          <Check className="h-12 w-12 text-primary" aria-hidden />
        </div>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Account Created!
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          Your account setup is complete. You may now access Proficiency.
        </p>

        <div className="mt-8 space-y-3">
          <Button size="lg" className="w-full" onClick={() => navigate({ to: publicPaths.login })}>
            Go to Login
          </Button>
          {countdown !== null && !import.meta.env.TEST ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Redirecting you to login in {countdown} second{countdown === 1 ? '' : 's'}.
            </p>
          ) : null}
        </div>
      </div>
    </AuthShell>
  )
}
