import type { JSX } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function RegisterUniversityRoute(): JSX.Element {
  const navigate = useNavigate()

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
            Register a University
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Bring Proficiency to your institution
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            We’re excited to onboard new campuses. Full registration will be available in the next
            release. Until then, let us know a few details about your university and we’ll schedule
            a guided setup session as soon as the tools launch.
          </p>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            Have questions in the meantime? Reach out below and our partnerships team will follow up
            within two business days.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button
              size="lg"
              className="w-full sm:w-auto"
              onClick={() =>
                navigate({
                  to: publicPaths.contact,
                  search: { returnTo: publicPaths.signupUniversity },
                })
              }
            >
              Contact the Proficiency team
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => navigate({ to: publicPaths.home })}
            >
              Go to Home
            </Button>
          </div>
        </div>
      </div>
    </main>
  )
}
