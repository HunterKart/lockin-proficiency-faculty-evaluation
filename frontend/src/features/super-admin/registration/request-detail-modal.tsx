import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  approveRegistrationRequest,
  claimRegistrationRequest,
  getRegistrationRequestDetail,
  rejectRegistrationRequest,
  type RegistrationDetail,
} from '@/api/admin/registration'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  approvalReasons,
  rejectionReasons,
} from '@/features/super-admin/registration/decision-reasons'
import { logger } from '@/lib/logger'

interface RequestDetailModalProps {
  requestId: number | null
  open: boolean
  onClose: () => void
  onActionComplete?: () => void
}

function formatName(detail: RegistrationDetail | undefined): string {
  if (!detail) return ''
  const { firstName, lastName } = detail.registrant
  return `${firstName} ${lastName}`.trim()
}

type ApiErrorResponse = {
  error?: {
    code?: string
    message?: string
  }
  message?: string
}

function parseApiError(error: unknown): { code: string | null; message: string | null } {
  if (axios.isAxiosError(error)) {
    const payload = error.response?.data as ApiErrorResponse | undefined
    const code = payload?.error?.code
    const message = payload?.error?.message ?? payload?.message
    return {
      code: typeof code === 'string' && code.trim().length > 0 ? code.trim() : null,
      message: typeof message === 'string' && message.trim().length > 0 ? message.trim() : null,
    }
  }

  if (
    error instanceof Error &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0
  ) {
    return { code: null, message: error.message }
  }

  return { code: null, message: null }
}

const REGISTRANT_EMAIL_CONFLICT_MESSAGE =
  'An account already exists with this registrant email. Ask them to use a different email or invite them via Users.'

function formatErrorMessage(error: unknown, fallback: string): string {
  return parseApiError(error).message ?? fallback
}

export default function RequestDetailModal({
  requestId,
  open,
  onClose,
  onActionComplete,
}: RequestDetailModalProps): JSX.Element {
  const queryClient = useQueryClient()
  const [approvalReason, setApprovalReason] = useState('')
  const [approvalNote, setApprovalNote] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')
  const [rejectionNote, setRejectionNote] = useState('')
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setApprovalReason('')
      setApprovalNote('')
      setRejectionReason('')
      setRejectionNote('')
      setStatusMessage(null)
      setActionError(null)
    }
  }, [open])

  const detailQuery = useQuery({
    queryKey: ['registrationRequest', requestId],
    queryFn: () => getRegistrationRequestDetail(requestId as number),
    enabled: open && requestId != null,
    staleTime: 10_000,
  })

  const detail = detailQuery.data

  const claimMutation = useMutation({
    mutationFn: () => claimRegistrationRequest(requestId as number),
    onSuccess: () => {
      setStatusMessage('Claim activated for this request.')
      setActionError(null)
      toast.success('Claim activated for this request.')
      queryClient
        .invalidateQueries({ queryKey: ['registrationRequest', requestId] })
        .catch(() => {})
      onActionComplete?.()
    },
    onError: (error) => {
      toast.error(formatErrorMessage(error, 'Unable to claim the request. Please try again.'))
      logger.error('super-admin.registration.claim_failed', error)
    },
  })

  const approveMutation = useMutation({
    mutationFn: () =>
      approveRegistrationRequest(requestId as number, {
        reasonCode: approvalReason,
        customNote: approvalNote.length > 0 ? approvalNote : null,
      }),
    onSuccess: () => {
      setStatusMessage('Request approved successfully')
      setActionError(null)
      toast.success('Request approved successfully')
      queryClient
        .invalidateQueries({ queryKey: ['registrationRequest', requestId] })
        .catch(() => {})
      onActionComplete?.()
      setApprovalReason('')
      setApprovalNote('')
    },
    onError: (error) => {
      const { code, message } = parseApiError(error)
      if (code === 'REGISTRANT_EMAIL_IN_USE') {
        setActionError(REGISTRANT_EMAIL_CONFLICT_MESSAGE)
        toast.error(REGISTRANT_EMAIL_CONFLICT_MESSAGE)
      } else {
        const fallback = message ?? 'Approval failed. Please try again.'
        setActionError(fallback)
        toast.error(fallback)
      }
      logger.error('super-admin.registration.approve_failed', error)
    },
  })

  const rejectMutation = useMutation({
    mutationFn: () =>
      rejectRegistrationRequest(requestId as number, {
        reasonCode: rejectionReason,
        customNote: rejectionNote.length > 0 ? rejectionNote : null,
      }),
    onSuccess: () => {
      setStatusMessage('Request rejected')
      setActionError(null)
      toast.success('Request rejected')
      queryClient
        .invalidateQueries({ queryKey: ['registrationRequest', requestId] })
        .catch(() => {})
      onActionComplete?.()
      setRejectionReason('')
      setRejectionNote('')
    },
    onError: (error) => {
      const fallback = formatErrorMessage(error, 'Rejection failed. Please try again.')
      setActionError(fallback)
      toast.error(fallback)
      logger.error('super-admin.registration.reject_failed', error)
    },
  })

  const isClaimed = detail?.claim.status === 'active'
  const isDecisionRecorded = detail?.decision.outcome != null

  const requiresApprovalNote = useMemo(() => {
    const match = approvalReasons.find((reason) => reason.code === approvalReason)
    return match?.requiresNote ?? false
  }, [approvalReason])

  const requiresRejectionNote = useMemo(() => {
    const match = rejectionReasons.find((reason) => reason.code === rejectionReason)
    return match?.requiresNote ?? false
  }, [rejectionReason])

  const approvalDisabled =
    !isClaimed ||
    approvalReason.length === 0 ||
    (requiresApprovalNote && approvalNote.trim().length === 0)
  const rejectionDisabled =
    !isClaimed ||
    rejectionReason.length === 0 ||
    (requiresRejectionNote && rejectionNote.trim().length === 0)

  if (!open) {
    return <></>
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Request details</DialogTitle>
        </DialogHeader>

        {detailQuery.isLoading ? (
          <div className="py-6 text-sm text-muted-foreground">Loading request details…</div>
        ) : detail ? (
          <div className="space-y-6">
            {statusMessage ? (
              <div className="rounded-lg bg-muted/40 p-3 text-sm text-foreground" role="status">
                {statusMessage}
              </div>
            ) : null}
            {actionError ? (
              <div
                className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                role="alert"
              >
                {actionError}
              </div>
            ) : null}

            <section>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Registrant
              </h3>
              <p className="mt-2 text-base font-medium text-foreground">{formatName(detail)}</p>
              <p className="text-sm text-muted-foreground">{detail.registrant.jobTitle}</p>
              <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                <div>Email: {detail.registrant.email}</div>
                {detail.registrant.phone ? <div>Phone: {detail.registrant.phone}</div> : null}
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                University
              </h3>
              <div className="mt-2 text-sm text-muted-foreground">
                <div className="text-base font-medium text-foreground">
                  {detail.university.name}
                </div>
                <div>{detail.university.acronym}</div>
                <div className="mt-1">
                  Website:{' '}
                  <a
                    className="text-primary underline"
                    href={detail.university.website}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {detail.university.website}
                  </a>
                </div>
                <div className="mt-1">
                  {detail.university.street}, {detail.university.city}, {detail.university.country}
                  {detail.university.postalCode ? ` ${detail.university.postalCode}` : ''}
                </div>
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Attachments
              </h3>
              {detail.attachments.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No documents uploaded.</p>
              ) : (
                <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
                  {detail.attachments.map((attachment) => (
                    <li key={attachment.id}>
                      <a
                        href={attachment.downloadUrl ?? '#'}
                        className="text-primary underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {attachment.originalFilename}
                      </a>{' '}
                      ({Math.max(1, Math.round(attachment.fileSize / 1024))} KB)
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Claim status: {detail.claim.status}
                </span>
                {detail.claim.claimedBy ? (
                  <span className="text-sm text-muted-foreground">
                    Claimed by {detail.claim.claimedBy.fullName}
                  </span>
                ) : null}
              </div>
              {!isClaimed && !isDecisionRecorded ? (
                <Button
                  variant="default"
                  onClick={() => claimMutation.mutate()}
                  disabled={claimMutation.isPending}
                >
                  {claimMutation.isPending ? 'Claiming…' : 'Claim request'}
                </Button>
              ) : null}
            </section>

            <section className="grid gap-6 md:grid-cols-2">
              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-foreground">Approve</h4>
                <p className="text-xs text-muted-foreground">
                  Select a reason for approval. Reasons marked as “Other” require a brief note.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="approval-reason">Approval reason</Label>
                  <select
                    id="approval-reason"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    value={approvalReason}
                    onChange={(event) => setApprovalReason(event.target.value)}
                    disabled={!isClaimed || isDecisionRecorded || approveMutation.isPending}
                  >
                    <option value="">Select a reason</option>
                    {approvalReasons.map((reason) => (
                      <option key={reason.code} value={reason.code}>
                        {reason.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="approval-note">
                    {requiresApprovalNote ? 'Additional notes (required)' : 'Additional notes'}
                  </Label>
                  <Textarea
                    id="approval-note"
                    value={approvalNote}
                    onChange={(event) => setApprovalNote(event.target.value)}
                    placeholder="Add context for the approval (optional)"
                    disabled={!isClaimed || isDecisionRecorded || approveMutation.isPending}
                  />
                  {requiresApprovalNote ? (
                    <p className="text-xs text-muted-foreground">
                      A note is required when choosing this reason.
                    </p>
                  ) : null}
                </div>
                <Button
                  onClick={() => approveMutation.mutate()}
                  disabled={approvalDisabled || approveMutation.isPending || isDecisionRecorded}
                >
                  {approveMutation.isPending ? 'Approving…' : 'Approve'}
                </Button>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-foreground">Reject</h4>
                <p className="text-xs text-muted-foreground">
                  Choose a rejection reason and leave guidance so the registrant understands next
                  steps.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="rejection-reason">Rejection reason</Label>
                  <select
                    id="rejection-reason"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    value={rejectionReason}
                    onChange={(event) => setRejectionReason(event.target.value)}
                    disabled={!isClaimed || isDecisionRecorded || rejectMutation.isPending}
                  >
                    <option value="">Select a reason</option>
                    {rejectionReasons.map((reason) => (
                      <option key={reason.code} value={reason.code}>
                        {reason.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rejection-note">
                    {requiresRejectionNote ? 'Additional notes (required)' : 'Additional notes'}
                  </Label>
                  <Textarea
                    id="rejection-note"
                    value={rejectionNote}
                    onChange={(event) => setRejectionNote(event.target.value)}
                    placeholder="Share guidance for the registrant"
                    disabled={!isClaimed || isDecisionRecorded || rejectMutation.isPending}
                  />
                  {requiresRejectionNote ? (
                    <p className="text-xs text-muted-foreground">
                      Provide a note explaining why this reason was selected.
                    </p>
                  ) : null}
                </div>
                <Button
                  variant="destructive"
                  onClick={() => rejectMutation.mutate()}
                  disabled={rejectionDisabled || rejectMutation.isPending || isDecisionRecorded}
                >
                  {rejectMutation.isPending ? 'Rejecting…' : 'Reject'}
                </Button>
              </div>
            </section>

            {detail.decision.outcome ? (
              <section className="rounded-md border border-dashed border-border bg-muted/20 p-3 text-sm text-muted-foreground">
                Decision recorded: <strong>{detail.decision.outcome}</strong>
                {detail.decision.decidedBy ? ` by ${detail.decision.decidedBy.fullName}` : ''}
              </section>
            ) : null}
          </div>
        ) : (
          <div className="py-6 text-sm text-muted-foreground">Unable to load request details.</div>
        )}
      </DialogContent>
    </Dialog>
  )
}
