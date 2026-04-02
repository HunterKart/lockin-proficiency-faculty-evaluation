import type { JSX, ReactNode } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'

import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CircleAlert,
  CircleX,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  LockKeyhole,
  Mail,
  Phone,
  ShieldCheck,
  type LucideIcon,
  UserRoundCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  approveRegistrationRequest,
  claimRegistrationRequest,
  getRegistrationRequestDetail,
  rejectRegistrationRequest,
  type RegistrationAttachment,
  type RegistrationDetail,
} from '@/api/admin/registration'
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
import { Label } from '@/components/ui/label'
import { SelectField } from '@/components/ui/select-field'
import { Textarea } from '@/components/ui/textarea'
import {
  approvalReasons,
  rejectionReasons,
  type DecisionReasonOption,
} from '@/features/super-admin/registration/decision-reasons'
import { logger } from '@/lib/logger'
import { cn } from '@/lib/utils'

interface RequestDetailModalProps {
  requestId: number | null
  open: boolean
  onClose: () => void
  onActionComplete?: () => void
}

type ReviewDecision = 'approve' | 'reject'

type ApprovalResult = Awaited<ReturnType<typeof approveRegistrationRequest>>

type CompletionState =
  | {
      kind: 'approved'
      result: ApprovalResult
    }
  | {
      kind: 'rejected'
    }

type ApiErrorResponse = {
  error?: {
    code?: string
    message?: string
  }
  message?: string
}

type AttachmentVisual = {
  Icon: LucideIcon
  tileClassName: string
  iconClassName: string
  kindLabel: string
}

const REGISTRANT_EMAIL_CONFLICT_MESSAGE =
  'An account already exists with this registrant email. Ask them to use a different email or invite them via Users.'

function formatRegistrantName(detail: RegistrationDetail | undefined): string {
  if (!detail) return ''
  const { firstName, lastName } = detail.registrant
  return `${firstName} ${lastName}`.trim()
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

function formatErrorMessage(error: unknown, fallback: string): string {
  return parseApiError(error).message ?? fallback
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

function normalizeWebsiteHref(website: string): string {
  return website.startsWith('http') ? website : `https://${website}`
}

function extractPrimaryDomain(detail: RegistrationDetail): string {
  const website = detail.university.website.trim()
  if (website.length > 0) {
    try {
      const normalized = website.startsWith('http') ? website : `https://${website}`
      return new URL(normalized).hostname.replace(/^www\./, '')
    } catch {
      // Fall through to the registrant domain if the website is malformed.
    }
  }

  const emailDomain = detail.registrant.email.split('@')[1]?.trim()
  return emailDomain && emailDomain.length > 0 ? emailDomain : 'institution.example'
}

function buildReferenceId(detail: RegistrationDetail): string {
  const referenceDate =
    detail.claim.claimStartedAt ?? detail.claim.lastHeartbeatAt ?? detail.decision.decidedAt
  const referenceYear = referenceDate
    ? new Date(referenceDate).getFullYear()
    : new Date().getFullYear()
  const acronym = detail.university.acronym.trim().toUpperCase() || 'UNI'
  return `REG-${referenceYear}-${acronym}-${String(detail.id).padStart(3, '0')}`
}

function buildUniversitySchoolId(detail: RegistrationDetail): string {
  const acronym = detail.university.acronym.trim().toUpperCase() || 'UNI'
  return `${acronym}-${String(detail.id).padStart(5, '0')}`
}

function formatAbsoluteTimestamp(value: string | null | undefined): string {
  if (!value) {
    return 'Unavailable'
  }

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

function formatRelativeTime(value: string | null | undefined): string {
  if (!value) {
    return 'Recently'
  }

  const timestamp = new Date(value)
  if (Number.isNaN(timestamp.getTime())) {
    return 'Recently'
  }

  const diffMs = timestamp.getTime() - Date.now()
  const diffMinutes = Math.round(diffMs / (1000 * 60))
  const formatter = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' })

  if (Math.abs(diffMinutes) < 60) {
    return formatter.format(diffMinutes, 'minute')
  }

  const diffHours = Math.round(diffMinutes / 60)
  if (Math.abs(diffHours) < 24) {
    return formatter.format(diffHours, 'hour')
  }

  const diffDays = Math.round(diffHours / 24)
  return formatter.format(diffDays, 'day')
}

function formatFileSize(fileSize: number): string {
  if (fileSize < 1024) {
    return `${fileSize} B`
  }

  if (fileSize < 1024 * 1024) {
    return `${Math.max(1, Math.round(fileSize / 1024))} KB`
  }

  return `${(fileSize / (1024 * 1024)).toFixed(1)} MB`
}

function getAttachmentVisual(attachment: RegistrationAttachment): AttachmentVisual {
  const filename = attachment.originalFilename.toLowerCase()
  const mimeType = attachment.mimeType.toLowerCase()

  if (mimeType.includes('sheet') || filename.endsWith('.xls') || filename.endsWith('.xlsx')) {
    return {
      Icon: FileSpreadsheet,
      tileClassName: 'bg-emerald-500/12',
      iconClassName: 'text-emerald-600',
      kindLabel: 'Spreadsheet',
    }
  }

  if (mimeType.startsWith('image/')) {
    return {
      Icon: FileImage,
      tileClassName: 'bg-sky-500/12',
      iconClassName: 'text-sky-600',
      kindLabel: 'Image',
    }
  }

  if (
    mimeType.includes('zip') ||
    mimeType.includes('compressed') ||
    filename.endsWith('.zip') ||
    filename.endsWith('.rar')
  ) {
    return {
      Icon: FileArchive,
      tileClassName: 'bg-amber-500/14',
      iconClassName: 'text-amber-600',
      kindLabel: 'Archive',
    }
  }

  return {
    Icon: FileText,
    tileClassName: 'bg-rose-500/12',
    iconClassName: 'text-rose-600',
    kindLabel: 'Document',
  }
}

function buildAttachmentMetaLine(
  attachment: RegistrationAttachment,
  detail: RegistrationDetail,
): string {
  const activityDate =
    detail.claim.claimStartedAt ?? detail.claim.lastHeartbeatAt ?? detail.decision.decidedAt
  if (!activityDate) {
    return `${getAttachmentVisual(attachment).kindLabel} · ${formatFileSize(attachment.fileSize)}`
  }

  return `${formatFileSize(attachment.fileSize)} · Updated ${formatAbsoluteTimestamp(activityDate)}`
}

function resolveReasonLabel(
  code: string | null | undefined,
  options: DecisionReasonOption[],
): string | null {
  if (!code) {
    return null
  }

  return options.find((option) => option.code === code)?.label ?? code
}

function getStatusBadgeClassName(detail: RegistrationDetail): string {
  if (detail.decision.outcome === 'approved') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }

  if (detail.decision.outcome === 'rejected') {
    return 'border-destructive/20 bg-destructive/10 text-destructive'
  }

  return 'border-amber-200 bg-amber-50 text-amber-700'
}

function getStatusLabel(detail: RegistrationDetail): string {
  if (detail.decision.outcome === 'approved') {
    return 'Approved'
  }

  if (detail.decision.outcome === 'rejected') {
    return 'Rejected'
  }

  return 'Pending Review'
}

function getStatusIcon(detail: RegistrationDetail): JSX.Element {
  if (detail.decision.outcome === 'approved') {
    return <CheckCircle2 className="size-3.5" aria-hidden="true" />
  }

  if (detail.decision.outcome === 'rejected') {
    return <CircleX className="size-3.5" aria-hidden="true" />
  }

  return <CircleAlert className="size-3.5" aria-hidden="true" />
}

function buildApprovalSummary(detail: RegistrationDetail, result: ApprovalResult) {
  const primaryDomain = extractPrimaryDomain(detail)
  const loginId = `admin.${detail.university.acronym.trim().toLowerCase()}@${primaryDomain}`
  const temporaryAccessKey = `TMP-${detail.university.acronym.trim().toUpperCase()}-${String(
    result.firstAdminUserId,
  ).padStart(4, '0')}`

  return {
    loginId,
    role: 'Institutional Administrator',
    temporaryAccessKey,
  }
}

function ReviewInfoField({
  label,
  value,
  className,
  valueClassName,
}: {
  label: string
  value: ReactNode
  className?: string
  valueClassName?: string
}): JSX.Element {
  return (
    <div className={cn('space-y-1.5', className)}>
      <p className="text-[0.7rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
        {label}
      </p>
      <div className={cn('text-sm leading-6 font-medium text-foreground', valueClassName)}>
        {value}
      </div>
    </div>
  )
}

function ReviewSectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description?: string
}): JSX.Element {
  return (
    <div className="flex items-start gap-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/8 text-primary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <h3 className="text-lg font-semibold text-foreground">{title}</h3>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
    </div>
  )
}

function DecisionOptionCard({
  label,
  icon: Icon,
  selected,
  tone,
  onClick,
  disabled,
}: {
  label: string
  icon: LucideIcon
  selected: boolean
  tone: ReviewDecision
  onClick: () => void
  disabled?: boolean
}): JSX.Element {
  const selectedClassName =
    tone === 'approve'
      ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
      : 'border-destructive/70 bg-destructive/5 ring-2 ring-destructive/15'
  const iconClassName = tone === 'approve' ? 'text-primary' : 'text-destructive'

  return (
    <button
      type="button"
      className={cn(
        'flex min-h-16 w-full items-center justify-center gap-3 rounded-xl border bg-background px-5 py-4 text-left text-sm font-semibold text-foreground transition-colors',
        selected ? selectedClassName : 'border-border hover:border-primary/40 hover:bg-muted/20',
        disabled && 'cursor-not-allowed opacity-60 hover:border-border hover:bg-background',
      )}
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon className={cn('size-5 shrink-0', iconClassName)} aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}

export default function RequestDetailModal({
  requestId,
  open,
  onClose,
  onActionComplete,
}: RequestDetailModalProps): JSX.Element {
  const queryClient = useQueryClient()
  const decisionFormRef = useRef<HTMLDivElement | null>(null)
  const [selectedDecision, setSelectedDecision] = useState<ReviewDecision | null>(null)
  const [approvalReason, setApprovalReason] = useState('')
  const [approvalNote, setApprovalNote] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')
  const [rejectionNote, setRejectionNote] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [completionState, setCompletionState] = useState<CompletionState | null>(null)
  const [isTemporaryKeyVisible, setIsTemporaryKeyVisible] = useState(false)

  useEffect(() => {
    if (!open) {
      setSelectedDecision(null)
      setApprovalReason('')
      setApprovalNote('')
      setRejectionReason('')
      setRejectionNote('')
      setActionError(null)
      setCompletionState(null)
      setIsTemporaryKeyVisible(false)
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
        customNote: approvalNote.trim().length > 0 ? approvalNote : null,
      }),
    onSuccess: (result) => {
      if (detail) {
        setCompletionState({ kind: 'approved', result })
      }
      setActionError(null)
      toast.success('Request approved successfully')
      queryClient
        .invalidateQueries({ queryKey: ['registrationRequest', requestId] })
        .catch(() => {})
      onActionComplete?.()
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
        customNote: rejectionNote.trim().length > 0 ? rejectionNote : null,
      }),
    onSuccess: () => {
      setCompletionState({ kind: 'rejected' })
      setActionError(null)
      toast.success('Request rejected')
      queryClient
        .invalidateQueries({ queryKey: ['registrationRequest', requestId] })
        .catch(() => {})
      onActionComplete?.()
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
  const selectedApprovalReason = useMemo(
    () => approvalReasons.find((reason) => reason.code === approvalReason) ?? null,
    [approvalReason],
  )
  const selectedRejectionReason = useMemo(
    () => rejectionReasons.find((reason) => reason.code === rejectionReason) ?? null,
    [rejectionReason],
  )
  const requiresApprovalNote = selectedApprovalReason?.requiresNote ?? false
  const requiresRejectionNote = selectedRejectionReason?.requiresNote ?? false
  const isSubmitting = approveMutation.isPending || rejectMutation.isPending
  const hasDraft =
    selectedDecision != null ||
    approvalReason.length > 0 ||
    approvalNote.length > 0 ||
    rejectionReason.length > 0 ||
    rejectionNote.length > 0 ||
    actionError != null

  const approvalSummary =
    detail && completionState?.kind === 'approved'
      ? buildApprovalSummary(detail, completionState.result)
      : null

  const finalizeDisabled =
    isSubmitting ||
    !isClaimed ||
    isDecisionRecorded ||
    (selectedDecision === null
      ? true
      : selectedDecision === 'approve'
        ? approvalReason.length === 0 || (requiresApprovalNote && approvalNote.trim().length === 0)
        : rejectionReason.length === 0 ||
          (requiresRejectionNote && rejectionNote.trim().length === 0))

  const decisionMetaName =
    detail?.decision.decidedBy?.fullName ??
    detail?.claim.claimedBy?.fullName ??
    'the assigned reviewer'
  const decisionMetaTimestamp =
    detail?.decision.decidedAt ?? detail?.claim.lastHeartbeatAt ?? detail?.claim.claimStartedAt

  useEffect(() => {
    if (selectedDecision == null || isDecisionRecorded) {
      return
    }

    const target = decisionFormRef.current
    if (!target) {
      return
    }

    const requestAnimationFrameId = window.requestAnimationFrame(() => {
      const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      })
    })

    return () => window.cancelAnimationFrame(requestAnimationFrameId)
  }, [isDecisionRecorded, selectedDecision])

  const handleDecisionSelect = (decision: ReviewDecision) => {
    if (!isClaimed || isDecisionRecorded || isSubmitting) {
      return
    }

    setSelectedDecision(decision)
    setActionError(null)
  }

  const handleDiscardDraft = () => {
    setSelectedDecision(null)
    setApprovalReason('')
    setApprovalNote('')
    setRejectionReason('')
    setRejectionNote('')
    setActionError(null)
  }

  const handleFinalize = () => {
    if (selectedDecision === 'approve') {
      approveMutation.mutate()
      return
    }

    if (selectedDecision === 'reject') {
      rejectMutation.mutate()
    }
  }

  const handleCopyTemporaryKey = async () => {
    if (!approvalSummary) {
      return
    }

    try {
      await navigator.clipboard.writeText(approvalSummary.temporaryAccessKey)
      toast.success('Temporary access key copied.')
    } catch (error) {
      toast.error('Unable to copy the temporary access key.')
      logger.error('super-admin.registration.copy_temp_key_failed', error)
    }
  }

  if (!open) {
    return <></>
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="backdrop-blur-[2px]"
        className={cn(
          'overflow-hidden border-border/80 bg-background p-0 shadow-2xl',
          completionState
            ? 'rounded-[22px] sm:max-w-[620px]'
            : 'max-h-[92vh] rounded-[22px] sm:max-w-[1180px] xl:max-w-[1240px]',
        )}
      >
        {detailQuery.isLoading ? (
          <div className="px-6 py-8">
            <DialogHeader className="sr-only">
              <DialogTitle>University Registration Review</DialogTitle>
              <DialogDescription>Loading university registration request.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Loading registration review…</p>
          </div>
        ) : detail && completionState?.kind === 'approved' && approvalSummary ? (
          <div className="flex flex-col">
            <div className="px-8 py-8 text-center sm:px-10">
              <DialogHeader className="items-center space-y-4 text-center">
                <span className="inline-flex size-16 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
                  <CheckCircle2 className="size-8" aria-hidden="true" />
                </span>
                <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground">
                  Registration Approved Successfully
                </DialogTitle>
                <DialogDescription className="mx-auto max-w-md text-base leading-7">
                  The university has been successfully onboarded to Proficiency. Administrative
                  credentials are now active.
                </DialogDescription>
              </DialogHeader>

              <div className="mt-8 space-y-4 text-left">
                <div className="rounded-2xl border border-border bg-muted/20 p-5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <ShieldCheck className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="text-sm font-semibold text-foreground">
                      Administrative Account Summary
                    </h3>
                  </div>

                  <div className="mt-5 space-y-4">
                    <div className="flex flex-col gap-1 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                      <span className="text-sm font-medium text-muted-foreground">User ID</span>
                      <span className="text-sm font-semibold text-foreground">
                        {approvalSummary.loginId}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                      <span className="text-sm font-medium text-muted-foreground">Role</span>
                      <span className="text-sm font-semibold text-foreground">
                        {approvalSummary.role}
                      </span>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                      <span className="text-sm font-medium text-muted-foreground">
                        Temporary Access Key
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <div className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground">
                          <span>
                            {isTemporaryKeyVisible
                              ? approvalSummary.temporaryAccessKey
                              : '••••••••••••'}
                          </span>
                          <button
                            type="button"
                            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                            aria-label={
                              isTemporaryKeyVisible
                                ? 'Hide temporary access key'
                                : 'Show temporary access key'
                            }
                            onClick={() => setIsTemporaryKeyVisible((current) => !current)}
                          >
                            {isTemporaryKeyVisible ? (
                              <EyeOff className="size-4" aria-hidden="true" />
                            ) : (
                              <Eye className="size-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleCopyTemporaryKey}
                        >
                          <Copy className="mr-2 size-4" aria-hidden="true" />
                          Copy
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-border bg-background p-4">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Mail className="size-5" aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Email Sent</p>
                      <p className="text-sm text-muted-foreground">
                        Welcome instructions sent to the registered inbox.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <DialogFooter className="border-t border-border/80 bg-background px-8 py-5 sm:justify-between">
              <Button type="button" variant="outline" onClick={onClose}>
                View Onboarding Dashboard
              </Button>
              <Button type="button" onClick={onClose}>
                Go to University Directory
                <ArrowRight className="ml-2 size-4" aria-hidden="true" />
              </Button>
            </DialogFooter>
          </div>
        ) : detail && completionState?.kind === 'rejected' ? (
          <div className="flex flex-col">
            <div className="px-8 py-8 text-center sm:px-10">
              <DialogHeader className="items-center space-y-4 text-center">
                <span className="inline-flex size-16 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                  <CircleX className="size-8" aria-hidden="true" />
                </span>
                <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground">
                  Application Rejected
                </DialogTitle>
                <DialogDescription className="mx-auto max-w-md text-base leading-7">
                  The registration request has been marked as rejected and resubmission guidance has
                  been saved.
                </DialogDescription>
              </DialogHeader>
            </div>

            <DialogFooter className="border-t border-border/80 bg-background px-8 py-5 sm:justify-between">
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button type="button" onClick={onClose}>
                Return to Registration Queue
              </Button>
            </DialogFooter>
          </div>
        ) : detail ? (
          <div className="flex max-h-[92vh] flex-col">
            <DialogHeader className="border-b border-border/80 bg-background px-7 py-6">
              <div className="flex items-start justify-between gap-6">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground">
                      University Registration Review
                    </DialogTitle>
                    <Badge variant="outline" className={getStatusBadgeClassName(detail)}>
                      {getStatusIcon(detail)}
                      {getStatusLabel(detail)}
                    </Badge>
                  </div>
                  <DialogDescription className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                    <span>Reference ID:</span>
                    <span className="rounded-md bg-muted/50 px-2.5 py-1 text-[0.68rem] text-foreground/80">
                      {buildReferenceId(detail)}
                    </span>
                  </DialogDescription>
                </div>

                <DialogClose asChild>
                  <button
                    type="button"
                    aria-label="Close review modal"
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </DialogClose>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-7 py-6">
              <div className="space-y-8">
                {detail.claim.claimedBy ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-primary/15 bg-primary/8 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 text-sm text-foreground">
                      <span className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                        <LockKeyhole className="size-4" aria-hidden="true" />
                      </span>
                      <div className="space-y-0.5">
                        <p className="font-medium">
                          Currently claimed by {detail.claim.claimedBy.fullName} (Reviewer)
                        </p>
                        <p className="text-muted-foreground">
                          Claim remains active while this review session is in progress.
                        </p>
                      </div>
                    </div>
                    <p className="text-xs font-semibold tracking-[0.12em] text-primary uppercase">
                      Assigned {formatRelativeTime(detail.claim.claimStartedAt)}
                    </p>
                  </div>
                ) : !isDecisionRecorded ? (
                  <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/20 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 text-sm text-foreground">
                      <span className="inline-flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Clock3 className="size-4" aria-hidden="true" />
                      </span>
                      <div className="space-y-0.5">
                        <p className="font-medium">This request is currently unclaimed.</p>
                        <p className="text-muted-foreground">
                          Claim it to unlock the review decision controls.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => claimMutation.mutate()}
                      disabled={claimMutation.isPending}
                    >
                      {claimMutation.isPending ? (
                        <>
                          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                          Claiming…
                        </>
                      ) : (
                        'Claim request'
                      )}
                    </Button>
                  </div>
                ) : null}

                <section className="space-y-4">
                  <ReviewSectionHeading
                    icon={Building2}
                    title="University Information"
                    description="Read-only institutional details submitted for onboarding review."
                  />
                  <div className="rounded-2xl border border-border bg-muted/20 p-5">
                    <div className="flex flex-col gap-5 lg:flex-row">
                      <div className="flex shrink-0 items-start">
                        <div className="flex h-24 w-24 flex-col items-center justify-center rounded-xl border border-border/80 bg-background text-center">
                          <Building2 className="size-7 text-primary" aria-hidden="true" />
                          <span className="mt-2 text-sm font-semibold text-foreground">
                            {detail.university.acronym}
                          </span>
                        </div>
                      </div>
                      <div className="grid flex-1 gap-5 md:grid-cols-2">
                        <ReviewInfoField
                          label="University Name"
                          value={detail.university.name}
                          valueClassName="text-base font-semibold"
                        />
                        <ReviewInfoField label="Acronym" value={detail.university.acronym} />
                        <ReviewInfoField
                          label="Official Website"
                          value={
                            <a
                              href={normalizeWebsiteHref(detail.university.website)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 text-primary hover:underline"
                            >
                              {detail.university.website}
                              <Globe className="size-4" aria-hidden="true" />
                            </a>
                          }
                        />
                        <ReviewInfoField
                          label="University/School ID"
                          value={buildUniversitySchoolId(detail)}
                        />
                        <ReviewInfoField
                          label="Registered Address"
                          value={formatUniversityAddress(detail)}
                          className="md:col-span-2"
                          valueClassName="max-w-3xl"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                <section className="space-y-4">
                  <ReviewSectionHeading
                    icon={UserRoundCheck}
                    title="Registrant Information"
                    description="Primary contact details for the person who submitted this request."
                  />
                  <div className="rounded-2xl border border-border bg-background p-5">
                    <div className="grid gap-5 md:grid-cols-2">
                      <ReviewInfoField label="Primary Name" value={formatRegistrantName(detail)} />
                      <ReviewInfoField
                        label="Corporate Email"
                        value={
                          <a
                            href={`mailto:${detail.registrant.email}`}
                            className="inline-flex items-center gap-2 text-primary hover:underline"
                          >
                            <Mail className="size-4" aria-hidden="true" />
                            {detail.registrant.email}
                          </a>
                        }
                      />
                      <ReviewInfoField
                        label="Role / Designation"
                        value={detail.registrant.jobTitle || 'Not provided'}
                      />
                      <ReviewInfoField
                        label="Direct Phone"
                        value={
                          detail.registrant.phone ? (
                            <span className="inline-flex items-center gap-2">
                              <Phone className="size-4 text-muted-foreground" aria-hidden="true" />
                              {detail.registrant.phone}
                            </span>
                          ) : (
                            'Not provided'
                          )
                        }
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-4">
                  <ReviewSectionHeading
                    icon={FileText}
                    title="Attachments"
                    description="Verification documents attached to this registration request."
                  />
                  {detail.attachments.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-muted/20 px-5 py-10 text-center">
                      <p className="text-base font-semibold text-foreground">
                        No attachments uploaded
                      </p>
                      <p className="mt-2 text-sm text-muted-foreground">
                        This request does not include supporting documents.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                      {detail.attachments.map((attachment) => {
                        const visual = getAttachmentVisual(attachment)

                        return (
                          <div
                            key={attachment.id}
                            className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-4 transition-colors hover:border-primary/30"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={cn(
                                  'inline-flex size-11 shrink-0 items-center justify-center rounded-xl',
                                  visual.tileClassName,
                                )}
                              >
                                <visual.Icon
                                  className={cn('size-5', visual.iconClassName)}
                                  aria-hidden="true"
                                />
                              </span>
                              <div className="min-w-0 space-y-1">
                                <p className="truncate text-sm font-semibold text-foreground">
                                  {attachment.originalFilename}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {buildAttachmentMetaLine(attachment, detail)}
                                </p>
                              </div>
                            </div>
                            {attachment.downloadUrl ? (
                              <a
                                href={attachment.downloadUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Download ${attachment.originalFilename}`}
                                className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-background text-primary transition-colors hover:bg-primary/10"
                              >
                                <Download className="size-4" aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-muted/20 text-muted-foreground">
                                <Download className="size-4" aria-hidden="true" />
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                <section className="space-y-5 border-t border-border/70 pt-2">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <ReviewSectionHeading
                      icon={ShieldCheck}
                      title="Final Review Decision"
                      description={
                        isDecisionRecorded
                          ? 'This registration request already has a finalized decision.'
                          : 'Select one decision path and complete the supporting reason before submission.'
                      }
                    />
                    <p className="text-xs text-muted-foreground sm:text-right">
                      Last modified by {decisionMetaName} at{' '}
                      {formatAbsoluteTimestamp(decisionMetaTimestamp)}
                    </p>
                  </div>

                  {actionError ? (
                    <div
                      className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                      role="alert"
                    >
                      {actionError}
                    </div>
                  ) : null}

                  {isDecisionRecorded ? (
                    <div className="rounded-2xl border border-border bg-muted/20 p-5">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <Badge variant="outline" className={getStatusBadgeClassName(detail)}>
                            {getStatusIcon(detail)}
                            {getStatusLabel(detail)}
                          </Badge>
                          <span className="text-sm text-muted-foreground">
                            Finalized by {detail.decision.decidedBy?.fullName ?? 'the reviewer'}
                          </span>
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                          <ReviewInfoField
                            label="Decision Reason"
                            value={
                              resolveReasonLabel(
                                detail.decision.code,
                                detail.decision.outcome === 'approved'
                                  ? approvalReasons
                                  : rejectionReasons,
                              ) ?? 'Not recorded'
                            }
                          />
                          <ReviewInfoField
                            label="Decision Timestamp"
                            value={formatAbsoluteTimestamp(detail.decision.decidedAt)}
                          />
                          <ReviewInfoField
                            label="Reviewer Notes"
                            value={detail.decision.note ?? 'No internal notes recorded.'}
                            className="md:col-span-2"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-3 md:grid-cols-2">
                        <DecisionOptionCard
                          label="Approve Registration"
                          icon={CheckCircle2}
                          selected={selectedDecision === 'approve'}
                          tone="approve"
                          onClick={() => handleDecisionSelect('approve')}
                          disabled={!isClaimed || isSubmitting}
                        />
                        <DecisionOptionCard
                          label="Reject Application"
                          icon={CircleX}
                          selected={selectedDecision === 'reject'}
                          tone="reject"
                          onClick={() => handleDecisionSelect('reject')}
                          disabled={!isClaimed || isSubmitting}
                        />
                      </div>

                      {selectedDecision === 'approve' ? (
                        <div
                          ref={decisionFormRef}
                          className="grid w-full gap-4 rounded-2xl border border-border bg-background p-5"
                        >
                          <SelectField
                            id="approval-primary-reason"
                            label="Primary reason for decision"
                            value={approvalReason}
                            onValueChange={setApprovalReason}
                            options={approvalReasons.map((reason) => ({
                              value: reason.code,
                              label: reason.label,
                            }))}
                            placeholder="Select approval reason"
                            disabled={!isClaimed || isSubmitting}
                            labelClassName="text-[0.7rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
                            triggerClassName="h-11 bg-background shadow-none"
                          />
                          {selectedApprovalReason ? (
                            <p className="text-sm text-muted-foreground">
                              {selectedApprovalReason.description}
                            </p>
                          ) : null}

                          <div className="space-y-2">
                            <Label
                              htmlFor="approval-note"
                              className="text-[0.7rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
                            >
                              Additional Audit Notes
                            </Label>
                            <Textarea
                              id="approval-note"
                              value={approvalNote}
                              onChange={(event) => setApprovalNote(event.target.value)}
                              placeholder="Enter specific audit observations for the permanent record..."
                              className="min-h-[110px]"
                              disabled={!isClaimed || isSubmitting}
                            />
                            {requiresApprovalNote ? (
                              <p className="text-sm text-muted-foreground">
                                A note is required for this approval reason.
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      {selectedDecision === 'reject' ? (
                        <div
                          ref={decisionFormRef}
                          className="grid w-full gap-4 rounded-2xl border border-border bg-background p-5"
                        >
                          <SelectField
                            id="rejection-primary-reason"
                            label="Primary reason for decision"
                            value={rejectionReason}
                            onValueChange={setRejectionReason}
                            options={rejectionReasons.map((reason) => ({
                              value: reason.code,
                              label: reason.label,
                            }))}
                            placeholder="Select a rejection reason..."
                            disabled={!isClaimed || isSubmitting}
                            labelClassName="text-[0.7rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
                            triggerClassName="h-11 bg-background shadow-none"
                          />
                          {selectedRejectionReason ? (
                            <p className="text-sm text-muted-foreground">
                              {selectedRejectionReason.description}
                            </p>
                          ) : null}

                          <div className="space-y-2">
                            <Label
                              htmlFor="rejection-note"
                              className="text-[0.7rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase"
                            >
                              Internal Feedback
                            </Label>
                            <Textarea
                              id="rejection-note"
                              value={rejectionNote}
                              onChange={(event) => setRejectionNote(event.target.value)}
                              placeholder="Specify requirements for resubmission..."
                              className="min-h-[110px]"
                              disabled={!isClaimed || isSubmitting}
                            />
                            {requiresRejectionNote ? (
                              <p className="text-sm text-muted-foreground">
                                Provide the resubmission guidance before finalizing this rejection.
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </>
                  )}
                </section>
              </div>
            </div>

            <DialogFooter className="border-t border-border/80 bg-background px-7 py-5 sm:justify-between">
              {isDecisionRecorded ? (
                <Button type="button" variant="outline" onClick={onClose}>
                  Close
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleDiscardDraft}
                    disabled={!hasDraft || isSubmitting}
                  >
                    Discard Draft
                  </Button>
                  <Button type="button" onClick={handleFinalize} disabled={finalizeDisabled}>
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        Submitting Review…
                      </>
                    ) : (
                      <>
                        Finalize &amp; Submit Review
                        <ArrowRight className="ml-2 size-4" aria-hidden="true" />
                      </>
                    )}
                  </Button>
                </>
              )}
            </DialogFooter>
          </div>
        ) : (
          <div className="px-6 py-8">
            <DialogHeader className="sr-only">
              <DialogTitle>University Registration Review</DialogTitle>
              <DialogDescription>Unable to load university registration request.</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">Unable to load registration review.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
