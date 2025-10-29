import type { JSX } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { fetchCurrentUserProfile } from '@/api/auth'
import { getApiBase } from '@/api/base'
import { updateMyProfile } from '@/api/users'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import PasswordChangeForm from '@/features/profile/PasswordChangeForm'
import EmailChange from '@/features/profile/EmailChange'
import AvatarUploader from '@/features/profile/AvatarUploader'

export default function ManageProfile(): JSX.Element {
  const queryClient = useQueryClient()
  const { data: profile } = useQuery({ queryKey: ['auth', 'me'], queryFn: fetchCurrentUserProfile })
  const apiBase = getApiBase()

  const updateMutation = useMutation({
    mutationFn: updateMyProfile,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
  })

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const payload = {
      first_name: String(formData.get('first_name') || ''),
      last_name: String(formData.get('last_name') || ''),
      middle_name: String(formData.get('middle_name') || ''),
      username: String(formData.get('username') || ''),
    }
    await updateMutation.mutateAsync(payload)
  }

  if (!profile) {
    return (
      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <p className="text-sm text-muted-foreground">Loading profile…</p>
      </div>
    )
  }

  return (
    <div className="grid gap-6">
      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h2 className="text-xl font-semibold text-foreground">Manage Profile</h2>
        <p className="mt-2 text-sm text-muted-foreground">Update your name and username.</p>
        <form id="manage-profile-form" onSubmit={onSubmit} className="mt-4 grid gap-3 max-w-xl">
          <Input
            name="first_name"
            placeholder="First name"
            required
            defaultValue={profile.first_name}
          />
          <Input
            name="last_name"
            placeholder="Last name"
            required
            defaultValue={profile.last_name}
          />
          <Input
            name="middle_name"
            placeholder="Middle name (optional)"
            defaultValue={profile.middle_name ?? ''}
          />
          <Input name="username" placeholder="Username" required defaultValue={profile.username} />
          <div className="mt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </div>

      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">Password</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Change your password by confirming your current one.
        </p>
        <div className="mt-4 max-w-xl">
          <PasswordChangeForm />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">Email</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Start an email change and track its status.
        </p>
        <div className="mt-4 max-w-xl">
          <EmailChange />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-background p-6 shadow-sm">
        <h3 className="text-lg font-semibold text-foreground">Profile Image</h3>
        <p className="mt-2 text-sm text-muted-foreground">PNG or JPEG. Up to 5 MB.</p>
        <div className="mt-4 max-w-xl">
          <div className="mb-4 flex items-center gap-3">
            <Avatar className="size-16">
              <AvatarImage
                src={
                  profile.profile_image_path
                    ? `${apiBase}/static/${profile.profile_image_path}`
                    : undefined
                }
                alt="Profile image"
              />
              <AvatarFallback>
                {(profile.first_name?.[0] ?? 'U').toUpperCase()}
                {(profile.last_name?.[0] ?? '').toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </div>
          <AvatarUploader />
        </div>
      </div>
    </div>
  )
}
