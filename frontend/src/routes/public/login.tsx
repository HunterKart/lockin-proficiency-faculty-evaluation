import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useEffect, useRef, useState } from 'react'

import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'

import { login as loginRequest, verifyPin, SESSION_QUERY_KEY } from '@/api/auth'
import { AuthShell } from '@/components/layout/AuthShell'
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
import { ROLE_ROUTE_MAP, ROLE_ROUTE_SEGMENTS, type RoleRouteSegment } from '@/routes/role-route-map'

const NEUTRAL_ERROR_MESSAGE = 'Invalid credentials or not allowed at this time.'
const PIN_NEUTRAL_ERROR_MESSAGE = 'Invalid PIN or not allowed at this time.'
const GENERIC_ERROR_MESSAGE = 'We could not complete the request. Please try again shortly.'
const ELEVATED_NOTICE =
  'Remember me is disabled for admin accounts for security reasons. You can continue without it.'
const THROTTLE_ERROR_MESSAGE = 'Too many attempts. Please try again later.'
const LOGIN_INPUT_ERROR_CODE = 'AUTH_LOGIN_INPUT'
const LOGIN_PAYLOAD_ERROR_CODE = 'AUTH_LOGIN_PAYLOAD'
const IDENTIFIER_REQUIRED_MESSAGE = 'Enter your email or username.'
const PASSWORD_REQUIRED_MESSAGE = 'Enter your password.'
const IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE = 'Enter your email or username and password.'
type RedirectInstruction =
  | {
      kind: 'dashboard'
      segment: RoleRouteSegment
      search: Record<string, string>
      hash: string | null
    }
  | { kind: 'path'; path: string }

function parseRedirectTarget(target: string): RedirectInstruction | null {
  if (!target.startsWith('/')) {
    return null
  }

  let url: URL
  try {
    url = new URL(target, 'http://localhost')
  } catch {
    return null
  }

  const { pathname, hash } = url
  const normalizedHash = hash ? hash.slice(1) : null

  if (!pathname.startsWith('/dashboard/')) {
    return {
      kind: 'path',
      path: pathname + url.search + url.hash,
    }
  }

  const remainder = pathname.slice('/dashboard/'.length)
  const [segmentRaw, ...rest] = remainder.split('/')
  if (!segmentRaw || rest.length > 0) {
    return null
  }

  const allowedSegments = new Set<RoleRouteSegment>(Object.values(ROLE_ROUTE_SEGMENTS))
  if (!allowedSegments.has(segmentRaw as RoleRouteSegment)) {
    return null
  }

  const searchObject: Record<string, string> = {}
  url.searchParams.forEach((value, key) => {
    searchObject[key] = value
  })

  return {
    kind: 'dashboard',
    segment: segmentRaw as RoleRouteSegment,
    search: searchObject,
    hash: normalizedHash,
  }
}

export default function LoginRoute(): JSX.Element {
  const navigate = useNavigate()
  const routerState = useRouterState()
  const queryClient = useQueryClient()
  const resetSuccess = Boolean(
    (routerState.location.state as { resetSuccess?: boolean } | undefined)?.resetSuccess,
  )
  const redirectSearch = routerState.location.search as { redirect?: unknown } | undefined
  const redirectTarget =
    typeof redirectSearch?.redirect === 'string' ? redirectSearch.redirect : undefined

  // Login form state
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [elevatedNotice, setElevatedNotice] = useState<string | null>(null)
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null)

  // PIN modal state
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [pinChallengeId, setPinChallengeId] = useState<string | null>(null)
  const [pinValue, setPinValue] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinSubmitting, setPinSubmitting] = useState(false)

  // Existing sign-up modal state
  const [isSignupModalOpen, setIsSignupModalOpen] = useState(false)
  const [confirmingSignup, setConfirmingSignup] = useState(false)
  const [skipFutureWarnings, setSkipFutureWarnings] = useState(false)
  const [shouldBypassWarning, setShouldBypassWarning] = useState(false)
  const signupTriggerRef = useRef<HTMLButtonElement | null>(null)
  const shouldRestoreFocusRef = useRef(true)
  const SIGNUP_WARNING_STORAGE_KEY = 'proficiency:skipSignupWarning'

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SIGNUP_WARNING_STORAGE_KEY)
      if (stored === 'true') {
        setShouldBypassWarning(true)
      }
    } catch {
      // Access to storage can fail (e.g. privacy mode); ignore and fall back to showing the modal.
    }
  }, [])

  useEffect(() => {
    if (resetSuccess) {
      setResetSuccessMessage('Password updated. Sign in with your new credentials to continue.')
    }
  }, [resetSuccess])

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    const trimmedIdentifier = identifier.trim()
    const identifierMissing = trimmedIdentifier.length === 0
    const passwordMissing = password.trim().length === 0

    if (identifierMissing && passwordMissing) {
      setFormError(IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE)
      document.getElementById('login-identifier')?.focus()
      return
    }

    if (identifierMissing) {
      setFormError(IDENTIFIER_REQUIRED_MESSAGE)
      document.getElementById('login-identifier')?.focus()
      return
    }

    if (passwordMissing) {
      setFormError(PASSWORD_REQUIRED_MESSAGE)
      document.getElementById('login-password')?.focus()
      return
    }

    setFormError(null)
    setElevatedNotice(null)
    setIsSubmitting(true)

    try {
      const result = await loginRequest({
        identifier: trimmedIdentifier,
        password,
        rememberMe,
      })

      if (result.type === 'standard') {
        const redirectInstruction = redirectTarget ? parseRedirectTarget(redirectTarget) : null

        if (redirectInstruction?.kind === 'path') {
          void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
          navigate({ to: redirectInstruction.path, replace: true } as { to: string; replace: true })
          return
        }

        if (redirectInstruction?.kind === 'dashboard') {
          void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
          navigate({
            to: '/dashboard/$role',
            params: { role: redirectInstruction.segment },
            search:
              Object.keys(redirectInstruction.search).length > 0
                ? redirectInstruction.search
                : undefined,
            hash: redirectInstruction.hash ?? undefined,
            replace: true,
          })
          return
        }

        void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
        navigate({
          to: '/dashboard/$role',
          params: { role: ROLE_ROUTE_SEGMENTS[result.data.role] },
          replace: true,
        })
        return
      }

      setPinChallengeId(result.data.pin_challenge_id)
      setPinValue('')
      setPinError(null)
      setPinSubmitting(false)
      setPinModalOpen(true)

      if (rememberMe) {
        setElevatedNotice(ELEVATED_NOTICE)
        setRememberMe(false)
      }
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error) {
        const apiError = error as { status: number; data?: unknown }
        const status = Number(apiError.status)
        const errorPayload =
          typeof apiError.data === 'object' && apiError.data !== null
            ? (apiError.data as { error?: { code?: string; message?: string } })
            : null
        const serverMessage = errorPayload?.error?.message ?? null
        const serverCode = errorPayload?.error?.code ?? null

        if (status === 429) {
          setFormError(THROTTLE_ERROR_MESSAGE)
        } else if (status === 400 && serverCode === LOGIN_INPUT_ERROR_CODE) {
          setFormError(serverMessage ?? IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE)
        } else if (status === 400 && serverCode === LOGIN_PAYLOAD_ERROR_CODE) {
          setFormError(serverMessage ?? GENERIC_ERROR_MESSAGE)
        } else if (status === 400 || status === 401) {
          setFormError(serverMessage ?? NEUTRAL_ERROR_MESSAGE)
        } else {
          setFormError(GENERIC_ERROR_MESSAGE)
        }
      } else {
        setFormError(GENERIC_ERROR_MESSAGE)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handlePinSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pinSubmitting || !pinChallengeId) return

    setPinError(null)
    setPinSubmitting(true)

    try {
      const response = await verifyPin({
        pin_challenge_id: pinChallengeId,
        pin: pinValue,
      })

      void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY, exact: true })
      navigate({ to: ROLE_ROUTE_MAP[response.role] })
      setPinModalOpen(false)
      setPinChallengeId(null)
      setPinValue('')
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error) {
        const status = Number((error as { status: number }).status)
        if (status === 429) {
          setPinError(THROTTLE_ERROR_MESSAGE)
        } else if (status === 400 || status === 401) {
          setPinError(PIN_NEUTRAL_ERROR_MESSAGE)
        } else {
          setPinError(GENERIC_ERROR_MESSAGE)
        }
      } else {
        setPinError(GENERIC_ERROR_MESSAGE)
      }
    } finally {
      setPinSubmitting(false)
    }
  }

  const handleForgotPassword = () => {
    navigate({ to: publicPaths.forgotPassword })
  }

  const handleRememberMeChange = (event: ChangeEvent<HTMLInputElement>) => {
    setRememberMe(event.target.checked)
    setElevatedNotice(null)
  }

  const handlePinValueChange = (event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value.replace(/[^0-9]/g, '').slice(0, 6)
    setPinValue(value)
  }

  const handleSignupModalChange = (open: boolean) => {
    if (!open) {
      setIsSignupModalOpen(false)
      setSkipFutureWarnings(false)
      if (shouldRestoreFocusRef.current) {
        signupTriggerRef.current?.focus()
      } else {
        shouldRestoreFocusRef.current = true
      }
      return
    }

    setIsSignupModalOpen(true)
  }

  const handleSignupConfirm = () => {
    if (confirmingSignup) return
    shouldRestoreFocusRef.current = false
    setConfirmingSignup(true)
    setIsSignupModalOpen(false)
    if (skipFutureWarnings) {
      try {
        window.localStorage.setItem(SIGNUP_WARNING_STORAGE_KEY, 'true')
      } catch {
        // Ignore write errors; we still set the local state to bypass the warning this session.
      }
      setShouldBypassWarning(true)
    }
    navigate({ to: publicPaths.signupUniversity, state: { from: publicPaths.login } })
    setTimeout(() => setConfirmingSignup(false), 300)
  }

  const handleSignupTrigger = () => {
    if (shouldBypassWarning) {
      navigate({ to: publicPaths.signupUniversity, state: { from: publicPaths.login } })
      return
    }

    setSkipFutureWarnings(false)
    setIsSignupModalOpen(true)
  }

  const handleSignupPreferenceChange = (value: boolean) => {
    setSkipFutureWarnings(value)
  }

  const handlePinModalChange = (open: boolean) => {
    if (!open) {
      setPinModalOpen(false)
      setPinValue('')
      setPinError(null)
    } else {
      setPinModalOpen(true)
    }
  }

  return (
    <AuthShell className="max-w-md">
      <div className="w-full rounded-3xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Log in</h1>
        {resetSuccessMessage ? (
          <p
            className="mt-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
            role="status"
          >
            {resetSuccessMessage}
          </p>
        ) : null}
        <form
          className="mt-6 space-y-6"
          onSubmit={handleLoginSubmit}
          noValidate
          data-testid="login-form"
        >
          <div className="space-y-2">
            <label htmlFor="login-identifier" className="text-sm font-medium text-foreground">
              Email or Username
            </label>
            <Input
              id="login-identifier"
              name="identifier"
              placeholder="you@example.edu"
              autoComplete="username"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="login-password" className="text-sm font-medium text-foreground">
              Password
            </label>
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter Password Here"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox
                id="login-remember"
                checked={rememberMe}
                onChange={handleRememberMeChange}
              />
              <span>Remember me</span>
            </label>
            <button
              type="button"
              className="text-sm font-medium text-primary transition hover:text-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={handleForgotPassword}
            >
              Forgot Password?
            </button>
          </div>
          {elevatedNotice ? (
            <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
              {elevatedNotice}
            </p>
          ) : null}
          {formError ? (
            <p className="text-sm font-medium text-destructive" role="alert" aria-live="polite">
              {formError}
            </p>
          ) : null}
          <div className="space-y-3">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? 'Signing in…' : 'Log in'}
            </Button>
          </div>
        </form>
      </div>
      <div
        className="text-center text-sm leading-relaxed text-muted-foreground"
        data-testid="login-signup-cta-container"
      >
        <span>Need an account? </span>
        <button
          type="button"
          ref={signupTriggerRef}
          className="font-semibold text-primary hover:text-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="login-signup-trigger"
          onClick={handleSignupTrigger}
        >
          Sign up
        </button>
      </div>

      <Dialog open={pinModalOpen} onOpenChange={handlePinModalChange}>
        <DialogContent className="sm:max-w-md" showCloseButton>
          <DialogHeader>
            <DialogTitle>Enter your security PIN</DialogTitle>
            <DialogDescription>
              This additional step keeps your account secure. Enter the six-digit PIN provided for
              your admin access.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={handlePinSubmit}>
            <div className="space-y-2">
              <label htmlFor="login-pin" className="text-sm font-medium text-foreground">
                PIN
              </label>
              <Input
                id="login-pin"
                name="pin"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                value={pinValue}
                onChange={handlePinValueChange}
                maxLength={6}
                required
              />
            </div>
            {pinError ? (
              <p className="text-sm font-medium text-destructive" role="alert" aria-live="polite">
                {pinError}
              </p>
            ) : null}
            <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => handlePinModalChange(false)}
                disabled={pinSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={pinValue.length !== 6 || pinSubmitting}>
                {pinSubmitting ? 'Verifying…' : 'Verify PIN'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={isSignupModalOpen} onOpenChange={handleSignupModalChange}>
        <DialogContent className="sm:max-w-md" showCloseButton>
          <DialogHeader>
            <DialogTitle>Before you continue</DialogTitle>
            <DialogDescription>
              Accounts are only created for campuses already partnering with Proficiency. We’ll take
              you to the university onboarding flow next so you can confirm your institution.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-3 rounded-xl border border-border/50 bg-muted/30 p-3 text-sm text-muted-foreground">
            <Checkbox
              id="skip-signup-warning"
              checked={skipFutureWarnings}
              onChange={(event) => handleSignupPreferenceChange(event.target.checked)}
            />
            <label
              htmlFor="skip-signup-warning"
              className="cursor-pointer select-none leading-relaxed text-foreground"
            >
              Do not show this again
            </label>
          </div>
          <DialogFooter>
            <Button type="button" onClick={handleSignupConfirm} disabled={confirmingSignup}>
              Continue to Sign up
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AuthShell>
  )
}
