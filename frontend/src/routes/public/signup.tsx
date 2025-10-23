import type { JSX } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function SignUpRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <main className="py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <Link
          to={publicPaths.home}
          preload="intent"
          className="mb-6 inline-flex items-center text-sm font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          ← Back to Home
        </Link>
        <div className="grid gap-10 rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16">
          <div className="flex flex-col justify-center gap-7">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
                Start with Proficiency
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                Welcome to the Proficiency onboarding hub
              </h1>
              <p className="text-base leading-relaxed text-muted-foreground sm:max-w-xl">
                Proficiency supports university-level adoption and individual users alike. Choose
                the path that matches your role to bring modern faculty evaluation to your campus.
              </p>
            </div>

            <div className="space-y-6" data-testid="signup-primary-actions">
              <div className="space-y-2">
                <Button
                  className="w-full text-base"
                  size="lg"
                  onClick={() => navigate({ to: publicPaths.signupRegisterUniversity })}
                >
                  Register a University
                </Button>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Bring Proficiency to your institution.
                </p>
              </div>

              <div className="space-y-2">
                <Button
                  className="w-full text-base"
                  size="lg"
                  variant="outline"
                  onClick={() => navigate({ to: publicPaths.signupUniversity })}
                >
                  Sign up with Your University
                </Button>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Your university already uses Proficiency? Create your account here.
                </p>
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
            <div className="relative flex w-full max-w-sm items-center justify-center rounded-2xl border border-border bg-muted/40 p-8 shadow-inner sm:p-12">
              <div className="absolute inset-x-6 top-6 flex items-center justify-between rounded-full border border-border bg-background px-4 py-2 text-xs font-medium text-muted-foreground">
                <span>Faculty excellence</span>
                <span>Proficiency</span>
              </div>
              <img
                src="/proficiency-logo.svg"
                alt="Proficiency logo"
                className="mt-16 h-40 w-auto sm:h-48"
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
