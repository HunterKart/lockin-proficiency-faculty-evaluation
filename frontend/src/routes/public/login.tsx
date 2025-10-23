import type { FormEvent, JSX } from 'react'
import { useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { BackButton } from '@/components/navigation/BackButton'
import { useComingSoon } from '@/components/common/ComingSoon'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { publicPaths } from '@/routes/paths'

export default function LoginRoute(): JSX.Element {
  const navigate = useNavigate()
  const { trigger, isVisible, message } = useComingSoon()
  const [isModalOpen, setIsModalOpen] = useState(false)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    trigger()
  }

  const handleForgotPassword = () => {
    navigate({ to: publicPaths.forgotPassword })
  }

  const handleModalChange = (open: boolean) => {
    if (!open && isModalOpen) {
      setIsModalOpen(false)
      navigate({ to: publicPaths.signupUniversity })
      return
    }
    setIsModalOpen(open)
  }

  return (
    <main className="bg-muted/20 py-12 sm:py-16 md:py-20">
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 sm:px-6">
        <BackButton
          fallbackHref={publicPaths.home}
          className="mb-8 self-start px-0 text-muted-foreground"
          label="Back to Home"
        />
        <img src="/proficiency-logo.svg" alt="Proficiency" className="h-12 w-auto" />
        <div className="mt-8 w-full max-w-md rounded-3xl border border-border bg-background p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold text-foreground">Log in</h1>
          <form
            className="mt-6 space-y-5"
            onSubmit={handleSubmit}
            noValidate
            data-testid="login-form"
          >
            <div className="space-y-2">
              <label htmlFor="login-identifier" className="text-sm font-medium text-foreground">
                Email or Username
              </label>
              <Input id="login-identifier" placeholder="you@example.edu" autoComplete="username" />
            </div>
            <div className="space-y-2">
              <label htmlFor="login-password" className="text-sm font-medium text-foreground">
                Password
              </label>
              <Input id="login-password" type="password" autoComplete="current-password" />
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Checkbox id="login-remember" />
                <span>Remember me</span>
              </label>
              <button
                type="button"
                className="text-sm font-medium text-primary hover:text-primary/90"
                onClick={handleForgotPassword}
              >
                Forgot Password?
              </button>
            </div>
            <div className="space-y-3">
              <Button type="submit" size="lg" className="w-full">
                Log in
              </Button>
              {isVisible ? (
                <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
                  {message}
                </p>
              ) : null}
            </div>
          </form>
        </div>
        <div
          className="mt-6 text-sm text-muted-foreground"
          data-testid="login-signup-cta-container"
        >
          <span>Need an account? </span>
          <button
            type="button"
            className="font-semibold text-primary hover:text-primary/90"
            data-testid="login-signup-trigger"
            onClick={() => setIsModalOpen(true)}
          >
            Sign up
          </button>
        </div>

        <Dialog open={isModalOpen} onOpenChange={handleModalChange}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Before you continue</DialogTitle>
              <DialogDescription>
                Accounts are only created for campuses already partnering with Proficiency. We’ll
                take you to the university onboarding flow next so you can confirm your institution.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" onClick={() => handleModalChange(false)}>
                Continue to Sign up
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </main>
  )
}
