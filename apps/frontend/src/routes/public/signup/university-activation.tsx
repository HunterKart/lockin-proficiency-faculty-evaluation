import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'

import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Mail } from 'lucide-react'
import { toast } from 'sonner'

import { sessionQueryOptions } from '@/api/auth'
import {
  completeUniversityActivation,
  getUniversityActivationStatus,
  resendUniversityActivationLink,
} from '@/api/public'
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

  const activationQuery = useQuery({
    queryKey: ['public', 'university-activation', token],
    queryFn: () => getUniversityActivationStatus(token),
    enabled: token.length > 0,
    retry: false,
  })

  const resendMutation = useMutation({
    mutationFn: () => resendUniversityActivationLink(token),
    onSuccess: async () => {
      toast.success('A new verification email has been sent.')
      await activationQuery.refetch()
    },
    onError: (error) => {
      toast.error('Unable to resend the verification email right now.')
      logger.error('public.university_activation.resend_failed', error)
    },
  })

  const completeMutation = useMutation({
    mutationFn: () => completeUniversityActivation(token, formState),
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
      toast.error('Unable to complete university activation.')
      logger.error('public.university_activation.complete_failed', error)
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
      // handled in mutation callbacks
    }
  }

  return (
    <AuthShell
      className="max-w-2xl"
      backLink={{ label: 'Back to home', onClick: () => navigate({ to: publicPaths.home }) }}
    >
      <div className="w-full rounded-2xl border border-border bg-background px-5 py-8 shadow-sm sm:px-8 sm:py-10">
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
                {formatAbsoluteTimestamp(activationQuery.data.expiresAt)}.
              </p>
            </div>
            <Button
              type="button"
              onClick={() => resendMutation.mutate()}
              disabled={resendMutation.isPending}
            >
              {resendMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="mr-2 size-4" aria-hidden="true" />
              )}
              Request a new verification email
            </Button>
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
          <div className="space-y-6">
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold text-foreground">
                Activate your university account
              </h1>
              <p className="text-sm text-muted-foreground">
                {activationQuery.data.universityName} has been approved. Finish setup by creating
                your password and 6-digit login PIN.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm">
              <p className="font-medium text-foreground">{activationQuery.data.registrantName}</p>
              <p className="mt-1 text-muted-foreground">
                Link expires {formatAbsoluteTimestamp(activationQuery.data.expiresAt)}.
              </p>
            </div>

            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-2">
                <Label htmlFor="activation-password">Password</Label>
                <Input
                  id="activation-password"
                  type="password"
                  value={formState.password}
                  onChange={handleInputChange('password')}
                  autoComplete="new-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="activation-password-confirmation">Confirm password</Label>
                <Input
                  id="activation-password-confirmation"
                  type="password"
                  value={formState.passwordConfirmation}
                  onChange={handleInputChange('passwordConfirmation')}
                  autoComplete="new-password"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="activation-pin">6-digit PIN</Label>
                  <Input
                    id="activation-pin"
                    inputMode="numeric"
                    value={formState.pin}
                    onChange={handleInputChange('pin')}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="activation-pin-confirmation">Confirm PIN</Label>
                  <Input
                    id="activation-pin-confirmation"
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
