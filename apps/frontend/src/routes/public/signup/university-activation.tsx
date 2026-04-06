import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'

import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Circle, CircleCheck, Clock3, KeyRound, Loader2, Lock, UserRound } from 'lucide-react'
import { toast } from 'sonner'

import { logout } from '@/api/auth'
import { completeUniversityActivation, getUniversityActivationStatus } from '@/api/public'
import { AuthShell } from '@/components/layout/AuthShell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { clearAuthSessionCache } from '@/lib/auth-cache'
import { logger } from '@/lib/logger'
import { publicPaths } from '@/routes/paths'
import {
  getActivationFieldErrors,
  getActivationPasswordRequirements,
  isActivationFormSubmittable,
  mapActivationApiError,
} from './activation-form'
import ActivationPinSegmentedInput from './activation-pin-segmented-input'

function extractTokenFromPath(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean)
  return segments.at(-1) ?? ''
}

function formatAbsoluteTimestamp(value: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return value
  }
}

export default function UniversityActivationRoute(): JSX.Element {
  const navigate = useNavigate()
  const router = useRouter()
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const token = useMemo(() => extractTokenFromPath(pathname), [pathname])
  const [formState, setFormState] = useState({
    password: '',
    passwordConfirmation: '',
    pin: '',
    pinConfirmation: '',
  })
  const [apiFieldErrors, setApiFieldErrors] = useState<
    Partial<Record<keyof typeof formState, string>>
  >({})
  const [formError, setFormError] = useState<string | null>(null)
  const localFieldErrors = getActivationFieldErrors(formState)
  const fieldErrors = { ...localFieldErrors, ...apiFieldErrors }
  const passwordRequirements = getActivationPasswordRequirements(formState.password)
  const canSubmit = isActivationFormSubmittable(formState)
  type ActivationField = keyof typeof formState

  const activationQuery = useQuery({
    queryKey: ['public', 'university-activation', token],
    queryFn: () => getUniversityActivationStatus(token),
    enabled: token.length > 0,
    retry: false,
  })

  const completeMutation = useMutation({
    mutationFn: () => completeUniversityActivation(token, formState),
    onSuccess: async () => {
      try {
        await logout()
      } catch (error) {
        logger.warn('public.university_activation.logout_failed', error)
      }
      await clearAuthSessionCache(queryClient)
      router.clearCache()
      await router.invalidate()
      await navigate({ to: publicPaths.login, replace: true })
    },
    onError: (error) => {
      const mapped = mapActivationApiError(error)
      setApiFieldErrors(mapped.fieldErrors)
      setFormError(mapped.formError)
      if (mapped.formError) {
        toast.error(mapped.formError)
      }
      logger.error('public.university_activation.complete_failed', error)
    },
  })

  const clearApiFieldError = (field: ActivationField) => {
    setApiFieldErrors((current) => {
      if (!Object.prototype.hasOwnProperty.call(current, field)) {
        return current
      }
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const handleInputChange = (field: ActivationField) => (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue =
      field === 'pin' || field === 'pinConfirmation'
        ? event.target.value.replace(/\D/g, '').slice(0, 6)
        : event.target.value
    clearApiFieldError(field)
    setFormError(null)
    setFormState((current) => ({ ...current, [field]: nextValue }))
  }

  const handleSegmentedPinChange = (field: 'pin' | 'pinConfirmation') => (nextValue: string) => {
    clearApiFieldError(field)
    setFormError(null)
    setFormState((current) => ({ ...current, [field]: nextValue }))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    try {
      await completeMutation.mutateAsync()
    } catch {
      // handled in mutation callbacks
    }
  }

  return (
    <AuthShell
      className="max-w-2xl"
      backLink={{ label: 'Back to home', onClick: () => navigate({ to: publicPaths.home }) }}
    >
      <div className="w-full rounded-2xl border border-border bg-background px-5 py-7 shadow-sm sm:px-8 sm:py-8">
        {activationQuery.isLoading ? (
          <div className="space-y-3">
            <div className="h-8 w-56 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        ) : activationQuery.isError || !activationQuery.data ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-semibold text-foreground">Invalid verification link</h1>
            <p className="text-sm text-muted-foreground">
              We couldn’t validate this university activation link.
            </p>
          </div>
        ) : activationQuery.data.state === 'expired' ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold text-foreground">This link has expired</h1>
              <p className="text-sm text-muted-foreground">
                The activation link for {activationQuery.data.universityName} expired on{' '}
                {formatAbsoluteTimestamp(activationQuery.data.expiresAt)}. Contact the platform
                admin who approved your registration to request a new verification email.
              </p>
            </div>
          </div>
        ) : activationQuery.data.state === 'used' ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-semibold text-foreground">
              This link has already been used
            </h1>
            <p className="text-sm text-muted-foreground">
              Your university account setup is already complete. Continue to login.
            </p>
            <Button type="button" onClick={() => navigate({ to: publicPaths.login })}>
              Go to login
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-1.5 text-center">
              <h1 className="text-2xl font-semibold text-foreground">
                Activate Your University Account
              </h1>
              <p className="text-sm text-muted-foreground">
                {activationQuery.data.universityName} has been approved. Finish setup by creating
                your password and 6-digit login PIN.
              </p>
            </div>
            <div className="border-t border-border" aria-hidden="true" />

            <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                  <UserRound className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 text-sm">
                  <p className="truncate font-semibold text-foreground">
                    {activationQuery.data.registrantName}
                  </p>
                  {activationQuery.data.registrantEmail ? (
                    <p className="truncate text-muted-foreground">
                      {activationQuery.data.registrantEmail}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 self-start rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground">
                <Clock3 className="size-3.5" aria-hidden="true" />
                <span>Expires {formatAbsoluteTimestamp(activationQuery.data.expiresAt)}</span>
              </div>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="space-y-4 border-b border-border pb-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Lock className="size-4" aria-hidden="true" />
                  <span>Security</span>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="activation-password">Password</Label>
                  <Input
                    id="activation-password"
                    type="password"
                    sensitive
                    value={formState.password}
                    onChange={handleInputChange('password')}
                    autoComplete="new-password"
                    maxLength={25}
                  />
                  <ul className="grid gap-2 text-xs sm:grid-cols-2" aria-live="polite">
                    {passwordRequirements.map((requirement) => (
                      <li
                        key={requirement.id}
                        data-testid={`password-requirement-${requirement.id}`}
                        className="inline-flex items-center gap-2 rounded-md border border-border/80 bg-muted/30 px-2.5 py-1.5 text-muted-foreground"
                      >
                        {requirement.met ? (
                          <CircleCheck
                            className="size-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle className="size-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span className={requirement.met ? 'text-primary' : undefined}>
                          {requirement.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {fieldErrors.password ? (
                    <p className="auth-error-in text-sm text-destructive" role="alert">
                      {fieldErrors.password}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="activation-password-confirmation">Confirm password</Label>
                  <Input
                    id="activation-password-confirmation"
                    type="password"
                    sensitive
                    value={formState.passwordConfirmation}
                    onChange={handleInputChange('passwordConfirmation')}
                    autoComplete="new-password"
                    maxLength={25}
                  />
                  {fieldErrors.passwordConfirmation ? (
                    <p className="auth-error-in text-sm text-destructive" role="alert">
                      {fieldErrors.passwordConfirmation}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-4 pt-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <KeyRound className="size-4" aria-hidden="true" />
                  <span>Quick Access</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-[1fr_1px_1fr] sm:items-end">
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="activation-pin-1">6-digit PIN</Label>
                    <ActivationPinSegmentedInput
                      idPrefix="activation-pin"
                      testIdPrefix="activation-pin-digit"
                      ariaLabelPrefix="PIN"
                      value={formState.pin}
                      onValueChange={handleSegmentedPinChange('pin')}
                      disabled={completeMutation.isPending}
                    />
                    {fieldErrors.pin ? (
                      <p className="auth-error-in text-sm text-destructive" role="alert">
                        {fieldErrors.pin}
                      </p>
                    ) : null}
                  </div>
                  <div className="hidden h-full min-h-16 bg-border sm:block" aria-hidden="true" />
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="activation-pin-confirmation-1">Confirm PIN</Label>
                    <ActivationPinSegmentedInput
                      idPrefix="activation-pin-confirmation"
                      testIdPrefix="activation-pin-confirmation-digit"
                      ariaLabelPrefix="Confirm PIN"
                      value={formState.pinConfirmation}
                      onValueChange={handleSegmentedPinChange('pinConfirmation')}
                      disabled={completeMutation.isPending}
                    />
                    {fieldErrors.pinConfirmation ? (
                      <p className="auth-error-in text-sm text-destructive" role="alert">
                        {fieldErrors.pinConfirmation}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              {formError ? (
                <p className="auth-error-in text-sm text-destructive" role="alert">
                  {formError}
                </p>
              ) : null}
              <div className="space-y-4 border-t border-border pt-4">
                <div className="flex justify-center">
                  <Button
                    type="submit"
                    disabled={completeMutation.isPending || !canSubmit}
                    className="w-full sm:w-60"
                  >
                    {completeMutation.isPending ? (
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    Complete Account Setup
                  </Button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </AuthShell>
  )
}
