import { type JSX, useEffect, useState } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { publicPaths } from '@/routes/paths'

export default function SignUpRoute(): JSX.Element {
  const navigate = useNavigate()

  return (
    <AuthShell className="max-w-5xl">
      <div className="grid w-full gap-10 rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16">
        <div className="flex flex-col justify-center gap-7">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:text-sm">
              Start with Proficiency
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Welcome to the Proficiency onboarding hub
            </h1>
            <p className="text-base leading-relaxed text-muted-foreground sm:max-w-xl">
              Proficiency supports university-level adoption and individual users alike. Choose the
              path that matches your role to bring modern faculty evaluation to your campus.
            </p>
          </div>

          <div className="space-y-6" data-testid="signup-primary-actions">
            <div className="space-y-2">
              <Button
                className="w-full text-base"
                size="lg"
                onClick={() =>
                  navigate({
                    to: publicPaths.signupRegisterUniversity,
                    state: { from: publicPaths.signup },
                  })
                }
              >
                Register a University
              </Button>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Bring Proficiency to your institution.
              </p>
            </div>

            <div className="space-y-2">
              <Button
                className="w-full text-base"
                size="lg"
                variant="outline"
                onClick={() =>
                  navigate({
                    to: publicPaths.signupUniversity,
                    state: { from: publicPaths.signup },
                  })
                }
              >
                Sign up with Your University
              </Button>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Your university already uses Proficiency? Create your account here.
              </p>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-muted-foreground">
            Already have an account?{' '}
            <Link
              to={publicPaths.login}
              preload="intent"
              className="font-semibold text-primary hover:text-primary/90"
            >
              Log in
            </Link>
          </p>
        </div>

        <div className="flex items-center justify-center">
          <div className="flex w-full max-w-sm flex-col items-center gap-6 p-10 sm:p-12">
            <div className="relative flex items-center justify-center">
              <img
                src="/proficiency-logo.svg"
                alt="Proficiency logo"
                className="auth-logo-float h-36 w-auto sm:h-48 lg:h-60"
              />
              <span aria-hidden="true" className="auth-logo-shadow" />
            </div>
            <AnimatedTagline />
          </div>
        </div>
      </div>
    </AuthShell>
  )
}

const SIGNUP_TAGLINES = ['Proficiency', 'Faculty Evaluations', 'Smarter Assessments'] as const

function AnimatedTagline(): JSX.Element {
  const [displayText, setDisplayText] = useState('')
  const [phraseIndex, setPhraseIndex] = useState(0)
  const [phase, setPhase] = useState<'typing' | 'pausing' | 'deleting'>('typing')

  useEffect(() => {
    const target = SIGNUP_TAGLINES[phraseIndex]
    const TYPING_DELAY = 85
    const DELETING_DELAY = 55
    const HOLD_DELAY = 1300
    const TRANSITION_DELAY = 90

    let timeoutId: ReturnType<typeof setTimeout> | undefined

    if (phase === 'typing') {
      if (displayText.length < target.length) {
        timeoutId = setTimeout(() => {
          setDisplayText(target.slice(0, displayText.length + 1))
        }, TYPING_DELAY)
      } else {
        timeoutId = setTimeout(() => setPhase('pausing'), HOLD_DELAY)
      }
    } else if (phase === 'deleting') {
      if (displayText.length > 0) {
        timeoutId = setTimeout(() => {
          setDisplayText(target.slice(0, displayText.length - 1))
        }, DELETING_DELAY)
      } else {
        timeoutId = setTimeout(() => {
          setPhraseIndex((phraseIndex + 1) % SIGNUP_TAGLINES.length)
          setPhase('typing')
        }, TRANSITION_DELAY)
      }
    } else {
      timeoutId = setTimeout(() => setPhase('deleting'), HOLD_DELAY)
    }

    return () => {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId)
      }
    }
  }, [displayText, phase, phraseIndex])

  return (
    <p
      className="auth-typewriter text-base font-semibold text-primary sm:text-lg"
      aria-live="polite"
      aria-atomic="true"
    >
      <span>{displayText}</span>
      <span aria-hidden="true" className="auth-typewriter-caret" />
    </p>
  )
}
