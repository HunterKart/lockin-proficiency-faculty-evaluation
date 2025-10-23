import type { JSX } from 'react'
import { useState } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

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
  const [query, setQuery] = useState('')

  return (
    <main className="py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center justify-between text-sm text-muted-foreground">
          <Link
            to={publicPaths.home}
            preload="intent"
            className="font-medium transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ← Back to Home
          </Link>
          <Link
            to={publicPaths.signup}
            preload="intent"
            className="transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Back to Sign up
          </Link>
        </div>

        <div className="rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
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
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setQuery(name)}
                    >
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
                onClick={() => navigate({ to: publicPaths.signupUniversityRegister })}
              >
                Continue
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => navigate({ to: publicPaths.signupUniversityMissing })}
              >
                Your university isn’t here?
              </Button>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}
