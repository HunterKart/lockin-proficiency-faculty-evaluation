import type { JSX } from 'react'
import { useCallback } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function UniversityMissingRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()
  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ?? publicPaths.signup

  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: publicPaths.signupVerifyInvitation, state: { from: origin } })
  }, [navigate, origin])

  return (
    <AuthShell className="max-w-3xl" backLink={{ label: 'Back to Step 1', onClick: handleBack }}>
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
          Can’t find your university?
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Let’s figure out what’s happening
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          There are a few reasons your campus might not appear yet. We’ll help you get connected.
        </p>
        <ul className="mt-6 list-disc space-y-3 pl-5 text-base leading-relaxed text-muted-foreground">
          <li>The university may not be registered with Proficiency yet.</li>
          <li>It could still be under setup or partnership review.</li>
          <li>If it should appear but doesn’t, the system may be experiencing an issue.</li>
        </ul>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() =>
              navigate({
                to: publicPaths.contact,
                search: { returnTo: publicPaths.signupVerifyInvitation },
              })
            }
          >
            Contact us
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() =>
              navigate({ to: publicPaths.signupVerifyInvitation, state: { from: origin } })
            }
          >
            Return to Sign up
          </Button>
        </div>
      </div>
    </AuthShell>
  )
}
