import type { JSX } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { BackButton } from '@/components/navigation/BackButton'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function RegisterUniversityRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <main className="bg-muted/20 py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <BackButton
          fallbackHref={publicPaths.signup}
          className="mb-8 w-fit px-0 text-muted-foreground"
          label="Back to Sign up"
        />
        <div className="rounded-3xl border border-border bg-background p-6 shadow-sm sm:p-10">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            Register a University
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Bring Proficiency to your institution
          </h1>
          <p className="mt-4 text-base text-muted-foreground">
            We’re excited to onboard new campuses. Full registration will be available in the next
            release. Until then, let us know a few details about your university and we’ll schedule
            a guided setup session as soon as the tools launch.
          </p>
          <p className="mt-4 text-base text-muted-foreground">
            Have questions in the meantime? Reach out below and our partnerships team will follow up
            within two business days.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button
              size="lg"
              className="w-full sm:w-auto"
              onClick={() =>
                navigate({
                  to: `${publicPaths.contact}?returnTo=${encodeURIComponent(publicPaths.signupUniversity)}`,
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
