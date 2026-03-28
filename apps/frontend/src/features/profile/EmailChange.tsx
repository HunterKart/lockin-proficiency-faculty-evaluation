import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { toast } from 'sonner'

import { fetchCurrentUserProfile, type ForgotPasswordPolicyHints } from '@/api/auth'
import { confirmEmailChange, getEmailChangeStatus, startEmailChange } from '@/api/users'
import { CaptchaTurnstile } from '@/components/verification/CaptchaTurnstile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

export default function EmailChange(): JSX.Element {
  const router = useRouter()
  const navigate = useNavigate()
  const location = useRouterState({ select: (s) => s.location })
  const queryClient = useQueryClient()
  const { data: status } = useQuery({
    queryKey: ['users', 'email-change-status'],
    queryFn: getEmailChangeStatus,
    staleTime: 0,
  })

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: fetchCurrentUserProfile,
  })
  const currentEmailOnFile = typeof profile?.email === 'string' ? profile.email.trim() : ''

  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false)
  const [pendingOldEmail, setPendingOldEmail] = useState('')
  const [pendingNewEmail, setPendingNewEmail] = useState('')
  const [accountPassword, setAccountPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [policy, setPolicy] = useState<ForgotPasswordPolicyHints | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [cooldownSeconds, setCooldownSeconds] = useState<number | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const tokenInputRef = useRef<HTMLInputElement | null>(null)

  const requiresVerification = policy?.verification.required === true
  const verificationPassed = policy?.verification.passed === true
  const showTurnstile = requiresVerification && !verificationPassed
  const shouldRenderTurnstile = showTurnstile && pendingNewEmail.trim().length > 0
  const isIpDeferred = policy?.ipBackstop.status === 'deferred'

  useEffect(() => {
    if (!policy?.cooldown.active || !policy.cooldown.endsAt) {
      setCooldownSeconds(null)
      return
    }

    const expiry = new Date(policy.cooldown.endsAt).getTime()
    const updateCountdown = () => {
      const remaining = Math.max(0, Math.floor((expiry - Date.now()) / 1000))
      setCooldownSeconds(remaining)
    }

    updateCountdown()
    const interval = window.setInterval(updateCountdown, 1000)
    return () => window.clearInterval(interval)
  }, [policy?.cooldown.active, policy?.cooldown.endsAt])

  const cooldownLabel = useMemo(() => {
    if (!policy?.cooldown.active) return null
    if (cooldownSeconds === null && policy.cooldown.secondsRemaining == null) return null
    const seconds = cooldownSeconds ?? policy.cooldown.secondsRemaining ?? 0
    if (seconds <= 0) return null
    return `You can request another change in ${formatDuration(seconds)}.`
  }, [policy?.cooldown.active, policy?.cooldown.secondsRemaining, cooldownSeconds])

  const dailyLabel = useMemo(() => {
    if (!policy?.daily.limitReached || !policy.daily.nextAllowedAt) return null
    const date = new Date(policy.daily.nextAllowedAt)
    const formatted = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      day: '2-digit',
    }).format(date)
    return `Daily limit reached. Try again after ${formatted}.`
  }, [policy?.daily.limitReached, policy?.daily.nextAllowedAt])

  const ipBackstopLabel = useMemo(() => {
    if (!policy) return null
    if (policy.ipBackstop.status === 'deferred') {
      const seconds = policy.ipBackstop.retryAfterSeconds ?? 60
      return `We received many requests from your network. Please try again in ${formatDuration(seconds)}.`
    }
    if (policy.ipBackstop.status === 'friction' && showTurnstile) {
      return 'Please complete the verification to continue.'
    }
    return null
  }, [policy, showTurnstile])

  const initiate = useMutation({
    mutationFn: startEmailChange,
    onSuccess: async (response) => {
      setPasswordModalOpen(false)
      setPasswordError(null)
      setPolicy(response.policy)
      setRequestId(response.requestId ?? null)
      setNotice(response.message)
      setError(null)
      if (response.policy.accepted) {
        toast.success('Email change initiated. Check your inbox.')
      } else {
        toast.info(response.message)
      }
      if (response.policy.accepted) {
        await queryClient.invalidateQueries({ queryKey: ['users', 'email-change-status'] })
      }
    },
    onError: (mutationError) => {
      const parsed = parseProfileApiError(mutationError)
      const fallback = 'We could not initiate the email change. Please try a different email.'
      const baseMessage = parsed.message ?? fallback
      const message = withReferenceId(baseMessage, parsed.requestId)
      setRequestId(parsed.requestId)
      setPolicy(null)
      setNotice(null)
      if (parsed.code === 'EMAIL_CHANGE_PASSWORD_INVALID') {
        setPasswordError(message)
        setError(null)
        setPasswordModalOpen(true)
      } else {
        setPasswordError(null)
        setPasswordModalOpen(false)
        setError(message)
      }
      toast.error(message)
    },
    onSettled: () => {
      setTurnstileToken(null)
      setTurnstileReset((value) => value + 1)
      setIdempotencyKey(crypto.randomUUID())
    },
  })

  const confirm = useMutation({
    mutationFn: (token: string) => confirmEmailChange(token),
    onSuccess: async () => {
      setNotice('Your email has been updated.')
      setError(null)
      toast.success('Email updated.')
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      await queryClient.invalidateQueries({ queryKey: ['users', 'email-change-status'] })
    },
    onError: (mutationError) => {
      const parsed = parseProfileApiError(mutationError)
      const baseMessage = parsed.message ?? 'The confirmation token is invalid or expired.'
      const message = withReferenceId(baseMessage, parsed.requestId)
      setNotice(null)
      setError(message)
      toast.error(message)
    },
  })

  // Auto-consume email_change_token from URL (e.g., from email CTA)
  const handledRef = useRef(false)
  useEffect(() => {
    if (handledRef.current) return
    const search = location.search as Record<string, unknown>
    const token = typeof search?.email_change_token === 'string' ? search.email_change_token : null
    if (!token) return
    handledRef.current = true
    ;(async () => {
      try {
        await confirm.mutateAsync(token)
      } finally {
        // Remove token from the URL while preserving other search params
        const params = new URLSearchParams(window.location.search)
        params.delete('email_change_token')
        const base = router.state.location.pathname
        const suffix = params.toString()
        const to = suffix ? `${base}?${suffix}` : base
        navigate({ to } as { to: string })
      }
    })()
  }, [confirm, location.search, navigate, router.state.location.pathname])

  useEffect(() => {
    if (manualOpen) {
      // Ensure focus moves to the token input when the collapsible opens
      setTimeout(() => tokenInputRef.current?.focus(), 0)
    }
  }, [manualOpen])

  const onInitiate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const formData = new FormData(formEl)
    const new_email = String(formData.get('new_email') || '').trim()
    const confirm_new_email = String(formData.get('confirm_new_email') || '').trim()
    if (confirm_new_email !== new_email) {
      const message = 'New email and confirmation do not match.'
      setNotice(null)
      setError(message)
      toast.error(message)
      return
    }
    setPendingOldEmail(currentEmailOnFile)
    setPendingNewEmail(new_email)
    setAccountPassword('')
    setPasswordError(null)
    setPasswordModalOpen(true)
  }

  const onConfirm = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const formData = new FormData(formEl)
    const token = String(formData.get('token') || '')
    try {
      await confirm.mutateAsync(token)
    } catch {
      // handled in onError
    } finally {
      formEl.reset()
    }
  }

  const submitDisabled =
    initiate.isPending ||
    isIpDeferred ||
    (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))

  const confirmDisabled =
    initiate.isPending ||
    accountPassword.length === 0 ||
    (shouldRenderTurnstile && (!turnstileToken || turnstileToken.length === 0))

  return (
    <div className="grid gap-5">
      <Dialog open={passwordModalOpen} onOpenChange={setPasswordModalOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const payload = {
                new_email: pendingNewEmail,
                current_password: accountPassword,
                idempotencyKey,
                ...(pendingOldEmail ? { old_email: pendingOldEmail } : {}),
                ...(shouldRenderTurnstile && turnstileToken
                  ? { verificationToken: turnstileToken }
                  : {}),
              }
              try {
                await initiate.mutateAsync(payload)
              } catch {
                // handled in onError
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>Confirm your password</DialogTitle>
              <DialogDescription>
                For your security, please enter your account password to continue initiating the
                email change.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="email-change-password">Account password</Label>
              <Input
                id="email-change-password"
                type="password"
                placeholder="Enter your password"
                sensitive
                value={accountPassword}
                onChange={(e) => {
                  setAccountPassword(e.target.value)
                  setPasswordError(null)
                }}
              />
              {passwordError ? (
                <p className="text-sm text-destructive" role="alert">
                  {passwordError}
                </p>
              ) : null}
            </div>
            <DialogFooter className="mt-2">
              <Button
                variant="outline"
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                disabled={initiate.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={confirmDisabled}>
                {initiate.isPending ? 'Submitting…' : 'Confirm'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <div>
        <form onSubmit={onInitiate} className="grid gap-4">
          {currentEmailOnFile ? (
            <div className="grid gap-1.5">
              <Label htmlFor="email-current">Current email</Label>
              <Input
                id="email-current"
                type="email"
                sensitive
                aria-label="Current email"
                className="placeholder:text-muted-foreground"
                value={currentEmailOnFile}
                readOnly
                aria-readonly="true"
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No email is currently on file. Enter a new email below to add one.
            </p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="email-new">New email</Label>
            <Input
              id="email-new"
              name="new_email"
              type="email"
              placeholder="New email"
              required
              sensitive
              aria-label="New email"
              className="placeholder:text-muted-foreground"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email-confirm">Confirm new email</Label>
            <Input
              id="email-confirm"
              name="confirm_new_email"
              type="email"
              placeholder="Confirm new email"
              required
              sensitive
              aria-label="Confirm new email"
              className="placeholder:text-muted-foreground"
            />
          </div>
          {shouldRenderTurnstile ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Complete the verification step to send another email change request.
              </p>
              {SITE_KEY ? (
                <div className="flex justify-center">
                  <CaptchaTurnstile
                    siteKey={SITE_KEY}
                    onVerify={setTurnstileToken}
                    onExpire={() => setTurnstileToken(null)}
                    resetSignal={turnstileReset}
                  />
                </div>
              ) : (
                <p className="rounded-md border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
                  Verification is temporarily unavailable. Please try again later.
                </p>
              )}
            </div>
          ) : null}
          <div className="mt-2 flex">
            <Button type="submit" disabled={submitDisabled}>
              {initiate.isPending ? 'Submitting…' : 'Initiate email change'}
            </Button>
          </div>
          {policy ? (
            <div className="space-y-1 text-sm text-muted-foreground" aria-live="polite">
              {cooldownLabel ? <p>{cooldownLabel}</p> : null}
              {dailyLabel ? <p>{dailyLabel}</p> : null}
              {ipBackstopLabel ? <p>{ipBackstopLabel}</p> : null}
              {policy.verification.required && !policy.verification.passed ? (
                <p>Please finish the verification step to continue.</p>
              ) : null}
              {requestId ? (
                <p className="text-xs text-muted-foreground/80">Reference ID: {requestId}</p>
              ) : null}
            </div>
          ) : null}
        </form>
      </div>

      <div>
        <p className="text-sm text-muted-foreground">Pending status:</p>
        <p className="text-sm">
          {status?.pending ? (
            <>
              Pending — new email: <span className="font-medium">{status.new_email}</span>
            </>
          ) : (
            <>None</>
          )}
        </p>
      </div>

      <div>
        <Collapsible open={manualOpen} onOpenChange={setManualOpen}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="p-0 h-auto font-medium">
              Enter token manually
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <form onSubmit={onConfirm} className="mt-3 grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="email-token">Confirmation token</Label>
                <Input
                  id="email-token"
                  name="token"
                  placeholder="Confirmation token"
                  required
                  aria-label="Confirmation token"
                  className="placeholder:text-muted-foreground"
                  ref={tokenInputRef}
                />
              </div>
              <div className="mt-2 flex">
                <Button type="submit" disabled={confirm.isPending}>
                  {confirm.isPending ? 'Confirming…' : 'Confirm email change'}
                </Button>
              </div>
            </form>
          </CollapsibleContent>
        </Collapsible>
      </div>

      {notice ? (
        <div className="space-y-1" role="status">
          <p className="text-sm text-foreground">{notice}</p>
          <p className="text-xs text-muted-foreground">
            Delivery can take a short while. Check spam if it does not arrive promptly.
          </p>
        </div>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

type ProfileApiErrorPayload = {
  error?: { code?: string | null; message?: string | null } | null
}

function parseProfileApiError(error: unknown): {
  code: string | null
  message: string | null
  requestId: string | null
} {
  if (!axios.isAxiosError(error)) {
    return { code: null, message: null, requestId: null }
  }

  const payload = error.response?.data as ProfileApiErrorPayload | undefined
  const code = payload?.error?.code
  const message = payload?.error?.message
  const requestId = (error as { requestId?: string }).requestId

  return {
    code: typeof code === 'string' && code.trim().length > 0 ? code.trim() : null,
    message: typeof message === 'string' && message.trim().length > 0 ? message.trim() : null,
    requestId: typeof requestId === 'string' && requestId.trim().length > 0 ? requestId : null,
  }
}

function withReferenceId(message: string, requestId: string | null): string {
  if (!requestId) return message
  return `${message} (Ref: ${requestId})`
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes <= 0) {
    return `${seconds}s`
  }
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`
}
