import type { FormEvent, JSX } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { BackButton } from '@/components/navigation/BackButton'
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
    <main className="bg-muted/20 py-12 sm:py-16 md:py-20">
      <div className="mx-auto w-full max-w-lg px-4 sm:px-6">
        <BackButton
          fallbackHref={publicPaths.login}
          className="mb-8 w-fit px-0 text-muted-foreground"
          label="Back to Log in"
        />
        <div className="rounded-3xl border border-border bg-background p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold text-foreground">Forgot Password</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Enter the email or username associated with your account. We’ll send recovery steps as
            soon as the full reset flow is live.
          </p>
          <form className="mt-6 space-y-5" onSubmit={handleSubmit} noValidate>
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
        <div className="mt-6 text-sm text-muted-foreground">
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
