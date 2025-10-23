import type { JSX } from 'react'
import { useCallback, useState } from 'react'

import { Link, useNavigate, useRouterState } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

const sampleUniversities = [
  'Northbridge University',
  'Lakeside Institute of Technology',
  'Cascade State University',
]

export default function SignUpUniversityRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()
  const [query, setQuery] = useState('')

  const origin =
    (routerState.location.state as { from?: string } | undefined)?.from ?? publicPaths.signup
  const backLabel = origin === publicPaths.login ? 'Back to Log in' : 'Back to Sign up'

  const handleBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return
    }
    navigate({ to: origin })
  }, [navigate, origin])

  return (
    <AuthShell
      className="max-w-3xl"
      backLink={{ label: backLabel, onClick: handleBack }}
    >
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
          Step 1 of 2
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Select your university
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Locate your institution using this illustrative search. Individual onboarding will open
          soon—this preview shows how the lookup will behave.
        </p>

        <form className="mt-6 space-y-6" aria-label="Select your university">
          <div className="space-y-2">
            <label htmlFor="university-query" className="text-sm font-medium text-foreground">
              Search
            </label>
            <Input
              id="university-query"
              placeholder="Search for your university"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <span className="text-sm font-medium text-foreground">Illustrative results</span>
            <ul className="space-y-2 rounded-xl border border-dashed border-border/60 bg-muted/20 p-4 text-sm text-muted-foreground">
              {sampleUniversities.map((name) => (
                <li key={name} className="flex items-center justify-between gap-3">
                  <span>{name}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setQuery(name)}>
                    Choose
                  </Button>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              size="lg"
              className="w-full sm:w-auto"
              onClick={() =>
                navigate({
                  to: publicPaths.signupUniversityRegister,
                  state: { from: origin },
                })
              }
            >
              Continue
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() =>
                navigate({
                  to: publicPaths.signupUniversityMissing,
                  state: { from: origin },
                })
              }
            >
              Your university isn’t here?
            </Button>
          </div>
        </form>

        <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
          Need help registering your campus?{' '}
          <Link
            to={publicPaths.contact}
            preload="intent"
            className="font-semibold text-primary hover:text-primary/90"
          >
            Contact us
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}
