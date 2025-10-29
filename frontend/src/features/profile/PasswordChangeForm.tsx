import type { JSX } from 'react'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { changePassword } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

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
    try {
      await mutation.mutateAsync({
        current_password: String(formData.get('current_password') || ''),
        new_password: String(formData.get('new_password') || ''),
      })
    } catch {
      // handled in onError
    } finally {
      formEl.reset()
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <Input name="current_password" type="password" placeholder="Current password" required />
      <Input name="new_password" type="password" placeholder="New password" required />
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
      <div>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Changing…' : 'Change password'}
        </Button>
      </div>
    </form>
  )
}
