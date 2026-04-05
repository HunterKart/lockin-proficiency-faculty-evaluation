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
      toast.error('Unable to complete university admin setup.')
      logger.error('public.university_admin_invitation.complete_failed', error)
    },
  })

  const handleInputChange =
    (field: keyof typeof formState) => (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue =
        field === 'pin' || field === 'pinConfirmation'
          ? event.target.value.replace(/\D/g, '').slice(0, 6)
          : event.target.value
      setFormState((current) => ({ ...current, [field]: nextValue }))
    }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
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
              {formatAbsoluteTimestamp(invitationQuery.data.expiresAt)}. Contact your super admin to
              request a new verification email.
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
                Activate your university admin account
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
                  value={formState.password}
                  onChange={handleInputChange('password')}
                  autoComplete="new-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-activation-password-confirmation">Confirm password</Label>
                <Input
                  id="admin-activation-password-confirmation"
                  type="password"
                  value={formState.passwordConfirmation}
                  onChange={handleInputChange('passwordConfirmation')}
                  autoComplete="new-password"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="admin-activation-pin">6-digit PIN</Label>
                  <Input
                    id="admin-activation-pin"
                    inputMode="numeric"
                    value={formState.pin}
                    onChange={handleInputChange('pin')}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admin-activation-pin-confirmation">Confirm PIN</Label>
                  <Input
                    id="admin-activation-pin-confirmation"
                    inputMode="numeric"
                    value={formState.pinConfirmation}
                    onChange={handleInputChange('pinConfirmation')}
                    autoComplete="off"
                  />
                </div>
              </div>
              <Button
                type="submit"
                disabled={completeMutation.isPending}
                className="w-full sm:w-auto"
              >
                {completeMutation.isPending ? (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                ) : null}
                Complete account setup
              </Button>
            </form>
          </div>
        )}
      </div>
    </AuthShell>
  )
}
