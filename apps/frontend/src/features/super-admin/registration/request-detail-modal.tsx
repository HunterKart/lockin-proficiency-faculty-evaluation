import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CircleX,
  Clock3,
  Download,
  FileClock,
  Loader2,
  Mail,
  ShieldCheck,
  UserCircle2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  approveRegistrationRequest,
  claimRegistrationRequest,
  downloadRegistrationAttachment,
  getRegistrationRequestDetail,
  moveRegistrationRequestToPendingContract,
  rejectRegistrationRequest,
  resendRegistrationVerification,
  unclaimRegistrationRequest,
  type RegistrationAttachment,
  type RegistrationStatus,
} from '@/api/admin/registration'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { parseApiError } from '@/lib/api-error'
import { logger } from '@/lib/logger'

import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import {
  approvalReasons,
  rejectionReasons,
  type DecisionReasonOption,
} from '@/features/super-admin/registration/decision-reasons'
import { useClaimHeartbeat } from '@/features/super-admin/registration/use-claim-heartbeat'

interface RequestDetailModalProps {
  requestId: number | null
  open: boolean
  onClose: () => void
  onActionComplete?: () => void
}

type DecisionPath = 'approve' | 'reject'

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

function formatClaimCountdown(value: string | null, nowMs: number): string {
  if (!value) {
    return 'Claim timer unavailable'
  }

  const expiresAt = new Date(value).getTime()
  if (!Number.isFinite(expiresAt)) {
    return 'Claim timer unavailable'
  }

  const remainingMs = expiresAt - nowMs
  if (remainingMs <= 0) {
    return 'Claim expired. Reclaim to continue.'
  }

  const remainingSeconds = Math.floor(remainingMs / 1000)
  const hours = Math.floor(remainingSeconds / 3600)
  const minutes = Math.floor((remainingSeconds % 3600) / 60)
  const seconds = remainingSeconds % 60

  if (hours > 0) {
    return `Claim expires in ${hours}h ${minutes}m`
  }
  return `Claim expires in ${minutes}m ${seconds}s`
}

function statusLabel(status: RegistrationStatus): string {
  switch (status) {
    case 'pending_review':
      return 'Pending Review'
    case 'pending_contract':
      return 'Pending Contract'
    case 'approved':
      return 'Approved'
    case 'rejected':
      return 'Rejected'
    case 'archived':
      return 'Archived'
  }
}

function statusClassName(status: RegistrationStatus): string {
  switch (status) {
    case 'pending_review':
      return 'border-amber-200 bg-amber-50 text-amber-700'
    case 'pending_contract':
      return 'border-sky-200 bg-sky-50 text-sky-700'
    case 'approved':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'rejected':
      return 'border-destructive/30 bg-destructive/10 text-destructive'
    case 'archived':
      return 'border-slate-200 bg-slate-50 text-slate-700'
  }
}

function fileKindLabel(attachment: RegistrationAttachment): string {
  if (attachment.mimeType.startsWith('image/')) return 'Image'
  if (attachment.mimeType === 'application/pdf') return 'PDF'
  return 'Document'
}

function isPreviewableAttachment(attachment: RegistrationAttachment): boolean {
  return attachment.mimeType === 'application/pdf' || attachment.mimeType.startsWith('image/')
}

export default function RequestDetailModal({
  requestId,
  open,
  onClose,
  onActionComplete,
}: RequestDetailModalProps): JSX.Element {
  const queryClient = useQueryClient()
  const [decisionPath, setDecisionPath] = useState<DecisionPath | null>(null)
  const [reasonCode, setReasonCode] = useState('')
  const [customNote, setCustomNote] = useState('')
  const [claimLost, setClaimLost] = useState(false)
  const [claimExpiresAt, setClaimExpiresAt] = useState<string | null>(null)
  const [countdownNow, setCountdownNow] = useState(() => Date.now())
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<number | null>(null)
  const [approvalSuccess, setApprovalSuccess] = useState<{
    universityName: string
    email: string
  } | null>(null)
  const [rejectionSuccess, setRejectionSuccess] = useState<{
    universityName: string
    email: string
    reasonLabel: string
    note: string | null
  } | null>(null)

  const detailQuery = useQuery({
    queryKey: ['super-admin', 'registration-request', requestId],
    queryFn: () => getRegistrationRequestDetail(requestId as number),
    enabled: open && requestId !== null,
    staleTime: 10_000,
  })

  const detail = detailQuery.data

  useEffect(() => {
    if (!open) {
      setDecisionPath(null)
      setReasonCode('')
      setCustomNote('')
      setClaimLost(false)
      setClaimExpiresAt(null)
      setDownloadingAttachmentId(null)
      setApprovalSuccess(null)
      setRejectionSuccess(null)
      return
    }

    if (detail?.claim.expiresAt) {
      setClaimExpiresAt(detail.claim.expiresAt)
    } else {
      setClaimExpiresAt(null)
    }
  }, [detail?.claim.expiresAt, open])

  useEffect(() => {
    if (!open || !claimExpiresAt) {
      return
    }

    const timer = window.setInterval(() => {
      setCountdownNow(Date.now())
    }, 1000)

    return () => {
      window.clearInterval(timer)
    }
  }, [claimExpiresAt, open])

  const invalidateRegistrationQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: ['super-admin', 'registration-requests'] })
    if (requestId !== null) {
      await queryClient.invalidateQueries({
        queryKey: ['super-admin', 'registration-request', requestId],
      })
    }
    onActionComplete?.()
  }

  const claimMutation = useMutation({
    mutationFn: () => claimRegistrationRequest(requestId as number),
    onSuccess: async (response) => {
      setClaimLost(false)
      setClaimExpiresAt(response.claimExpiresAt)
      toast.success('Request claimed for review.')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to claim this request right now.')
      logger.error('super-admin.registration.claim_failed', error)
    },
  })

  const unclaimMutation = useMutation({
    mutationFn: () => unclaimRegistrationRequest(requestId as number),
    onSuccess: async () => {
      setClaimLost(false)
      setClaimExpiresAt(null)
      toast.success('Claim released.')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to release the claim.')
      logger.error('super-admin.registration.unclaim_failed', error)
    },
  })

  const pendingContractMutation = useMutation({
    mutationFn: () => moveRegistrationRequestToPendingContract(requestId as number),
    onSuccess: async () => {
      toast.success('Request moved to pending contract.')
      await invalidateRegistrationQueries()
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to move request to pending contract.')
      logger.error('super-admin.registration.pending_contract_failed', error)
    },
  })

  const approveMutation = useMutation({
    mutationFn: (payload: { reasonCode: string; customNote?: string }) =>
      approveRegistrationRequest(requestId as number, payload),
    onSuccess: async () => {
      await invalidateRegistrationQueries()
      setApprovalSuccess({
        universityName: detail?.university.name ?? 'This university',
        email: detail?.registrant.email ?? 'the registered email address',
      })
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to approve this registration request.')
      logger.error('super-admin.registration.approve_failed', error)
    },
  })

  const rejectMutation = useMutation({
    mutationFn: (payload: { reasonCode: string; customNote?: string }) =>
      rejectRegistrationRequest(requestId as number, payload),
    onSuccess: async (_, variables) => {
      await invalidateRegistrationQueries()
      const reasonLabel =
        rejectionReasons.find((option) => option.code === variables.reasonCode)?.label ??
        variables.reasonCode
      setRejectionSuccess({
        universityName: detail?.university.name ?? 'This university',
        email: detail?.registrant.email ?? 'the registered email address',
        reasonLabel,
        note: variables.customNote?.trim() ? variables.customNote.trim() : null,
      })
    },
    onError: (error) => {
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to reject this registration request.')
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
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to resend verification email.')
      logger.error('super-admin.registration.resend_failed', error)
    },
  })

  const canOwnAndDecide =
    detail?.claim.status === 'active' && detail.claim.isOwnedByRequester && !claimLost
  const reviewOpen = detail?.status === 'pending_review' || detail?.status === 'pending_contract'
  const canFinalizeReview = Boolean(canOwnAndDecide && reviewOpen)
  const canMovePendingContract = detail?.status === 'pending_review' && canOwnAndDecide
  const canResend = detail?.status === 'approved' && !detail.activationCompletedAt
  const finalDecisionPath: DecisionPath | null =
    detail?.status === 'approved' ? 'approve' : detail?.status === 'rejected' ? 'reject' : null

  useClaimHeartbeat({
    requestId,
    enabled: open && Boolean(canOwnAndDecide && reviewOpen),
    onHeartbeat: (expiresAt) => {
      setClaimExpiresAt(expiresAt)
      setCountdownNow(Date.now())
    },
    onClaimLost: () => {
      setClaimLost(true)
      setClaimExpiresAt(null)
      toast.error('Claim no longer active. Reclaim to continue.')
      void invalidateRegistrationQueries()
    },
  })

  const reasonOptions = useMemo<DecisionReasonOption[]>(() => {
    if (decisionPath === 'approve') return approvalReasons
    if (decisionPath === 'reject') return rejectionReasons
    return []
  }, [decisionPath])

  const selectedReason = useMemo(
    () => reasonOptions.find((option) => option.code === reasonCode) ?? null,
    [reasonCode, reasonOptions],
  )
  const finalDecisionReasonLabel = useMemo(() => {
    if (!detail?.decision.code) {
      return 'Unavailable'
    }
    const option = [...approvalReasons, ...rejectionReasons].find(
      ({ code }) => code === detail.decision.code,
    )
    return option?.label ?? detail.decision.code
  }, [detail?.decision.code])
  const finalDecisionNote = detail?.decision.note?.trim()
    ? detail.decision.note.trim()
    : 'No additional notes were provided.'
  const hasFooterActions = canMovePendingContract || canResend || reviewOpen

  const requiresNote = selectedReason?.requiresNote ?? false
  const trimmedNote = customNote.trim()
  const canSubmitDecision = Boolean(
    canFinalizeReview &&
      decisionPath &&
      reasonCode &&
      (!requiresNote || trimmedNote.length > 0) &&
      !approveMutation.isPending &&
      !rejectMutation.isPending,
  )

  const handleAttachmentAction = async (attachment: RegistrationAttachment) => {
    if (!attachment.downloadUrl || downloadingAttachmentId !== null) {
      return
    }

    const shouldPreview = isPreviewableAttachment(attachment)
    const previewTab =
      shouldPreview && typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null

    setDownloadingAttachmentId(attachment.id)
    try {
      const { blob, filename } = await downloadRegistrationAttachment(
        attachment.downloadUrl,
        attachment.originalFilename,
      )

      if (shouldPreview && typeof window !== 'undefined') {
        const objectUrl = window.URL.createObjectURL(blob)
        if (previewTab) {
          try {
            previewTab.location.href = objectUrl
            window.setTimeout(() => {
              window.URL.revokeObjectURL(objectUrl)
            }, 60_000)
            return
          } catch (error) {
            if (!previewTab.closed) {
              previewTab.close()
            }
            logger.warn('attachment preview tab navigation failed; falling back to download', error)
          }
        } else {
          const openedPreview = window.open(objectUrl, '_blank')
          if (openedPreview) {
            window.setTimeout(() => {
              window.URL.revokeObjectURL(objectUrl)
            }, 60_000)
            return
          }
        }
        window.URL.revokeObjectURL(objectUrl)
      }

      triggerBlobDownload(blob, filename)
    } catch (error) {
      if (previewTab && !previewTab.closed) {
        previewTab.close()
      }
      const parsed = parseApiError(error)
      toast.error(parsed.message ?? 'Unable to download attachment right now.')
      logger.error('downloadRegistrationAttachment failed', error)
    } finally {
      setDownloadingAttachmentId((current) => (current === attachment.id ? null : current))
    }
  }

  const handleFinalize = () => {
    if (!decisionPath || !reasonCode) {
      return
    }

    const payload: { reasonCode: string; customNote?: string } = {
      reasonCode,
      ...(trimmedNote ? { customNote: trimmedNote } : {}),
    }

    if (decisionPath === 'approve') {
      approveMutation.mutate(payload)
      return
    }

    rejectMutation.mutate(payload)
  }

  const claimBannerStyle = (() => {
    if (claimLost) {
      return 'border-amber-200 bg-amber-50/80 text-amber-900'
    }
    if (canOwnAndDecide) {
      return 'border-primary/30 bg-primary/10 text-foreground'
    }
    if (detail?.claim.status === 'active') {
      return 'border-slate-200 bg-slate-50 text-slate-900'
    }
    return 'border-border bg-muted/20 text-foreground'
  })()

  const hasSuccessModal = Boolean(approvalSuccess || rejectionSuccess)

  const handleSuccessAcknowledge = () => {
    setApprovalSuccess(null)
    setRejectionSuccess(null)
    setDecisionPath(null)
    setReasonCode('')
    setCustomNote('')
    onClose()
  }

  const handleRejectAcknowledge = () => {
    setRejectionSuccess(null)
    setDecisionPath(null)
    setReasonCode('')
    setCustomNote('')
    onClose()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          if (hasSuccessModal) {
            return
          }
          onClose()
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={`!flex max-h-[92vh] w-full flex-col overflow-hidden p-0 ${
          hasSuccessModal
            ? '!max-w-[min(42rem,calc(100vw-2rem))]'
            : '!max-w-[min(70rem,calc(100vw-2rem))]'
        }`}
        onInteractOutside={(event) => {
          if (hasSuccessModal) {
            event.preventDefault()
          }
        }}
        onEscapeKeyDown={(event) => {
          if (hasSuccessModal) {
            event.preventDefault()
          }
        }}
      >
        {detailQuery.isLoading ? (
          <div className="space-y-4 px-6 py-6">
            <DialogHeader className="sr-only">
              <DialogTitle>University Registration Review</DialogTitle>
              <DialogDescription>Loading request details.</DialogDescription>
            </DialogHeader>
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={`registration-detail-skeleton-${index}`} className="h-20 w-full" />
            ))}
          </div>
        ) : detailQuery.isError || !detail ? (
          <div className="space-y-4 px-6 py-6">
            <DialogHeader className="sr-only">
              <DialogTitle>University Registration Review</DialogTitle>
              <DialogDescription>Unable to load request details.</DialogDescription>
            </DialogHeader>
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              Unable to load the request details right now.
            </div>
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : approvalSuccess ? (
          <>
            <DialogHeader className="sr-only">
              <DialogTitle>Registration Approved Successfully</DialogTitle>
              <DialogDescription>
                {approvalSuccess.universityName} has been successfully approved.
              </DialogDescription>
            </DialogHeader>
            <button
              type="button"
              aria-label="Close registration review dialog"
              className="absolute top-4 right-4 inline-flex size-10 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setApprovalSuccess(null)
                onClose()
              }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <div className="flex min-h-[22rem] flex-1 items-center justify-center px-8 py-8">
              <div className="w-full max-w-[44rem] text-center">
                <div className="inline-flex size-20 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600">
                  <CheckCircle2 className="size-10" aria-hidden="true" />
                </div>

                <h3 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">
                  Registration Approved Successfully
                </h3>
                <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {approvalSuccess.universityName}
                  </span>{' '}
                  has been successfully approved. An access link has been sent to{' '}
                  <span className="font-semibold text-foreground">{approvalSuccess.email}</span>.
                </p>

                <div className="mt-5 border-t border-border/80" />

                <div className="mt-6 flex justify-center">
                  <Button
                    type="button"
                    className="h-12 min-w-40 text-base"
                    onClick={handleSuccessAcknowledge}
                  >
                    OK
                  </Button>
                </div>
              </div>
            </div>
          </>
        ) : rejectionSuccess ? (
          <>
            <DialogHeader className="sr-only">
              <DialogTitle>Registration Rejected</DialogTitle>
              <DialogDescription>
                {rejectionSuccess.universityName} was not approved for this review.
              </DialogDescription>
            </DialogHeader>
            <button
              type="button"
              aria-label="Close registration review dialog"
              className="absolute top-4 right-4 inline-flex size-10 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={handleRejectAcknowledge}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <div className="flex min-h-[22rem] flex-1 items-center justify-center px-8 py-8">
              <div className="w-full max-w-[44rem] text-center">
                <div className="inline-flex size-20 items-center justify-center rounded-2xl bg-destructive/12 text-destructive">
                  <CircleX className="size-10" aria-hidden="true" />
                </div>

                <h3 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">
                  Registration Rejected
                </h3>
                <div className="mx-auto mt-4 max-w-2xl space-y-2 text-lg leading-relaxed text-muted-foreground">
                  <p>
                    <span className="font-semibold text-foreground">
                      {rejectionSuccess.universityName}
                    </span>{' '}
                    was not approved for this review.
                  </p>
                  <p>The registrant can submit a new registration after addressing this reason.</p>
                  <p>
                    A rejection email has been sent to{' '}
                    <span className="font-semibold text-foreground">{rejectionSuccess.email}</span>.
                  </p>
                </div>

                <div className="mt-5 border-t border-border/80" />

                <div className="mt-6 flex justify-center">
                  <Button
                    type="button"
                    className="h-12 min-w-40 text-base"
                    onClick={handleRejectAcknowledge}
                  >
                    OK
                  </Button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <DialogHeader className="border-b border-border/80 bg-background px-6 py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground">
                      University Registration Review
                    </DialogTitle>
                    <Badge variant="outline" className={statusClassName(detail.status)}>
                      {statusLabel(detail.status)}
                    </Badge>
                  </div>
                  <DialogDescription className="sr-only">
                    Review the registration request claim, details, and final decision.
                  </DialogDescription>
                </div>

                <DialogClose asChild>
                  <button
                    type="button"
                    aria-label="Close registration review dialog"
                    className="inline-flex size-10 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </DialogClose>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="space-y-6">
                <section className={`rounded-xl border px-4 py-4 ${claimBannerStyle}`}>
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                        <ShieldCheck className="size-4" aria-hidden="true" />
                      </span>
                      <div className="space-y-1 text-sm">
                        {!reviewOpen ? (
                          <>
                            <p className="font-semibold">
                              Final review decision recorded: {statusLabel(detail.status)}.
                            </p>
                            <p className="text-muted-foreground">
                              Claim controls are disabled because this request has already been
                              finalized.
                            </p>
                          </>
                        ) : claimLost ? (
                          <>
                            <p className="font-semibold">Your claim expired during this review.</p>
                            <p className="text-muted-foreground">
                              Reclaim this request to continue and submit a decision.
                            </p>
                          </>
                        ) : canOwnAndDecide ? (
                          <>
                            <p className="font-semibold">Currently claimed by you.</p>
                            <p className="text-muted-foreground">
                              Claim remains active while this review session is open.
                            </p>
                          </>
                        ) : detail.claim.status === 'active' ? (
                          <>
                            <p className="font-semibold">
                              Claimed by {detail.claim.claimedBy?.fullName ?? 'another reviewer'}.
                            </p>
                            <p className="text-muted-foreground">
                              You can view all submission details, but final actions are locked.
                            </p>
                          </>
                        ) : detail.claim.status === 'expired' ? (
                          <>
                            <p className="font-semibold">Previous claim has expired.</p>
                            <p className="text-muted-foreground">
                              Claim this request to continue and submit a final decision.
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="font-semibold">No active claim on this request.</p>
                            <p className="text-muted-foreground">
                              Claim this request to unlock decision controls.
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    {reviewOpen ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {canOwnAndDecide ? (
                          <>
                            <span className="text-sm font-semibold uppercase tracking-[0.08em] text-primary">
                              {formatClaimCountdown(
                                claimExpiresAt ?? detail.claim.expiresAt,
                                countdownNow,
                              )}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => unclaimMutation.mutate()}
                              disabled={unclaimMutation.isPending}
                            >
                              {unclaimMutation.isPending ? (
                                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                              ) : null}
                              Release Claim
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => claimMutation.mutate()}
                            disabled={
                              claimMutation.isPending ||
                              detail.status === 'approved' ||
                              detail.status === 'rejected'
                            }
                          >
                            {claimMutation.isPending ? (
                              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Clock3 className="mr-2 size-4" aria-hidden="true" />
                            )}
                            Claim Request
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary/12 text-primary">
                      <Building2 className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-2xl font-semibold text-foreground">
                        University Information
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Read-only institutional details submitted for onboarding review.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-5">
                    <dl className="grid gap-5 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          University Name
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.university.name}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Acronym
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.university.acronym}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Official Website
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-primary break-all">
                          {detail.university.website}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          University/School ID
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          UP-{String(detail.id).padStart(5, '0')}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Registered Address
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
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
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-primary/12 text-primary">
                      <UserCircle2 className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-2xl font-semibold text-foreground">
                        Registrant Information
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Primary contact details for the person who submitted this request.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-5">
                    <dl className="grid gap-5 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Primary Name
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.registrant.firstName} {detail.registrant.lastName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Corporate Email
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-primary break-all">
                          {detail.registrant.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Role / Designation
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.registrant.jobTitle}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Direct Phone
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.registrant.phone ?? 'Not provided'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          University/School ID
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.registrant.schoolId ?? 'Not provided'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Username
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {detail.registrant.username ?? 'Not provided'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </section>

                <section className="space-y-3">
                  <div>
                    <h3 className="text-2xl font-semibold text-foreground">Attachments</h3>
                    <p className="text-sm text-muted-foreground">
                      Verification documents attached to this registration request.
                    </p>
                  </div>

                  {detail.attachments.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                      No supporting attachment was submitted.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {detail.attachments.map((attachment) => (
                        <div
                          key={attachment.id}
                          className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div>
                            <p className="text-base font-semibold text-foreground">
                              {attachment.originalFilename}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {fileKindLabel(attachment)} ·{' '}
                              {Math.max(1, Math.round(attachment.fileSize / 1024))} KB
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!attachment.downloadUrl || downloadingAttachmentId !== null}
                            onClick={() => {
                              void handleAttachmentAction(attachment)
                            }}
                          >
                            {downloadingAttachmentId === attachment.id ? (
                              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="mr-2 size-4" aria-hidden="true" />
                            )}
                            {downloadingAttachmentId === attachment.id
                              ? isPreviewableAttachment(attachment)
                                ? 'Opening…'
                                : 'Downloading…'
                              : 'Download'}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <Separator />

                <section className="space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <h3 className="text-2xl font-semibold text-foreground">
                        Final Review Decision
                      </h3>
                      {reviewOpen ? (
                        <p className="text-sm text-muted-foreground">
                          Select one decision path and complete supporting reason details before
                          submission.
                        </p>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Decision is finalized and shown below for audit transparency.
                        </p>
                      )}
                    </div>
                    {detail.decision.decidedAt ? (
                      <p className="text-sm text-muted-foreground">
                        Last modified by {detail.decision.decidedBy?.fullName ?? 'System'} at{' '}
                        {formatAbsoluteTimestamp(detail.decision.decidedAt)}
                      </p>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      className={`flex h-14 w-full items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors ${
                        (reviewOpen ? decisionPath : finalDecisionPath) === 'approve'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-foreground hover:bg-muted/40'
                      } ${!canFinalizeReview && reviewOpen ? 'cursor-not-allowed opacity-65' : reviewOpen ? 'cursor-pointer' : 'cursor-default'}`}
                      disabled={!reviewOpen || !canFinalizeReview}
                      onClick={() => {
                        if (!reviewOpen) {
                          return
                        }
                        setDecisionPath('approve')
                        setReasonCode('')
                      }}
                    >
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      Approve Registration
                    </button>

                    <button
                      type="button"
                      className={`flex h-14 w-full items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors ${
                        (reviewOpen ? decisionPath : finalDecisionPath) === 'reject'
                          ? 'border-destructive/70 bg-destructive/10 text-destructive'
                          : 'border-border bg-background text-foreground hover:bg-muted/40'
                      } ${!canFinalizeReview && reviewOpen ? 'cursor-not-allowed opacity-65' : reviewOpen ? 'cursor-pointer' : 'cursor-default'}`}
                      disabled={!reviewOpen || !canFinalizeReview}
                      onClick={() => {
                        if (!reviewOpen) {
                          return
                        }
                        setDecisionPath('reject')
                        setReasonCode('')
                      }}
                    >
                      <AlertCircle className="size-4" aria-hidden="true" />
                      Reject Application
                    </button>
                  </div>

                  {reviewOpen && decisionPath ? (
                    <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                      <div className="space-y-2">
                        <Label
                          htmlFor="registration-review-reason"
                          className="text-xs uppercase tracking-[0.08em] text-muted-foreground"
                        >
                          Primary Reason For Decision
                        </Label>
                        <Select
                          value={reasonCode}
                          onValueChange={setReasonCode}
                          disabled={!canFinalizeReview}
                        >
                          <SelectTrigger
                            id="registration-review-reason"
                            className="w-full bg-background"
                          >
                            <SelectValue
                              placeholder={
                                decisionPath === 'approve'
                                  ? 'Select approval reason'
                                  : 'Select rejection reason'
                              }
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {reasonOptions.map((option) => (
                              <SelectItem key={option.code} value={option.code}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {selectedReason ? (
                          <p className="text-sm text-muted-foreground">
                            {selectedReason.description}
                          </p>
                        ) : null}
                      </div>

                      <div className="space-y-2">
                        <Label
                          htmlFor="registration-review-note"
                          className="text-xs uppercase tracking-[0.08em] text-muted-foreground"
                        >
                          Additional Audit Notes
                        </Label>
                        <Textarea
                          id="registration-review-note"
                          value={customNote}
                          onChange={(event) => setCustomNote(event.target.value)}
                          placeholder="Enter specific audit observations for the permanent record."
                          rows={4}
                          disabled={!canFinalizeReview}
                          aria-invalid={requiresNote && trimmedNote.length === 0 ? 'true' : 'false'}
                        />
                        {requiresNote && trimmedNote.length === 0 ? (
                          <p className="text-sm text-destructive">
                            A note is required when the reason is Other.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {!reviewOpen ? (
                    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Primary Reason For Decision
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {finalDecisionReasonLabel}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                          Additional Notes
                        </p>
                        <p className="mt-1 text-sm text-foreground">{finalDecisionNote}</p>
                      </div>
                    </div>
                  ) : null}

                  {!canFinalizeReview && reviewOpen ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                      Decision controls are locked. Claim ownership is required to finalize this
                      review.
                    </div>
                  ) : null}
                </section>

                <section className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-muted/20 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      Submitted
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {formatAbsoluteTimestamp(detail.submittedAt)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-muted/20 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      Verification Email Sent
                    </p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {formatAbsoluteTimestamp(detail.approvalEmailSentAt)}
                    </p>
                  </div>
                </section>
              </div>
            </div>

            <div className="border-t border-border/80 bg-background px-6 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  className="justify-start px-0"
                  onClick={onClose}
                >
                  Discard Draft
                </Button>

                {hasFooterActions ? (
                  <div className="flex flex-wrap items-center justify-end gap-2">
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
                          <FileClock className="mr-2 size-4" aria-hidden="true" />
                        )}
                        Mark as Pending Contract
                      </Button>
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
                        Resend Verification
                      </Button>
                    ) : null}

                    {reviewOpen ? (
                      <Button type="button" onClick={handleFinalize} disabled={!canSubmitDecision}>
                        {approveMutation.isPending || rejectMutation.isPending ? (
                          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
                        )}
                        Finalize &amp; Submit Review
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
