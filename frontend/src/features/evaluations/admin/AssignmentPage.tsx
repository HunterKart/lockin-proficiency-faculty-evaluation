import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { isAxiosError } from 'axios'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDot,
  ChevronRight,
  ClipboardList,
  Clock3,
  Download,
  FileText,
  History,
  Info,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import type { TemplateSummary } from '@/api/evaluations/templates'
import type { SchoolYearRecord } from '@/api/academic'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
import { Button } from '@/components/ui/button'
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useAcademicModalities,
  useAcademicTerms,
  useCreateSchoolYear,
  useSchoolYears,
} from '@/hooks/useAcademicReferences'
import { useEvaluationTemplates } from '@/hooks/useEvaluationTemplates'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'
import {
  ASSIGNMENT_BACKEND_DISABLED_MESSAGE,
  type EvaluatorRole,
  type PeriodSummary,
  type PeriodTemplateAssignment,
  type TemplateAssignmentInput,
  type TemplateUsage,
  useEvaluationAssignments,
  useTemplateUsage,
} from '@/features/evaluations/admin/assignment-backend-disabled'

const ASSESSMENT_PERIOD_OPTIONS = [
  { value: 'midterm', label: 'Midterms' },
  { value: 'final', label: 'Finals' },
  { value: 'summer', label: 'Summer' },
] as const

const MS_IN_DAY = 24 * 60 * 60 * 1000
const PST_OFFSET_HOURS = 8
const SUMMARY_CONFIRM_PHRASE = 'SCHEDULE'
const EDIT_ASSIGNMENT_SAVE_DELAY_MS = 900
const PERIOD_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const ASSIGNMENT_TABLE_ROW_SKELETON_COUNT = 5
const ASSIGNMENT_READ_ONLY_MODE = true

type PeriodStatusFilter = 'all' | PeriodSummary['state']
type PeriodRoleFilter = 'all' | EvaluatorRole
type PeriodSchoolYearFilter = 'all' | `${number}`

const PERIOD_STATUS_OPTIONS: Array<{ value: PeriodStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'active', label: 'Active' },
  { value: 'ended', label: 'Closed' },
  { value: 'archived', label: 'Archived' },
]

const PERIOD_ROLE_OPTIONS: Array<{ value: PeriodRoleFilter; label: string }> = [
  { value: 'all', label: 'All roles' },
  { value: 'student', label: 'Student' },
  { value: 'department_head', label: 'Department Head' },
]

type AssessmentOption = (typeof ASSESSMENT_PERIOD_OPTIONS)[number]['value']
const ASSESSMENT_LABELS: Record<AssessmentOption, string> = ASSESSMENT_PERIOD_OPTIONS.reduce(
  (acc, option) => ({ ...acc, [option.value]: option.label }),
  {} as Record<AssessmentOption, string>,
)

type AssignmentFormState = {
  schoolYearId: string
  termId: string
  modalityId: string
  assessmentPeriod: AssessmentOption
  startAt: string
  endAt: string
  studentTemplateId: string
  departmentTemplateId: string
}

const INITIAL_FORM_STATE: AssignmentFormState = {
  schoolYearId: '',
  termId: '',
  modalityId: '',
  assessmentPeriod: 'midterm',
  startAt: '',
  endAt: '',
  studentTemplateId: '',
  departmentTemplateId: '',
}

const ROLE_LABELS: Record<EvaluatorRole, string> = {
  student: 'Student evaluators',
  department_head: 'Department Head evaluators',
}

function roleDisplayLabel(role: string): string {
  if (role === 'student' || role === 'department_head') {
    return ROLE_LABELS[role]
  }
  return role.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

function roleAssignedToLabel(role: string): string {
  if (role === 'student') return 'Students'
  if (role === 'department_head') return 'Department Heads'
  return roleDisplayLabel(role)
}

const TEMPLATE_SELECTOR_LABELS: Record<EvaluatorRole, string> = {
  student: 'Student Evaluation Template',
  department_head: 'Department Head Evaluation Template',
}

function formatLocalDateTimeForInput(date: Date) {
  const pad = (value: number) => value.toString().padStart(2, '0')
  const year = date.getFullYear()
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

function formatAssessmentLabel(value: string) {
  if (value in ASSESSMENT_LABELS) {
    return ASSESSMENT_LABELS[value as AssessmentOption]
  }
  if (!value) return value
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function parseInputAsPst(dateInput: string): Date | null {
  if (!dateInput) return null
  const [datePart, timePart] = dateInput.split('T')
  if (!datePart || !timePart) return null
  const [year, month, day] = datePart.split('-').map((segment) => Number(segment))
  const [hour, minute] = timePart.split(':').map((segment) => Number(segment))
  if (
    [year, month, day, hour, minute].some((value) => Number.isNaN(value)) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null
  }
  return new Date(Date.UTC(year, month - 1, day, hour - PST_OFFSET_HOURS, minute))
}

function toDateTimeInputValue(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const timezoneOffsetMs = date.getTimezoneOffset() * 60 * 1000
  return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16)
}

function formatPeriodStateLabel(state: PeriodSummary['state']): string {
  if (state === 'ended') return 'Closed'
  return state.charAt(0).toUpperCase() + state.slice(1)
}

function periodStatePillClass(state: PeriodSummary['state']) {
  switch (state) {
    case 'active':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200'
    case 'scheduled':
      return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/10 dark:text-blue-200'
    case 'ended':
      return 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-400/30 dark:bg-slate-500/10 dark:text-slate-200'
    case 'archived':
      return 'border-slate-300 bg-slate-200 text-slate-700 dark:border-slate-500/40 dark:bg-slate-500/20 dark:text-slate-200'
    default:
      return 'border-border bg-muted text-foreground'
  }
}

function formatDateRange(startValue: string, endValue: string): string {
  const startDate = new Date(startValue)
  const endDate = new Date(endValue)
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return `${formatDate(startValue)} - ${formatDate(endValue)}`
  }
  const sameYear = startDate.getFullYear() === endDate.getFullYear()
  const startFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  const endFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  return `${startFormatter.format(startDate)} - ${endFormatter.format(endDate)}`
}

function formatTemplateStatusLabel(status: TemplateSummary['status']): string {
  if (!status) return 'Unknown'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function extractAcademicYearLabel(termLabel: string): string {
  const match = termLabel.match(/AY\s*\d{4}\s*-\s*\d{4}/i)
  return match ? match[0].replace(/\s+/g, ' ') : termLabel
}

function normalizeEvaluatorTag(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

function templateSupportsRole(template: TemplateSummary, role: EvaluatorRole): boolean {
  const evaluator = normalizeEvaluatorTag(template.intended_evaluator)
  if (evaluator === 'shared') {
    return true
  }
  if (role === 'student') {
    return evaluator === 'student' || evaluator === 'students'
  }
  return (
    evaluator === 'department_head' ||
    evaluator === 'department_heads' ||
    evaluator === 'dept_head' ||
    evaluator === 'dept_heads'
  )
}

function buildFallbackTemplateFromAssignment(
  assignment: PeriodTemplateAssignment,
  role: EvaluatorRole,
): TemplateSummary | null {
  if (!assignment.template_id) {
    return null
  }
  const now = new Date().toISOString()
  return {
    id: assignment.template_id,
    code: `ASSIGNED-${assignment.template_id}`,
    name: assignment.template_name ?? `Template #${assignment.template_id}`,
    intended_evaluator:
      assignment.intended_evaluator === 'student' ||
      assignment.intended_evaluator === 'department_head'
        ? assignment.intended_evaluator
        : role,
    status: 'assigned',
    likert_scale: '5_point',
    version: 1,
    created_at: now,
    updated_at: now,
  }
}

function buildRoleTemplateOptions(
  templates: TemplateSummary[],
  period: PeriodSummary,
  role: EvaluatorRole,
): TemplateSummary[] {
  const optionsById = new Map<number, TemplateSummary>()
  templates
    .filter((template) => templateSupportsRole(template, role))
    .forEach((template) => {
      optionsById.set(template.id, template)
    })

  const assignmentForRole = period.template_assignments.find(
    (assignment) => assignment.role === role,
  )
  if (assignmentForRole?.template_id && !optionsById.has(assignmentForRole.template_id)) {
    const matchedTemplate = templates.find(
      (template) => template.id === assignmentForRole.template_id,
    )
    const fallbackTemplate = buildFallbackTemplateFromAssignment(assignmentForRole, role)
    if (matchedTemplate) {
      optionsById.set(assignmentForRole.template_id, matchedTemplate)
    } else if (fallbackTemplate) {
      optionsById.set(assignmentForRole.template_id, fallbackTemplate)
    }
  }

  return Array.from(optionsById.values())
}

function splitDateTimeInput(value: string): { date: string; time: string } {
  const [date = '', time = ''] = value.split('T')
  return {
    date,
    time: time.slice(0, 5),
  }
}

function mergeDateTimeInput(date: string, time: string): string {
  if (!date) return ''
  return `${date}T${time || '00:00'}`
}

type AuditEventType = 'modified' | 'started' | 'created' | 'archived' | 'deleted'

type AuditEvent = {
  id: string
  type: AuditEventType
  timestamp: string
  description: string
  actorName: string
  actorRole: string
}

const AUDIT_EVENT_LABELS: Record<AuditEventType, string> = {
  modified: 'Assignment Modified',
  started: 'Assignment Started',
  created: 'Created',
  archived: 'Assignment Archived',
  deleted: 'Assignment Deleted',
}

const AUDIT_EVENT_DOT_CLASS: Record<AuditEventType, string> = {
  modified: 'bg-blue-500',
  started: 'bg-emerald-500',
  created: 'bg-blue-700',
  archived: 'bg-slate-500',
  deleted: 'bg-rose-500',
}

function formatDateOnly(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatTimeOnly(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function formatAuditTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function getDurationInDays(startAt: string, endAt: string): number {
  const start = new Date(startAt)
  const end = new Date(endAt)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0
  const diffMs = Math.max(0, end.getTime() - start.getTime())
  return Math.max(1, Math.ceil(diffMs / MS_IN_DAY))
}

function buildAuditEvents(period: PeriodSummary): AuditEvent[] {
  const start = new Date(period.start_at)
  const now = Date.now()
  const safeStartMs = Number.isNaN(start.getTime()) ? now : start.getTime()
  const createdAt = new Date(safeStartMs - 7 * MS_IN_DAY).toISOString()
  const startedAt = new Date(safeStartMs).toISOString()
  const modifiedAt = new Date(safeStartMs - 2 * MS_IN_DAY).toISOString()

  const events: AuditEvent[] = [
    {
      id: `${period.id}-modified`,
      type: 'modified',
      timestamp: modifiedAt,
      description: 'End date extended by 3 days.',
      actorName: 'Helen Bautista',
      actorRole: 'University Admin',
    },
    {
      id: `${period.id}-started`,
      type: 'started',
      timestamp: startedAt,
      description: 'Evaluation assignment automatically opened.',
      actorName: 'System Scheduler',
      actorRole: 'System',
    },
    {
      id: `${period.id}-created`,
      type: 'created',
      timestamp: createdAt,
      description: 'Initial assignment setup completed.',
      actorName: 'Admin User',
      actorRole: 'University Admin',
    },
  ]

  if (period.state === 'archived') {
    events.unshift({
      id: `${period.id}-archived`,
      type: 'archived',
      timestamp: new Date(safeStartMs + 10 * MS_IN_DAY).toISOString(),
      description: 'Assignment archived from active scheduling.',
      actorName: 'Helen Bautista',
      actorRole: 'University Admin',
    })
  }

  return events
}

function downloadAuditCsv(period: PeriodSummary, events: AuditEvent[]) {
  const header = 'event_type,timestamp,description,actor_name,actor_role'
  const rows = events.map((event) =>
    [
      AUDIT_EVENT_LABELS[event.type],
      new Date(event.timestamp).toISOString(),
      event.description,
      event.actorName,
      event.actorRole,
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(','),
  )
  const csv = [header, ...rows].join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `assignment-audit-${period.id}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

function getStatusBadgeClass(state: PeriodSummary['state']): string {
  switch (state) {
    case 'scheduled':
      return 'border-blue-200 bg-blue-100 text-blue-700'
    case 'active':
      return 'border-emerald-200 bg-emerald-100 text-emerald-700'
    case 'archived':
      return 'border-slate-300 bg-slate-200 text-slate-700'
    default:
      return 'border-border bg-muted text-muted-foreground'
  }
}

export default function AssignmentPage() {
  const [formState, setFormState] = useState(INITIAL_FORM_STATE)
  const [showAssignmentComposer, setShowAssignmentComposer] = useState(false)
  const [showComposerCloseWarning, setShowComposerCloseWarning] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summarySnapshot, setSummarySnapshot] = useState<PeriodTemplateAssignment[]>([])
  const [summaryWindow, setSummaryWindow] = useState<{
    termLabel: string
    modalityLabel: string
    startAt: string
    endAt: string
    assessment: string
  } | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingMismatches, setPendingMismatches] = useState<EvaluatorRole[] | null>(null)
  const [forcedMismatchRoles, setForcedMismatchRoles] = useState<Set<EvaluatorRole>>(new Set())
  const [allowCrossRoleTemplates, setAllowCrossRoleTemplates] = useState(false)
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)
  const [notifyParticipants, setNotifyParticipants] = useState(true)
  const [periodStatusFilter, setPeriodStatusFilter] = useState<PeriodStatusFilter>('all')
  const [periodRoleFilter, setPeriodRoleFilter] = useState<PeriodRoleFilter>('all')
  const [periodSchoolYearFilter, setPeriodSchoolYearFilter] =
    useState<PeriodSchoolYearFilter>('all')
  const [periodSearchInput, setPeriodSearchInput] = useState('')
  const [periodSearchTerm, setPeriodSearchTerm] = useState('')
  const [selectedPeriodIds, setSelectedPeriodIds] = useState<number[]>([])
  const [showSchoolYearManager, setShowSchoolYearManager] = useState(false)
  const [periodPage, setPeriodPage] = useState(1)
  const [periodPageSize, setPeriodPageSize] = useState(5)
  const [detailsPeriod, setDetailsPeriod] = useState<PeriodSummary | null>(null)
  const [editingPeriod, setEditingPeriod] = useState<PeriodSummary | null>(null)
  const startDateInputRef = useRef<HTMLInputElement | null>(null)
  const startTimeInputRef = useRef<HTMLInputElement | null>(null)
  const endDateInputRef = useRef<HTMLInputElement | null>(null)
  const endTimeInputRef = useRef<HTMLInputElement | null>(null)
  const debouncedPeriodSearchInput = useDebouncedValue(periodSearchInput, 300)

  const hasUnsavedChanges = useMemo(() => {
    if (allowCrossRoleTemplates || forcedMismatchRoles.size > 0) {
      return true
    }
    return (
      formState.schoolYearId !== INITIAL_FORM_STATE.schoolYearId ||
      formState.termId !== INITIAL_FORM_STATE.termId ||
      formState.modalityId !== INITIAL_FORM_STATE.modalityId ||
      formState.assessmentPeriod !== INITIAL_FORM_STATE.assessmentPeriod ||
      formState.startAt !== INITIAL_FORM_STATE.startAt ||
      formState.endAt !== INITIAL_FORM_STATE.endAt ||
      formState.studentTemplateId !== INITIAL_FORM_STATE.studentTemplateId ||
      formState.departmentTemplateId !== INITIAL_FORM_STATE.departmentTemplateId
    )
  }, [formState, allowCrossRoleTemplates, forcedMismatchRoles])

  const navigationGuard = useNavigationGuard({
    isDirty: hasUnsavedChanges,
    enableBeforeUnload: true,
    enableBlocker: true,
  })

  useEffect(() => {
    setPeriodSearchTerm(debouncedPeriodSearchInput.trim())
  }, [debouncedPeriodSearchInput])

  const selectedPeriodSchoolYearId =
    periodSchoolYearFilter === 'all' ? undefined : Number(periodSchoolYearFilter)

  const { periodsQuery, periodMetaQuery, createPeriod, cancelPeriod, isSaving, isCancelling } =
    useEvaluationAssignments({
      state: periodStatusFilter === 'all' ? 'all' : periodStatusFilter,
      role: periodRoleFilter,
      schoolYearId: selectedPeriodSchoolYearId,
      q: periodSearchTerm || undefined,
      page: periodPage,
      pageSize: periodPageSize,
    })
  const periodsPagination = periodsQuery.data?.pagination
  const periodTotalItems = periodsPagination?.total_items ?? 0
  const periodTotalPages = Math.max(periodsPagination?.total_pages ?? 0, 0)
  const safePeriodPage =
    periodTotalPages > 0 ? Math.min(Math.max(1, periodPage), periodTotalPages) : 1
  const showPeriodsUpdating = useDelayedFlag(
    periodsQuery.isFetching && Boolean(periodsQuery.data),
    250,
  )

  useEffect(() => {
    setPeriodPage(1)
  }, [periodRoleFilter, periodSchoolYearFilter, periodStatusFilter, periodSearchTerm])

  useEffect(() => {
    setSelectedPeriodIds([])
  }, [
    periodRoleFilter,
    periodSchoolYearFilter,
    periodStatusFilter,
    periodSearchTerm,
    periodPageSize,
  ])

  useEffect(() => {
    if (periodPage !== safePeriodPage) {
      setPeriodPage(safePeriodPage)
    }
  }, [periodPage, safePeriodPage])
  const limits = useMemo(() => {
    const meta = periodMetaQuery.data
    return {
      minWindowDays: meta?.min_window_days ?? 3,
      maxWindowDays: meta?.max_window_days ?? 45,
      maxStartLeadDays: meta?.max_start_lead_days ?? 365,
    }
  }, [periodMetaQuery.data])
  const termsQuery = useAcademicTerms()
  const modalitiesQuery = useAcademicModalities()
  const { templatesQuery: activeTemplatesQuery } = useEvaluationTemplates({
    status: 'active',
    page: 1,
    page_size: 100,
  })
  const { templatesQuery: allTemplatesQuery } = useEvaluationTemplates({
    status: 'all',
    page: 1,
    page_size: 100,
  })
  const activeTemplates = useMemo(
    () => activeTemplatesQuery.data?.data ?? [],
    [activeTemplatesQuery.data],
  )

  const schoolYears = useMemo(() => termsQuery.data ?? [], [termsQuery.data])
  const periodSchoolYearFilterOptions = useMemo<
    Array<{ value: PeriodSchoolYearFilter; label: string }>
  >(
    () => [
      { value: 'all', label: 'All school years' },
      ...schoolYears.map((year) => ({ value: String(year.id) as `${number}`, label: year.label })),
    ],
    [schoolYears],
  )
  const selectedYear = schoolYears.find((year) => String(year.id) === formState.schoolYearId)
  const termOptions = selectedYear?.terms ?? []
  const selectedTerm = termOptions.find((term) => String(term.id) === formState.termId)
  const modalities = modalitiesQuery.data ?? []
  const selectedModality = modalities.find(
    (modality) => String(modality.id) === formState.modalityId,
  )
  const resolvedTermLabel =
    selectedYear && selectedTerm
      ? `${selectedYear.label} · ${selectedTerm.label}`
      : formState.termId
        ? `Term ${formState.termId}`
        : 'Unspecified term'
  const resolvedModalityLabel = selectedModality?.label ?? 'Face-to-Face'
  const minStartInputValue = useMemo(() => formatLocalDateTimeForInput(new Date()), [])
  const noAcademicTerms = !termsQuery.isLoading && schoolYears.length === 0
  const modalitiesUnavailable = !modalitiesQuery.isLoading && modalities.length === 0
  const academicCatalogError = termsQuery.isError || modalitiesQuery.isError
  const disableReviewButton =
    isSaving ||
    (activeTemplatesQuery.isLoading && !activeTemplatesQuery.data) ||
    termsQuery.isLoading ||
    modalitiesQuery.isLoading ||
    academicCatalogError ||
    noAcademicTerms ||
    modalitiesUnavailable

  const handleSummaryOpenChange = (open: boolean) => {
    setSummaryOpen(open)
    if (!open) {
      setSummaryError(null)
    }
  }

  const assignments = useMemo(() => {
    const builder: Array<{
      role: EvaluatorRole
      templateId: string
      template?: TemplateSummary
    }> = [
      { role: 'student', templateId: formState.studentTemplateId },
      { role: 'department_head', templateId: formState.departmentTemplateId },
    ]
    return builder
      .filter((entry) => entry.templateId)
      .map((entry) => {
        const template = activeTemplates.find((item) => item.id === Number(entry.templateId))
        return {
          role: entry.role,
          templateId: Number(entry.templateId),
          template,
        }
      })
  }, [formState.departmentTemplateId, formState.studentTemplateId, activeTemplates])

  const usageQuery = useTemplateUsage(usageTemplateId)
  const periods = useMemo(() => periodsQuery.data?.data ?? [], [periodsQuery.data])
  const visiblePeriodIds = useMemo(() => periods.map((period) => period.id), [periods])
  const allVisibleSelected =
    visiblePeriodIds.length > 0 && visiblePeriodIds.every((id) => selectedPeriodIds.includes(id))
  const someVisibleSelected =
    visiblePeriodIds.some((id) => selectedPeriodIds.includes(id)) && !allVisibleSelected
  const currentPeriodPageSize = periodsPagination?.page_size ?? periodPageSize
  const hasPeriodSelection = selectedPeriodIds.length > 0

  function toggleSelectAllVisible(checked: boolean) {
    if (checked) {
      setSelectedPeriodIds((prev) => Array.from(new Set([...prev, ...visiblePeriodIds])))
      return
    }
    setSelectedPeriodIds((prev) => prev.filter((periodId) => !visiblePeriodIds.includes(periodId)))
  }

  function toggleSelectPeriod(periodId: number, checked: boolean) {
    if (checked) {
      setSelectedPeriodIds((prev) => (prev.includes(periodId) ? prev : [...prev, periodId]))
      return
    }
    setSelectedPeriodIds((prev) => prev.filter((selectedId) => selectedId !== periodId))
  }

  function clearPeriodFilters() {
    setPeriodSearchInput('')
    setPeriodSearchTerm('')
    setPeriodStatusFilter('all')
    setPeriodRoleFilter('all')
    setPeriodSchoolYearFilter('all')
    setPeriodPage(1)
  }

  function handlePeriodSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPeriodSearchTerm(periodSearchInput.trim())
  }

  function handleDateTimePartChange(
    field: 'startAt' | 'endAt',
    part: 'date' | 'time',
    value: string,
  ) {
    const current = splitDateTimeInput(formState[field])
    const nextDate = part === 'date' ? value : current.date
    const nextTime = part === 'time' ? value : current.time
    updateForm(field, mergeDateTimeInput(nextDate, nextTime))
  }

  function updateForm<K extends keyof AssignmentFormState>(
    field: K,
    value: AssignmentFormState[K],
  ) {
    setFormError(null)
    setFormState((prev) => ({
      ...prev,
      ...(field === 'schoolYearId'
        ? { schoolYearId: value as string, termId: '' }
        : { [field]: value }),
    }))
  }

  function requestCloseComposer() {
    if (hasUnsavedChanges) {
      setShowComposerCloseWarning(true)
      return
    }
    setShowAssignmentComposer(false)
  }

  function closeComposerAndDiscard() {
    setShowComposerCloseWarning(false)
    setShowAssignmentComposer(false)
    resetForm()
  }

  function openNativePicker(input: HTMLInputElement | null) {
    if (!input) return

    const candidate = input as HTMLInputElement & { showPicker?: () => void }
    try {
      if (typeof candidate.showPicker === 'function') {
        candidate.showPicker()
        return
      }
      input.focus()
      input.click()
    } catch {
      input.focus()
      input.click()
    }
  }

  function resetForm() {
    setFormState(INITIAL_FORM_STATE)
    setAllowCrossRoleTemplates(false)
    setForcedMismatchRoles(new Set())
    setUsageTemplateId(null)
    setNotifyParticipants(true)
    setFormError(null)
  }

  function validateForm(): string | null {
    if (termsQuery.isLoading || modalitiesQuery.isLoading) {
      return 'Academic references are still loading. Please try again shortly.'
    }
    if (academicCatalogError) {
      return 'Academic references failed to load. Retry before scheduling.'
    }
    if (noAcademicTerms) {
      return 'No academic terms are available. Please contact a system administrator.'
    }
    if (modalitiesUnavailable) {
      return 'No modalities are available. Please contact a system administrator.'
    }
    if (!formState.schoolYearId) {
      return 'Select a school year before scheduling.'
    }
    if (!formState.termId) {
      return 'Select a semester for the evaluation window.'
    }
    if (!formState.modalityId) {
      return 'Select a modality for this evaluation period.'
    }
    if (!formState.startAt || !formState.endAt)
      return 'Please select both start and end date-times.'
    const startDate = parseInputAsPst(formState.startAt)
    const endDate = parseInputAsPst(formState.endAt)
    if (!startDate || !endDate) {
      return 'Invalid date values. Please re-enter.'
    }
    const start = startDate.getTime()
    const end = endDate.getTime()
    if (end <= start) {
      return 'End date must be later than the start date.'
    }
    const nowMs = Date.now()
    if (start <= nowMs) {
      return 'Start date must be in the future.'
    }
    const durationDays = (end - start) / MS_IN_DAY
    if (durationDays < limits.minWindowDays) {
      return `Evaluation windows must run for at least ${limits.minWindowDays} days.`
    }
    if (durationDays > limits.maxWindowDays) {
      return `Evaluation windows cannot exceed ${limits.maxWindowDays} days.`
    }
    const leadDays = (start - nowMs) / MS_IN_DAY
    if (leadDays > limits.maxStartLeadDays) {
      return `Evaluation windows cannot start more than ${limits.maxStartLeadDays} days in advance.`
    }
    if (assignments.length === 0) {
      return 'Select at least one template for the evaluation period.'
    }
    return null
  }

  function buildSnapshot(assignmentsForSummary: typeof assignments) {
    const termLabel = resolvedTermLabel
    const modalityLabel = resolvedModalityLabel
    setSummaryError(null)
    setSummarySnapshot(
      assignmentsForSummary.map((assignment) => ({
        role: assignment.role,
        template_id: assignment.templateId,
        template_name: assignment.template?.name ?? 'Unknown template',
        intended_evaluator:
          assignment.template?.intended_evaluator === 'shared'
            ? null
            : (assignment.template?.intended_evaluator ?? null),
        state: 'scheduled',
        warnings:
          assignment.template && assignment.template.intended_evaluator !== assignment.role
            ? ['Intended evaluator differs from selected role.']
            : [],
      })),
    )
    setSummaryWindow({
      termLabel,
      modalityLabel,
      assessment: formatAssessmentLabel(formState.assessmentPeriod),
      startAt: formState.startAt,
      endAt: formState.endAt,
    })
    setSummaryOpen(true)
  }

  function handleReviewAssignment() {
    const validationMessage = validateForm()
    if (validationMessage) {
      setFormError(validationMessage)
      toast.error(validationMessage)
      return
    }
    setFormError(null)
    const mismatches = assignments
      .filter(
        (assignment) =>
          assignment.template &&
          assignment.template.intended_evaluator !== assignment.role &&
          !forcedMismatchRoles.has(assignment.role),
      )
      .map((assignment) => assignment.role)
    if (mismatches.length > 0) {
      setPendingMismatches(mismatches)
      return
    }
    buildSnapshot(assignments)
  }

  async function submitPeriodSchedule() {
    if (!summaryWindow) return
    const payloadTemplates: TemplateAssignmentInput[] = assignments.map((assignment) => ({
      role: assignment.role,
      template_id: assignment.templateId,
      force_mismatch: forcedMismatchRoles.has(assignment.role),
      template_name: assignment.template?.name ?? undefined,
      intended_evaluator: assignment.template?.intended_evaluator ?? null,
    }))
    const payload = {
      term_id: Number(formState.termId),
      term_label: resolvedTermLabel,
      modality_id: Number(formState.modalityId),
      modality_label: resolvedModalityLabel,
      assessment_period: formState.assessmentPeriod,
      start_at: parseInputAsPst(formState.startAt)?.toISOString() ?? new Date().toISOString(),
      end_at: parseInputAsPst(formState.endAt)?.toISOString() ?? new Date().toISOString(),
      template_assignments: payloadTemplates,
      allow_cross_role_templates: allowCrossRoleTemplates,
    }
    try {
      setSummaryError(null)
      await createPeriod(payload)
      toast.success('Evaluation period scheduled successfully.')
      setSummaryOpen(false)
      setShowAssignmentComposer(false)
      setSummaryError(null)
      resetForm()
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to create the evaluation period. Please try again.'
      setSummaryError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:createPeriod',
      })
    }
  }

  function openAssignmentDetails(period: PeriodSummary) {
    setDetailsPeriod(period)
  }

  async function handleDeletePeriod(period: PeriodSummary) {
    try {
      await cancelPeriod(period.id)
      toast.success('Assignment deleted.')
      setDetailsPeriod(null)
    } catch (error) {
      toast.error('Unable to delete the assignment. Please try again.')
      logger.error({
        error,
        context: 'AssignmentPage:deletePeriod',
      })
      throw error
    }
  }

  const hasActiveTableFilters =
    periodStatusFilter !== 'all' ||
    periodRoleFilter !== 'all' ||
    periodSchoolYearFilter !== 'all' ||
    periodSearchInput.trim().length > 0
  const showAssignmentResetButton =
    [
      PERIOD_STATUS_OPTIONS.length > 0,
      PERIOD_ROLE_OPTIONS.length > 0,
      periodSchoolYearFilterOptions.length > 0,
    ].filter(Boolean).length > 1
  const startInputParts = splitDateTimeInput(formState.startAt)
  const endInputParts = splitDateTimeInput(formState.endAt)
  const minStartDate = minStartInputValue.slice(0, 10)
  const minStartTime = minStartInputValue.slice(11, 16)
  const scheduleError =
    formError && /(date|window|start|end|time)/i.test(formError) ? formError : null
  const generalFormError = formError && !scheduleError ? formError : null
  const hasRequiredComposerFields = Boolean(
    formState.schoolYearId &&
      formState.termId &&
      formState.modalityId &&
      formState.startAt &&
      formState.endAt &&
      assignments.length > 0,
  )
  const disableScheduleAssignmentButton = disableReviewButton || !hasRequiredComposerFields

  return (
    <>
      <section className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-wide text-muted-foreground">
              Evaluations Management
            </p>
            <h2 className="text-2xl font-semibold text-foreground">Evaluation Assignment</h2>
            <p className="text-sm text-muted-foreground">
              Create reusable forms, keep assignments in sync, and archive templates safely.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              variant="outline"
              onClick={() => setShowSchoolYearManager(true)}
              disabled={showSchoolYearManager}
            >
              Manage School Year
            </Button>
            <Button
              onClick={() => {
                if (ASSIGNMENT_READ_ONLY_MODE) return
                resetForm()
                setShowAssignmentComposer(true)
              }}
              disabled={ASSIGNMENT_READ_ONLY_MODE}
            >
              <Plus className="mr-2 size-4" aria-hidden="true" />
              New Assignment
            </Button>
          </div>
        </div>

        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-blue-300 bg-blue-50 p-4 text-blue-900 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-100"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">Evaluation Assignment read-only mode</p>
            <p className="text-sm">{ASSIGNMENT_BACKEND_DISABLED_MESSAGE}</p>
            <p className="text-xs text-blue-800/90 dark:text-blue-200/90">
              List/search/pagination are now backend-driven. Create, edit, and delete actions are
              temporarily disabled.
            </p>
          </div>
        </div>

        <FiltersToolbar
          search={
            <form onSubmit={handlePeriodSearchSubmit} className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={periodSearchInput}
                onChange={(event) => setPeriodSearchInput(event.target.value)}
                placeholder="Search term, templates and etc..."
                className="h-11 bg-background pl-10 pr-10"
              />
              {periodSearchInput ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 size-8 -translate-y-1/2"
                  aria-label="Clear assignment search"
                  onClick={() => {
                    setPeriodSearchInput('')
                    setPeriodSearchTerm('')
                  }}
                >
                  <X className="size-4 text-muted-foreground" aria-hidden="true" />
                </Button>
              ) : null}
            </form>
          }
          filtersClassName="justify-start lg:justify-end"
          filters={
            <>
              <div className="w-full sm:w-[200px]">
                <StatusFilterDropdown
                  value={periodStatusFilter}
                  options={PERIOD_STATUS_OPTIONS}
                  allValue="all"
                  onValueChange={setPeriodStatusFilter}
                  triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                  matchTriggerWidth
                />
              </div>
              <div className="w-full sm:w-[200px]">
                <StatusFilterDropdown
                  value={periodRoleFilter}
                  options={PERIOD_ROLE_OPTIONS}
                  allValue="all"
                  onValueChange={setPeriodRoleFilter}
                  triggerPlaceholder="Filter by Role"
                  allOptionLabel="All roles"
                  ariaLabel="Filter by Role"
                  triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                  matchTriggerWidth
                />
              </div>
              <div className="w-full sm:w-[240px]">
                <StatusFilterDropdown
                  value={periodSchoolYearFilter}
                  options={periodSchoolYearFilterOptions}
                  allValue="all"
                  onValueChange={setPeriodSchoolYearFilter}
                  triggerPlaceholder="Filter by School Year"
                  allOptionLabel="All school years"
                  ariaLabel="Filter by School Year"
                  triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                  matchTriggerWidth
                />
              </div>
              {showAssignmentResetButton ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-11 w-11 shrink-0"
                      onClick={clearPeriodFilters}
                      disabled={!hasActiveTableFilters}
                      aria-label="Reset filters"
                    >
                      <RotateCcw className="size-4" aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    Reset filters
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </>
          }
        />

        {hasPeriodSelection ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3">
            <div>
              <p className="text-sm font-medium">
                Selected {selectedPeriodIds.length} assignment
                {selectedPeriodIds.length === 1 ? '' : 's'}
              </p>
              <p className="text-xs text-muted-foreground">
                Selection is available for consistency; write actions remain disabled in read-only
                mode.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setSelectedPeriodIds([])}>
              Clear selection
            </Button>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <AssignmentTable
            periods={periods}
            isLoading={periodsQuery.isLoading && !periodsQuery.data}
            isError={periodsQuery.isError && !periodsQuery.data}
            hasActiveFilters={hasActiveTableFilters}
            allVisibleSelected={allVisibleSelected}
            someVisibleSelected={someVisibleSelected}
            selectedPeriodIds={selectedPeriodIds}
            readOnly={ASSIGNMENT_READ_ONLY_MODE}
            onToggleSelectAllVisible={toggleSelectAllVisible}
            onToggleSelectPeriod={toggleSelectPeriod}
            onOpenDetails={openAssignmentDetails}
            onRetry={() => periodsQuery.refetch()}
            onClearFilters={clearPeriodFilters}
          />
          {periodsPagination ? (
            <div className="border-t border-border px-4 py-3">
              <TablePagination
                pagination={{
                  page: safePeriodPage,
                  pageSize: currentPeriodPageSize,
                  totalItems: periodTotalItems,
                  totalPages: periodTotalPages,
                }}
                onPageChange={setPeriodPage}
                onPageSizeChange={(nextPageSize) => {
                  setPeriodPageSize(nextPageSize)
                  setPeriodPage(1)
                }}
                pageSizeOptions={PERIOD_PAGE_SIZE_OPTIONS}
                isUpdating={showPeriodsUpdating}
              />
            </div>
          ) : null}
        </div>

        <Dialog
          open={showAssignmentComposer}
          onOpenChange={(open) => {
            if (open) {
              setShowAssignmentComposer(true)
              return
            }
            requestCloseComposer()
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="w-[min(92vw,900px)] !max-w-[900px] sm:!max-w-[900px] gap-0 overflow-hidden rounded-2xl p-0 shadow-2xl"
          >
            <div className="flex max-h-[90vh] flex-col">
              <DialogHeader className="border-b border-border bg-background px-6 py-4 text-left">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <DialogTitle className="text-2xl font-semibold text-foreground">
                      Create New Assignment
                    </DialogTitle>
                    <DialogDescription className="mt-1 text-sm text-muted-foreground">
                      Configure the parameters for the upcoming evaluation period.
                    </DialogDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9"
                    onClick={requestCloseComposer}
                    aria-label="Close assignment modal"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-6 py-6">
                <div className="space-y-6">
                  <section className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <CircleDot className="size-3" aria-hidden="true" />
                      </span>
                      <h3 className="text-lg font-semibold text-foreground">Term & Modality</h3>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="school-year" className="text-sm font-medium">
                          Academic Year
                        </Label>
                        {termsQuery.isLoading ? (
                          <p className="text-sm text-muted-foreground">Loading academic terms…</p>
                        ) : termsQuery.isError ? (
                          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                            Unable to load academic terms.
                            <Button
                              variant="ghost"
                              size="sm"
                              className="ml-1 h-auto p-0 align-baseline"
                              onClick={() => termsQuery.refetch()}
                            >
                              Retry
                            </Button>
                          </div>
                        ) : noAcademicTerms ? (
                          <div className="rounded-lg border border-dashed border-muted-foreground/40 p-3 text-sm text-muted-foreground">
                            No academic terms are configured yet. Please contact support or a system
                            admin.
                          </div>
                        ) : (
                          <select
                            id="school-year"
                            className="h-11 w-full rounded-md border border-input bg-background pl-3 pr-10 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            value={formState.schoolYearId}
                            onChange={(event) => updateForm('schoolYearId', event.target.value)}
                          >
                            <option value="">Select a school year</option>
                            {schoolYears.map((year) => (
                              <option key={year.id} value={year.id}>
                                {year.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="term-id" className="text-sm font-medium">
                          Semester
                        </Label>
                        <select
                          id="term-id"
                          className="h-11 w-full rounded-md border border-input bg-background pl-3 pr-10 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          value={formState.termId}
                          onChange={(event) => updateForm('termId', event.target.value)}
                          disabled={!selectedYear || termOptions.length === 0}
                        >
                          <option value="">Select a semester</option>
                          {termOptions.map((term) => (
                            <option key={term.id} value={term.id}>
                              {term.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="modality-id" className="text-sm font-medium">
                          Modality
                        </Label>
                        {modalitiesQuery.isLoading ? (
                          <p className="text-sm text-muted-foreground">Loading modalities…</p>
                        ) : modalitiesQuery.isError ? (
                          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                            Unable to load modalities.
                            <Button
                              variant="ghost"
                              size="sm"
                              className="ml-1 h-auto p-0 align-baseline"
                              onClick={() => modalitiesQuery.refetch()}
                            >
                              Retry
                            </Button>
                          </div>
                        ) : modalitiesUnavailable ? (
                          <div className="rounded-lg border border-dashed border-muted-foreground/40 p-3 text-sm text-muted-foreground">
                            No modalities are configured yet. Please contact support or a system
                            admin.
                          </div>
                        ) : (
                          <select
                            id="modality-id"
                            className="h-11 w-full rounded-md border border-input bg-background pl-3 pr-10 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            value={formState.modalityId}
                            onChange={(event) => updateForm('modalityId', event.target.value)}
                          >
                            <option value="">Select a modality</option>
                            {modalities.map((modality) => (
                              <option key={modality.id} value={modality.id}>
                                {modality.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="space-y-1.5 md:col-span-2 lg:col-span-3">
                        <Label htmlFor="assessment-period" className="text-sm font-medium">
                          Assessment Period
                        </Label>
                        <select
                          id="assessment-period"
                          className="h-11 w-full rounded-md border border-input bg-background pl-3 pr-10 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          value={formState.assessmentPeriod}
                          onChange={(event) =>
                            updateForm('assessmentPeriod', event.target.value as AssessmentOption)
                          }
                        >
                          {ASSESSMENT_PERIOD_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-3 border-t border-border pt-5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <CircleDot className="size-3" aria-hidden="true" />
                      </span>
                      <h3 className="text-lg font-semibold text-foreground">Schedule Window</h3>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-3">
                      <div className="space-y-1.5">
                        <p className="text-sm font-semibold text-foreground/90">
                          Start Date & Time
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="relative">
                            <Input
                              id="start-date"
                              ref={startDateInputRef}
                              type="date"
                              aria-label="Start date"
                              aria-describedby="start-window-help"
                              placeholder="dd/mm/yyyy"
                              value={startInputParts.date}
                              min={minStartDate}
                              className={cn(
                                'h-11 pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0',
                                scheduleError &&
                                  'border-destructive focus-visible:ring-destructive',
                              )}
                              onChange={(event) =>
                                handleDateTimePartChange('startAt', 'date', event.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label="Open calendar (start)"
                              onClick={() => openNativePicker(startDateInputRef.current)}
                            >
                              <CalendarDays className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="relative">
                            <Input
                              id="start-time"
                              ref={startTimeInputRef}
                              type="time"
                              aria-label="Start time"
                              aria-describedby="start-window-help"
                              placeholder="--:--"
                              value={startInputParts.time}
                              min={startInputParts.date === minStartDate ? minStartTime : undefined}
                              className={cn(
                                'h-11 pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0',
                                scheduleError &&
                                  'border-destructive focus-visible:ring-destructive',
                              )}
                              onChange={(event) =>
                                handleDateTimePartChange('startAt', 'time', event.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label="Open clock (start)"
                              onClick={() => openNativePicker(startTimeInputRef.current)}
                            >
                              <Clock3 className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <p
                          id="start-window-help"
                          className={cn(
                            'min-h-5 text-xs',
                            scheduleError ? 'text-destructive' : 'text-muted-foreground',
                          )}
                          role={scheduleError ? 'alert' : undefined}
                        >
                          {scheduleError ||
                            'The evaluation forms will open automatically at this time.'}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-sm font-semibold text-foreground/90">End Date & Time</p>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="relative">
                            <Input
                              id="end-date"
                              ref={endDateInputRef}
                              type="date"
                              aria-label="End date"
                              aria-describedby="end-window-help"
                              placeholder="dd/mm/yyyy"
                              value={endInputParts.date}
                              min={startInputParts.date || minStartDate}
                              className={cn(
                                'h-11 pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0',
                                scheduleError &&
                                  'border-destructive focus-visible:ring-destructive',
                              )}
                              onChange={(event) =>
                                handleDateTimePartChange('endAt', 'date', event.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label="Open calendar (end)"
                              onClick={() => openNativePicker(endDateInputRef.current)}
                            >
                              <CalendarDays className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="relative">
                            <Input
                              id="end-time"
                              ref={endTimeInputRef}
                              type="time"
                              aria-label="End time"
                              aria-describedby="end-window-help"
                              placeholder="--:--"
                              value={endInputParts.time}
                              min={
                                endInputParts.date && endInputParts.date === startInputParts.date
                                  ? startInputParts.time || undefined
                                  : undefined
                              }
                              className={cn(
                                'h-11 pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0',
                                scheduleError &&
                                  'border-destructive focus-visible:ring-destructive',
                              )}
                              onChange={(event) =>
                                handleDateTimePartChange('endAt', 'time', event.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label="Open clock (end)"
                              onClick={() => openNativePicker(endTimeInputRef.current)}
                            >
                              <Clock3 className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                        <p
                          id="end-window-help"
                          className={cn(
                            'min-h-5 text-xs',
                            scheduleError ? 'text-destructive' : 'text-muted-foreground',
                          )}
                        >
                          {scheduleError || 'Submissions will be locked after this deadline.'}
                        </p>
                      </div>
                    </div>
                  </section>

                  <section className="space-y-3 border-t border-border pt-5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <CircleDot className="size-3" aria-hidden="true" />
                      </span>
                      <h3 className="text-lg font-semibold text-foreground">Template Selection</h3>
                    </div>
                    <div className="space-y-4">
                      <TemplateSelector
                        label={TEMPLATE_SELECTOR_LABELS.student}
                        ariaLabel={ROLE_LABELS.student}
                        templates={activeTemplates}
                        value={formState.studentTemplateId}
                        onChange={(value) => {
                          updateForm('studentTemplateId', value)
                          setUsageTemplateId(value ? Number(value) : null)
                        }}
                        role="student"
                      />
                      <TemplateSelector
                        label={TEMPLATE_SELECTOR_LABELS.department_head}
                        ariaLabel={ROLE_LABELS.department_head}
                        templates={activeTemplates}
                        value={formState.departmentTemplateId}
                        onChange={(value) => {
                          updateForm('departmentTemplateId', value)
                          setUsageTemplateId(value ? Number(value) : null)
                        }}
                        role="department_head"
                      />
                    </div>
                  </section>

                  <section className="rounded-xl border border-border bg-muted/30 p-4">
                    <label className="flex items-start gap-3">
                      <Checkbox
                        className="mt-1"
                        checked={notifyParticipants}
                        onChange={(event) => setNotifyParticipants(event.target.checked)}
                        aria-label="Notify Participants"
                      />
                      <span>
                        <span className="block text-sm font-medium text-foreground">
                          Notify Participants
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          Send an automated email notification to all students and faculty members
                          when the evaluation period begins.
                        </span>
                      </span>
                    </label>
                  </section>

                  <UsageSummary usage={usageQuery.data} isLoading={usageQuery.isLoading} />
                  {generalFormError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                    >
                      {generalFormError}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="border-t border-border bg-background px-6 py-4">
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    variant="secondary"
                    className="w-full sm:w-auto"
                    onClick={requestCloseComposer}
                  >
                    Cancel
                  </Button>
                  <Button
                    className="w-full sm:w-auto"
                    onClick={handleReviewAssignment}
                    disabled={disableScheduleAssignmentButton}
                  >
                    {isSaving ? (
                      <span className="inline-flex items-center">
                        <span
                          aria-hidden="true"
                          className="mr-2 size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
                        />
                        Scheduling...
                      </span>
                    ) : (
                      'Schedule Assignment'
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <SummaryDialog
          open={summaryOpen}
          assignments={summarySnapshot}
          window={summaryWindow}
          errorMessage={summaryError}
          onOpenChange={handleSummaryOpenChange}
          onConfirm={submitPeriodSchedule}
          isSubmitting={isSaving}
          confirmationPhrase={SUMMARY_CONFIRM_PHRASE}
        />
        <AssignmentDetailsDialog
          open={Boolean(detailsPeriod)}
          period={detailsPeriod}
          readOnly={ASSIGNMENT_READ_ONLY_MODE}
          onOpenChange={(open) => {
            if (!open) {
              setDetailsPeriod(null)
            }
          }}
          onEdit={(period) => {
            setDetailsPeriod(null)
            setEditingPeriod(period)
          }}
          onDelete={handleDeletePeriod}
          isDeleting={isCancelling}
        />
        <EditEvaluationAssignmentDialog
          open={Boolean(editingPeriod)}
          period={editingPeriod}
          templates={allTemplatesQuery.data?.data ?? []}
          isTemplatesLoading={allTemplatesQuery.isLoading && !allTemplatesQuery.data}
          isTemplatesError={allTemplatesQuery.isError}
          onOpenChange={(open) => {
            if (!open) {
              setEditingPeriod(null)
            }
          }}
        />
        <MismatchDialog
          roles={pendingMismatches}
          onDismiss={() => setPendingMismatches(null)}
          onConfirm={() => {
            if (!pendingMismatches) return
            const updated = new Set(forcedMismatchRoles)
            pendingMismatches.forEach((role) => updated.add(role))
            setForcedMismatchRoles(updated)
            setAllowCrossRoleTemplates(true)
            setPendingMismatches(null)
            buildSnapshot(assignments)
          }}
        />
        <Dialog open={showComposerCloseWarning} onOpenChange={setShowComposerCloseWarning}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Discard unsaved assignment changes?</DialogTitle>
              <DialogDescription>
                Your current assignment configuration has unsaved edits.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex flex-col gap-2 sm:flex-row">
              <Button variant="ghost" onClick={() => setShowComposerCloseWarning(false)}>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={closeComposerAndDiscard}>
                Discard changes
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <UnsavedChangesDialog
          open={navigationGuard.isBlocked}
          onOpenChange={(open) => {
            if (!open) {
              navigationGuard.reset?.()
            }
          }}
          onContinue={() => navigationGuard.reset?.()}
          onLeave={() => navigationGuard.proceed?.()}
        />
        <SchoolYearManager open={showSchoolYearManager} onOpenChange={setShowSchoolYearManager} />
      </section>
    </>
  )
}

function AssignmentTable({
  periods,
  isLoading,
  isError,
  hasActiveFilters,
  allVisibleSelected,
  someVisibleSelected,
  selectedPeriodIds,
  readOnly,
  onToggleSelectAllVisible,
  onToggleSelectPeriod,
  onOpenDetails,
  onRetry,
  onClearFilters,
}: {
  periods: PeriodSummary[]
  isLoading: boolean
  isError: boolean
  hasActiveFilters: boolean
  allVisibleSelected: boolean
  someVisibleSelected: boolean
  selectedPeriodIds: number[]
  readOnly: boolean
  onToggleSelectAllVisible: (checked: boolean) => void
  onToggleSelectPeriod: (periodId: number, checked: boolean) => void
  onOpenDetails: (period: PeriodSummary) => void
  onRetry: () => void
  onClearFilters: () => void
}) {
  const header = (
    <TableHeader className="bg-muted/35">
      <TableRow className="hover:bg-transparent">
        <TableHead className="w-[48px] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
          <Checkbox
            aria-label="Select all visible assignments"
            checked={allVisibleSelected}
            ref={(input) => {
              if (input) {
                input.indeterminate = someVisibleSelected
              }
            }}
            onChange={(event) => onToggleSelectAllVisible(event.target.checked)}
            disabled={periods.length === 0}
          />
        </TableHead>
        <TableHead className="w-[28%] px-4 py-3 text-xs font-semibold uppercase text-primary">
          Term
        </TableHead>
        <TableHead className="w-[20%] px-4 py-3 text-xs font-semibold uppercase text-primary">
          Schedule Window
        </TableHead>
        <TableHead className="w-[28%] px-4 py-3 text-xs font-semibold uppercase text-primary">
          Assigned Templates
        </TableHead>
        <TableHead className="w-[12%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
          Status
        </TableHead>
        <TableHead className="w-[56px] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
          Action
        </TableHead>
      </TableRow>
    </TableHeader>
  )

  if (isLoading) {
    return (
      <Table className="table-fixed" aria-hidden="true">
        {header}
        <TableBody>
          {Array.from({ length: ASSIGNMENT_TABLE_ROW_SKELETON_COUNT }).map((_, index) => (
            <TableRow key={`assignment-row-skeleton-${index}`} className="hover:bg-transparent">
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-4 w-4 rounded-sm" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="mt-2 h-3 w-3/5" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-4/5" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="mt-2 h-4 w-2/3" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-6 w-20 rounded-full" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="ml-auto h-8 w-8 rounded-md" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
        <p className="text-base font-semibold text-foreground">Unable to load assignments</p>
        <p className="max-w-md text-sm text-muted-foreground">Please refresh or try again.</p>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    )
  }

  if (periods.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
        <p className="text-base font-semibold text-foreground">
          {hasActiveFilters
            ? 'No assignments found'
            : readOnly
              ? 'No evaluation periods are currently available'
              : 'No evaluation periods have been scheduled yet'}
        </p>
        <p className="max-w-md text-sm text-muted-foreground">
          {hasActiveFilters
            ? 'Try adjusting your search or filter.'
            : readOnly
              ? 'Create/edit actions are temporarily unavailable during backend rewrite.'
              : 'Create a new assignment to start scheduling evaluation windows.'}
        </p>
        {hasActiveFilters ? (
          <Button variant="outline" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <Table className="table-fixed min-w-[920px]" aria-label="Evaluation assignments">
      {header}
      <TableBody>
        {periods.map((period) => {
          const templateNames = period.template_assignments
            .map((assignment) => assignment.template_name?.trim())
            .filter((name): name is string => Boolean(name))
          const visibleTemplateNames = templateNames.slice(0, 2)
          const hiddenTemplateCount = Math.max(
            templateNames.length - visibleTemplateNames.length,
            0,
          )

          return (
            <TableRow
              key={period.id}
              data-state={selectedPeriodIds.includes(period.id) ? 'selected' : undefined}
              className="h-16 cursor-pointer hover:bg-muted/40 data-[state=selected]:bg-primary/10"
              onClick={(event) => {
                const target = event.target as HTMLElement
                if (target.closest('input,button,a,[role="button"],label')) {
                  return
                }
                onOpenDetails(period)
              }}
              onKeyDown={(event) => {
                const target = event.target as HTMLElement
                if (target.closest('input,button,a,[role="button"],label')) {
                  return
                }
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onOpenDetails(period)
                }
              }}
              tabIndex={0}
            >
              <TableCell className="w-[48px] px-4 py-3 text-center align-middle">
                <Checkbox
                  aria-label={`Select ${period.term_label}`}
                  checked={selectedPeriodIds.includes(period.id)}
                  onChange={(event) => onToggleSelectPeriod(period.id, event.target.checked)}
                />
              </TableCell>
              <TableCell className="w-[28%] px-4 py-3 align-middle">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground" title={period.term_label}>
                    {period.term_label}
                  </p>
                  <p
                    className="truncate text-xs text-muted-foreground"
                    title={`${formatAssessmentLabel(period.assessment_period)} • ${period.modality_label}`}
                  >
                    {formatAssessmentLabel(period.assessment_period)} • {period.modality_label}
                  </p>
                </div>
              </TableCell>
              <TableCell className="w-[20%] px-4 py-3 align-middle">
                <p
                  className="truncate text-sm text-foreground"
                  title={formatDateRange(period.start_at, period.end_at)}
                >
                  {formatDateRange(period.start_at, period.end_at)}
                </p>
              </TableCell>
              <TableCell className="w-[28%] px-4 py-3 align-middle">
                <div className="space-y-1.5">
                  {visibleTemplateNames.length > 0 ? (
                    visibleTemplateNames.map((templateName, index) => (
                      <div
                        key={`${period.id}-template-${index}`}
                        className="flex items-center gap-2"
                      >
                        <FileText className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        <span className="truncate text-sm text-foreground" title={templateName}>
                          {templateName}
                        </span>
                        {templateNames.length > 1 ? (
                          <span className="text-[11px] text-muted-foreground">[{index + 1}]</span>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <span className="text-sm text-muted-foreground">No assigned templates</span>
                  )}
                  {hiddenTemplateCount > 0 ? (
                    <button
                      type="button"
                      className="text-xs font-medium text-primary hover:underline"
                      onClick={() =>
                        toast.message(`${hiddenTemplateCount} additional template(s) assigned.`)
                      }
                    >
                      +{hiddenTemplateCount} more
                    </button>
                  ) : null}
                </div>
              </TableCell>
              <TableCell className="w-[12%] px-4 py-3 align-middle">
                <div className="flex justify-center">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
                      periodStatePillClass(period.state),
                    )}
                  >
                    {formatPeriodStateLabel(period.state)}
                  </span>
                </div>
              </TableCell>
              <TableCell className="w-[56px] px-4 py-3 text-center align-middle">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-primary"
                  aria-label={`Open details for ${period.term_label}`}
                  onClick={() => onOpenDetails(period)}
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function TemplateSelector({
  label,
  ariaLabel,
  templates,
  value,
  onChange,
  role,
}: {
  label: string
  ariaLabel?: string
  templates: TemplateSummary[]
  value: string
  onChange: (value: string) => void
  role: EvaluatorRole
}) {
  const selectId = `${role}-template`
  const selectedTemplate = templates.find((template) => template.id === Number(value))
  const isMismatch =
    selectedTemplate &&
    selectedTemplate.intended_evaluator !== role &&
    selectedTemplate.status === 'active'
  return (
    <div>
      <Label htmlFor={selectId}>{label}</Label>
      <select
        id={selectId}
        aria-label={ariaLabel}
        className={cn(
          'mt-2 w-full rounded-md border border-input bg-background py-2 pl-3 pr-10 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          isMismatch && 'border-amber-500',
        )}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select a template...</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name} ({template.intended_evaluator})
          </option>
        ))}
      </select>
      {isMismatch ? (
        <p className="mt-1 text-xs text-amber-600">
          {ROLE_LABELS[role]} will see a template labeled for {selectedTemplate?.intended_evaluator}
          .
        </p>
      ) : null}
    </div>
  )
}

function UsageSummary({ usage, isLoading }: { usage?: TemplateUsage; isLoading: boolean }) {
  if (isLoading) {
    return (
      <div className="rounded-lg border border-dashed border-muted-foreground/30 p-3 text-xs text-muted-foreground">
        Loading template usage…
      </div>
    )
  }
  if (!usage) {
    return (
      <div className="rounded-lg border border-dashed border-muted-foreground/30 p-3 text-xs text-muted-foreground">
        Select a template to view usage counts.
      </div>
    )
  }
  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">Template usage</div>
      <div className="mt-1 flex items-center gap-3 text-sm">
        <span className="font-semibold text-foreground">{usage.active_count} active</span>
        <span className="text-muted-foreground">/</span>
        <span className="font-semibold text-foreground">{usage.scheduled_count} scheduled</span>
      </div>
    </div>
  )
}

function SummaryDialog({
  open,
  assignments,
  window,
  errorMessage,
  onOpenChange,
  onConfirm,
  isSubmitting,
  confirmationPhrase,
}: {
  open: boolean
  assignments: PeriodTemplateAssignment[]
  window: {
    termLabel: string
    modalityLabel: string
    assessment: string
    startAt: string
    endAt: string
  } | null
  errorMessage: string | null
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  isSubmitting: boolean
  confirmationPhrase: string
}) {
  const [confirmationValue, setConfirmationValue] = useState('')
  const trimmedValue = confirmationValue.trim()
  const canConfirm = Boolean(window) && trimmedValue === confirmationPhrase && !isSubmitting
  const assignmentWarning = useMemo(
    () =>
      assignments
        .flatMap((assignment) => assignment.warnings ?? [])
        .find((warning) => warning.trim().length > 0) ?? null,
    [assignments],
  )
  const windowTiming = useMemo(() => {
    if (!window) return null
    const startDate = new Date(window.startAt)
    const endDate = new Date(window.endAt)
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      return {
        startDateLabel: window.startAt,
        endDateLabel: window.endAt,
        startTimeLabel: '',
        endTimeLabel: '',
        durationLabel: '--',
      }
    }
    const diffMs = Math.max(0, endDate.getTime() - startDate.getTime())
    const durationDays = Math.max(1, Math.ceil(diffMs / MS_IN_DAY))
    return {
      startDateLabel: startDate.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      endDateLabel: endDate.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      startTimeLabel: startDate.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }),
      endTimeLabel: endDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
      durationLabel: `${durationDays} Day${durationDays > 1 ? 's' : ''} Duration`,
    }
  }, [window])

  useEffect(() => {
    if (!open) {
      setConfirmationValue('')
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(92vw,760px)] !max-w-[760px] sm:!max-w-[760px] gap-0 overflow-hidden rounded-2xl p-0 shadow-2xl">
        <div className="max-h-[82vh] overflow-y-auto px-4 py-4">
          <DialogHeader className="pr-6 text-left">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Info className="size-4" aria-hidden="true" />
              </span>
              <div>
                <DialogTitle className="text-2xl font-semibold leading-tight">
                  Confirm Evaluation Period
                </DialogTitle>
                <DialogDescription>
                  Review the configuration carefully before locking templates.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {window ? (
            <div className="mt-4 space-y-3 text-sm">
              <div className="rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Term Info
                  </div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Current Status
                  </div>
                </div>
                <div className="mt-2 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-2xl font-semibold text-foreground">{window.termLabel}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                        {window.assessment}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                        {window.modalityLabel}
                      </span>
                    </div>
                  </div>
                  <span className="inline-flex items-center rounded-full border border-blue-300 bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                    SCHEDULED
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                  Schedule Window
                </div>
                <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Starts
                    </p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {windowTiming?.startDateLabel ?? formatDate(window.startAt)}
                    </p>
                    {windowTiming?.startTimeLabel ? (
                      <p className="text-sm text-muted-foreground">{windowTiming.startTimeLabel}</p>
                    ) : null}
                  </div>
                  <div className="min-w-[120px]">
                    <div className="h-1 rounded-full bg-muted">
                      <div className="h-1 w-full rounded-full bg-primary" />
                    </div>
                    <p className="mt-1 text-center text-xs font-medium text-muted-foreground">
                      {windowTiming?.durationLabel ?? '--'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Ends
                    </p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {windowTiming?.endDateLabel ?? formatDate(window.endAt)}
                    </p>
                    {windowTiming?.endTimeLabel ? (
                      <p className="text-sm text-muted-foreground">{windowTiming.endTimeLabel}</p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3 border-t border-border pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Template Assignments
                  </div>
                  <div className="mt-2 space-y-2">
                    {assignments.map((assignment) => (
                      <article
                        key={`${assignment.role}-${assignment.template_id}`}
                        className="rounded-lg border border-border bg-muted/20 px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span className="mt-0.5 text-muted-foreground">
                              {assignment.role === 'department_head' ? (
                                <Users className="size-4" aria-hidden="true" />
                              ) : (
                                <FileText className="size-4" aria-hidden="true" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {roleDisplayLabel(assignment.role)}
                              </p>
                              <p className="truncate text-base font-semibold text-foreground">
                                {assignment.template_name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Assigned to: {roleAssignedToLabel(assignment.role)}
                              </p>
                            </div>
                          </div>
                          <ChevronRight
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </div>

              {assignmentWarning ? (
                <div className="rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Validation Note</p>
                      <p>{assignmentWarning}</p>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="rounded-xl border border-blue-200/60 bg-blue-50/40 p-3">
                <Label
                  htmlFor="schedule-confirmation-input"
                  className="flex items-center gap-2 text-base font-semibold"
                >
                  <Lock className="size-4 text-primary" aria-hidden="true" />
                  Type{' '}
                  <code className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-xs">
                    {confirmationPhrase}
                  </code>{' '}
                  to schedule
                </Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  This action locks the configuration and begins the scheduling process.
                </p>
                <div className="relative mt-3">
                  <Input
                    id="schedule-confirmation-input"
                    value={confirmationValue}
                    onChange={(event) => setConfirmationValue(event.target.value)}
                    placeholder="Enter confirmation phrase"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-10 pr-10 font-mono text-sm"
                  />
                  {trimmedValue === confirmationPhrase ? (
                    <CheckCircle2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-emerald-600" />
                  ) : null}
                </div>
              </div>

              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {errorMessage}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">Generating summary…</p>
          )}
        </div>

        <DialogFooter className="flex flex-col gap-2 border-t border-border bg-background px-4 py-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={!canConfirm}>
            <Lock className="mr-2 size-4" aria-hidden="true" />
            {isSubmitting ? 'Scheduling…' : 'Confirm & Schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type EditAssignmentFormState = {
  startAt: string
  endAt: string
  studentTemplateId: string
  departmentTemplateId: string
  notifyParticipants: boolean
}

type EditAssignmentField = keyof Omit<EditAssignmentFormState, 'notifyParticipants'>
type EditAssignmentErrors = Partial<Record<EditAssignmentField, string>>

function EditEvaluationAssignmentDialog({
  open,
  period,
  templates,
  isTemplatesLoading,
  isTemplatesError,
  onOpenChange,
}: {
  open: boolean
  period: PeriodSummary | null
  templates: TemplateSummary[]
  isTemplatesLoading: boolean
  isTemplatesError: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [formState, setFormState] = useState<EditAssignmentFormState>({
    startAt: '',
    endAt: '',
    studentTemplateId: '',
    departmentTemplateId: '',
    notifyParticipants: false,
  })
  const [initialState, setInitialState] = useState<EditAssignmentFormState>({
    startAt: '',
    endAt: '',
    studentTemplateId: '',
    departmentTemplateId: '',
    notifyParticipants: false,
  })
  const [errors, setErrors] = useState<EditAssignmentErrors>({})
  const [isSaving, setIsSaving] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const startFieldRef = useRef<HTMLInputElement | null>(null)
  const endFieldRef = useRef<HTMLInputElement | null>(null)
  const studentTemplateFieldRef = useRef<HTMLSelectElement | null>(null)
  const departmentTemplateFieldRef = useRef<HTMLSelectElement | null>(null)

  const editOpen = open && Boolean(period)
  const studentTemplateOptions = useMemo(() => {
    if (!period) return []
    return buildRoleTemplateOptions(templates, period, 'student')
  }, [period, templates])
  const departmentTemplateOptions = useMemo(() => {
    if (!period) return []
    return buildRoleTemplateOptions(templates, period, 'department_head')
  }, [period, templates])
  const hasAnyTemplateOptions =
    studentTemplateOptions.length > 0 || departmentTemplateOptions.length > 0
  const showTemplateLoadingState = isTemplatesLoading && !hasAnyTemplateOptions
  const showTemplateErrorState = isTemplatesError && !hasAnyTemplateOptions

  useEffect(() => {
    if (!editOpen || !period) return
    const nextState: EditAssignmentFormState = {
      startAt: toDateTimeInputValue(period.start_at),
      endAt: toDateTimeInputValue(period.end_at),
      studentTemplateId: String(
        period.template_assignments.find((assignment) => assignment.role === 'student')
          ?.template_id ?? '',
      ),
      departmentTemplateId: String(
        period.template_assignments.find((assignment) => assignment.role === 'department_head')
          ?.template_id ?? '',
      ),
      notifyParticipants: false,
    }
    setFormState(nextState)
    setInitialState(nextState)
    setErrors({})
    setShowDiscardConfirm(false)
    setIsSaving(false)
  }, [editOpen, period])

  const hasChanges = useMemo(
    () =>
      formState.startAt !== initialState.startAt ||
      formState.endAt !== initialState.endAt ||
      formState.studentTemplateId !== initialState.studentTemplateId ||
      formState.departmentTemplateId !== initialState.departmentTemplateId ||
      formState.notifyParticipants !== initialState.notifyParticipants,
    [formState, initialState],
  )
  const activeScheduleWasChanged = useMemo(
    () =>
      Boolean(
        period &&
          period.state === 'active' &&
          (formState.startAt !== initialState.startAt || formState.endAt !== initialState.endAt),
      ),
    [period, formState.startAt, formState.endAt, initialState.startAt, initialState.endAt],
  )
  const errorSummaryItems = useMemo(() => {
    const orderedFields: EditAssignmentField[] = [
      'startAt',
      'endAt',
      'studentTemplateId',
      'departmentTemplateId',
    ]
    return orderedFields
      .filter((field) => Boolean(errors[field]))
      .map((field) => {
        const fieldRef =
          field === 'startAt'
            ? startFieldRef
            : field === 'endAt'
              ? endFieldRef
              : field === 'studentTemplateId'
                ? studentTemplateFieldRef
                : departmentTemplateFieldRef
        const label =
          field === 'startAt'
            ? 'Start Date & Time'
            : field === 'endAt'
              ? 'End Date & Time'
              : field === 'studentTemplateId'
                ? 'Student Evaluation Template'
                : 'Department Head Evaluation Template'
        return {
          field,
          label,
          message: errors[field] as string,
          ref: fieldRef,
        }
      })
  }, [errors])
  const hasRequiredValues =
    Boolean(formState.startAt) &&
    Boolean(formState.endAt) &&
    Boolean(formState.studentTemplateId) &&
    Boolean(formState.departmentTemplateId)

  const basicDateRulesPass = useMemo(() => {
    const start = parseInputAsPst(formState.startAt)
    const end = parseInputAsPst(formState.endAt)
    if (!start || !end) return false
    if (end.getTime() <= start.getTime()) return false
    return end.getTime() - start.getTime() >= MS_IN_DAY
  }, [formState.startAt, formState.endAt])
  const canSave = hasRequiredValues && basicDateRulesPass && hasChanges && !isSaving

  function openEditDateTimePicker(input: HTMLInputElement | null) {
    if (!input) return
    const candidate = input as HTMLInputElement & { showPicker?: () => void }
    try {
      if (typeof candidate.showPicker === 'function') {
        candidate.showPicker()
        return
      }
      input.focus()
      input.click()
    } catch {
      input.focus()
      input.click()
    }
  }

  function setField<K extends keyof EditAssignmentFormState>(
    field: K,
    value: EditAssignmentFormState[K],
  ) {
    setFormState((prev) => ({ ...prev, [field]: value }))
    if (field !== 'notifyParticipants') {
      setErrors((prev) => {
        if (!prev[field as EditAssignmentField]) return prev
        const next = { ...prev }
        delete next[field as EditAssignmentField]
        return next
      })
    }
  }

  function validateForm(nextState: EditAssignmentFormState): EditAssignmentErrors {
    const nextErrors: EditAssignmentErrors = {}
    if (!nextState.startAt) {
      nextErrors.startAt = 'Start Date & Time is required.'
    }
    if (!nextState.endAt) {
      nextErrors.endAt = 'End Date & Time is required.'
    }

    const start = parseInputAsPst(nextState.startAt)
    const end = parseInputAsPst(nextState.endAt)
    if (nextState.startAt && !start) {
      nextErrors.startAt = 'Start Date & Time is invalid.'
    }
    if (nextState.endAt && !end) {
      nextErrors.endAt = 'End Date & Time is invalid.'
    }
    if (start && end) {
      if (end.getTime() <= start.getTime()) {
        nextErrors.endAt = 'End date & time must be after the start date & time.'
      } else if (end.getTime() - start.getTime() < MS_IN_DAY) {
        nextErrors.endAt = 'Schedule window must be at least 1 day.'
      }
    }

    if (!nextState.studentTemplateId) {
      nextErrors.studentTemplateId = 'Student Evaluation Template is required.'
    }
    if (!nextState.departmentTemplateId) {
      nextErrors.departmentTemplateId = 'Department Head Evaluation Template is required.'
    }
    return nextErrors
  }

  function scrollToField(field: EditAssignmentField) {
    const target =
      field === 'startAt'
        ? startFieldRef.current
        : field === 'endAt'
          ? endFieldRef.current
          : field === 'studentTemplateId'
            ? studentTemplateFieldRef.current
            : departmentTemplateFieldRef.current
    if (!target) return
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.focus()
  }

  function handleAttemptClose() {
    if (isSaving) return
    if (hasChanges) {
      setShowDiscardConfirm(true)
      return
    }
    onOpenChange(false)
  }

  async function handleSaveChanges() {
    if (isSaving) return
    const nextErrors = validateForm(formState)
    setErrors(nextErrors)
    const firstError = (Object.keys(nextErrors)[0] ?? null) as EditAssignmentField | null
    if (firstError) {
      scrollToField(firstError)
      return
    }

    setIsSaving(true)
    await new Promise((resolve) => setTimeout(resolve, EDIT_ASSIGNMENT_SAVE_DELAY_MS))
    setIsSaving(false)
    toast.success('Changes saved successfully.')
    onOpenChange(false)
  }

  if (!period) {
    return null
  }

  return (
    <>
      <Dialog
        open={editOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen) return
          handleAttemptClose()
        }}
      >
        <DialogContent
          id="edit_evaluation_assignment_modal"
          className="w-[min(96vw,820px)] !max-w-[820px] sm:!max-w-[820px] max-h-[88vh] overflow-y-auto rounded-2xl max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:rounded-none"
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            startFieldRef.current?.focus()
          }}
          aria-label="Edit Evaluation Assignment"
        >
          <DialogHeader className="border-b border-border pb-4 text-left">
            <DialogTitle>Edit Evaluation Assignment</DialogTitle>
            <DialogDescription>
              Modify schedule and update assigned templates for{' '}
              {extractAcademicYearLabel(period.term_label)}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 pt-1">
            {hasChanges ? (
              <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">
                Unsaved changes
              </div>
            ) : null}

            {errorSummaryItems.length > 0 ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-3"
              >
                <p className="text-sm font-semibold text-destructive">Please fix the following</p>
                <div className="mt-2 space-y-1">
                  {errorSummaryItems.map((item) => (
                    <button
                      key={item.field}
                      type="button"
                      className="block text-left text-sm text-destructive underline"
                      onClick={() => scrollToField(item.field)}
                    >
                      {item.label}: {item.message}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <section id="schedule_window_section" className="space-y-3">
              <div className="flex items-center gap-2 text-base font-semibold text-primary">
                <CalendarDays className="size-4" aria-hidden="true" />
                <span>SCHEDULE WINDOW</span>
              </div>

              {activeScheduleWasChanged ? (
                <div className="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  You're editing an active schedule. Changes will apply immediately.
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-start-at" className="flex items-center gap-2">
                    Start Date & Time
                    {formState.startAt !== initialState.startAt ? (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                        MODIFIED
                      </span>
                    ) : null}
                  </Label>
                  <div className="relative">
                    <Input
                      ref={startFieldRef}
                      id="edit-start-at"
                      type="datetime-local"
                      value={formState.startAt}
                      onChange={(event) => setField('startAt', event.target.value)}
                      disabled={isSaving}
                      className="pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Open calendar (edit start)"
                      onClick={() => openEditDateTimePicker(startFieldRef.current)}
                      disabled={isSaving}
                    >
                      <CalendarDays className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                  {errors.startAt ? (
                    <p className="text-xs text-destructive">{errors.startAt}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-end-at" className="flex items-center gap-2">
                    End Date & Time
                    {formState.endAt !== initialState.endAt ? (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                        MODIFIED
                      </span>
                    ) : null}
                  </Label>
                  <div className="relative">
                    <Input
                      ref={endFieldRef}
                      id="edit-end-at"
                      type="datetime-local"
                      value={formState.endAt}
                      onChange={(event) => setField('endAt', event.target.value)}
                      disabled={isSaving}
                      className="pr-10 [&::-webkit-calendar-picker-indicator]:opacity-0"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="Open calendar (edit end)"
                      onClick={() => openEditDateTimePicker(endFieldRef.current)}
                      disabled={isSaving}
                    >
                      <CalendarDays className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                  {errors.endAt ? <p className="text-xs text-destructive">{errors.endAt}</p> : null}
                </div>
              </div>
            </section>

            <section
              id="assigned_templates_section"
              className="space-y-3 border-t border-border pt-4"
            >
              <div className="flex items-center gap-2 text-base font-semibold text-primary">
                <ClipboardList className="size-4" aria-hidden="true" />
                <span>ASSIGNED TEMPLATES</span>
              </div>

              {showTemplateLoadingState ? (
                <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  Loading templates...
                </div>
              ) : showTemplateErrorState ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
                  <p className="font-semibold text-destructive">Unable to load templates</p>
                  <p className="mt-1 text-sm text-destructive/90">
                    Refresh this page and try again.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-student-template" className="flex items-center gap-2">
                      Student Evaluation Template
                      {formState.studentTemplateId !== initialState.studentTemplateId ? (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                          MODIFIED
                        </span>
                      ) : null}
                    </Label>
                    <select
                      ref={studentTemplateFieldRef}
                      id="edit-student-template"
                      value={formState.studentTemplateId}
                      onChange={(event) => setField('studentTemplateId', event.target.value)}
                      disabled={isSaving}
                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="">Select a template</option>
                      {studentTemplateOptions.map((template) => (
                        <option key={`edit-student-template-${template.id}`} value={template.id}>
                          {template.name} ({formatTemplateStatusLabel(template.status)})
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      This form will be distributed to all enrolled students.
                    </p>
                    {studentTemplateOptions.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No student templates are currently available.
                      </p>
                    ) : null}
                    {errors.studentTemplateId ? (
                      <p className="text-xs text-destructive">{errors.studentTemplateId}</p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-department-template" className="flex items-center gap-2">
                      Department Head Evaluation Template
                      {formState.departmentTemplateId !== initialState.departmentTemplateId ? (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                          MODIFIED
                        </span>
                      ) : null}
                    </Label>
                    <select
                      ref={departmentTemplateFieldRef}
                      id="edit-department-template"
                      value={formState.departmentTemplateId}
                      onChange={(event) => setField('departmentTemplateId', event.target.value)}
                      disabled={isSaving}
                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value="">Select a template</option>
                      {departmentTemplateOptions.map((template) => (
                        <option key={`edit-department-template-${template.id}`} value={template.id}>
                          {template.name} ({formatTemplateStatusLabel(template.status)})
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      This form is for department heads to review faculty members.
                    </p>
                    {departmentTemplateOptions.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No department head templates are currently available.
                      </p>
                    ) : null}
                    {errors.departmentTemplateId ? (
                      <p className="text-xs text-destructive">{errors.departmentTemplateId}</p>
                    ) : null}
                  </div>
                  {!hasAnyTemplateOptions ? (
                    <div className="rounded-lg border border-dashed border-border p-4">
                      <p className="font-semibold text-foreground">No templates available</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Create or activate templates to assign them here.
                      </p>
                      <button
                        type="button"
                        className="mt-2 text-sm font-semibold text-primary underline"
                        onClick={() =>
                          toast.message('Open Templates to create or activate templates.')
                        }
                        disabled={isSaving}
                      >
                        Go to Templates
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </section>

            <section
              id="notify_participants_section"
              className="rounded-lg border border-blue-200 bg-blue-50/50 p-3"
            >
              <label htmlFor="edit-notify-participants" className="flex items-start gap-3">
                <Checkbox
                  id="edit-notify-participants"
                  checked={formState.notifyParticipants}
                  onChange={(event) => setField('notifyParticipants', event.target.checked)}
                  disabled={isSaving}
                  className="mt-1"
                />
                <div>
                  <p className="font-semibold text-foreground">Notify Participants</p>
                  <p className="text-sm text-muted-foreground">
                    Send an email notification about these changes to all affected users.
                  </p>
                  {formState.notifyParticipants ? (
                    <p className="mt-1 text-xs text-blue-700">
                      Notification will include updated schedule dates and template changes.
                    </p>
                  ) : null}
                </div>
              </label>
            </section>
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button variant="outline" onClick={handleAttemptClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              onClick={handleSaveChanges}
              disabled={!canSave}
              title={!hasChanges ? 'No changes to save.' : undefined}
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Saving Changes...
                </>
              ) : (
                'Save Changes'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
        <DialogContent id="unsaved_changes_confirm" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Discard changes?</DialogTitle>
            <DialogDescription>
              You have unsaved changes. If you leave now, your updates will be lost.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDiscardConfirm(false)}>
              Continue Editing
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setShowDiscardConfirm(false)
                onOpenChange(false)
              }}
            >
              Discard Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function AssignmentDetailsDialog({
  open,
  period,
  readOnly,
  onOpenChange,
  onEdit,
  onDelete,
  isDeleting,
}: {
  open: boolean
  period: PeriodSummary | null
  readOnly: boolean
  onOpenChange: (open: boolean) => void
  onEdit: (period: PeriodSummary) => void
  onDelete: (period: PeriodSummary) => Promise<void>
  isDeleting: boolean
}) {
  const [auditOpen, setAuditOpen] = useState(false)
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleteKeyword, setDeleteKeyword] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [isArchiving, setIsArchiving] = useState(false)
  const auditPanelRef = useRef<HTMLDivElement | null>(null)
  const auditBackButtonRef = useRef<HTMLButtonElement | null>(null)
  const detailsOpen = open && Boolean(period)

  const auditEvents = useMemo(() => (period ? buildAuditEvents(period) : []), [period])

  const canEdit = !readOnly && (period ? period.state === 'scheduled' : false)
  const canArchive =
    !readOnly && (period ? period.state === 'scheduled' || period.state === 'active' : false)
  const canDelete = !readOnly && (period ? period.state === 'scheduled' : false)

  useEffect(() => {
    if (!detailsOpen) {
      setAuditOpen(false)
      setArchiveConfirmOpen(false)
      setDeleteConfirmOpen(false)
      setDeleteKeyword('')
      setIsExporting(false)
      setIsEditing(false)
      setIsArchiving(false)
    }
  }, [detailsOpen])

  useEffect(() => {
    if (!auditOpen) return

    const panel = auditPanelRef.current
    const previousFocused = document.activeElement as HTMLElement | null
    auditBackButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setAuditOpen(false)
        return
      }
      if (event.key !== 'Tab' || !panel) return

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (element) =>
          !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true',
      )

      if (focusable.length === 0) return

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      previousFocused?.focus?.()
    }
  }, [auditOpen])

  async function handleDeleteConfirm() {
    if (!period) return
    try {
      await onDelete(period)
      setDeleteConfirmOpen(false)
      setDeleteKeyword('')
    } catch {
      // Keep the confirmation modal open so users can retry.
    }
  }

  async function handleEdit() {
    if (!period || !canEdit || isEditing) return
    setIsEditing(true)
    try {
      onEdit(period)
    } finally {
      setIsEditing(false)
    }
  }

  function handleArchive() {
    if (!period || !canArchive) return
    setIsArchiving(true)
    try {
      setArchiveConfirmOpen(false)
      toast.success('Assignment archived.')
    } finally {
      setIsArchiving(false)
    }
  }

  async function handleExportCsv() {
    if (!period || isExporting) return
    setIsExporting(true)
    try {
      downloadAuditCsv(period, auditEvents)
      toast.success('Audit log exported.')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <>
      <Dialog open={detailsOpen} onOpenChange={onOpenChange}>
        <DialogContent
          id="assignment_details_modal"
          className={cn(
            'w-[min(95vw,720px)] !max-w-[720px] sm:!max-w-[720px] h-[88vh] overflow-y-auto rounded-2xl max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:rounded-none',
            auditOpen && 'xl:left-[calc(50%-220px)]',
          )}
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            const dialog = event.currentTarget as HTMLElement
            const closeButton = dialog.querySelector<HTMLButtonElement>(
              '[data-slot="dialog-close"]',
            )
            closeButton?.focus()
          }}
          aria-label="Assignment Details"
        >
          {period ? (
            <div className="space-y-4">
              <DialogHeader className="text-left">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 inline-flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Info className="size-4" aria-hidden="true" />
                  </span>
                  <div>
                    <DialogTitle>Assignment Details</DialogTitle>
                    <DialogDescription>
                      View specific information for this evaluation window.
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <section className="rounded-xl border border-border p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Term Info
                    </p>
                    <h3 className="mt-1 text-3xl font-semibold text-foreground">
                      {period.term_label}
                    </h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-md border border-border bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                        {formatAssessmentLabel(period.assessment_period)}
                      </span>
                      <span className="inline-flex rounded-md border border-border bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
                        {period.modality_label}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Current Status
                    </p>
                    <span
                      className={cn(
                        'mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase',
                        getStatusBadgeClass(period.state),
                      )}
                    >
                      {formatPeriodStateLabel(period.state)}
                    </span>
                  </div>
                </div>
              </section>

              <section className="rounded-xl border border-border p-4">
                <h4 className="flex items-center gap-2 text-lg font-semibold text-foreground">
                  <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                  Schedule Window
                </h4>
                <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Starts
                    </p>
                    <p className="text-xl font-semibold text-foreground">
                      {formatDateOnly(period.start_at)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatTimeOnly(period.start_at)}
                    </p>
                  </div>
                  <div className="min-w-[140px]">
                    <div className="h-1 rounded-full bg-muted">
                      <div className="h-1 w-full rounded-full bg-primary" />
                    </div>
                    <p className="mt-1 text-center text-xs font-medium text-muted-foreground">
                      {getDurationInDays(period.start_at, period.end_at)} Days Duration
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Ends
                    </p>
                    <p className="text-xl font-semibold text-foreground">
                      {formatDateOnly(period.end_at)}
                    </p>
                    <p className="text-sm text-muted-foreground">{formatTimeOnly(period.end_at)}</p>
                  </div>
                </div>
              </section>

              <section className="rounded-xl border border-border p-4">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Assigned Templates
                </h4>
                {period.template_assignments.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {period.template_assignments.map((assignment) => (
                      <button
                        key={`${period.id}-${assignment.role}-${assignment.template_id}`}
                        type="button"
                        className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-left hover:bg-muted/40"
                        onClick={() =>
                          toast.message(
                            `Template preview: ${assignment.template_name ?? 'Unknown template'}`,
                          )
                        }
                      >
                        <div className="flex items-start gap-2.5">
                          {assignment.role === 'department_head' ? (
                            <Users
                              className="mt-0.5 size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : (
                            <FileText
                              className="mt-0.5 size-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                          <div>
                            <p className="font-semibold text-foreground">
                              {assignment.template_name}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              Assigned to:{' '}
                              {assignment.role === 'student' ? 'Students' : 'Department Heads'}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 rounded-lg border border-dashed border-border p-4 text-center">
                    <p className="font-semibold text-foreground">No templates assigned yet</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Add a template assignment to proceed.
                    </p>
                    {canEdit ? (
                      <Button
                        className="mt-3"
                        variant="secondary"
                        onClick={handleEdit}
                        disabled={isEditing}
                      >
                        Add Assignment
                      </Button>
                    ) : null}
                  </div>
                )}
              </section>

              <button
                type="button"
                className="flex w-full items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-left hover:bg-muted/20"
                onClick={() => setAuditOpen(true)}
              >
                <div className="flex items-start gap-2.5">
                  <History className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-foreground">View Audit Log</p>
                    <p className="text-sm text-muted-foreground">View system changes & history</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </button>

              <div className="space-y-2 pt-1">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button variant="outline" onClick={handleEdit} disabled={!canEdit || isEditing}>
                    Edit Assignment
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setArchiveConfirmOpen(true)}
                    disabled={!canArchive || isArchiving}
                  >
                    Archive Assignment
                  </Button>
                </div>
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={!canDelete || isDeleting}
                >
                  Delete Assignment
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Loading assignment details…</p>
          )}
        </DialogContent>
      </Dialog>

      {detailsOpen && auditOpen && period
        ? createPortal(
            <aside
              ref={auditPanelRef}
              role="complementary"
              aria-label="Audit Log"
              className="fixed inset-0 z-[70] pointer-events-none"
            >
              <div className="pointer-events-auto flex h-dvh w-full flex-col rounded-none border border-border bg-background shadow-2xl xl:fixed xl:top-1/2 xl:left-[calc(50%+156px)] xl:h-[88vh] xl:w-[420px] xl:-translate-y-1/2 xl:rounded-2xl">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <button
                    ref={auditBackButtonRef}
                    type="button"
                    className="inline-flex items-center gap-2 text-sm font-medium text-foreground hover:text-primary"
                    onClick={() => setAuditOpen(false)}
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    Back
                  </button>
                  <h4 className="text-lg font-semibold text-foreground">Audit Log</h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label="Close audit log panel"
                    onClick={() => setAuditOpen(false)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-4">
                  <p className="text-sm font-medium text-muted-foreground">
                    History for: {period.term_label.replace('·', '•')}
                  </p>
                  {auditEvents.length > 0 ? (
                    <div className="mt-4 space-y-5">
                      {auditEvents.map((event) => (
                        <article key={event.id} className="relative pl-5">
                          <span
                            className={cn(
                              'absolute left-0 top-2 size-2 rounded-full',
                              AUDIT_EVENT_DOT_CLASS[event.type],
                            )}
                          />
                          <div className="flex items-start justify-between gap-2">
                            <h5 className="font-semibold text-foreground">
                              {AUDIT_EVENT_LABELS[event.type]}
                            </h5>
                            <span className="text-xs text-muted-foreground">
                              {formatAuditTimestamp(event.timestamp)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{event.description}</p>
                          <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-2">
                            <span className="inline-flex size-7 items-center justify-center rounded bg-blue-100 text-xs font-semibold text-blue-700">
                              {event.actorName
                                .split(' ')
                                .slice(0, 2)
                                .map((part) => part[0] ?? '')
                                .join('')
                                .toUpperCase()}
                            </span>
                            <div>
                              <p className="text-sm font-medium text-foreground">
                                {event.actorName}
                              </p>
                              <p className="text-xs text-muted-foreground">{event.actorRole}</p>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-6 rounded-lg border border-dashed border-border p-4 text-center">
                      <p className="font-semibold text-foreground">No history yet</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Actions on this assignment will appear here.
                      </p>
                    </div>
                  )}
                </div>

                <div className="mt-auto flex items-center justify-between border-t border-border px-4 py-3">
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Info className="size-3.5" aria-hidden="true" />
                    Logs retained for 12 months
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCsv}
                    disabled={isExporting}
                  >
                    <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    Export CSV
                  </Button>
                </div>
              </div>
            </aside>,
            document.body,
          )
        : null}

      <Dialog open={archiveConfirmOpen} onOpenChange={setArchiveConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Archive Assignment?</DialogTitle>
            <DialogDescription>
              Archiving will hide this assignment from active lists. You can restore it later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setArchiveConfirmOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={handleArchive} disabled={isArchiving}>
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Assignment?</DialogTitle>
            <DialogDescription>
              This action cannot be undone. This will remove the assignment and its configuration.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-assignment-keyword">Type DELETE to confirm</Label>
            <Input
              id="delete-assignment-keyword"
              placeholder="Type DELETE to confirm"
              value={deleteKeyword}
              onChange={(event) => setDeleteKeyword(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteConfirm}
              disabled={deleteKeyword.trim().toUpperCase() !== 'DELETE' || isDeleting}
            >
              Delete Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function MismatchDialog({
  roles,
  onDismiss,
  onConfirm,
}: {
  roles: EvaluatorRole[] | null
  onDismiss: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={Boolean(roles)} onOpenChange={(open) => !open && onDismiss()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Confirm template mismatch</DialogTitle>
          <DialogDescription>
            The selected templates were labeled for a different evaluator group. Confirm below if
            you still want to proceed.
          </DialogDescription>
        </DialogHeader>
        {roles ? (
          <div className="space-y-2 text-sm text-muted-foreground">
            {roles.map((role) => (
              <div key={role}>
                <span className="font-medium text-foreground">{ROLE_LABELS[role]}</span> will use a
                template intended for another role.
              </div>
            ))}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onDismiss}>
            Go back
          </Button>
          <Button onClick={onConfirm}>Allow mismatch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type SchoolYearStatusFilter = 'all' | 'active' | 'inactive' | 'archived'
type SchoolYearStatus = Exclude<SchoolYearStatusFilter, 'all'>

function resolveSchoolYearStatus(year: SchoolYearRecord, currentYear: number): SchoolYearStatus {
  if (year.is_active) {
    return 'active'
  }
  return year.year_start <= currentYear - 2 ? 'archived' : 'inactive'
}

function schoolYearStatusPillClass(status: SchoolYearStatus): string {
  switch (status) {
    case 'active':
      return 'border-emerald-200 bg-emerald-100 text-emerald-700'
    case 'archived':
      return 'border-slate-300 bg-slate-200 text-slate-700'
    default:
      return 'border-slate-300 bg-slate-100 text-slate-600'
  }
}

function SchoolYearManager({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<SchoolYearStatusFilter>('all')
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedSchoolYearId, setSelectedSchoolYearId] = useState<number | null>(null)
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [yearStartInput, setYearStartInput] = useState('')
  const [activeOnCreation, setActiveOnCreation] = useState(true)
  const [yearStartError, setYearStartError] = useState<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const yearStartInputRef = useRef<HTMLInputElement | null>(null)
  const debouncedSearch = useDebouncedValue(searchInput, 250)
  const currentYear = new Date().getFullYear()
  const pageSize = 5
  const activeSchoolYearsQuery = useSchoolYears({
    status: 'active',
    page: 1,
    pageSize: 100,
  })
  const inactiveSchoolYearsQuery = useSchoolYears({
    status: 'inactive',
    page: 1,
    pageSize: 100,
  })
  const createMutation = useCreateSchoolYear()
  const schoolYearRows = useMemo(() => {
    const merged = [
      ...(activeSchoolYearsQuery.data?.data ?? []),
      ...(inactiveSchoolYearsQuery.data?.data ?? []),
    ]
    const uniqueById = new Map<number, SchoolYearRecord>()
    merged.forEach((year) => uniqueById.set(year.id, year))
    return Array.from(uniqueById.values())
  }, [activeSchoolYearsQuery.data, inactiveSchoolYearsQuery.data])
  const normalizedSearch = debouncedSearch.trim().toLowerCase()

  const filteredRows = useMemo(() => {
    const sortedRows = [...schoolYearRows].sort((left, right) => right.year_start - left.year_start)
    return sortedRows.filter((year) => {
      const resolvedStatus = resolveSchoolYearStatus(year, currentYear)
      if (statusFilter !== 'all' && resolvedStatus !== statusFilter) {
        return false
      }
      if (!normalizedSearch) {
        return true
      }
      const searchableText = `${year.label} ${year.year_start} ${year.year_end}`.toLowerCase()
      return searchableText.includes(normalizedSearch)
    })
  }, [schoolYearRows, currentYear, statusFilter, normalizedSearch])

  const totalFiltered = filteredRows.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages)
  const pageStart = (safeCurrentPage - 1) * pageSize
  const pageEnd = pageStart + pageSize
  const pagedRows = filteredRows.slice(pageStart, pageEnd)
  const resultsFrom = totalFiltered === 0 ? 0 : pageStart + 1
  const resultsTo = totalFiltered === 0 ? 0 : Math.min(pageEnd, totalFiltered)
  const showInitialSchoolYearsLoading =
    activeSchoolYearsQuery.isLoading &&
    !activeSchoolYearsQuery.data &&
    inactiveSchoolYearsQuery.isLoading &&
    !inactiveSchoolYearsQuery.data
  const showSchoolYearsUpdating = useDelayedFlag(
    (activeSchoolYearsQuery.isFetching || inactiveSchoolYearsQuery.isFetching) &&
      schoolYearRows.length > 0,
    250,
  )
  const showSchoolYearsError =
    schoolYearRows.length === 0 &&
    (activeSchoolYearsQuery.isError || inactiveSchoolYearsQuery.isError)

  useEffect(() => {
    setCurrentPage(1)
  }, [normalizedSearch, statusFilter])

  useEffect(() => {
    if (currentPage !== safeCurrentPage) {
      setCurrentPage(safeCurrentPage)
    }
  }, [currentPage, safeCurrentPage])

  useEffect(() => {
    if (selectedSchoolYearId == null) return
    const stillExists = schoolYearRows.some((year) => year.id === selectedSchoolYearId)
    if (!stillExists) {
      setSelectedSchoolYearId(null)
    }
  }, [selectedSchoolYearId, schoolYearRows])

  useEffect(() => {
    if (!open) {
      setAddModalOpen(false)
    }
  }, [open])

  function clearFilters() {
    setSearchInput('')
    setStatusFilter('all')
    setCurrentPage(1)
  }

  function validateYearStart(value: string): string | null {
    const normalized = value.trim()
    if (!/^\d{4}$/.test(normalized)) {
      return 'Enter a valid year (e.g., 2025).'
    }
    const yearStart = Number(normalized)
    if (Number.isNaN(yearStart) || yearStart < 1990 || yearStart > currentYear + 10) {
      return 'Enter a valid year (e.g., 2025).'
    }
    const duplicate = schoolYearRows.some((year) => year.year_start === yearStart)
    if (duplicate) {
      return 'This school year already exists.'
    }
    return null
  }

  function openAddSchoolYearModal() {
    setYearStartInput('')
    setActiveOnCreation(true)
    setYearStartError(null)
    setAddModalOpen(true)
  }

  async function handleCreateSchoolYear(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationError = validateYearStart(yearStartInput)
    if (validationError) {
      setYearStartError(validationError)
      return
    }
    const parsedYearStart = Number(yearStartInput.trim())
    try {
      const created = await createMutation.mutateAsync({
        year_start: parsedYearStart,
        is_active: activeOnCreation,
      })
      setAddModalOpen(false)
      setStatusFilter('all')
      setSearchInput('')
      setCurrentPage(1)
      setSelectedSchoolYearId(created.id)
      setYearStartError(null)
      toast.success('School year created.')
      await Promise.all([activeSchoolYearsQuery.refetch(), inactiveSchoolYearsQuery.refetch()])
    } catch (error) {
      const duplicate =
        isAxiosError(error) && error.response?.data?.error?.code === 'SCHOOL_YEAR_DUPLICATE'
      const message = duplicate
        ? 'This school year already exists.'
        : 'Unable to create the school year.'
      setYearStartError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:create',
      })
    }
  }

  const noteYearStart = /^\d{4}$/.test(yearStartInput.trim())
    ? Number(yearStartInput.trim())
    : currentYear
  const noteYearEnd = noteYearStart + 1
  const yearStartIsValid = !validateYearStart(yearStartInput)

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          id="manage_school_years_modal"
          className="w-[min(96vw,900px)] !max-w-[900px] sm:!max-w-[900px] max-h-[88vh] overflow-y-auto rounded-2xl max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:rounded-none"
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            searchInputRef.current?.focus()
          }}
          aria-label="Manage academic years for this university"
        >
          <DialogHeader className="border-b border-border pb-4 text-left">
            <DialogTitle>Manage academic years for this university</DialogTitle>
            <DialogDescription>
              Tenant-owned years are editable; global/system years remain read-only.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex w-full flex-col gap-2 sm:max-w-md sm:flex-row">
                <div className="relative w-full">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={searchInputRef}
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search years..."
                    className="h-10 bg-background pl-10"
                  />
                </div>
                <select
                  aria-label="Filter by Status"
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as SchoolYearStatusFilter)
                  }
                >
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="archived">Archived</option>
                </select>
              </div>

              <Button type="button" onClick={openAddSchoolYearModal}>
                <Plus className="mr-2 size-4" aria-hidden="true" />
                Add School Year
              </Button>
            </section>

            <section className="overflow-hidden rounded-xl border border-border bg-background">
              {showInitialSchoolYearsLoading ? (
                <div className="space-y-3 p-4">
                  {Array.from({ length: pageSize }).map((_, index) => (
                    <div
                      key={`school-year-loading-${index}`}
                      className="grid grid-cols-[40px_1fr_140px] gap-3"
                    >
                      <Skeleton className="h-5 w-5 rounded-full" />
                      <Skeleton className="h-5 w-52" />
                      <Skeleton className="h-5 w-24" />
                    </div>
                  ))}
                </div>
              ) : showSchoolYearsError ? (
                <div className="p-4 text-sm text-destructive">
                  Unable to load school years.
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-1 h-auto p-0 align-baseline"
                    onClick={() =>
                      Promise.all([
                        activeSchoolYearsQuery.refetch(),
                        inactiveSchoolYearsQuery.refetch(),
                      ])
                    }
                  >
                    Retry
                  </Button>
                </div>
              ) : totalFiltered === 0 ? (
                <div className="flex flex-col items-center gap-2 p-8 text-center">
                  <p className="font-semibold text-foreground">No school years found</p>
                  <p className="text-sm text-muted-foreground">
                    Try adjusting your search or filters.
                  </p>
                  <Button variant="outline" type="button" onClick={clearFilters}>
                    Clear filters
                  </Button>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" aria-label="School year records">
                      <thead>
                        <tr className="bg-muted/35">
                          <th className="w-10 px-3 py-3 text-left" />
                          <th className="px-3 py-3 text-left text-xs font-semibold uppercase text-primary">
                            Year
                          </th>
                          <th className="w-[140px] px-3 py-3 text-right text-xs font-semibold uppercase text-primary">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedRows.map((year) => {
                          const resolvedStatus = resolveSchoolYearStatus(year, currentYear)
                          const rowSelected = selectedSchoolYearId === year.id
                          return (
                            <tr
                              key={year.id}
                              className={cn(
                                'cursor-pointer border-t border-border/70 hover:bg-muted/30',
                                rowSelected && 'bg-primary/5',
                              )}
                              onClick={() => setSelectedSchoolYearId(year.id)}
                            >
                              <td className="px-3 py-3">
                                <input
                                  type="radio"
                                  name="selected-school-year"
                                  aria-label={`Select ${year.label}`}
                                  checked={rowSelected}
                                  onChange={() => setSelectedSchoolYearId(year.id)}
                                  className="size-4 accent-primary"
                                />
                              </td>
                              <td className="px-3 py-3">
                                <p className="font-semibold text-foreground">
                                  AY {year.year_start} - {year.year_end}
                                </p>
                                {!year.owned_by_tenant ? (
                                  <p className="text-xs text-muted-foreground">
                                    System year (read-only)
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-3 text-right">
                                <span
                                  className={cn(
                                    'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                                    schoolYearStatusPillClass(resolvedStatus),
                                  )}
                                >
                                  {resolvedStatus.charAt(0).toUpperCase() + resolvedStatus.slice(1)}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between border-t border-border px-3 py-3 text-sm">
                    <p className="text-muted-foreground">
                      Showing {resultsFrom} to {resultsTo} of {totalFiltered} results
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                        disabled={safeCurrentPage <= 1}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                        disabled={safeCurrentPage >= totalPages}
                      >
                        Next
                      </Button>
                      {showSchoolYearsUpdating ? (
                        <span className="text-xs text-muted-foreground">Updating...</span>
                      ) : null}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>

          <DialogFooter className="border-t border-border pt-4">
            <Button type="button" onClick={() => onOpenChange(false)}>
              Closed
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent
          id="add_school_year_modal"
          className="w-[min(95vw,640px)] !max-w-[640px] sm:!max-w-[640px] max-h-[88vh] overflow-y-auto rounded-2xl max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:rounded-none"
          onInteractOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            yearStartInputRef.current?.focus()
          }}
          aria-label="Add School Year"
        >
          <form onSubmit={handleCreateSchoolYear} className="space-y-4">
            <DialogHeader className="border-b border-border pb-4 text-left">
              <DialogTitle>Add School Year</DialogTitle>
              <DialogDescription>Define a new academic period for evaluations.</DialogDescription>
            </DialogHeader>

            <section className="space-y-2">
              <Label htmlFor="add-year-start">YEAR START</Label>
              <div className="relative">
                <Input
                  ref={yearStartInputRef}
                  id="add-year-start"
                  value={yearStartInput}
                  onChange={(event) => {
                    const sanitized = event.target.value.replace(/\D/g, '').slice(0, 4)
                    setYearStartInput(sanitized)
                    if (!sanitized) {
                      setYearStartError(null)
                      return
                    }
                    setYearStartError(validateYearStart(sanitized))
                  }}
                  placeholder="e.g., 2025"
                  inputMode="numeric"
                  autoComplete="off"
                  className={cn(
                    'h-11 pr-10',
                    yearStartError && 'border-destructive focus-visible:ring-destructive',
                  )}
                  aria-invalid={Boolean(yearStartError)}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                  <CalendarDays className="size-4" aria-hidden="true" />
                </span>
              </div>
              {yearStartError ? (
                <p className="text-xs text-destructive" role="alert">
                  {yearStartError}
                </p>
              ) : null}

              <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
                <p className="inline-flex items-start gap-2">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Automatically creates{' '}
                    <strong>
                      AY {noteYearStart} - {noteYearEnd}
                    </strong>{' '}
                    with standard semesters based on your system configuration.
                  </span>
                </p>
              </div>
            </section>

            <section className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-3">
              <div>
                <p className="font-semibold text-foreground">Active on creation</p>
                <p className="text-sm text-muted-foreground">
                  Make this year available for immediate assignment.
                </p>
              </div>
              <Switch
                checked={activeOnCreation}
                onCheckedChange={setActiveOnCreation}
                aria-label="Active on creation"
              />
            </section>

            <DialogFooter className="border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={() => setAddModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!yearStartIsValid || createMutation.isPending}>
                <Check className="mr-2 size-4" aria-hidden="true" />
                {createMutation.isPending ? 'Creating School Year...' : 'Create School Year'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
