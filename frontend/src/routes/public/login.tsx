import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useEffect, useRef, useState } from 'react'

import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'

import { login as loginRequest, verifyPin, sessionQueryOptions } from '@/api/auth'
import { AuthFormShell } from '@/components/layout/AuthFormShell'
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
import { clearAuthSessionCache } from '@/lib/auth-cache'

const NEUTRAL_ERROR_MESSAGE = 'Invalid credentials or not authorized.'
const PIN_NEUTRAL_ERROR_MESSAGE = 'Invalid PIN or not authorized.'
const GENERIC_ERROR_MESSAGE = 'We could not complete the request. Please try again shortly.'
const ELEVATED_NOTICE =
  'Remember me is disabled for admin accounts for security reasons. You can continue without it.'
const THROTTLE_ERROR_MESSAGE = 'Too many attempts. Please try again later.'
const LOGIN_INPUT_ERROR_CODE = 'AUTH_LOGIN_INPUT'
const LOGIN_PAYLOAD_ERROR_CODE = 'AUTH_LOGIN_PAYLOAD'
const IDENTIFIER_REQUIRED_MESSAGE = 'Enter your email or username.'
const PASSWORD_REQUIRED_MESSAGE = 'Enter your password.'
const IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE = 'Enter your email or username and password.'
const LOCKOUT_STORAGE_KEY = 'proficiency:lockout-state'
const lockoutAlertsEnabled =
  String(import.meta.env.VITE_SHOW_LOCKOUT_ALERT ?? 'true').toLowerCase() !== 'false'

type LockoutMeta = {
  failedAttempts: number
  lockoutStage: number | null
  maxLockouts: number | null
  retryAfterSeconds: number | null
  lockExpiresAt: string | null
  accountLocked: boolean
  message: string
  reason: string | null
}

type LockoutState = {
  meta: LockoutMeta
  expiresAt: number | null
  remainingSeconds: number
}
export default function LoginRoute(): JSX.Element {
  const navigate = useNavigate()
  const router = useRouter()
  const routerState = useRouterState()
  const queryClient = useQueryClient()
  const loginSearch = routerState.location.search as unknown as
    | Record<string, string | undefined>
    | undefined
  const resetSuccessParam = loginSearch?.['resetSuccess']
  const resetSuccess = typeof resetSuccessParam === 'string' && resetSuccessParam === '1'

  // Login form state
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [alertMessage, setAlertMessage] = useState<string | null>(null)
  const [elevatedNotice, setElevatedNotice] = useState<string | null>(null)
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null)
  const [lockoutState, setLockoutState] = useState<LockoutState | null>(null)

  // PIN modal state
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [pinChallengeId, setPinChallengeId] = useState<string | null>(null)
  const [pinValue, setPinValue] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinSubmitting, setPinSubmitting] = useState(false)
  const [pinRetryAfter, setPinRetryAfter] = useState<number | null>(null)

  // Existing sign-up modal state
  const [isSignupModalOpen, setIsSignupModalOpen] = useState(false)
  const [confirmingSignup, setConfirmingSignup] = useState(false)
  const [skipFutureWarnings, setSkipFutureWarnings] = useState(false)
  const [shouldBypassWarning, setShouldBypassWarning] = useState(false)
  const signupTriggerRef = useRef<HTMLButtonElement | null>(null)
  const shouldRestoreFocusRef = useRef(true)
  const signupConfirmTimeoutRef = useRef<number | null>(null)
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
    return () => {
      if (signupConfirmTimeoutRef.current !== null) {
        window.clearTimeout(signupConfirmTimeoutRef.current)
        signupConfirmTimeoutRef.current = null
      }
    }
  }, [])

  // PIN Retry-After countdown timer
  useEffect(() => {
    if (!pinRetryAfter || pinRetryAfter <= 0) return
    const interval = window.setInterval(() => {
      setPinRetryAfter((current) => {
        if (!current || current <= 0) return 0
        const next = current - 1
        return next > 0 ? next : 0
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [pinRetryAfter])

  useEffect(() => {
    if (resetSuccess) {
      setResetSuccessMessage('Password updated. Sign in with your new credentials to continue.')
      navigate({
        to: publicPaths.login,
        replace: true,
        search: (prev) => {
          const next = { ...(prev ?? {}) } as Record<string, unknown>
          delete next['resetSuccess']
          return next
        },
      })
    }
  }, [resetSuccess, navigate])

  useEffect(() => {
    if (!lockoutAlertsEnabled) return
    try {
      const stored = loadPersistedLockoutState()
      if (stored) {
        setLockoutState(createLockoutState(stored.meta, stored.expiresAt))
      }
    } catch {
      // Ignore hydration failures and fall back to network-driven state.
    }
  }, [])

  useEffect(() => {
    if (!lockoutAlertsEnabled) return
    const handler = (event: StorageEvent) => {
      if (event.key !== LOCKOUT_STORAGE_KEY) return
      try {
        const stored = loadPersistedLockoutState()
        if (!stored) {
          setLockoutState(null)
          return
        }
        setLockoutState(createLockoutState(stored.meta, stored.expiresAt))
      } catch {
        // Ignore parse errors from other tabs.
      }
    }
    window.addEventListener('storage', handler)
    return () => window.removeEventListener('storage', handler)
  }, [])

  useEffect(() => {
    if (!lockoutAlertsEnabled || !lockoutState || !lockoutState.expiresAt) return
    const interval = window.setInterval(() => {
      setLockoutState((current) => {
        if (!current || !current.expiresAt) return current
        const remaining = Math.max(Math.ceil((current.expiresAt - Date.now()) / 1000), 0)
        if (remaining <= 0) {
          if (lockoutAlertsEnabled) {
            persistLockoutState(null)
          }
          return null
        }
        if (remaining === current.remainingSeconds) {
          return current
        }
        return { ...current, remainingSeconds: remaining }
      })
    }, 1000)

    return () => window.clearInterval(interval)
  }, [lockoutState])

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || lockoutState) return

    const trimmedIdentifier = identifier.trim()
    const identifierMissing = trimmedIdentifier.length === 0
    const passwordMissing = password.trim().length === 0

    if (identifierMissing && passwordMissing) {
      setAlertMessage(IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE)
      document.getElementById('login-identifier')?.focus()
      return
    }

    if (identifierMissing) {
      setAlertMessage(IDENTIFIER_REQUIRED_MESSAGE)
      document.getElementById('login-identifier')?.focus()
      return
    }

    if (passwordMissing) {
      setAlertMessage(PASSWORD_REQUIRED_MESSAGE)
      document.getElementById('login-password')?.focus()
      return
    }

    setAlertMessage(null)
    setElevatedNotice(null)
    setIsSubmitting(true)

    try {
      const result = await loginRequest({
        identifier: trimmedIdentifier,
        password,
        rememberMe,
      })

      if (result.type === 'standard') {
        setLockoutState(null)
        if (lockoutAlertsEnabled) {
          persistLockoutState(null)
        }
        setAlertMessage(null)
        await clearAuthSessionCache(queryClient)
        router.clearCache()
        const sessionData = await queryClient.fetchQuery(sessionQueryOptions())
        await router.invalidate()
        await navigate({ to: sessionData.redirectPath, replace: true } as {
          to: string
          replace: true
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
            ? (apiError.data as { error?: { code?: string; message?: string; meta?: unknown } })
            : null
        const lockout =
          status === 423 || status === 429 ? buildLockoutStateFromError(errorPayload) : null
        if (lockoutAlertsEnabled && lockout) {
          setLockoutState(lockout)
          persistLockoutState(lockout)
          setAlertMessage(null)
          return
        }

        const serverMessage = errorPayload?.error?.message ?? null
        const serverCode = errorPayload?.error?.code ?? null

        if (status === 429 || status === 423) {
          setAlertMessage(serverMessage ?? THROTTLE_ERROR_MESSAGE)
        } else if (status === 400 && serverCode === LOGIN_INPUT_ERROR_CODE) {
          setAlertMessage(serverMessage ?? IDENTIFIER_AND_PASSWORD_REQUIRED_MESSAGE)
        } else if (status === 400 && serverCode === LOGIN_PAYLOAD_ERROR_CODE) {
          setAlertMessage(serverMessage ?? GENERIC_ERROR_MESSAGE)
        } else if (status === 400 || status === 401) {
          setAlertMessage(serverMessage ?? NEUTRAL_ERROR_MESSAGE)
        } else {
          setAlertMessage(GENERIC_ERROR_MESSAGE)
        }
      } else {
        setAlertMessage(GENERIC_ERROR_MESSAGE)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handlePinSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pinSubmitting || !pinChallengeId || (pinRetryAfter && pinRetryAfter > 0)) return

    setPinError(null)
    setPinSubmitting(true)

    try {
      await verifyPin({
        pin_challenge_id: pinChallengeId,
        pin: pinValue,
      })

      await clearAuthSessionCache(queryClient)
      router.clearCache()
      const sessionData = await queryClient.fetchQuery(sessionQueryOptions())
      await router.invalidate()
      await navigate({ to: sessionData.redirectPath, replace: true } as {
        to: string
        replace: true
      })
      setPinModalOpen(false)
      setPinChallengeId(null)
      setPinValue('')
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'status' in error) {
        const status = Number((error as { status: number }).status)
        const retryAfter = (error as { retryAfter?: number | null }).retryAfter ?? null
        if (
          status === 429 ||
          (status === 401 && typeof retryAfter === 'number' && retryAfter > 0)
        ) {
          setPinRetryAfter(Number(retryAfter) || null)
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
    navigate({ to: publicPaths.signupVerifyInvitation, state: { from: publicPaths.login } })
    if (signupConfirmTimeoutRef.current !== null) {
      window.clearTimeout(signupConfirmTimeoutRef.current)
    }
    signupConfirmTimeoutRef.current = window.setTimeout(() => {
      setConfirmingSignup(false)
      signupConfirmTimeoutRef.current = null
    }, 300)
  }

  const handleSignupTrigger = () => {
    if (shouldBypassWarning) {
      navigate({ to: publicPaths.signupVerifyInvitation, state: { from: publicPaths.login } })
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
      setPinRetryAfter(null)
    } else {
      setPinModalOpen(true)
    }
  }

  return (
    <AuthFormShell className="max-w-md">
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
              sensitive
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
              sensitive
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
          {(() => {
            const alertText = lockoutState ? buildLockoutAlertText(lockoutState) : alertMessage
            if (!alertText) return null
            return (
              <div
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                role="status"
                aria-live="polite"
              >
                <p>{alertText}</p>
              </div>
            )
          })()}
          <div className="space-y-3">
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isSubmitting || Boolean(lockoutState)}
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
                pattern="[0-9]*"
                sensitive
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
              <Button
                type="submit"
                disabled={pinValue.length !== 6 || pinSubmitting || (pinRetryAfter ?? 0) > 0}
              >
                {pinRetryAfter && pinRetryAfter > 0
                  ? `Try again in ${formatLockoutCountdown(pinRetryAfter)}`
                  : pinSubmitting
                    ? 'Verifying…'
                    : 'Verify PIN'}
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
    </AuthFormShell>
  )
}

function buildLockoutStateFromError(
  payload: { error?: { message?: string; meta?: unknown } } | null,
): LockoutState | null {
  const envelope = payload?.error && typeof payload.error === 'object' ? payload.error : null
  const meta =
    envelope && typeof envelope.meta === 'object' && envelope.meta !== null ? envelope.meta : null
  if (!meta) return null
  const rawLockout = (meta as { lockout?: unknown }).lockout
  const lockoutData =
    rawLockout && typeof rawLockout === 'object' ? (rawLockout as Record<string, unknown>) : {}
  const failedAttempts =
    typeof lockoutData.failedAttempts === 'number'
      ? lockoutData.failedAttempts
      : typeof (meta as Record<string, unknown>).attempts === 'number'
        ? ((meta as Record<string, unknown>).attempts as number)
        : null
  const retryAfterSeconds =
    typeof lockoutData.retryAfterSeconds === 'number'
      ? lockoutData.retryAfterSeconds
      : typeof (meta as Record<string, unknown>).retryAfterSeconds === 'number'
        ? ((meta as Record<string, unknown>).retryAfterSeconds as number)
        : null
  const lockExpiresAt =
    typeof lockoutData.lockExpiresAt === 'string' ? lockoutData.lockExpiresAt : null
  if (retryAfterSeconds === null && lockExpiresAt === null) return null

  const message =
    typeof envelope?.message === 'string'
      ? envelope.message
      : typeof lockoutData.message === 'string'
        ? lockoutData.message
        : THROTTLE_ERROR_MESSAGE

  const metaPayload: LockoutMeta = {
    failedAttempts: failedAttempts ?? 0,
    lockoutStage: typeof lockoutData.lockoutStage === 'number' ? lockoutData.lockoutStage : null,
    maxLockouts: typeof lockoutData.maxLockouts === 'number' ? lockoutData.maxLockouts : 3,
    retryAfterSeconds,
    lockExpiresAt,
    accountLocked: Boolean(lockoutData.accountLocked),
    message,
    reason: typeof lockoutData.reason === 'string' ? lockoutData.reason : null,
  }

  return createLockoutState(metaPayload)
}

function createLockoutState(meta: LockoutMeta, persistedExpiresAt?: number | null): LockoutState {
  const computedExpiry = getExpiryTimestamp(meta)
  const target = typeof persistedExpiresAt === 'number' ? persistedExpiresAt : computedExpiry
  const remainingSeconds = target ? Math.max(Math.ceil((target - Date.now()) / 1000), 0) : 0
  return {
    meta,
    expiresAt: target,
    remainingSeconds,
  }
}

function getExpiryTimestamp(meta: LockoutMeta): number | null {
  const parsedExpiry = meta.lockExpiresAt ? Date.parse(meta.lockExpiresAt) : NaN
  if (Number.isFinite(parsedExpiry)) {
    return parsedExpiry
  }
  if (meta.retryAfterSeconds) {
    return Date.now() + meta.retryAfterSeconds * 1000
  }
  return null
}

function formatLockoutCountdown(seconds: number): string {
  if (seconds >= 3600 && seconds % 3600 === 0) {
    const hours = seconds / 3600
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  }
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
}

type StoredLockoutState = {
  meta: LockoutMeta
  expiresAt: number | null
}

function persistLockoutState(state: LockoutState | null): void {
  if (typeof window === 'undefined') return
  try {
    if (!state) {
      window.localStorage.removeItem(LOCKOUT_STORAGE_KEY)
      return
    }
    const payload: StoredLockoutState = {
      meta: state.meta,
      expiresAt: state.expiresAt,
    }
    window.localStorage.setItem(LOCKOUT_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore persistence failures to avoid blocking the UI.
  }
}

function loadPersistedLockoutState(): StoredLockoutState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LOCKOUT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredLockoutState
    if (!parsed || typeof parsed !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

function buildLockoutAlertText(state: LockoutState): string {
  const base = state.meta.message
  if (!state.remainingSeconds || state.remainingSeconds <= 0) {
    return base
  }
  return `${base} Try again in ${formatLockoutCountdown(state.remainingSeconds)}.`
}
