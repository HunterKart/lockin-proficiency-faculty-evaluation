import type { JSX } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { confirmEmailChange, getEmailChangeStatus, initiateEmailChange } from '@/api/users'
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

  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false)
  const [pendingOldEmail, setPendingOldEmail] = useState('')
  const [pendingNewEmail, setPendingNewEmail] = useState('')
  const [accountPassword, setAccountPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)

  const initiate = useMutation({
    mutationFn: initiateEmailChange,
    onSuccess: async () => {
      setNotice('Check your inbox for a confirmation link or token. Pending change created.')
      setError(null)
      await queryClient.invalidateQueries({ queryKey: ['users', 'email-change-status'] })
    },
    onError: () => {
      setNotice(null)
      setError('We could not initiate the email change. Please try a different email.')
    },
  })

  const confirm = useMutation({
    mutationFn: (token: string) => confirmEmailChange(token),
    onSuccess: async () => {
      setNotice('Your email has been updated.')
      setError(null)
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      await queryClient.invalidateQueries({ queryKey: ['users', 'email-change-status'] })
    },
    onError: () => {
      setNotice(null)
      setError('The confirmation token is invalid or expired.')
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

  const onInitiate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const formData = new FormData(formEl)
    const old_email = String(formData.get('old_email') || '')
    const new_email = String(formData.get('new_email') || '')
    const confirm_new_email = String(formData.get('confirm_new_email') || '')
    if (confirm_new_email !== new_email) {
      setNotice(null)
      setError('New email and confirmation do not match.')
      return
    }
    // Open password confirmation dialog instead of direct mutate
    setPendingOldEmail(old_email)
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

  return (
    <div className="grid gap-5">
      <Dialog open={passwordModalOpen} onOpenChange={setPasswordModalOpen}>
        <DialogContent aria-describedby="email-change-password-desc">
          <DialogHeader>
            <DialogTitle>Confirm your password</DialogTitle>
            <DialogDescription id="email-change-password-desc">
              For your security, please enter your account password to continue initiating the email
              change.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="email-change-password">Account password</Label>
            <Input
              id="email-change-password"
              type="password"
              placeholder="Enter your password"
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
          <DialogFooter>
            <Button
              variant="outline"
              type="button"
              onClick={() => setPasswordModalOpen(false)}
              disabled={initiate.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={initiate.isPending || accountPassword.length === 0}
              onClick={async () => {
                try {
                  await initiate.mutateAsync({
                    old_email: pendingOldEmail,
                    new_email: pendingNewEmail,
                    current_password: accountPassword,
                  })
                  setPasswordModalOpen(false)
                } catch {
                  setPasswordError('We could not verify your password. Please try again.')
                }
              }}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div>
        <form onSubmit={onInitiate} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="email-current">Current email</Label>
            <Input
              id="email-current"
              name="old_email"
              type="email"
              placeholder="Current email"
              required
              aria-label="Current email"
              className="placeholder:text-muted-foreground"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email-new">New email</Label>
            <Input
              id="email-new"
              name="new_email"
              type="email"
              placeholder="New email"
              required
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
              aria-label="Confirm new email"
              className="placeholder:text-muted-foreground"
            />
          </div>
          <div className="mt-2 flex">
            <Button type="submit" disabled={initiate.isPending}>
              {initiate.isPending ? 'Submitting…' : 'Initiate email change'}
            </Button>
          </div>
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
        <form onSubmit={onConfirm} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="email-token">Confirmation token</Label>
            <Input
              id="email-token"
              name="token"
              placeholder="Confirmation token"
              required
              aria-label="Confirmation token"
              className="placeholder:text-muted-foreground"
            />
          </div>
          <div className="mt-2 flex">
            <Button type="submit" disabled={confirm.isPending}>
              {confirm.isPending ? 'Confirming…' : 'Confirm email change'}
            </Button>
          </div>
        </form>
      </div>

      {notice ? (
        <p className="text-sm text-foreground" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
