import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'

import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'

import { sessionQueryOptions } from '@/api/auth'
import { completeUniversityAdminInvitation, getUniversityAdminInvitationStatus } from '@/api/public'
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

export default function UniversityAdminActivationRoute(): JSX.Element {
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

  const invitationQuery = useQuery({
    queryKey: ['public', 'university-admin-invitation', token],
    queryFn: () => getUniversityAdminInvitationStatus(token),
    enabled: token.length > 0,
    retry: false,
  })

  const completeMutation = useMutation({
    mutationFn: () => completeUniversityAdminInvitation(token, formState),
    onSuccess: async (result) => {
      await clearAuthSessionCache(queryClient)
      router.clearCache()
      await queryClient.fetchQuery(sessionQueryOptions())
      await router.invalidate()
      await navigate({
        to: result.redirectPath || '/university-admin/dashboard',
        search: { view: 'home' },
        replace: true,
      } as { to: string; search: { view: 'home' }; replace: true })
    },
    onError: (error) => {
      const mapped = mapActivationApiError(error)
      setApiFieldErrors(mapped.fieldErrors)
      setFormError(mapped.formError)
      if (mapped.formError) {
        toast.error(mapped.formError)
      }
      logger.error('public.university_admin_invitation.complete_failed', error)
    },
  })

  const handleInputChange =
    (field: keyof typeof formState) => (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue =
        field === 'pin' || field === 'pinConfirmation'
          ? event.target.value.replace(/\D/g, '').slice(0, 6)
          : event.target.value
      setApiFieldErrors((current) => ({ ...current, [field]: undefined }))
      setFormError(null)
      setFormState((current) => ({ ...current, [field]: nextValue }))
    }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    try {
      await completeMutation.mutateAsync()
    } catch {
      // Handled by mutation callbacks.
    }
  }

  return (
    <AuthShell
      className="max-w-2xl"
      backLink={{ label: 'Back to home', onClick: () => navigate({ to: publicPaths.home }) }}
    >
      <div className="w-full rounded-2xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
        {invitationQuery.isLoading ? (
          <div className="space-y-3">
            <div className="h-8 w-56 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        ) : invitationQuery.isError || !invitationQuery.data ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-semibold text-foreground">Invalid invitation link</h1>
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t validate this university admin invitation.
            </p>
          </div>
        ) : invitationQuery.data.state === 'expired' ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-semibold text-foreground">This link has expired</h1>
            <p className="text-sm text-muted-foreground">
              The invitation for {invitationQuery.data.universityName} expired on{' '}
              {formatAbsoluteTimestamp(invitationQuery.data.expiresAt)}. Contact your platform admin
              to request a new verification email.
            </p>
          </div>
        ) : invitationQuery.data.state === 'used' ? (
          <div className="space-y-4">
            <h1 className="text-2xl font-semibold text-foreground">
              This link has already been used
            </h1>
            <p className="text-sm text-muted-foreground">
              Your university admin account is already active. Continue to login.
            </p>
            <Button type="button" onClick={() => navigate({ to: publicPaths.login })}>
              Go to login
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold text-foreground">
                Activate Your University Admin Account
              </h1>
              <p className="text-sm text-muted-foreground">
                Finish setup for {invitationQuery.data.universityName} by creating your password and
                6-digit login PIN.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm">
              <p className="font-medium text-foreground">{invitationQuery.data.adminName}</p>
              {invitationQuery.data.adminEmail ? (
                <p className="mt-1 text-muted-foreground">{invitationQuery.data.adminEmail}</p>
              ) : null}
              <p className="mt-1 text-muted-foreground">
                Link expires {formatAbsoluteTimestamp(invitationQuery.data.expiresAt)}.
              </p>
            </div>

            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="admin-activation-password">Password</Label>
                <Input
                  id="admin-activation-password"
                  type="password"
                  sensitive
                  value={formState.password}
                  onChange={handleInputChange('password')}
                  autoComplete="new-password"
                  maxLength={25}
                />
                <ul className="mt-2 space-y-1 text-sm" aria-live="polite">
                  {passwordRequirements.map((requirement) => (
                    <li
                      key={requirement.id}
                      data-testid={`password-requirement-${requirement.id}`}
                      className={requirement.met ? 'text-primary' : 'text-muted-foreground'}
                    >
                      {requirement.met ? '[x]' : '[ ]'} {requirement.label}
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
                <Label htmlFor="admin-activation-password-confirmation">Confirm password</Label>
                <Input
                  id="admin-activation-password-confirmation"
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
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="admin-activation-pin">6-digit PIN</Label>
                  <Input
                    id="admin-activation-pin"
                    inputMode="numeric"
                    sensitive
                    value={formState.pin}
                    onChange={handleInputChange('pin')}
                    autoComplete="off"
                  />
                  {fieldErrors.pin ? (
                    <p className="auth-error-in text-sm text-destructive" role="alert">
                      {fieldErrors.pin}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admin-activation-pin-confirmation">Confirm PIN</Label>
                  <Input
                    id="admin-activation-pin-confirmation"
                    inputMode="numeric"
                    sensitive
                    value={formState.pinConfirmation}
                    onChange={handleInputChange('pinConfirmation')}
                    autoComplete="off"
                  />
                  {fieldErrors.pinConfirmation ? (
                    <p className="auth-error-in text-sm text-destructive" role="alert">
                      {fieldErrors.pinConfirmation}
                    </p>
                  ) : null}
                </div>
              </div>
              {formError ? (
                <p className="auth-error-in text-sm text-destructive" role="alert">
                  {formError}
                </p>
              ) : null}
              <Button
                type="submit"
                disabled={completeMutation.isPending || !canSubmit}
                className="w-full sm:w-auto"
              >
                {completeMutation.isPending ? (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                Complete Account Setup
              </Button>
            </form>
          </div>
        )}
      </div>
    </AuthShell>
  )
}
