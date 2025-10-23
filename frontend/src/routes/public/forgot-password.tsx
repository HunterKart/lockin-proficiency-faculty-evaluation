import type { FormEvent, JSX } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { useComingSoon } from '@/components/common/ComingSoon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { publicPaths } from '@/routes/paths'

export default function ForgotPasswordRoute(): JSX.Element {
  const navigate = useNavigate()
  const { trigger, isVisible, message } = useComingSoon({ message: 'Check your inbox soon' })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    trigger()
  }

  return (
    <main className="py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-lg px-4 sm:px-6">
        <Link
          to={publicPaths.home}
          preload="intent"
          className="text-sm font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          ← Back to Home
        </Link>
        <div className="mt-6 rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Forgot Password</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Enter the email or username associated with your account. We’ll send recovery steps as
            soon as the full reset flow is live.
          </p>
          <form className="mt-6 space-y-6" onSubmit={handleSubmit} noValidate>
            <div className="space-y-2">
              <label htmlFor="forgot-identifier" className="text-sm font-medium text-foreground">
                Email or Username
              </label>
              <Input id="forgot-identifier" placeholder="you@example.edu" autoComplete="username" />
            </div>
            <div className="space-y-3">
              <Button type="submit" size="lg" className="w-full">
                Send reset instructions
              </Button>
              {isVisible ? (
                <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
                  {message}
                </p>
              ) : null}
            </div>
          </form>
        </div>
        <div className="mt-6 text-sm leading-relaxed text-muted-foreground">
          <button
            type="button"
            className="font-semibold text-primary hover:text-primary/90"
            onClick={() => navigate({ to: publicPaths.login })}
          >
            Back to Log in
          </button>
        </div>
      </div>
    </main>
  )
}
