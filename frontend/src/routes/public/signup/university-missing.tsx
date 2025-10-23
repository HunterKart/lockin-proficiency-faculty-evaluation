import type { JSX } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { BackButton } from '@/components/navigation/BackButton'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

const CONTACT_WITH_RETURN = `${publicPaths.contact}?returnTo=${encodeURIComponent(publicPaths.signupUniversity)}`

export default function UniversityMissingRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <main className="bg-muted/20 py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 lg:px-8">
        <BackButton
          fallbackHref={publicPaths.signupUniversity}
          className="mb-8 w-fit px-0 text-muted-foreground"
          label="Back to Step 1"
        />
        <div className="rounded-3xl border border-border bg-background p-6 shadow-sm sm:p-10">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            Can’t find your university?
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Let’s figure out what’s happening
          </h1>
          <p className="mt-4 text-base text-muted-foreground">
            There are a few reasons your campus might not appear yet. We’ll help you get connected.
          </p>
          <ul className="mt-6 list-disc space-y-3 pl-5 text-base text-muted-foreground">
            <li>The university may not be registered with Proficiency yet.</li>
            <li>It could still be under setup or partnership review.</li>
            <li>If it should appear but doesn’t, the system may be experiencing an issue.</li>
          </ul>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button
              size="lg"
              className="w-full sm:w-auto"
              onClick={() => navigate({ to: CONTACT_WITH_RETURN })}
            >
              Contact us
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => navigate({ to: publicPaths.signupUniversity })}
            >
              Return to Sign up
            </Button>
            <Button
              size="lg"
              variant="ghost"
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
