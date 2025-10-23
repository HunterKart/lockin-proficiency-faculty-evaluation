import type { JSX } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function RegisterUniversityRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <AuthShell
      className="flex justify-center"
      backLink={{ label: 'Back to Sign up', to: publicPaths.signup }}
    >
      <div className="w-full max-w-3xl rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
          Register a University
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Bring Proficiency to your institution
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          We’re excited to onboard new campuses. Full registration will be available in the next
          release. Until then, let us know a few details about your university and we’ll schedule a
          guided setup session as soon as the tools launch.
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
        </div>
      </div>
    </AuthShell>
  )
}
