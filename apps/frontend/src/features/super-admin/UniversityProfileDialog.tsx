import type { ChangeEvent, FormEvent, JSX } from 'react'
import { useMemo, useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2,
  CheckCircle2,
  CirclePause,
  Globe,
  Mail,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  addUniversityAdmin,
  deactivateUniversity,
  deactivateUniversityAdmin,
  getUniversityDirectoryDetail,
  reactivateUniversity,
  reactivateUniversityAdmin,
  resendUniversityAdminVerification,
  type UniversityAdminAccount,
  type UniversityAdminAccountStatus,
  type UniversityDirectoryStatus,
} from '@/api/admin/universities'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseApiError } from '@/lib/api-error'

type UniversityProfileDialogProps = {
  universityId: number | null
  open: boolean
  onClose: () => void
}

type AdminFormState = {
  firstName: string
  lastName: string
  email: string
}

type AdminFormField = keyof AdminFormState
type AdminFormErrors = Partial<Record<AdminFormField, string>>

type AdminAction =
  | { kind: 'deactivate-admin'; admin: UniversityAdminAccount }
  | { kind: 'reactivate-admin'; admin: UniversityAdminAccount }
  | { kind: 'resend-admin'; admin: UniversityAdminAccount }
  | { kind: 'deactivate-university' }
  | { kind: 'reactivate-university' }

const EMPTY_ADMIN_FORM_STATE: AdminFormState = {
  firstName: '',
  lastName: '',
  email: '',
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: '2-digit',
      year: 'numeric',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function getUniversityTypeLabel(value: string | null): string {
  return value?.trim() || 'Not available'
}

function getWebsiteHref(website: string): string {
  return website.startsWith('http') ? website : `https://${website}`
}

function formatUniversityStatus(status: UniversityDirectoryStatus): string {
  return status === 'active' ? 'Active' : 'Inactive'
}

function getUniversityStatusBadgeClassName(status: UniversityDirectoryStatus): string {
  return status === 'active'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : 'border-amber-200 bg-amber-50 text-amber-700'
}

function getUniversityStatusIcon(status: UniversityDirectoryStatus): JSX.Element {
  return status === 'active' ? (
    <CheckCircle2 className="size-3.5" aria-hidden="true" />
  ) : (
    <CirclePause className="size-3.5" aria-hidden="true" />
  )
}

function formatAdminStatus(status: UniversityAdminAccountStatus): string {
  if (status === 'unverified') return 'Pending verification'
  if (status === 'locked') return 'Locked'
  return status === 'active' ? 'Active' : 'Inactive'
}

function getAdminStatusBadgeClassName(status: UniversityAdminAccountStatus): string {
  if (status === 'active') return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  if (status === 'inactive') return 'border-amber-200 bg-amber-50 text-amber-700'
  if (status === 'unverified') return 'border-slate-200 bg-slate-50 text-slate-700'
  return 'border-rose-200 bg-rose-50 text-rose-700'
}

function getAdminActionLabel(admin: UniversityAdminAccount): string | null {
  if (admin.status === 'active') return 'Deactivate'
  if (admin.status === 'inactive') return 'Reactivate'
  if (admin.status === 'unverified') return 'Resend verification'
  return null
}

function getAdminAction(admin: UniversityAdminAccount): AdminAction | null {
  if (admin.status === 'active') return { kind: 'deactivate-admin', admin }
  if (admin.status === 'inactive') return { kind: 'reactivate-admin', admin }
  if (admin.status === 'unverified') return { kind: 'resend-admin', admin }
  return null
}

function getAdminActionSuccessMessage(action: AdminAction): string {
  if (action.kind === 'deactivate-admin') return 'University admin deactivated.'
  if (action.kind === 'reactivate-admin') return 'University admin reactivated.'
  if (action.kind === 'resend-admin') return 'Verification email resent.'
  if (action.kind === 'deactivate-university') return 'University marked inactive.'
  return 'University reactivated.'
}

export default function UniversityProfileDialog({
  universityId,
  open,
  onClose,
}: UniversityProfileDialogProps): JSX.Element {
  const queryClient = useQueryClient()
  const [isAddAdminModalOpen, setIsAddAdminModalOpen] = useState(false)
  const [formState, setFormState] = useState<AdminFormState>(EMPTY_ADMIN_FORM_STATE)
  const [formErrors, setFormErrors] = useState<AdminFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const resetAddAdminForm = () => {
    setFormState(EMPTY_ADMIN_FORM_STATE)
    setFormErrors({})
    setFormError(null)
  }

  const closeAddAdminModal = () => {
    setIsAddAdminModalOpen(false)
    resetAddAdminForm()
  }

  const handleProfileClose = () => {
    closeAddAdminModal()
    onClose()
  }

  const detailQuery = useQuery({
    queryKey: ['super-admin', 'universities', 'detail', universityId],
    queryFn: () => getUniversityDirectoryDetail(universityId as number),
    enabled: open && universityId != null,
    staleTime: 10_000,
  })

  const invalidateDirectoryQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'universities'] }),
      queryClient.invalidateQueries({
        queryKey: ['super-admin', 'universities', 'detail', universityId],
      }),
    ])
  }

  const addAdminMutation = useMutation({
    mutationFn: async () => {
      if (universityId == null) {
        throw new Error('Missing university id')
      }
      return addUniversityAdmin(universityId, formState)
    },
    onSuccess: async () => {
      toast.success('University admin invitation sent.')
      closeAddAdminModal()
      await invalidateDirectoryQueries()
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      const nextErrors: AdminFormErrors = {}

      if (parsed.code === 'EMAIL_TAKEN') {
        nextErrors.email = parsed.message ?? 'This email is already in use.'
      }

      setFormErrors(nextErrors)
      const nextFormError =
        Object.keys(nextErrors).length > 0
          ? null
          : (parsed.message ?? 'Unable to add the university admin.')
      setFormError(nextFormError)

      if (nextFormError) {
        toast.error(nextFormError)
      }
    },
  })

  const actionMutation = useMutation({
    mutationFn: async (action: AdminAction) => {
      if (universityId == null) {
        throw new Error('Missing university id')
      }
      if (action.kind === 'deactivate-admin') {
        return deactivateUniversityAdmin(universityId, action.admin.id)
      }
      if (action.kind === 'reactivate-admin') {
        return reactivateUniversityAdmin(universityId, action.admin.id)
      }
      if (action.kind === 'resend-admin') {
        return resendUniversityAdminVerification(universityId, action.admin.id)
      }
      if (action.kind === 'deactivate-university') {
        return deactivateUniversity(universityId)
      }
      return reactivateUniversity(universityId)
    },
    onSuccess: async (_result, action) => {
      toast.success(getAdminActionSuccessMessage(action))
      await invalidateDirectoryQueries()
    },
    onError: (error, action) => {
      const fallback =
        action.kind === 'deactivate-university' || action.kind === 'reactivate-university'
          ? 'Unable to update the university status.'
          : 'Unable to update the university admin account.'
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? fallback)
    },
  })

  const detail = detailQuery.data
  const isBusy = addAdminMutation.isPending || actionMutation.isPending
  const universityAction = useMemo<AdminAction | null>(() => {
    if (!detail) return null
    return detail.university.status === 'active'
      ? { kind: 'deactivate-university' }
      : { kind: 'reactivate-university' }
  }, [detail])

  const handleInputChange = (field: AdminFormField) => (event: ChangeEvent<HTMLInputElement>) => {
    setFormState((current) => ({ ...current, [field]: event.target.value }))
    setFormErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
    if (formError) {
      setFormError(null)
    }
  }

  const validateAdminForm = (): AdminFormErrors => {
    const nextErrors: AdminFormErrors = {}

    if (formState.firstName.trim().length === 0) {
      nextErrors.firstName = 'First Name is required.'
    }
    if (formState.lastName.trim().length === 0) {
      nextErrors.lastName = 'Last Name is required.'
    }
    if (formState.email.trim().length === 0) {
      nextErrors.email = 'Email is required.'
    }

    return nextErrors
  }

  const handleAdminFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validateAdminForm()
    setFormErrors(nextErrors)
    setFormError(null)
    if (Object.keys(nextErrors).length > 0 || addAdminMutation.isPending) {
      return
    }
    addAdminMutation.mutate()
  }

  if (!open) {
    return <></>
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? handleProfileClose() : undefined)}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] max-w-[calc(100%-1.5rem)] gap-0 overflow-hidden p-0 sm:max-w-6xl"
      >
        {detailQuery.isLoading ? (
          <div className="px-6 py-8">
            <DialogHeader className="sr-only">
              <DialogTitle>University profile</DialogTitle>
              <DialogDescription>Loading university profile.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Loading university profile…</p>
          </div>
        ) : detail ? (
          <div className="flex max-h-[90vh] flex-col">
            <DialogHeader className="border-b border-border/80 bg-background px-6 py-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <DialogTitle className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                      {detail.university.name}
                    </DialogTitle>
                    <Badge
                      variant="outline"
                      className={getUniversityStatusBadgeClassName(detail.university.status)}
                    >
                      {getUniversityStatusIcon(detail.university.status)}
                      {formatUniversityStatus(detail.university.status)}
                    </Badge>
                  </div>
                  <DialogDescription className="text-sm text-muted-foreground">
                    Platform Admins can manage University Admin access and University activation
                    only.
                  </DialogDescription>
                </div>

                <div className="flex items-center gap-2 self-start">
                  {universityAction ? (
                    <Button
                      type="button"
                      variant={detail.university.status === 'active' ? 'outline' : 'default'}
                      onClick={() => actionMutation.mutate(universityAction)}
                      disabled={isBusy}
                    >
                      {detail.university.status === 'active' ? 'Mark inactive' : 'Reactivate'}
                    </Button>
                  ) : null}
                  <DialogClose asChild>
                    <button
                      type="button"
                      aria-label="Close profile dialog"
                      className="inline-flex size-10 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </DialogClose>
                </div>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="space-y-8">
                <section className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">
                          University Status
                        </p>
                        <p className="text-3xl font-semibold tracking-tight text-foreground">
                          {formatUniversityStatus(detail.university.status)}
                        </p>
                      </div>
                      <span className="inline-flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Building2 className="size-5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">
                          University Admin
                        </p>
                        <p className="text-3xl font-semibold tracking-tight text-foreground">
                          {detail.adminAccounts.length}
                        </p>
                      </div>
                      <span className="inline-flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Users className="size-5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-muted-foreground">Onboarding</p>
                        <p className="text-3xl font-semibold tracking-tight text-foreground">
                          {detail.onboarding.complete ? 'Complete' : 'In progress'}
                        </p>
                      </div>
                      <span className="inline-flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <ShieldCheck className="size-5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </section>

                <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)]">
                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-center gap-2">
                      <Building2 className="size-4 text-primary" aria-hidden="true" />
                      <h3 className="text-lg font-semibold text-foreground">University Details</h3>
                    </div>
                    <div className="mt-5 grid gap-5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          Name
                        </p>
                        <p className="text-sm text-foreground">{detail.university.name}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          University type
                        </p>
                        <p className="text-sm text-foreground">
                          {getUniversityTypeLabel(detail.university.universityType)}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          Address
                        </p>
                        <p className="text-sm text-foreground">
                          {detail.university.address || '—'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          Website
                        </p>
                        {detail.university.website ? (
                          <a
                            href={getWebsiteHref(detail.university.website)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                          >
                            {detail.university.website}
                            <Globe className="size-4" aria-hidden="true" />
                          </a>
                        ) : (
                          <p className="text-sm text-foreground">—</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          Date onboarded
                        </p>
                        <p className="text-sm text-foreground">
                          {formatDate(detail.university.onboardedAt)}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                          Primary admin
                        </p>
                        <div className="space-y-1 text-sm text-foreground">
                          <p>{detail.university.primaryAdmin.fullName || 'Not available'}</p>
                          {detail.university.primaryAdmin.email ? (
                            <p className="text-muted-foreground">
                              {detail.university.primaryAdmin.email}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                      <h3 className="text-lg font-semibold text-foreground">Onboarding Status</h3>
                    </div>
                    <div className="mt-5 space-y-3">
                      {[
                        {
                          label: 'Account Activated',
                          complete: detail.onboarding.accountActivated,
                        },
                        {
                          label: 'University Admin Assigned',
                          complete: detail.onboarding.hasUniversityAdmin,
                        },
                        {
                          label: 'Departments Configured',
                          complete: detail.onboarding.hasDepartments,
                        },
                        {
                          label: 'Users Imported',
                          complete: detail.onboarding.hasNonAdminUsers,
                        },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className="flex items-center justify-between rounded-xl border border-border px-4 py-3"
                        >
                          <p className="text-sm text-foreground">{item.label}</p>
                          <Badge
                            variant="outline"
                            className={
                              item.complete
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                            }
                          >
                            {item.complete ? 'Complete' : 'Pending'}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section>
                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-2">
                        <Users className="size-4 text-primary" aria-hidden="true" />
                        <h3 className="text-lg font-semibold text-foreground">
                          University Admin Accounts
                        </h3>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setIsAddAdminModalOpen(true)}
                        disabled={isBusy}
                        className="cursor-pointer"
                      >
                        <UserPlus className="mr-2 size-4" aria-hidden="true" />
                        Add University Admin
                      </Button>
                    </div>

                    {detail.adminAccounts.length === 0 ? (
                      <div className="mt-5 rounded-xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
                        No university admin accounts found.
                      </div>
                    ) : (
                      <div className="mt-5 overflow-hidden rounded-xl border border-border">
                        <div className="overflow-x-auto">
                          <table className="min-w-full divide-y divide-border">
                            <thead className="bg-primary/5">
                              <tr>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-primary">
                                  Name
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-primary">
                                  Email
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-primary">
                                  University Phone
                                </th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-primary">
                                  Status
                                </th>
                                <th className="px-4 py-3 text-right text-xs font-semibold text-primary">
                                  Action
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border bg-background">
                              {detail.adminAccounts.map((admin) => {
                                const nextAction = getAdminAction(admin)
                                return (
                                  <tr key={admin.id}>
                                    <td className="px-4 py-3 text-sm font-medium text-foreground">
                                      {admin.fullName}
                                    </td>
                                    <td className="px-4 py-3 text-sm text-foreground">
                                      {admin.email ? (
                                        <a
                                          href={`mailto:${admin.email}`}
                                          className="inline-flex items-center gap-2 hover:text-primary hover:underline"
                                        >
                                          {admin.email}
                                          <Mail className="size-4" aria-hidden="true" />
                                        </a>
                                      ) : (
                                        '—'
                                      )}
                                    </td>
                                    <td className="px-4 py-3 text-sm text-foreground">
                                      {detail.university.phone || '—'}
                                    </td>
                                    <td className="px-4 py-3">
                                      <Badge
                                        variant="outline"
                                        className={getAdminStatusBadgeClassName(admin.status)}
                                      >
                                        {formatAdminStatus(admin.status)}
                                      </Badge>
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                      {nextAction ? (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          disabled={isBusy}
                                          onClick={() => actionMutation.mutate(nextAction)}
                                        >
                                          {getAdminActionLabel(admin)}
                                        </Button>
                                      ) : (
                                        <span className="text-sm text-muted-foreground">
                                          No action
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>

            <DialogFooter className="border-t border-border/80 bg-background px-6 py-4 sm:justify-end">
              <Button type="button" variant="outline" onClick={handleProfileClose}>
                Close
              </Button>
            </DialogFooter>

            <Dialog
              open={isAddAdminModalOpen}
              onOpenChange={(next) => (!next ? closeAddAdminModal() : undefined)}
            >
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
                    <UserPlus className="size-4 text-primary" aria-hidden="true" />
                    Add University Admin
                  </DialogTitle>
                  <DialogDescription>
                    Invite an additional university admin for this existing university.
                  </DialogDescription>
                </DialogHeader>

                <form className="space-y-4" onSubmit={handleAdminFormSubmit}>
                  <div className="space-y-2">
                    <Label htmlFor="directory-admin-first-name">First Name</Label>
                    <Input
                      id="directory-admin-first-name"
                      value={formState.firstName}
                      onChange={handleInputChange('firstName')}
                      placeholder="First Name"
                      disabled={isBusy}
                      aria-invalid={formErrors.firstName ? 'true' : 'false'}
                      className={formErrors.firstName ? 'border-destructive' : undefined}
                    />
                    {formErrors.firstName ? (
                      <p className="text-sm text-destructive" role="alert">
                        {formErrors.firstName}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="directory-admin-last-name">Last Name</Label>
                    <Input
                      id="directory-admin-last-name"
                      value={formState.lastName}
                      onChange={handleInputChange('lastName')}
                      placeholder="Last Name"
                      disabled={isBusy}
                      aria-invalid={formErrors.lastName ? 'true' : 'false'}
                      className={formErrors.lastName ? 'border-destructive' : undefined}
                    />
                    {formErrors.lastName ? (
                      <p className="text-sm text-destructive" role="alert">
                        {formErrors.lastName}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="directory-admin-email">Email</Label>
                    <Input
                      id="directory-admin-email"
                      type="email"
                      value={formState.email}
                      onChange={handleInputChange('email')}
                      placeholder="name@university.edu"
                      disabled={isBusy}
                      aria-invalid={formErrors.email ? 'true' : 'false'}
                      className={formErrors.email ? 'border-destructive' : undefined}
                    />
                    {formErrors.email ? (
                      <p className="text-sm text-destructive" role="alert">
                        {formErrors.email}
                      </p>
                    ) : null}
                  </div>

                  {formError ? (
                    <p className="text-sm text-destructive" role="alert">
                      {formError}
                    </p>
                  ) : null}

                  <DialogFooter className="gap-2 sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={closeAddAdminModal}
                      disabled={addAdminMutation.isPending}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={isBusy}>
                      Send Verification Email
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        ) : (
          <div className="space-y-4 px-6 py-8">
            <DialogHeader className="sr-only">
              <DialogTitle>University profile</DialogTitle>
              <DialogDescription>
                There was a problem loading this university profile.
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-destructive">
              We couldn&apos;t load this university profile right now.
            </p>
            <DialogFooter className="px-0 pb-0">
              <Button type="button" variant="outline" onClick={handleProfileClose}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
