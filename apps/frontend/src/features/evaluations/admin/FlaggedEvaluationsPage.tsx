import { useDeferredValue, useEffect, useMemo, useState, type JSX } from 'react'
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Download,
  History,
  RefreshCcw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'

import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import { cn } from '@/lib/utils'

type EvaluatorType = 'student' | 'department_head'
type RiskLevel = 'low' | 'medium' | 'high'
type FlagStatus = 'pending' | 'in_review' | 'resolved' | 'dismissed'
type FlagType =
  | 'low_variance'
  | 'repeated_pattern'
  | 'suspicious_timing'
  | 'recycled_comment'
  | 'outlier_evaluation'
  | 'interaction_anomaly'
type ResolutionAction = 'reassign' | 'accept_ignore' | 'exclude'
type FlagPriority = 'primary' | 'secondary'

type AuditLogEntry = {
  id: string
  event: string
  detail: string
  actor: string
  timestamp: string
}

type FlaggedEvaluationRecord = {
  id: string
  evaluationId: string
  courseCode: string
  facultyName: string
  collegeDepartment: string
  evaluatorType: EvaluatorType
  submittedDate: string
  academicPeriod: string
  primaryFlag: FlagType
  secondaryFlags: FlagType[]
  risk: RiskLevel
  status: FlagStatus
  contextSummary: string
  behaviorMetrics: string
  auditLog: AuditLogEntry[]
}

type FlaggedSeed = Omit<FlaggedEvaluationRecord, 'id' | 'evaluationId' | 'auditLog'>

const ALL_OPTION = 'all'
const DEFAULT_PAGE_SIZE = 5
const RESOLUTION_CARD_OPTIONS: Array<{
  key: ResolutionAction
  title: string
  description: string
  icon: typeof RefreshCcw
}> = [
  {
    key: 'reassign',
    title: 'Reassign',
    description: 'Send back for re-evaluation or further verification',
    icon: RefreshCcw,
  },
  {
    key: 'accept_ignore',
    title: 'Accept/Ignore',
    description: 'Keep evaluation as valid and include it as-is',
    icon: CheckCircle,
  },
  {
    key: 'exclude',
    title: 'Exclude',
    description: 'Remove the evaluation from reports and analytics',
    icon: Ban,
  },
]

const FLAG_TYPE_METADATA: Record<
  FlagType,
  {
    label: string
    title: string
    description: string
  }
> = {
  low_variance: {
    label: 'Low Variance',
    title: 'Extremely Low Variance',
    description:
      'Every rating provided used nearly identical values across all questions, which is statistically unusual.',
  },
  repeated_pattern: {
    label: 'Repeated Submission Pattern',
    title: 'Repeated Submission Pattern',
    description:
      'Response patterns closely match earlier submissions beyond expected similarity thresholds.',
  },
  suspicious_timing: {
    label: 'Suspicious Timing',
    title: 'Suspicious Timing',
    description:
      'Completion time is substantially lower than expected for the number of questions.',
  },
  recycled_comment: {
    label: 'Recycled Comment',
    title: 'Recycled Comment',
    description:
      'Open-ended comment text appears reused from prior evaluation cycles with minimal variation.',
  },
  outlier_evaluation: {
    label: 'Outlier Evaluation',
    title: 'Outlier Evaluation',
    description:
      'Submitted scores are extreme outliers against historical and peer response distributions.',
  },
  interaction_anomaly: {
    label: 'Interaction Anomaly',
    title: 'Interaction Anomaly',
    description:
      'Interaction rhythm indicates highly compressed submission behavior relative to normal completion flow.',
  },
}

const FLAGGED_EVALUATION_SEEDS: FlaggedSeed[] = [
  {
    courseCode: 'MATH101',
    facultyName: 'Dr. Janette Tanquis',
    collegeDepartment: 'College of Computer Studies',
    evaluatorType: 'student',
    submittedDate: '2026-05-25',
    academicPeriod: '2nd Semester AY 2025 - 2026 Final',
    primaryFlag: 'low_variance',
    secondaryFlags: ['interaction_anomaly'],
    risk: 'high',
    status: 'pending',
    contextSummary:
      'System flagged this record due to highly uniform ratings and compressed completion behavior.',
    behaviorMetrics: 'Completion time 1m 12s vs expected 8m 45s; 100% rating repetition.',
  },
  {
    courseCode: 'IT-CPSTONE40',
    facultyName: 'Dr. Alexander Y. Bucol',
    collegeDepartment: 'College of Computer Studies',
    evaluatorType: 'student',
    submittedDate: '2026-05-10',
    academicPeriod: '2nd Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'repeated_pattern',
    secondaryFlags: ['recycled_comment'],
    risk: 'medium',
    status: 'pending',
    contextSummary:
      'Submissions from the same origin show repeated scoring and narrative structure across multiple entries.',
    behaviorMetrics: 'Pattern similarity 91%; duplicated phrase blocks detected in comment fields.',
  },
  {
    courseCode: 'LIT11',
    facultyName: 'Ms. Virginia Verdun',
    collegeDepartment: 'College of Arts and Sciences',
    evaluatorType: 'student',
    submittedDate: '2026-04-30',
    academicPeriod: '2nd Semester AY 2025 - 2026 Final',
    primaryFlag: 'recycled_comment',
    secondaryFlags: ['outlier_evaluation'],
    risk: 'low',
    status: 'resolved',
    contextSummary:
      'Open-ended comments matched previously submitted text, while numeric ratings stayed within normal ranges.',
    behaviorMetrics: 'Comment overlap 87%; score deviation +0.2 from class median.',
  },
  {
    courseCode: 'CC-PRACT40',
    facultyName: 'Ms. Analou S. Cag-Ong',
    collegeDepartment: 'College of Computer Studies',
    evaluatorType: 'student',
    submittedDate: '2026-05-01',
    academicPeriod: '2nd Semester AY 2025 - 2026 Final',
    primaryFlag: 'suspicious_timing',
    secondaryFlags: ['interaction_anomaly'],
    risk: 'medium',
    status: 'in_review',
    contextSummary:
      'Question completion cadence indicates unusual speed bursts that differ from the normal response pattern.',
    behaviorMetrics: 'Average response under 1.4s/question over 30 items.',
  },
  {
    courseCode: 'BIO102',
    facultyName: 'Ms. Jeseica C. Reyes',
    collegeDepartment: 'College of Arts and Sciences',
    evaluatorType: 'department_head',
    submittedDate: '2026-03-04',
    academicPeriod: '2nd Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'outlier_evaluation',
    secondaryFlags: ['low_variance'],
    risk: 'high',
    status: 'pending',
    contextSummary:
      'Evaluation differs sharply from both department and university-level benchmark distributions.',
    behaviorMetrics: 'Z-score +3.8 against peer cohort; variance below threshold.',
  },
  {
    courseCode: 'PSYCH201',
    facultyName: 'Mr. Carlos M. Lumba',
    collegeDepartment: 'College of Arts and Sciences',
    evaluatorType: 'student',
    submittedDate: '2026-02-18',
    academicPeriod: '1st Semester AY 2025 - 2026 Final',
    primaryFlag: 'interaction_anomaly',
    secondaryFlags: ['suspicious_timing'],
    risk: 'medium',
    status: 'resolved',
    contextSummary:
      'Interaction telemetry indicates abrupt navigation jumps and atypical answer order.',
    behaviorMetrics: 'Multiple rapid tab switches and reverse navigation traces.',
  },
  {
    courseCode: 'NURS301',
    facultyName: 'Ms. Hannah C. Villamor',
    collegeDepartment: 'College of Nursing',
    evaluatorType: 'department_head',
    submittedDate: '2026-01-22',
    academicPeriod: '1st Semester AY 2025 - 2026 Final',
    primaryFlag: 'low_variance',
    secondaryFlags: [],
    risk: 'high',
    status: 'dismissed',
    contextSummary:
      'Uniform ratings were observed but corroborating context suggested a legitimate submission.',
    behaviorMetrics: 'Variance 0.03 across all items; reviewer notes accepted justification.',
  },
  {
    courseCode: 'ACCT210',
    facultyName: 'Mr. Ariel P. Galvez',
    collegeDepartment: 'College of Business and Accountancy',
    evaluatorType: 'student',
    submittedDate: '2026-02-07',
    academicPeriod: '1st Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'repeated_pattern',
    secondaryFlags: ['suspicious_timing'],
    risk: 'low',
    status: 'pending',
    contextSummary:
      'Detected repeated rating shapes similar to another submission sequence in the same period.',
    behaviorMetrics: 'Pattern score 84%; completion duration 3m 02s.',
  },
  {
    courseCode: 'ENGR220',
    facultyName: 'Engr. Mark D. Sunga',
    collegeDepartment: 'College of Engineering',
    evaluatorType: 'student',
    submittedDate: '2026-01-15',
    academicPeriod: '1st Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'outlier_evaluation',
    secondaryFlags: ['interaction_anomaly'],
    risk: 'high',
    status: 'pending',
    contextSummary:
      'Score profile is materially different from class trend and prior evaluation history.',
    behaviorMetrics: 'Outlier percentile 99.4; timing variance extremely narrow.',
  },
  {
    courseCode: 'IT-INTPROG32',
    facultyName: 'Ms. Kaye R. Dizon',
    collegeDepartment: 'College of Computer Studies',
    evaluatorType: 'department_head',
    submittedDate: '2026-05-05',
    academicPeriod: '2nd Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'suspicious_timing',
    secondaryFlags: ['repeated_pattern'],
    risk: 'medium',
    status: 'in_review',
    contextSummary:
      'Submission sequence completed significantly faster than normal with recurring score groupings.',
    behaviorMetrics: 'Median response 1.8s; repeated 4-4-4-4 score blocks.',
  },
  {
    courseCode: 'PHIL101',
    facultyName: 'Mr. Daniel S. Calma',
    collegeDepartment: 'College of Arts and Sciences',
    evaluatorType: 'student',
    submittedDate: '2026-04-11',
    academicPeriod: '2nd Semester AY 2025 - 2026 Midterm',
    primaryFlag: 'recycled_comment',
    secondaryFlags: [],
    risk: 'low',
    status: 'resolved',
    contextSummary:
      'Comment duplicates were detected but quantitative and behavioral signals stayed within acceptable ranges.',
    behaviorMetrics: 'Text similarity 82%; no timing anomalies detected.',
  },
  {
    courseCode: 'CHEM120',
    facultyName: 'Ms. Sheila P. Torralba',
    collegeDepartment: 'College of Arts and Sciences',
    evaluatorType: 'department_head',
    submittedDate: '2026-03-18',
    academicPeriod: '2nd Semester AY 2025 - 2026 Final',
    primaryFlag: 'interaction_anomaly',
    secondaryFlags: ['outlier_evaluation'],
    risk: 'medium',
    status: 'pending',
    contextSummary:
      'Interaction trace shows unusual navigation rhythm and concentrated high-score spikes.',
    behaviorMetrics: 'Navigation bounce pattern exceeded baseline by 2.1x.',
  },
]

const RISK_OPTIONS: SelectFieldOption[] = [
  { value: ALL_OPTION, label: 'All Risk Levels' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]
const STATUS_OPTIONS: SelectFieldOption[] = [
  { value: ALL_OPTION, label: 'All Statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'in_review', label: 'In Review' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
]

function buildTimestamp(date: string, offsetHours: number): string {
  const submittedDate = new Date(`${date}T08:00:00`)
  submittedDate.setHours(submittedDate.getHours() + offsetHours)
  return submittedDate.toISOString()
}

function createInitialAuditLog(seed: FlaggedSeed, sequence: number): AuditLogEntry[] {
  const primaryLabel = FLAG_TYPE_METADATA[seed.primaryFlag].title
  const submittedTime = buildTimestamp(seed.submittedDate, 0)
  const inReviewTime = buildTimestamp(seed.submittedDate, 8)

  const baseLog: AuditLogEntry[] = [
    {
      id: `${sequence}-flagged`,
      event: `Flagged by System: ${primaryLabel}`,
      detail: FLAG_TYPE_METADATA[seed.primaryFlag].description,
      actor: 'System Automation',
      timestamp: submittedTime,
    },
  ]

  if (seed.status === 'in_review' || seed.status === 'resolved' || seed.status === 'dismissed') {
    baseLog.unshift({
      id: `${sequence}-review`,
      event: 'Status changed to In Review',
      detail: 'Opened by University Admin for manual review.',
      actor: 'University Admin',
      timestamp: inReviewTime,
    })
  }

  if (seed.status === 'resolved') {
    baseLog.unshift({
      id: `${sequence}-resolved`,
      event: 'Resolution submitted',
      detail: 'Record reviewed and marked as resolved.',
      actor: 'University Admin',
      timestamp: buildTimestamp(seed.submittedDate, 14),
    })
  }

  if (seed.status === 'dismissed') {
    baseLog.unshift({
      id: `${sequence}-dismissed`,
      event: 'Flag dismissed',
      detail: 'Flag dismissed after manual review and contextual validation.',
      actor: 'University Admin',
      timestamp: buildTimestamp(seed.submittedDate, 12),
    })
  }

  return baseLog
}

function buildInitialRecords(): FlaggedEvaluationRecord[] {
  return FLAGGED_EVALUATION_SEEDS.map((seed, index) => {
    const id = `flag-${(88291 + index).toString()}`
    return {
      ...seed,
      id,
      evaluationId: `EV-${(88291 + index).toString()}`,
      auditLog: createInitialAuditLog(seed, index + 1),
    }
  })
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(value))
}

function formatCompactDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

function formatEvaluatorLabel(value: EvaluatorType): string {
  return value === 'student' ? 'Student' : 'Department Head'
}

function formatStatusLabel(value: FlagStatus): string {
  if (value === 'in_review') {
    return 'In Review'
  }
  return value
    .split('_')
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ')
}

function formatRiskLabel(value: RiskLevel): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function getRiskBadgeClassName(value: RiskLevel): string {
  if (value === 'high') {
    return 'border-red-200 bg-red-100 text-red-700'
  }
  if (value === 'medium') {
    return 'border-amber-200 bg-amber-100 text-amber-700'
  }
  return 'border-slate-200 bg-slate-100 text-slate-700'
}

function getStatusBadgeClassName(value: FlagStatus): string {
  if (value === 'pending') {
    return 'border-amber-200 bg-amber-50 text-amber-700'
  }
  if (value === 'in_review') {
    return 'border-blue-200 bg-blue-50 text-blue-700'
  }
  if (value === 'resolved') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }
  return 'border-slate-200 bg-slate-100 text-slate-700'
}

function getFlagTypeLabel(flagType: FlagType): string {
  return FLAG_TYPE_METADATA[flagType].label
}

function getResultsRange(pagination: TablePaginationState): { start: number; end: number } {
  if (pagination.totalItems === 0) {
    return { start: 0, end: 0 }
  }

  const start = (pagination.page - 1) * pagination.pageSize + 1
  const end = Math.min(pagination.page * pagination.pageSize, pagination.totalItems)
  return { start, end }
}

function createCsvBlob(rows: string[][]): Blob {
  const serialized = rows
    .map((row) =>
      row
        .map((value) => {
          if (value.includes(',') || value.includes('"') || value.includes('\n')) {
            return `"${value.replaceAll('"', '""')}"`
          }
          return value
        })
        .join(','),
    )
    .join('\n')

  return new Blob([serialized], { type: 'text/csv;charset=utf-8;' })
}

function buildExportRows(records: FlaggedEvaluationRecord[]): string[][] {
  const header = [
    'Evaluation ID',
    'Course Code',
    'Faculty',
    'College / Department',
    'Evaluator',
    'Submitted',
    'Academic Period',
    'Primary Flag',
    'Risk',
    'Status',
  ]

  const body = records.map((record) => [
    record.evaluationId,
    record.courseCode,
    record.facultyName,
    record.collegeDepartment,
    formatEvaluatorLabel(record.evaluatorType),
    formatDate(record.submittedDate),
    record.academicPeriod,
    getFlagTypeLabel(record.primaryFlag),
    formatRiskLabel(record.risk),
    formatStatusLabel(record.status),
  ])

  return [header, ...body]
}

function exportRecords(records: FlaggedEvaluationRecord[], filename: string): void {
  if (records.length === 0) {
    toast.error('No flagged evaluations available for export.')
    return
  }

  const blob = createCsvBlob(buildExportRows(records))
  triggerBlobDownload(blob, filename)
}

function MetricCard({
  label,
  value,
  icon: Icon,
  accentClassName,
  iconClassName,
}: {
  label: string
  value: number
  icon: typeof AlertTriangle
  accentClassName: string
  iconClassName: string
}): JSX.Element {
  return (
    <article
      className={cn(
        'rounded-2xl border border-border bg-card px-5 py-4 shadow-sm transition-transform duration-200 hover:-translate-y-0.5',
        accentClassName,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {label}
          </p>
          <p className="text-5xl font-semibold tracking-tight text-foreground">{value}</p>
        </div>
        <span
          className={cn(
            'inline-flex size-10 items-center justify-center rounded-lg border',
            iconClassName,
          )}
        >
          <Icon className="size-5" />
        </span>
      </div>
    </article>
  )
}

function MetadataItem({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: JSX.Element | string
  valueClassName?: string
}): JSX.Element {
  return (
    <div className="space-y-1.5">
      <p className="text-[0.68rem] font-semibold tracking-[0.14em] text-primary uppercase">
        {label}
      </p>
      <div className={cn('text-[1.05rem] font-semibold leading-7 text-foreground', valueClassName)}>
        {value}
      </div>
    </div>
  )
}

function FlagSignalItem({
  priority,
  flagType,
}: {
  priority: FlagPriority
  flagType: FlagType
}): JSX.Element {
  const metadata = FLAG_TYPE_METADATA[flagType]
  const isPrimary = priority === 'primary'

  return (
    <article className="flex gap-3 rounded-xl border border-border/70 bg-muted/15 px-4 py-3">
      <span
        className={cn(
          'mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full',
          isPrimary ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600',
        )}
      >
        {isPrimary ? <AlertCircle className="size-4" /> : <Activity className="size-4" />}
      </span>
      <div className="space-y-1">
        <p className="text-xl font-semibold tracking-tight text-foreground">
          {isPrimary ? 'Primary' : 'Secondary'}: {metadata.title}
        </p>
        <p className="text-sm leading-6 text-muted-foreground">{metadata.description}</p>
      </div>
    </article>
  )
}

function ResolutionActionCard({
  action,
  selected,
  onSelect,
}: {
  action: (typeof RESOLUTION_CARD_OPTIONS)[number]
  selected: boolean
  onSelect: (value: ResolutionAction) => void
}): JSX.Element {
  const Icon = action.icon

  return (
    <button
      type="button"
      onClick={() => onSelect(action.key)}
      className={cn(
        'rounded-xl border px-4 py-3 text-left transition-colors',
        selected
          ? 'border-primary bg-primary/5 shadow-sm'
          : 'border-border bg-card hover:border-primary/35 hover:bg-primary/5',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            'inline-flex size-7 items-center justify-center rounded-md border',
            selected
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'border-border bg-muted/40 text-muted-foreground',
          )}
        >
          <Icon className="size-4" />
        </span>
        <span
          className={cn(
            'mt-0.5 inline-flex size-4 items-center justify-center rounded-full border',
            selected
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-muted-foreground/40',
          )}
        >
          {selected ? <CheckCircle2 className="size-3" /> : null}
        </span>
      </div>
      <p className="mt-3 text-base font-semibold text-foreground">{action.title}</p>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{action.description}</p>
    </button>
  )
}

function LoadingState(): JSX.Element {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={`skeleton-card-${index}`}
            className="rounded-2xl border border-border bg-card p-5 shadow-sm"
          >
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-4 h-11 w-24" />
          </div>
        ))}
      </div>
      <section className="rounded-xl border border-border bg-card px-4 py-4 shadow-sm sm:px-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="space-y-3 px-5 py-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={`skeleton-row-${index}`} className="h-11 w-full" />
          ))}
        </div>
      </section>
    </div>
  )
}

export default function FlaggedEvaluationsPage(): JSX.Element {
  const [records, setRecords] = useState<FlaggedEvaluationRecord[]>(() => buildInitialRecords())
  const [searchInput, setSearchInput] = useState('')
  const deferredSearch = useDeferredValue(searchInput.trim().toLowerCase())
  const [riskFilter, setRiskFilter] = useState(ALL_OPTION)
  const [statusFilter, setStatusFilter] = useState(ALL_OPTION)

  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([])

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [resolveOpen, setResolveOpen] = useState(false)
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false)
  const [policyOpen, setPolicyOpen] = useState(false)

  const [resolutionAction, setResolutionAction] = useState<ResolutionAction>('reassign')
  const [resolutionNotes, setResolutionNotes] = useState('')
  const [resolutionError, setResolutionError] = useState<string | null>(null)

  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsLoading(false)
    }, 380)

    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    setPage(1)
  }, [deferredSearch, riskFilter, statusFilter, pageSize])

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedRecordId) ?? null,
    [records, selectedRecordId],
  )

  const summaryMetrics = useMemo(() => {
    const pendingReview = records.filter((record) => record.status === 'pending').length
    const resolved = records.filter((record) => record.status === 'resolved').length
    const highRisk = records.filter((record) => record.risk === 'high').length

    return {
      totalFlagged: records.length,
      pendingReview,
      resolved,
      highRisk,
    }
  }, [records])

  const filteredRecords = useMemo(() => {
    return records.filter((record) => {
      const matchesSearch =
        deferredSearch.length === 0 ||
        [
          record.facultyName,
          record.courseCode,
          record.collegeDepartment,
          formatEvaluatorLabel(record.evaluatorType),
          getFlagTypeLabel(record.primaryFlag),
        ]
          .join(' ')
          .toLowerCase()
          .includes(deferredSearch)
      const matchesRisk = riskFilter === ALL_OPTION || record.risk === riskFilter
      const matchesStatus = statusFilter === ALL_OPTION || record.status === statusFilter
      return matchesSearch && matchesRisk && matchesStatus
    })
  }, [records, deferredSearch, riskFilter, statusFilter])

  const totalPages = filteredRecords.length === 0 ? 0 : Math.ceil(filteredRecords.length / pageSize)
  const currentPage = totalPages === 0 ? 1 : Math.min(page, totalPages)
  const paginatedRecords = filteredRecords.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  )
  const pagination: TablePaginationState = {
    page: currentPage,
    pageSize,
    totalItems: filteredRecords.length,
    totalPages,
  }
  const { start, end } = getResultsRange(pagination)

  const allVisibleSelected =
    paginatedRecords.length > 0 &&
    paginatedRecords.every((record) => selectedRowIds.includes(record.id))

  const selectedRecords = records.filter((record) => selectedRowIds.includes(record.id))

  function appendAuditEntry(
    record: FlaggedEvaluationRecord,
    event: string,
    detail: string,
  ): AuditLogEntry {
    const timestamp = new Date().toISOString()
    return {
      id: `${record.id}-audit-${Date.now()}`,
      event,
      detail,
      actor: 'University Admin',
      timestamp,
    }
  }

  function mutateRecords(
    targetIds: string[],
    updater: (record: FlaggedEvaluationRecord) => FlaggedEvaluationRecord,
  ): void {
    setRecords((current) =>
      current.map((record) => (targetIds.includes(record.id) ? updater(record) : record)),
    )
  }

  function resetFilters(): void {
    setSearchInput('')
    setRiskFilter(ALL_OPTION)
    setStatusFilter(ALL_OPTION)
  }

  function handleSelectAll(checked: boolean): void {
    if (checked) {
      setSelectedRowIds((current) =>
        Array.from(new Set([...current, ...paginatedRecords.map((record) => record.id)])),
      )
      return
    }

    setSelectedRowIds((current) =>
      current.filter((id) => !paginatedRecords.some((record) => record.id === id)),
    )
  }

  function handleSelectRow(recordId: string, checked: boolean): void {
    setSelectedRowIds((current) =>
      checked
        ? Array.from(new Set([...current, recordId]))
        : current.filter((id) => id !== recordId),
    )
  }

  function handleOpenDetails(recordId: string): void {
    setSelectedRecordId(recordId)
    setDetailsOpen(true)
  }

  function handleResolveFromDetails(): void {
    setDetailsOpen(false)
    setResolveOpen(true)
    setResolutionAction('reassign')
    setResolutionNotes('')
    setResolutionError(null)
  }

  function handleBackToDetails(): void {
    setResolveOpen(false)
    setAuditDrawerOpen(false)
    if (selectedRecord) {
      setDetailsOpen(true)
    }
  }

  function dismissRecord(recordId: string, detail: string): void {
    mutateRecords([recordId], (record) => {
      const entry = appendAuditEntry(record, 'Flag dismissed', detail)
      return {
        ...record,
        status: 'dismissed',
        auditLog: [entry, ...record.auditLog],
      }
    })
  }

  function handleDismissFromDetails(): void {
    if (!selectedRecord) {
      return
    }

    dismissRecord(selectedRecord.id, 'Dismissed directly from flagged evaluation detail review.')
    setDetailsOpen(false)
    toast.success('Flag dismissed successfully.')
  }

  function handleDismissFromResolve(): void {
    if (!selectedRecord) {
      return
    }

    dismissRecord(selectedRecord.id, 'Dismissed during resolution workflow.')
    setResolveOpen(false)
    setAuditDrawerOpen(false)
    toast.success('Flag dismissed successfully.')
  }

  function handleSubmitResolution(): void {
    if (!selectedRecord) {
      return
    }

    const notes = resolutionNotes.trim()
    if (notes.length === 0) {
      setResolutionError('Decision notes are required for accountability and transparency.')
      return
    }

    const detailByAction: Record<ResolutionAction, string> = {
      reassign: `Reassigned for re-evaluation. Notes: ${notes}`,
      accept_ignore: `Accepted as valid and retained in analytics. Notes: ${notes}`,
      exclude: `Excluded from reports and analytics. Notes: ${notes}`,
    }

    const statusByAction: Record<ResolutionAction, FlagStatus> = {
      reassign: 'in_review',
      accept_ignore: 'resolved',
      exclude: 'resolved',
    }

    const eventByAction: Record<ResolutionAction, string> = {
      reassign: 'Reassigned for Re-evaluation',
      accept_ignore: 'Accepted / Ignored',
      exclude: 'Excluded from Reports',
    }

    mutateRecords([selectedRecord.id], (record) => {
      const entry = appendAuditEntry(
        record,
        eventByAction[resolutionAction],
        detailByAction[resolutionAction],
      )
      return {
        ...record,
        status: statusByAction[resolutionAction],
        auditLog: [entry, ...record.auditLog],
      }
    })

    setResolveOpen(false)
    setAuditDrawerOpen(false)
    setResolutionNotes('')
    setResolutionError(null)
    toast.success('Resolution submitted successfully.')
  }

  function handleBulkStatusChange(
    nextStatus: FlagStatus,
    successMessage: string,
    detail: string,
  ): void {
    if (selectedRecords.length === 0) {
      return
    }

    mutateRecords(
      selectedRecords.map((record) => record.id),
      (record) => {
        const entry = appendAuditEntry(
          record,
          `Status changed to ${formatStatusLabel(nextStatus)}`,
          detail,
        )
        return {
          ...record,
          status: nextStatus,
          auditLog: [entry, ...record.auditLog],
        }
      },
    )

    setSelectedRowIds([])
    toast.success(successMessage)
  }

  function handleExportSelected(): void {
    exportRecords(selectedRecords, 'flagged-evaluations-selected.csv')
    toast.success('Flagged evaluation selection exported.')
  }

  function handleExportFiltered(): void {
    exportRecords(filteredRecords, 'flagged-evaluations.csv')
    toast.success('Flagged evaluation list exported.')
  }

  if (loadError) {
    return (
      <section className="space-y-6">
        <PageSectionIntro
          eyebrow="Evaluation Management"
          title="Flagged Evaluations"
          description="Monitor evaluation integrity signals and resolve suspicious records."
        />
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6">
          <h3 className="text-lg font-semibold text-destructive">
            Unable to load flagged evaluations
          </h3>
          <p className="mt-2 text-sm text-destructive/90">{loadError}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-4"
            onClick={() => setLoadError(null)}
          >
            Retry
          </Button>
        </div>
      </section>
    )
  }

  return (
    <div className="space-y-6 pb-8">
      <PageSectionIntro
        eyebrow="Evaluation Management"
        title="Flagged Evaluations"
        description="Monitor evaluation integrity signals such as low variance scores, repeated response patterns, suspicious timing behavior, and recycled comments that require administrative review."
        titleClassName="text-3xl font-semibold tracking-tight sm:text-4xl"
        descriptionClassName="max-w-5xl text-base text-muted-foreground sm:text-lg"
        className="space-y-2"
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="h-10 gap-2 rounded-xl"
              onClick={handleExportFiltered}
            >
              <Download className="size-4" />
              Export Flagged List
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-10 gap-2 rounded-xl"
              onClick={() => setPolicyOpen(true)}
            >
              <ShieldCheck className="size-4" />
              View Resolution Policy
            </Button>
          </div>
        }
      />

      {isLoading ? (
        <LoadingState />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Total Flagged"
              value={summaryMetrics.totalFlagged}
              icon={AlertTriangle}
              accentClassName="border-t-4 border-t-primary"
              iconClassName="border-blue-200 bg-blue-100 text-primary"
            />
            <MetricCard
              label="Pending Review"
              value={summaryMetrics.pendingReview}
              icon={Clock3}
              accentClassName="border-t-4 border-t-amber-500"
              iconClassName="border-amber-200 bg-amber-100 text-amber-700"
            />
            <MetricCard
              label="Resolved"
              value={summaryMetrics.resolved}
              icon={CheckCircle2}
              accentClassName="border-t-4 border-t-emerald-500"
              iconClassName="border-emerald-200 bg-emerald-100 text-emerald-700"
            />
            <MetricCard
              label="High Risk"
              value={summaryMetrics.highRisk}
              icon={AlertCircle}
              accentClassName="border-t-4 border-t-red-500"
              iconClassName="border-red-200 bg-red-100 text-red-700"
            />
          </section>

          <section className="rounded-xl border border-border bg-card px-4 py-4 shadow-sm sm:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div className="w-full lg:max-w-[36rem]">
                <Label htmlFor="flagged-evaluations-search" className="sr-only">
                  Search flagged evaluations
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="flagged-evaluations-search"
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search faculty, course, evaluator type, college, or flag reason..."
                    className="h-11 rounded-xl pl-10"
                  />
                </div>
              </div>

              <div className="flex w-full flex-wrap items-end justify-end gap-3 lg:w-auto">
                <SelectField
                  id="flagged-filter-risk"
                  label="Risk"
                  value={riskFilter}
                  onValueChange={setRiskFilter}
                  options={RISK_OPTIONS}
                  placeholder="All Risk Levels"
                  labelClassName="sr-only"
                  containerClassName="w-full sm:w-[12rem]"
                  triggerClassName="h-11 rounded-xl"
                />
                <SelectField
                  id="flagged-filter-status"
                  label="Status"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={STATUS_OPTIONS}
                  placeholder="All Statuses"
                  labelClassName="sr-only"
                  containerClassName="w-full sm:w-[12rem]"
                  triggerClassName="h-11 rounded-xl"
                />
              </div>
            </div>
          </section>

          <section className="space-y-3">
            {selectedRowIds.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
                <p className="text-sm font-medium text-foreground">
                  {selectedRowIds.length} selected{' '}
                  {selectedRowIds.length === 1 ? 'record' : 'records'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleBulkStatusChange(
                        'in_review',
                        'Selected records marked as In Review.',
                        'Bulk action applied: In Review.',
                      )
                    }
                  >
                    Mark as In Review
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleBulkStatusChange(
                        'resolved',
                        'Selected records resolved successfully.',
                        'Bulk action applied: Resolved.',
                      )
                    }
                  >
                    Resolve Selected
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      handleBulkStatusChange(
                        'dismissed',
                        'Selected records dismissed successfully.',
                        'Bulk action applied: Dismissed.',
                      )
                    }
                  >
                    Dismiss Selected
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={handleExportSelected}>
                    Export Selected
                  </Button>
                </div>
              </div>
            ) : null}

            <section className="overflow-hidden rounded-xl border border-border">
              <div className="overflow-x-auto">
                <Table className="min-w-[1120px]">
                  <TableHeader className="bg-muted/35">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-12 px-4 py-3">
                        <Checkbox
                          aria-label="Select all visible flagged evaluation rows"
                          checked={allVisibleSelected}
                          onChange={(event) => handleSelectAll(event.currentTarget.checked)}
                        />
                      </TableHead>
                      <TableHead className="px-4 py-3">Course Code</TableHead>
                      <TableHead className="px-4 py-3">Faculty</TableHead>
                      <TableHead className="px-4 py-3">College / Department</TableHead>
                      <TableHead className="px-4 py-3">Evaluator</TableHead>
                      <TableHead className="px-4 py-3">Submitted</TableHead>
                      <TableHead className="px-4 py-3">Primary Flag</TableHead>
                      <TableHead className="px-4 py-3">Risk</TableHead>
                      <TableHead className="px-4 py-3">Status</TableHead>
                      <TableHead className="px-4 py-3 text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedRecords.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={10} className="px-4 py-14 text-center">
                          <div className="space-y-2">
                            <h3 className="text-lg font-semibold text-foreground">
                              No flagged evaluations found
                            </h3>
                            <p className="text-sm text-muted-foreground">
                              There are currently no flagged evaluation records matching the
                              selected filters.
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={resetFilters}
                            >
                              Clear Filters
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedRecords.map((record) => (
                        <TableRow
                          key={record.id}
                          onClick={() => handleOpenDetails(record.id)}
                          className="cursor-pointer hover:bg-background/70"
                        >
                          <TableCell
                            className="px-4 py-3"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Checkbox
                              aria-label={`Select ${record.courseCode} ${record.facultyName}`}
                              checked={selectedRowIds.includes(record.id)}
                              onChange={(event) =>
                                handleSelectRow(record.id, event.currentTarget.checked)
                              }
                            />
                          </TableCell>
                          <TableCell className="px-4 py-3 font-semibold text-foreground">
                            {record.courseCode}
                          </TableCell>
                          <TableCell className="px-4 py-3 font-medium text-foreground">
                            {record.facultyName}
                          </TableCell>
                          <TableCell className="px-4 py-3">{record.collegeDepartment}</TableCell>
                          <TableCell className="px-4 py-3">
                            {formatEvaluatorLabel(record.evaluatorType)}
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            {formatCompactDate(record.submittedDate)}
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            {getFlagTypeLabel(record.primaryFlag)}
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold',
                                getRiskBadgeClassName(record.risk),
                              )}
                            >
                              {formatRiskLabel(record.risk)}
                            </span>
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold',
                                getStatusBadgeClassName(record.status),
                              )}
                            >
                              {formatStatusLabel(record.status)}
                            </span>
                          </TableCell>
                          <TableCell
                            className="px-4 py-3 text-right"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="rounded-full"
                              onClick={() => handleOpenDetails(record.id)}
                              aria-label={`Open details for ${record.evaluationId}`}
                            >
                              <ChevronRight className="size-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="border-t border-border px-5 py-4">
                <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                  <p className="text-sm text-muted-foreground">
                    Showing <span className="font-semibold text-foreground">{start}</span> to{' '}
                    <span className="font-semibold text-foreground">{end}</span> of{' '}
                    <span className="font-semibold text-foreground">{filteredRecords.length}</span>{' '}
                    results
                  </p>
                  <TablePagination
                    pagination={pagination}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    disabled={filteredRecords.length === 0}
                    className="xl:ml-auto"
                  />
                </div>
              </div>
            </section>
          </section>
        </>
      )}

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-h-[92vh] w-full !max-w-[min(58rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border/80 p-0 shadow-2xl">
          {selectedRecord ? (
            <>
              <DialogHeader className="border-b border-border/70 px-7 pt-6 pb-5">
                <DialogTitle className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                  Flagged Evaluation Details
                </DialogTitle>
                <DialogDescription className="text-base text-muted-foreground">
                  Review the flagged evaluation record, inspect integrity signals, and decide what
                  administrative action should be taken.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-6 px-7 py-6">
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold tracking-[0.14em] text-primary uppercase">
                    Evaluation Metadata
                  </h3>
                  <div className="space-y-5 rounded-xl border border-border/70 bg-muted/10 px-4 py-4 sm:px-5">
                    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-5">
                      <MetadataItem label="Faculty" value={selectedRecord.facultyName} />
                      <MetadataItem label="Course" value={selectedRecord.courseCode} />
                      <MetadataItem
                        label="College / Department"
                        value={selectedRecord.collegeDepartment}
                      />
                      <MetadataItem
                        label="Evaluator"
                        value={formatEvaluatorLabel(selectedRecord.evaluatorType)}
                      />
                      <MetadataItem
                        label="Evaluation ID"
                        value={selectedRecord.evaluationId}
                        valueClassName="text-primary"
                      />
                    </div>
                    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
                      <MetadataItem label="Academic Period" value={selectedRecord.academicPeriod} />
                      <MetadataItem
                        label="Date Submitted"
                        value={formatDate(selectedRecord.submittedDate)}
                      />
                      <MetadataItem
                        label="Status"
                        value={
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold',
                              getStatusBadgeClassName(selectedRecord.status),
                            )}
                          >
                            {formatStatusLabel(selectedRecord.status)}
                          </span>
                        }
                        valueClassName="leading-none"
                      />
                      <MetadataItem
                        label="Risk Level"
                        value={
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold',
                              getRiskBadgeClassName(selectedRecord.risk),
                            )}
                          >
                            {formatRiskLabel(selectedRecord.risk)}
                          </span>
                        }
                        valueClassName="leading-none"
                      />
                    </div>
                  </div>
                </section>

                <section className="space-y-3">
                  <h3 className="text-sm font-semibold tracking-[0.14em] text-primary uppercase">
                    Flags Detected
                  </h3>
                  <div className="space-y-2.5">
                    <FlagSignalItem priority="primary" flagType={selectedRecord.primaryFlag} />
                    {selectedRecord.secondaryFlags.map((flagType) => (
                      <FlagSignalItem
                        key={`${selectedRecord.id}-${flagType}`}
                        priority="secondary"
                        flagType={flagType}
                      />
                    ))}
                  </div>
                </section>
              </div>

              <DialogFooter className="items-center justify-between border-t border-border/70 px-7 py-4 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  className="px-0 text-muted-foreground"
                  onClick={handleDismissFromDetails}
                >
                  Dismiss Flag
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" onClick={() => setDetailsOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="button" onClick={handleResolveFromDetails}>
                    Resolve Flag
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={resolveOpen}
        onOpenChange={(nextOpen) => {
          setResolveOpen(nextOpen)
          if (!nextOpen) {
            setAuditDrawerOpen(false)
          }
        }}
      >
        <DialogContent
          className={cn(
            'h-[90vh] max-h-[90vh] w-full !max-w-[min(54rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-border/80 p-0 shadow-2xl',
            auditDrawerOpen ? '2xl:!left-[calc(50%-9rem)]' : '',
          )}
        >
          {selectedRecord ? (
            <>
              <DialogHeader className="border-b border-border/70 px-7 pt-6 pb-5">
                <DialogTitle className="text-4xl font-semibold tracking-tight text-foreground">
                  Resolve Flagged Evaluation
                </DialogTitle>
                <DialogDescription className="text-base text-muted-foreground">
                  Select the appropriate resolution and record a justification for audit and
                  administrative transparency.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-6 px-7 py-6">
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold tracking-[0.14em] text-primary uppercase">
                    Flags Detected
                  </h3>
                  <div className="space-y-2.5">
                    <FlagSignalItem priority="primary" flagType={selectedRecord.primaryFlag} />
                    {selectedRecord.secondaryFlags.map((flagType) => (
                      <FlagSignalItem
                        key={`resolve-${selectedRecord.id}-${flagType}`}
                        priority="secondary"
                        flagType={flagType}
                      />
                    ))}
                  </div>
                </section>

                <section className="space-y-3">
                  <h3 className="text-2xl font-semibold tracking-tight text-foreground">
                    Resolution Details
                  </h3>
                  <div className="space-y-2">
                    <Label className="text-sm font-semibold text-foreground">
                      Select Resolution Action
                    </Label>
                    <div className="grid gap-3 md:grid-cols-3">
                      {RESOLUTION_CARD_OPTIONS.map((option) => (
                        <ResolutionActionCard
                          key={option.key}
                          action={option}
                          selected={resolutionAction === option.key}
                          onSelect={setResolutionAction}
                        />
                      ))}
                    </div>
                  </div>
                </section>

                <section className="space-y-2">
                  <Label
                    htmlFor="resolution-notes"
                    className="text-sm font-semibold text-foreground"
                  >
                    Decision Notes <span className="text-destructive">*</span>
                  </Label>
                  <Textarea
                    id="resolution-notes"
                    value={resolutionNotes}
                    onChange={(event) => {
                      setResolutionNotes(event.target.value)
                      if (resolutionError) {
                        setResolutionError(null)
                      }
                    }}
                    placeholder="Provide justification for this decision. This note will be recorded in the audit trail and may be reviewed later."
                    className="min-h-28 rounded-xl"
                    aria-invalid={resolutionError ? true : undefined}
                  />
                  <p className="text-xs text-muted-foreground">
                    Required for accountability and transparency.
                  </p>
                  {resolutionError ? (
                    <p className="text-sm text-destructive">{resolutionError}</p>
                  ) : null}
                </section>

                <section>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between rounded-xl border border-border bg-muted/20 px-4 py-3 text-left transition-colors hover:border-primary/35 hover:bg-primary/5"
                    onClick={() => setAuditDrawerOpen(true)}
                  >
                    <span className="flex items-start gap-3">
                      <span className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-background text-primary">
                        <History className="size-4" />
                      </span>
                      <span>
                        <span className="block text-base font-semibold text-foreground">
                          View Audit Log
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          View system changes and resolution history
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </button>
                </section>
              </div>

              <DialogFooter className="items-center justify-between border-t border-border/70 px-7 py-4 sm:flex-row sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  className="px-0 text-muted-foreground"
                  onClick={handleDismissFromResolve}
                >
                  Dismiss Flag
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" onClick={handleBackToDetails}>
                    Back
                  </Button>
                  <Button type="button" onClick={handleSubmitResolution}>
                    Submit Resolution
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog modal={false} open={auditDrawerOpen} onOpenChange={setAuditDrawerOpen}>
        <DialogContent
          overlayClassName="bg-transparent pointer-events-none"
          className="h-[90vh] max-h-[90vh] w-full !max-w-[min(26rem,calc(100vw-2rem))] !grid !grid-rows-[auto_minmax(0,1fr)_auto] !gap-0 overflow-hidden rounded-2xl border border-border/80 p-0 shadow-2xl !z-[60] 2xl:!left-[calc(50%+19rem)] 2xl:!translate-x-0"
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
        >
          {selectedRecord ? (
            <>
              <DialogHeader className="border-b border-border/70 px-5 py-4">
                <DialogTitle className="text-3xl font-semibold tracking-tight">
                  Audit Log
                </DialogTitle>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-5 py-5">
                <div className="space-y-5">
                  {selectedRecord.auditLog.map((entry, index) => (
                    <article key={entry.id} className="relative pl-9">
                      {index < selectedRecord.auditLog.length - 1 ? (
                        <span
                          className="absolute left-[15px] top-7 h-[calc(100%-0.5rem)] w-px bg-border"
                          aria-hidden
                        />
                      ) : null}
                      <span className="absolute left-0 top-0 inline-flex size-8 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary">
                        <History className="size-4" />
                      </span>
                      <div className="space-y-1.5">
                        <h4 className="text-base font-semibold text-foreground">{entry.event}</h4>
                        <p className="text-xs font-medium tracking-wide text-muted-foreground">
                          {new Date(entry.timestamp).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                          {' • '}
                          {entry.actor}
                        </p>
                        <p className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                          {entry.detail}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              <DialogFooter className="border-t border-border/70 px-5 py-4">
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => {
                    exportRecords(
                      [selectedRecord],
                      `${selectedRecord.evaluationId.toLowerCase()}-audit-log.csv`,
                    )
                    toast.success('Audit log exported.')
                  }}
                >
                  Export Log (PDF)
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={policyOpen} onOpenChange={setPolicyOpen}>
        <DialogContent className="max-w-2xl rounded-2xl border border-border/80">
          <DialogHeader>
            <DialogTitle>Resolution Policy</DialogTitle>
            <DialogDescription>
              Resolution actions must include a decision note to preserve accountability and
              governance traceability.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm leading-6 text-muted-foreground">
            <p>
              <span className="font-semibold text-foreground">Reassign:</span> Use when further
              validation is required before final disposition.
            </p>
            <p>
              <span className="font-semibold text-foreground">Accept/Ignore:</span> Use when the
              integrity signal is a false positive and the record remains valid.
            </p>
            <p>
              <span className="font-semibold text-foreground">Exclude:</span> Use when the
              submission should not be included in downstream reports and analytics.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setPolicyOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
