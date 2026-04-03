import type { JSX, ReactNode } from 'react'
import { useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, FileCheck2, Loader2, Mail, XCircle } from 'lucide-react'
import { toast } from 'sonner'

import {
  approveRegistrationRequest,
  getRegistrationRequestDetail,
  moveRegistrationRequestToPendingContract,
  rejectRegistrationRequest,
  resendRegistrationVerification,
  type RegistrationAttachment,
  type RegistrationDetail,
} from '@/api/admin/registration'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { logger } from '@/lib/logger'

interface RequestDetailModalProps {
  requestId: number | null
  open: boolean
  onClose: () => void
  onActionComplete?: () => void
}

function formatAbsoluteTimestamp(value: string | null | undefined): string {
  if (!value) return 'Unavailable'
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return 'Unavailable'
  }
}

function statusLabel(status: RegistrationDetail['status']): string {
  switch (status) {
    case 'pending_review':
      return 'Pending review'
    case 'pending_contract':
      return 'Pending contract'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
  }
}

function statusClassName(status: RegistrationDetail['status']): string {
  switch (status) {
    case 'pending_review':
      return 'border-amber-200 bg-amber-50 text-amber-700'
    case 'pending_contract':
      return 'border-sky-200 bg-sky-50 text-sky-700'
    case 'approved':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'rejected':
      return 'border-destructive/30 bg-destructive/10 text-destructive'
  }
}

function fileKindLabel(attachment: RegistrationAttachment): string {
  if (attachment.mimeType.startsWith('image/')) {
    return 'Image'
  }
  if (attachment.mimeType === 'application/pdf') {
    return 'PDF'
  }
  return 'Document'
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  )
}

export default function RequestDetailModal({
  requestId,
  open,
  onClose,
  onActionComplete,
}: RequestDetailModalProps): JSX.Element {
  const queryClient = useQueryClient()
  const [moaConfirmed, setMoaConfirmed] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')

  const detailQuery = useQuery({
    queryKey: ['super-admin', 'registration-request', requestId],
    queryFn: () => getRegistrationRequestDetail(requestId as number),
    enabled: open && requestId !== null,
    staleTime: 10_000,
  })

  const invalidateRegistrationQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ['super-admin', 'registration-requests'] })
    if (requestId !== null) {
      await queryClient.invalidateQueries({
        queryKey: ['super-admin', 'registration-request', requestId],
      })
    }
    onActionComplete?.()
  }

  const pendingContractMutation = useMutation({
    mutationFn: () => moveRegistrationRequestToPendingContract(requestId as number),
    onSuccess: async () => {
      toast.success('Request moved to pending contract.')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      toast.error('Unable to move the request to pending contract.')
      logger.error('super-admin.registration.pending_contract_failed', error)
    },
  })

  const approveMutation = useMutation({
    mutationFn: () => approveRegistrationRequest(requestId as number, { moaConfirmed: true }),
    onSuccess: async () => {
      toast.success('Registration request approved. Verification email sent.')
      setMoaConfirmed(false)
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      toast.error('Unable to approve the registration request.')
      logger.error('super-admin.registration.approve_failed', error)
    },
  })

  const rejectMutation = useMutation({
    mutationFn: () =>
      rejectRegistrationRequest(requestId as number, { reason: rejectionReason.trim() }),
    onSuccess: async () => {
      toast.success('Registration request rejected.')
      setRejectionReason('')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      toast.error('Unable to reject the registration request.')
      logger.error('super-admin.registration.reject_failed', error)
    },
  })

  const resendMutation = useMutation({
    mutationFn: () => resendRegistrationVerification(requestId as number),
    onSuccess: async () => {
      toast.success('Verification email resent.')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      toast.error('Unable to resend the verification email.')
      logger.error('super-admin.registration.resend_failed', error)
    },
  })

  const detail = detailQuery.data
  const canMovePendingContract = detail?.status === 'pending_review'
  const canApprove = detail?.status === 'pending_review' || detail?.status === 'pending_contract'
  const canReject = detail?.status === 'pending_review'
  const canResend = detail?.status === 'approved' && !detail.activationCompletedAt

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setMoaConfirmed(false)
          setRejectionReason('')
          onClose()
        }
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Registration request</DialogTitle>
          <DialogDescription>
            Review the full submission before approving or rejecting the request.
          </DialogDescription>
        </DialogHeader>

        {detailQuery.isLoading ? (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={`registration-detail-skeleton-${index}`} className="h-20 w-full" />
            ))}
          </div>
        ) : detailQuery.isError || !detail ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            Unable to load the request details right now.
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-foreground">{detail.university.name}</h2>
                <p className="text-sm text-muted-foreground">
                  Submitted by {detail.registrant.firstName} {detail.registrant.lastName}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Submitted {formatAbsoluteTimestamp(detail.submittedAt)}
                </p>
              </div>
              <Badge variant="outline" className={statusClassName(detail.status)}>
                {statusLabel(detail.status)}
              </Badge>
            </div>

            <Section title="University details">
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">University name</dt>
                  <dd className="text-sm font-medium text-foreground">{detail.university.name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Acronym</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {detail.university.acronym}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">University type</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {detail.university.universityType}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Website</dt>
                  <dd className="text-sm font-medium text-foreground break-all">
                    {detail.university.website}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Address</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {[
                      detail.university.street,
                      detail.university.city,
                      detail.university.province,
                      detail.university.country,
                      detail.university.postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </dd>
                </div>
              </dl>
            </Section>

            <Section title="Registrant details">
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Name</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {detail.registrant.firstName} {detail.registrant.lastName}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Designation</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {detail.registrant.jobTitle}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Email</dt>
                  <dd className="text-sm font-medium text-foreground break-all">
                    {detail.registrant.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Contact number</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {detail.registrant.phone ?? 'Not provided'}
                  </dd>
                </div>
              </dl>
            </Section>

            <Section title="Submitted document">
              {detail.attachments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No attachment was submitted.</p>
              ) : (
                <div className="space-y-3">
                  {detail.attachments.map((attachment) => (
                    <div
                      key={attachment.id}
                      className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {attachment.originalFilename}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {fileKindLabel(attachment)} ·{' '}
                          {Math.max(1, Math.round(attachment.fileSize / 1024))} KB
                        </p>
                      </div>
                      {attachment.downloadUrl ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            window.open(
                              attachment.downloadUrl ?? '',
                              '_blank',
                              'noopener,noreferrer',
                            )
                          }
                        >
                          <Download className="mr-2 size-4" aria-hidden="true" />
                          Download
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Section>

            <Section title="Status history">
              <div className="space-y-3 rounded-lg border border-border p-4">
                {detail.statusHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No status changes recorded yet.</p>
                ) : (
                  detail.statusHistory.map((entry, index) => (
                    <div
                      key={`${entry.action}-${entry.occurredAt}-${index}`}
                      className="flex flex-col gap-1 border-l border-border pl-4"
                    >
                      <p className="text-sm font-medium text-foreground">
                        {statusLabel(entry.status)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.actor?.fullName ?? 'System'} ·{' '}
                        {formatAbsoluteTimestamp(entry.occurredAt)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Section>

            <Section title="Decision and activation">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Decision timestamp</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatAbsoluteTimestamp(detail.decision.decidedAt)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Verification email sent</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatAbsoluteTimestamp(detail.approvalEmailSentAt)}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Rejection reason or approval note</p>
                  <p className="text-sm font-medium text-foreground">
                    {detail.decision.note ?? 'No additional note recorded.'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Activation completed</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatAbsoluteTimestamp(detail.activationCompletedAt)}
                  </p>
                </div>
              </div>
            </Section>

            {canMovePendingContract || canApprove || canReject || canResend ? (
              <>
                <Separator />
                <Section title="Actions">
                  <div className="space-y-4">
                    {canMovePendingContract ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => pendingContractMutation.mutate()}
                        disabled={pendingContractMutation.isPending}
                      >
                        {pendingContractMutation.isPending ? (
                          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <FileCheck2 className="mr-2 size-4" aria-hidden="true" />
                        )}
                        Mark as pending contract
                      </Button>
                    ) : null}

                    {canApprove ? (
                      <div className="space-y-3 rounded-lg border border-border p-4">
                        <div className="flex items-start gap-3">
                          <Checkbox
                            id="registration-approve-moa"
                            checked={moaConfirmed}
                            onChange={(event) => setMoaConfirmed(event.currentTarget.checked)}
                          />
                          <div className="space-y-1">
                            <Label
                              htmlFor="registration-approve-moa"
                              className="text-sm font-medium"
                            >
                              I confirm that a Memorandum of Agreement has been signed with this
                              university
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              Approving will send a 72-hour verification link to the registrant.
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          onClick={() => approveMutation.mutate()}
                          disabled={!moaConfirmed || approveMutation.isPending}
                        >
                          {approveMutation.isPending ? (
                            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
                          )}
                          Approve
                        </Button>
                      </div>
                    ) : null}

                    {canReject ? (
                      <div className="space-y-3 rounded-lg border border-border p-4">
                        <div className="space-y-2">
                          <Label htmlFor="registration-rejection-reason">Rejection reason</Label>
                          <Textarea
                            id="registration-rejection-reason"
                            value={rejectionReason}
                            onChange={(event) => setRejectionReason(event.target.value)}
                            placeholder="Enter the rejection reason to send to the registrant."
                            rows={4}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => rejectMutation.mutate()}
                          disabled={rejectionReason.trim().length === 0 || rejectMutation.isPending}
                        >
                          {rejectMutation.isPending ? (
                            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <XCircle className="mr-2 size-4" aria-hidden="true" />
                          )}
                          Reject
                        </Button>
                      </div>
                    ) : null}

                    {canResend ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => resendMutation.mutate()}
                        disabled={resendMutation.isPending}
                      >
                        {resendMutation.isPending ? (
                          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Mail className="mr-2 size-4" aria-hidden="true" />
                        )}
                        Resend verification email
                      </Button>
                    ) : null}
                  </div>
                </Section>
              </>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
