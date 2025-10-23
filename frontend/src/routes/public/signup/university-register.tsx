import type { FormEvent, JSX } from 'react'

import { Link } from '@tanstack/react-router'

import { useComingSoon } from '@/components/common/ComingSoon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function UniversityRegisterRoute(): JSX.Element {
  const { trigger, isVisible, message } = useComingSoon()

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    trigger()
  }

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
            to={publicPaths.signupUniversity}
            preload="intent"
            className="transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Back to Step 1
          </Link>
        </div>

        <div className="rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
            Step 2 of 2
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Preview the registration form
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            This is a sneak peek of the form individuals will complete once registration opens. All
            inputs are non-functional for now.
          </p>

          <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="first-name" className="text-sm font-medium text-foreground">
                  First name
                </label>
                <Input id="first-name" placeholder="Jane" disabled />
              </div>
              <div className="space-y-2">
                <label htmlFor="last-name" className="text-sm font-medium text-foreground">
                  Last name
                </label>
                <Input id="last-name" placeholder="Doe" disabled />
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium text-foreground">
                Email or username
              </label>
              <Input id="email" type="email" placeholder="you@example.edu" disabled />
            </div>
            <div className="space-y-2">
              <label htmlFor="role" className="text-sm font-medium text-foreground">
                Role at your university
              </label>
              <Input id="role" placeholder="Faculty, department head, admin…" disabled />
            </div>
            <div className="space-y-3">
              <Button type="submit" size="lg" className="w-full sm:w-auto">
                Submit registration request
              </Button>
              {isVisible ? (
                <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
                  {message}
                </p>
              ) : null}
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}
