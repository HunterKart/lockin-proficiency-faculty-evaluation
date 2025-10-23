import type { FormEvent, JSX } from 'react'
import { useRef, useState } from 'react'

import { useNavigate } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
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
  const [confirming, setConfirming] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const shouldRestoreFocusRef = useRef(true)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    trigger()
  }

  const handleForgotPassword = () => {
    navigate({ to: publicPaths.forgotPassword })
  }

  const handleModalChange = (open: boolean) => {
    if (!open) {
      setIsModalOpen(false)
      if (shouldRestoreFocusRef.current) {
        triggerRef.current?.focus()
      } else {
        shouldRestoreFocusRef.current = true
      }
      return
    }

    setIsModalOpen(true)
  }

  const handleConfirm = () => {
    if (confirming) return
    shouldRestoreFocusRef.current = false
    setConfirming(true)
    setIsModalOpen(false)
    navigate({ to: publicPaths.signupUniversity })
    setTimeout(() => setConfirming(false), 300)
  }

  return (
    <AuthShell className="flex justify-center">
      <div className="flex w-full max-w-md flex-col items-center">
        <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Log in</h1>
          <form
            className="mt-6 space-y-6"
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
            <div className="flex items-center justify-between gap-4">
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
          className="mt-6 text-sm leading-relaxed text-muted-foreground"
          data-testid="login-signup-cta-container"
        >
          <span>Need an account? </span>
          <button
            type="button"
            ref={triggerRef}
            className="font-semibold text-primary hover:text-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="login-signup-trigger"
            onClick={() => setIsModalOpen(true)}
          >
            Sign up
          </button>
        </div>

        <Dialog open={isModalOpen} onOpenChange={handleModalChange}>
          <DialogContent className="sm:max-w-md" showCloseButton>
            <DialogHeader>
              <DialogTitle>Before you continue</DialogTitle>
              <DialogDescription>
                Accounts are only created for campuses already partnering with Proficiency. We’ll
                take you to the university onboarding flow next so you can confirm your institution.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" onClick={handleConfirm} disabled={confirming}>
                Continue to Sign up
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AuthShell>
  )
}
