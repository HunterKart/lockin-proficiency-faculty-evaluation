import type { JSX } from 'react'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { changePassword } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export default function PasswordChangeForm(): JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: changePassword,
    onError: () => {
      setSuccess(null)
      setError('Unable to change password. Please check your current password and try again.')
    },
    onSuccess: () => {
      setError(null)
      setSuccess('Your password has been changed.')
    },
  })

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formEl = e.currentTarget
    const formData = new FormData(formEl)
    setError(null)
    setSuccess(null)
    const newPassword = String(formData.get('new_password') || '')
    const confirmNewPassword = String(formData.get('confirm_new_password') || '')
    if (confirmNewPassword && confirmNewPassword !== newPassword) {
      setSuccess(null)
      setError('New password and confirmation do not match.')
      return
    }
    try {
      await mutation.mutateAsync({
        current_password: String(formData.get('current_password') || ''),
        new_password: newPassword,
      })
    } catch {
      // handled in onError
    } finally {
      formEl.reset()
    }
  }

  return (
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
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="password-confirm">Confirm new password</Label>
        <Input
          id="password-confirm"
          name="confirm_new_password"
          type="password"
          placeholder="Confirm password (optional)"
          className="placeholder:text-muted-foreground"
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
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Changing…' : 'Change password'}
        </Button>
      </div>
    </form>
  )
}
