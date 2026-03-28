import type { JSX } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { toast } from 'sonner'

import { fetchCurrentUserProfile, type RoleName } from '@/api/auth'
import { getApiBase } from '@/api/base'
import { updateMyProfile } from '@/api/users'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import EmailChange from '@/features/profile/EmailChange'
import PasswordChangeForm from '@/features/profile/PasswordChangeForm'
import AvatarUploader from '@/features/profile/AvatarUploader'
import PinChange from '@/features/profile/PinChange'
import { dashboardRoute } from '@/routes/router'

function SectionHeading({ index, title }: { index: number; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
        {index}
      </span>
      <h3 className="text-lg font-semibold text-foreground">{title}</h3>
    </div>
  )
}

const ROLE_LABELS: Record<RoleName, string> = {
  student: 'Student',
  faculty: 'Faculty',
  department_head: 'Department Head',
  university_admin: 'University Admin',
  super_admin: 'Super Admin',
}

export default function ManageProfile(): JSX.Element {
  const queryClient = useQueryClient()
  const { data: profile } = useQuery({ queryKey: ['auth', 'me'], queryFn: fetchCurrentUserProfile })
  const session = dashboardRoute.useLoaderData()
  const apiBase = getApiBase()

  const updateMutation = useMutation({
    mutationFn: updateMyProfile,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      toast.success('Profile updated.')
    },
    onError: (error) => {
      let message = 'Unable to update profile.'
      if (axios.isAxiosError(error)) {
        const payload = error.response?.data as { error?: { message?: string | null } } | undefined
        const apiMessage = payload?.error?.message
        if (typeof apiMessage === 'string' && apiMessage.trim().length > 0) {
          message = apiMessage.trim()
        }
      }
      toast.error(message)
    },
  })

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const payload = {
      first_name: String(formData.get('first_name') || ''),
      last_name: String(formData.get('last_name') || ''),
      middle_name: String(formData.get('middle_name') || ''),
    }
    try {
      await updateMutation.mutateAsync(payload)
    } catch {
      // handled in mutation callbacks
    }
  }

  if (!profile) {
    return <p className="text-sm text-muted-foreground">Loading profile…</p>
  }

  const initials = (() => {
    const first = profile.first_name?.[0] ?? ''
    const last = profile.last_name?.[0] ?? ''
    const fallback = `${first}${last}`.trim()
    return fallback.length ? fallback.toUpperCase() : 'U'
  })()

  const fullName = (() => {
    const parts = [profile.first_name, profile.middle_name, profile.last_name].filter(
      (part): part is string => Boolean(part && part.trim()),
    )
    return parts.join(' ')
  })()

  const secondaryLine = (() => {
    const bits = [
      profile.school_id ? `ID: ${profile.school_id}` : null,
      profile.username ? `Username: ${profile.username}` : null,
    ].filter((bit): bit is string => Boolean(bit))
    return bits.join(' • ')
  })()

  return (
    <section className="space-y-10">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-8">
        <Avatar className="size-24 border border-border shadow-xs">
          <AvatarImage
            src={
              profile.profile_image_path
                ? `${apiBase}/static/${profile.profile_image_path}`
                : undefined
            }
            alt="Profile image"
          />
          <AvatarFallback className="text-xl font-semibold">{initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex flex-1 flex-col items-start gap-4 sm:gap-5">
          <div className="space-y-1.5 text-left">
            <p className="wrap-break-word text-xl font-semibold leading-tight text-foreground">
              {fullName || profile.username}
            </p>
            {secondaryLine ? (
              <p className="wrap-break-word text-sm leading-tight text-muted-foreground">
                {secondaryLine}
              </p>
            ) : null}
            <p className="text-sm font-medium leading-tight text-muted-foreground">
              Role:{' '}
              <span className="font-semibold text-foreground">{ROLE_LABELS[session.role]}</span>
            </p>
          </div>
          <div className="w-full max-w-xs sm:max-w-sm">
            <AvatarUploader />
          </div>
        </div>
      </header>

      <div className="grid min-w-0 gap-6 md:grid-cols-3">
        <section className="min-w-0 flex flex-col rounded-2xl border border-border bg-card p-6 shadow-sm">
          <SectionHeading index={1} title="Profile" />
          <p className="mt-2 text-sm text-muted-foreground">
            Update how your name appears to others.
          </p>
          <form id="manage-profile-form" onSubmit={onSubmit} className="mt-5 grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="profile-first-name">First name</Label>
              <Input
                id="profile-first-name"
                name="first_name"
                placeholder="First name"
                required
                defaultValue={profile.first_name}
                className="placeholder:text-muted-foreground"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-middle-name">Middle name</Label>
              <Input
                id="profile-middle-name"
                name="middle_name"
                placeholder="Middle name (optional)"
                defaultValue={profile.middle_name ?? ''}
                className="placeholder:text-muted-foreground"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-last-name">Last name</Label>
              <Input
                id="profile-last-name"
                name="last_name"
                placeholder="Last name"
                required
                defaultValue={profile.last_name}
                className="placeholder:text-muted-foreground"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="profile-username">Username</Label>
              <Input
                id="profile-username"
                placeholder="Username"
                value={profile.username}
                readOnly
                aria-readonly="true"
                className="placeholder:text-muted-foreground"
              />
              <p className="text-xs text-muted-foreground">
                Usernames are assigned from University/School ID and cannot be changed.
              </p>
            </div>
            <div className="mt-4 flex">
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </form>
        </section>

        <section className="min-w-0 flex flex-col rounded-2xl border border-border bg-card p-6 shadow-sm">
          <SectionHeading index={2} title="Password" />
          <p className="mt-2 text-sm text-muted-foreground">
            Update your password after confirming your current credentials.
          </p>
          <div className="mt-4 flex-1">
            <PasswordChangeForm />
          </div>
          {session.role === 'university_admin' || session.role === 'super_admin' ? (
            <div className="mt-4">
              <PinChange />
            </div>
          ) : null}
        </section>

        <section className="min-w-0 flex flex-col rounded-2xl border border-border bg-card p-6 shadow-sm">
          <SectionHeading index={3} title="Email" />
          <p className="mt-2 text-sm text-muted-foreground">
            Start an email change, review the pending status, and confirm with your token.
          </p>
          <div className="mt-4 flex-1">
            <EmailChange />
          </div>
        </section>
      </div>
    </section>
  )
}
