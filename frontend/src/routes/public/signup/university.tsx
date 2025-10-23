import type { JSX } from 'react'
import { useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { BackButton } from '@/components/navigation/BackButton'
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

  const handleContinue = () => {
    navigate({ to: publicPaths.signupUniversityRegister })
  }

  return (
    <main className="bg-muted/20 py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <BackButton
          fallbackHref={publicPaths.signup}
          className="mb-8 w-fit px-0 text-muted-foreground"
          label="Back to Sign up"
        />
        <div className="rounded-3xl border border-border bg-background p-6 shadow-sm sm:p-10">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Step 1 of 2</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Select your university
          </h1>
          <p className="mt-4 text-base text-muted-foreground">
            Start by locating your institution. This illustrative list shows how the future lookup
            will function once onboarding opens to individuals.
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
              <Button type="button" size="lg" className="w-full sm:w-auto" onClick={handleContinue}>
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
