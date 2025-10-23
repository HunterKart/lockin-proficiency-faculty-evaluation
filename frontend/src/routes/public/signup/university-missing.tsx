import type { JSX } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function UniversityMissingRoute(): JSX.Element {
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
            to={publicPaths.signupUniversity}
            preload="intent"
            className="transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Back to Step 1
          </Link>
        </div>

        <div className="rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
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
                  search: { returnTo: publicPaths.signupUniversity },
                })
              }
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
