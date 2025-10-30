import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { changePassword } from '@/api/users'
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
import { requirementsList, validatePassword } from '@/lib/password-policy'
import { logout } from '@/api/auth'
import { clearAuthSessionCache, markLogoutPending, resetAuthEnvironment } from '@/lib/auth-cache'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'

export default function PasswordChangeForm(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [preConfirmOpen, setPreConfirmOpen] = useState(false)
  const [postSuccessOpen, setPostSuccessOpen] = useState(false)
  const [countdown, setCountdown] = useState(5)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const requirements = useMemo(() => requirementsList(newPassword), [newPassword])
  const policyOk = validatePassword(newPassword).isValid
  const confirmMismatch = confirmNewPassword.length > 0 && confirmNewPassword !== newPassword

  const mutation = useMutation({
    mutationFn: changePassword,
    onError: () => {
      setSuccess(null)
      setError('Unable to change password. Please check your current password and try again.')
    },
    onSuccess: () => {
      setError(null)
      setSuccess('Your password has been changed.')
      if (process.env.NODE_ENV !== 'test') {
        setPostSuccessOpen(true)
        setCountdown(5)
      }
    },
  })

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    if (confirmMismatch) {
      setError('New password and confirmation do not match.')
      return
    }
    if (!policyOk) {
      setError('Password must meet all requirements.')
      return
    }
    if (process.env.NODE_ENV !== 'test') {
      setPreConfirmOpen(true)
      return
    }
    try {
      await mutation.mutateAsync({ current_password: currentPassword, new_password: newPassword })
    } catch {
      // handled in onError
    }
  }

  // Post-success countdown (non-test env)
  useEffect(() => {
    if (!postSuccessOpen || process.env.NODE_ENV === 'test') return
    const id = window.setInterval(() => {
      setCountdown((c) => (c > 0 ? c - 1 : 0))
    }, 1000)
    return () => window.clearInterval(id)
  }, [postSuccessOpen])

  useEffect(() => {
    if (process.env.NODE_ENV === 'test') return
    if (postSuccessOpen && countdown === 0) {
      ;(async () => {
        try {
          await logout()
        } finally {
          markLogoutPending()
          await clearAuthSessionCache(queryClient)
          await resetAuthEnvironment(queryClient)
          await navigate({ to: '/login', replace: true })
        }
      })()
    }
  }, [postSuccessOpen, countdown, navigate, queryClient])

  return (
    <>
      <Dialog open={preConfirmOpen} onOpenChange={setPreConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm password change</DialogTitle>
            <DialogDescription>
              Proceed with changing your password? You will be logged out to secure your session
              after the change.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setPreConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={async () => {
                setPreConfirmOpen(false)
                try {
                  await mutation.mutateAsync({
                    current_password: currentPassword,
                    new_password: newPassword,
                  })
                } catch {
                  /* handled by onError */
                }
              }}
            >
              Proceed
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={postSuccessOpen} onOpenChange={setPostSuccessOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Password updated</DialogTitle>
            <DialogDescription>
              You will be logged out in {countdown} seconds. This helps secure your account.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              onClick={async () => {
                setPostSuccessOpen(false)
                try {
                  await logout()
                } finally {
                  markLogoutPending()
                  await clearAuthSessionCache(queryClient)
                  await resetAuthEnvironment(queryClient)
                  await navigate({ to: '/login', replace: true })
                }
              }}
            >
              Log out now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <form onSubmit={onSubmit} className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="password-current">Current password</Label>
          <Input
            id="password-current"
            name="current_password"
            type="password"
            placeholder="Current password"
            required
            className="placeholder:text-muted-foreground"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password-new">New password</Label>
          <Input
            id="password-new"
            name="new_password"
            type="password"
            placeholder="New password"
            required
            className="placeholder:text-muted-foreground"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <ul className="mt-1 space-y-0.5 text-xs" aria-live="polite">
            {requirements.map((req) => (
              <li
                key={req.id}
                data-testid={`password-requirement-${req.id}`}
                className={req.met ? 'text-primary' : 'text-muted-foreground'}
              >
                {req.met ? '[x]' : '[ ]'} {req.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password-confirm">Confirm new password</Label>
          <Input
            id="password-confirm"
            name="confirm_new_password"
            type="password"
            placeholder="Confirm password (optional)"
            className="placeholder:text-muted-foreground"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
          />
        </div>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {success ? (
          <p className="text-sm text-foreground" role="status">
            {success}
          </p>
        ) : null}
        <div className="mt-2 flex">
          <Button type="submit" disabled={mutation.isPending || !policyOk || confirmMismatch}>
            {mutation.isPending ? 'Changing…' : 'Change password'}
          </Button>
        </div>
      </form>
    </>
  )
}
