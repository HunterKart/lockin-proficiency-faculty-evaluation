import { type JSX } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function SignUpRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <AuthShell className="max-w-5xl">
      <div className="grid w-full gap-10 rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16">
        <div className="flex flex-col justify-center gap-7">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
              Start with Proficiency
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Welcome to the Proficiency onboarding hub
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground sm:max-w-xl">
              Proficiency supports university-level adoption and individual users alike. Choose the
              path that matches your role to bring modern faculty evaluation to your campus.
            </p>
          </div>

          <div className="space-y-6" data-testid="signup-primary-actions">
            <div className="space-y-2">
              <Button
                className="w-full text-base"
                size="lg"
                onClick={() =>
                  navigate({
                    to: publicPaths.signupVerifyInvitation,
                    state: { from: publicPaths.signup },
                  })
                }
              >
                Create University Account
              </Button>
            </div>

            <div className="h-px w-full bg-border" aria-hidden="true" />

            <div className="space-y-2">
              <Button
                className="w-full text-base"
                size="lg"
                variant="outline"
                onClick={() =>
                  navigate({
                    to: publicPaths.signupRegisterUniversity,
                    state: { from: publicPaths.signup },
                  })
                }
              >
                Register my University
              </Button>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-muted-foreground">
            Already have an account?{' '}
            <Link
              to={publicPaths.login}
              preload="intent"
              className="font-semibold text-primary hover:text-primary/90"
            >
              Log in
            </Link>
          </p>
        </div>

        <div className="flex items-center justify-center">
          <div className="flex w-full max-w-sm flex-col items-center gap-6 p-10 sm:p-12">
            <div className="relative flex items-center justify-center">
              <img
                src="/proficiency-logo.svg"
                alt="Proficiency logo"
                className="auth-logo-float h-36 w-auto sm:h-48 lg:h-60"
              />
              <span aria-hidden="true" className="auth-logo-shadow" />
            </div>
            <p className="text-sm font-semibold tracking-[0.28em] text-primary">Proficiency</p>
          </div>
        </div>
      </div>
    </AuthShell>
  )
}
