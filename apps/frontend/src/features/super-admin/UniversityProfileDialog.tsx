import type { JSX } from 'react'

import { useQuery } from '@tanstack/react-query'
import {
  Building2,
  CheckCircle2,
  CirclePause,
  ExternalLink,
  Globe,
  Mail,
  MapPinned,
  Users,
  X,
} from 'lucide-react'

import { getRegistrationRequestDetail, type RegistrationDetail } from '@/api/admin/registration'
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
import {
  buildDirectoryProfilePresentation,
  formatDirectoryStatus,
} from './university-directory-presentation'

type UniversityProfileDialogProps = {
  requestId: number | null
  open: boolean
  onClose: () => void
}

function formatUniversityAddress(detail: RegistrationDetail): string {
  const segments = [
    detail.university.street,
    detail.university.city,
    detail.university.country,
    detail.university.postalCode,
  ].filter((segment) => typeof segment === 'string' && segment.trim().length > 0)

  return segments.join(', ')
}

function getStatusBadgeClassName(status: 'active' | 'inactive'): string {
  if (status === 'active') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }

  return 'border-amber-200 bg-amber-50 text-amber-700'
}

function getStatusIcon(status: 'active' | 'inactive'): JSX.Element {
  if (status === 'active') {
    return <CheckCircle2 className="size-3.5" aria-hidden="true" />
  }

  return <CirclePause className="size-3.5" aria-hidden="true" />
}

function getWebsiteHref(website: string): string {
  return website.startsWith('http') ? website : `https://${website}`
}

export default function UniversityProfileDialog({
  requestId,
  open,
  onClose,
}: UniversityProfileDialogProps): JSX.Element {
  const detailQuery = useQuery({
    queryKey: ['super-admin', 'directory-profile', requestId],
    queryFn: () => getRegistrationRequestDetail(requestId as number),
    enabled: open && requestId != null,
    staleTime: 10_000,
  })

  const detail = detailQuery.data
  const presentation = detail ? buildDirectoryProfilePresentation(detail) : null
  const resolvedWebsite = detail ? getWebsiteHref(detail.university.website) : null

  if (!open) {
    return <></>
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90vh] max-w-[calc(100%-1.5rem)] gap-0 overflow-hidden p-0 sm:max-w-5xl"
      >
        {detailQuery.isLoading ? (
          <div className="px-6 py-8">
            <DialogHeader className="sr-only">
              <DialogTitle>University profile</DialogTitle>
              <DialogDescription>Loading university profile.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Loading university profile…</p>
          </div>
        ) : detail && presentation ? (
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
                      className={getStatusBadgeClassName(presentation.operationalStatus)}
                    >
                      {getStatusIcon(presentation.operationalStatus)}
                      {formatDirectoryStatus(presentation.operationalStatus)}
                    </Badge>
                  </div>
                  <DialogDescription className="text-sm font-medium tracking-[0.12em] text-muted-foreground uppercase">
                    {presentation.institutionId}
                  </DialogDescription>
                </div>

                <div className="flex items-center self-start">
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
                <section className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Total Users
                        </p>
                        <p className="text-3xl font-semibold tracking-tight text-foreground">
                          {new Intl.NumberFormat('en-US').format(presentation.totalUsers)}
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
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Departments
                        </p>
                        <p className="text-3xl font-semibold tracking-tight text-foreground">
                          {new Intl.NumberFormat('en-US').format(presentation.departments)}
                        </p>
                      </div>
                      <span className="inline-flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Building2 className="size-5" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </section>

                <section className="space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary/8 text-primary">
                      <MapPinned className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">University Details</h3>
                      <p className="text-sm text-muted-foreground">
                        Institutional profile information for this partnered university.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm md:grid-cols-2">
                    <div className="space-y-5">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Official Registry Name
                        </p>
                        <p className="text-base font-semibold text-foreground">
                          {detail.university.name}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Primary Domain
                        </p>
                        <a
                          href={`https://${presentation.primaryDomain}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                        >
                          {presentation.primaryDomain}
                          <ExternalLink className="size-4" aria-hidden="true" />
                        </a>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Website
                        </p>
                        <a
                          href={resolvedWebsite ?? '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                        >
                          {detail.university.website}
                          <Globe className="size-4" aria-hidden="true" />
                        </a>
                      </div>
                    </div>

                    <div className="space-y-5">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Acronym
                        </p>
                        <p className="text-base font-semibold text-foreground">
                          {detail.university.acronym}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          University/School ID
                        </p>
                        <p className="text-base font-semibold text-foreground">
                          {presentation.institutionId}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                          Institution Address
                        </p>
                        <p className="max-w-xl text-sm leading-6 text-foreground">
                          {formatUniversityAddress(detail)}
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary/8 text-primary">
                      <Users className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Administrative Contacts
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Primary contacts attached to this university profile.
                      </p>
                    </div>
                  </div>

                  {presentation.contacts.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-5 py-8 text-center text-sm text-muted-foreground">
                      No administrative contacts available.
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-border">
                          <thead className="bg-primary/5">
                            <tr>
                              <th className="px-4 py-3 text-left text-xs font-semibold tracking-[0.04em] text-primary uppercase">
                                Full Name
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-semibold tracking-[0.04em] text-primary uppercase">
                                Role
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-semibold tracking-[0.04em] text-primary uppercase">
                                Contact
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-semibold tracking-[0.04em] text-primary uppercase">
                                Email
                              </th>
                              <th className="px-4 py-3 text-right text-xs font-semibold tracking-[0.04em] text-primary uppercase">
                                Action
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border bg-background">
                            {presentation.contacts.map((contact) => (
                              <tr
                                key={`${contact.fullName}-${contact.email}`}
                                className="transition-colors duration-150 hover:bg-muted/30"
                              >
                                <td className="px-4 py-3 text-sm font-medium text-foreground">
                                  {contact.fullName}
                                </td>
                                <td className="px-4 py-3 text-sm text-muted-foreground">
                                  {contact.role}
                                </td>
                                <td className="px-4 py-3 text-sm text-muted-foreground">
                                  {contact.contact}
                                </td>
                                <td className="px-4 py-3 text-sm text-foreground">
                                  <a
                                    href={`mailto:${contact.email}`}
                                    className="hover:text-primary hover:underline"
                                  >
                                    {contact.email}
                                  </a>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <a
                                    href={`mailto:${contact.email}`}
                                    aria-label={`Email ${contact.fullName}`}
                                    className="inline-flex size-9 items-center justify-center rounded-md border border-border bg-background text-primary transition-colors hover:bg-primary/10 hover:text-primary"
                                  >
                                    <Mail className="size-4" aria-hidden="true" />
                                  </a>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </div>

            <DialogFooter className="border-t border-border/80 bg-background px-6 py-4 sm:justify-end">
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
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
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
