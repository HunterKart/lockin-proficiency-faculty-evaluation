import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import {
  AlertTriangle,
  Archive,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Eye,
  FileText,
  Info,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import type {
  EvaluatorRole,
  PeriodSummary,
  PeriodTemplateAssignment,
  TemplateAssignmentInput,
  TemplateUsage,
} from '@/api/evaluations/assignments'
import type { TemplateSummary } from '@/api/evaluations/templates'
import type { SchoolYearRecord } from '@/api/academic'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  useAcademicModalities,
  useAcademicTerms,
  useCreateSchoolYear,
  useActivateSchoolYear,
  useRetireSchoolYear,
  useSchoolYears,
} from '@/hooks/useAcademicReferences'
import { useEvaluationAssignments, useTemplateUsage } from '@/hooks/useEvaluationAssignments'
import { useEvaluationTemplates } from '@/hooks/useEvaluationTemplates'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'

const ASSESSMENT_PERIOD_OPTIONS = [
  { value: 'midterm', label: 'Midterms' },
  { value: 'final', label: 'Finals' },
  { value: 'summer', label: 'Summer' },
] as const

const MS_IN_DAY = 24 * 60 * 60 * 1000
const PST_OFFSET_HOURS = 8
const SUMMARY_CONFIRM_PHRASE = 'SCHEDULE'
const PERIOD_PAGE_SIZE_OPTIONS = [10, 20, 50, 100]
const SCHOOL_YEAR_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const ASSIGNMENT_TABLE_ROW_SKELETON_COUNT = 5

type PeriodStatusFilter = 'all' | PeriodSummary['state']

const PERIOD_STATUS_OPTIONS: Array<{ value: PeriodStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'active', label: 'Active' },
  { value: 'ended', label: 'Closed' },
  { value: 'archived', label: 'Archived' },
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

const TEMPLATE_SELECTOR_LABELS: Record<EvaluatorRole, string> = {
  student: 'Student Evaluation Template',
  department_head: 'Department Head Evaluation Template',
}

const TARGET_SCOPE_LABELS: Record<TemplateSummary['intended_evaluator'], string> = {
  student: 'Student evaluators',
  department_head: 'Department Head evaluators',
  shared: 'Shared evaluators',
}

type AssignmentChangeType = 'new' | 'modified'

type AssignmentChangeSummary = {
  role: EvaluatorRole
  templateName: string
  targetScope: string
  version: number | null
  changeType: AssignmentChangeType
}

type AssignmentBaseline = Partial<
  Record<
    EvaluatorRole,
    {
      templateId: number
    }
  >
>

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

function matchesPeriodSearch(period: PeriodSummary, searchTerm: string): boolean {
  if (!searchTerm) return true
  const normalized = searchTerm.trim().toLowerCase()
  if (!normalized) return true
  const terms = [
    period.term_label,
    period.modality_label,
    formatAssessmentLabel(period.assessment_period),
    formatPeriodStateLabel(period.state),
    ...period.template_assignments.map((assignment) => assignment.template_name ?? ''),
  ]
  return terms.some((value) => value.toLowerCase().includes(normalized))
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
  const [assignmentBaseline, setAssignmentBaseline] = useState<AssignmentBaseline>({})
  const [assignmentChangeSummary, setAssignmentChangeSummary] = useState<AssignmentChangeSummary[]>([])
  const [showAssignmentConfirmation, setShowAssignmentConfirmation] = useState(false)
  const [newlyAddedAssignmentExists, setNewlyAddedAssignmentExists] = useState(false)
  const [modifiedAssignmentExists, setModifiedAssignmentExists] = useState(false)
  const [confirmationChecked, setConfirmationChecked] = useState(false)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingMismatches, setPendingMismatches] = useState<EvaluatorRole[] | null>(null)
  const [forcedMismatchRoles, setForcedMismatchRoles] = useState<Set<EvaluatorRole>>(new Set())
  const [allowCrossRoleTemplates, setAllowCrossRoleTemplates] = useState(false)
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)
  const [notifyParticipants, setNotifyParticipants] = useState(true)
  const [periodStatusFilter, setPeriodStatusFilter] = useState<PeriodStatusFilter>('all')
  const [periodSearchInput, setPeriodSearchInput] = useState('')
  const [periodSearchTerm, setPeriodSearchTerm] = useState('')
  const [selectedPeriodIds, setSelectedPeriodIds] = useState<number[]>([])
  const [showSchoolYearManager, setShowSchoolYearManager] = useState(false)
  const [periodPage, setPeriodPage] = useState(1)
  const [periodPageSize, setPeriodPageSize] = useState(20)
  const managerSectionRef = useRef<HTMLDivElement | null>(null)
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

  useEffect(() => {
    if (showSchoolYearManager && managerSectionRef.current) {
      managerSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [showSchoolYearManager])

  const { periodsQuery, periodMetaQuery, createPeriod, cancelPeriod, isSaving, isCancelling } =
    useEvaluationAssignments({
      state: periodStatusFilter === 'all' ? 'all' : periodStatusFilter,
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
  }, [periodStatusFilter, periodSearchTerm])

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
  const { templatesQuery } = useEvaluationTemplates({ status: 'active' })
  const activeTemplates = useMemo(() => {
    const list = templatesQuery.data?.data ?? []
    return list.filter((template) => template.status === 'active')
  }, [templatesQuery.data])

  const schoolYears = termsQuery.data ?? []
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
    (templatesQuery.isLoading && !templatesQuery.data) ||
    termsQuery.isLoading ||
    modalitiesQuery.isLoading ||
    academicCatalogError ||
    noAcademicTerms ||
    modalitiesUnavailable

  const handleSummaryOpenChange = (open: boolean) => {
    setSummaryOpen(open)
    if (!open) {
      setSummaryError(null)
      setShowAssignmentConfirmation(false)
      setConfirmationChecked(false)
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
  const filteredPeriods = useMemo(
    () => periods.filter((period) => matchesPeriodSearch(period, periodSearchTerm)),
    [periods, periodSearchTerm],
  )
  const visiblePeriodIds = useMemo(() => filteredPeriods.map((period) => period.id), [filteredPeriods])
  const allVisibleSelected =
    visiblePeriodIds.length > 0 && visiblePeriodIds.every((id) => selectedPeriodIds.includes(id))
  const someVisibleSelected =
    visiblePeriodIds.some((id) => selectedPeriodIds.includes(id)) && !allVisibleSelected
  const currentPeriodPageSize = periodsPagination?.page_size ?? periodPageSize
  const hasClientSearch = periodSearchTerm.length > 0
  const periodResultCount = hasClientSearch ? filteredPeriods.length : periodTotalItems
  const periodResultsStart =
    periodResultCount === 0 ? 0 : hasClientSearch ? 1 : (safePeriodPage - 1) * currentPeriodPageSize + 1
  const periodResultsEnd =
    periodResultCount === 0
      ? 0
      : hasClientSearch
        ? filteredPeriods.length
        : Math.min(safePeriodPage * currentPeriodPageSize, periodTotalItems)

  useEffect(() => {
    const loadedIds = new Set(periods.map((period) => period.id))
    setSelectedPeriodIds((prev) => prev.filter((periodId) => loadedIds.has(periodId)))
  }, [periods])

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
    setAssignmentBaseline({})
    setAssignmentChangeSummary([])
    setShowAssignmentConfirmation(false)
    setNewlyAddedAssignmentExists(false)
    setModifiedAssignmentExists(false)
    setConfirmationChecked(false)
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

  function buildAssignmentChangeSummary(
    assignmentsForSummary: typeof assignments,
  ): AssignmentChangeSummary[] {
    const changes: AssignmentChangeSummary[] = []

    assignmentsForSummary.forEach((assignment) => {
      const baseline = assignmentBaseline[assignment.role]
      if (!baseline) {
        changes.push({
          role: assignment.role,
          templateName: assignment.template?.name ?? 'Unknown template',
          targetScope: TARGET_SCOPE_LABELS[assignment.template?.intended_evaluator ?? 'shared'],
          version: assignment.template?.version ?? null,
          changeType: 'new',
        })
        return
      }
      if (baseline.templateId !== assignment.templateId) {
        changes.push({
          role: assignment.role,
          templateName: assignment.template?.name ?? 'Unknown template',
          targetScope: TARGET_SCOPE_LABELS[assignment.template?.intended_evaluator ?? 'shared'],
          version: assignment.template?.version ?? null,
          changeType: 'modified',
        })
      }
    })

    return changes
  }

  function buildSnapshot(assignmentsForSummary: typeof assignments) {
    const termLabel = resolvedTermLabel
    const modalityLabel = resolvedModalityLabel
    const assignmentChanges = buildAssignmentChangeSummary(assignmentsForSummary)
    setSummaryError(null)
    setShowAssignmentConfirmation(false)
    setConfirmationChecked(false)
    setAssignmentChangeSummary(assignmentChanges)
    setNewlyAddedAssignmentExists(assignmentChanges.some((change) => change.changeType === 'new'))
    setModifiedAssignmentExists(assignmentChanges.some((change) => change.changeType === 'modified'))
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
    }))
    const payload = {
      term_id: Number(formState.termId),
      modality_id: Number(formState.modalityId),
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

  async function handleSummaryConfirmation() {
    if (newlyAddedAssignmentExists || modifiedAssignmentExists) {
      setConfirmationChecked(false)
      setShowAssignmentConfirmation(true)
      return
    }
    await submitPeriodSchedule()
  }

  async function handleSecondaryAssignmentConfirmation() {
    if (!confirmationChecked) return
    setShowAssignmentConfirmation(false)
    await submitPeriodSchedule()
  }

  async function handleCancelPeriod(period: PeriodSummary) {
    try {
      await cancelPeriod(period.id)
      toast.success('Period cancelled.')
    } catch (error) {
      toast.error('Unable to cancel the period. Please try again.')
      logger.error({
        error,
        context: 'AssignmentPage:cancelPeriod',
      })
    }
  }

  function openComposerWithPeriod(period: PeriodSummary, mode: 'edit' | 'duplicate') {
    const matchedYear = schoolYears.find((year) =>
      year.terms.some((term) => term.id === period.term_id),
    )
    const selectedStudentTemplate = period.template_assignments.find(
      (assignment) => assignment.role === 'student',
    )
    const selectedDepartmentTemplate = period.template_assignments.find(
      (assignment) => assignment.role === 'department_head',
    )
    const preferredUsageTemplateId =
      selectedStudentTemplate?.template_id ?? selectedDepartmentTemplate?.template_id ?? null
    const nextBaseline: AssignmentBaseline = {}
    period.template_assignments.forEach((assignment) => {
      if (assignment.template_id) {
        nextBaseline[assignment.role] = { templateId: assignment.template_id }
      }
    })

    setFormState({
      schoolYearId: matchedYear ? String(matchedYear.id) : '',
      termId: String(period.term_id),
      modalityId: String(period.modality_id),
      assessmentPeriod: period.assessment_period,
      startAt: toDateTimeInputValue(period.start_at),
      endAt: toDateTimeInputValue(period.end_at),
      studentTemplateId: selectedStudentTemplate?.template_id
        ? String(selectedStudentTemplate.template_id)
        : '',
      departmentTemplateId: selectedDepartmentTemplate?.template_id
        ? String(selectedDepartmentTemplate.template_id)
        : '',
    })
    setAssignmentBaseline(nextBaseline)
    setAssignmentChangeSummary([])
    setShowAssignmentConfirmation(false)
    setNewlyAddedAssignmentExists(false)
    setModifiedAssignmentExists(false)
    setConfirmationChecked(false)
    setUsageTemplateId(preferredUsageTemplateId)
    setFormError(null)
    setPendingMismatches(null)
    setSummaryError(null)
    setAllowCrossRoleTemplates(false)
    setForcedMismatchRoles(new Set())
    setNotifyParticipants(true)
    setShowAssignmentComposer(true)
    toast.success(mode === 'edit' ? 'Assignment loaded for editing.' : 'Assignment duplicated.')
  }

  function handleViewPeriod(period: PeriodSummary) {
    toast.message(`${period.term_label} · ${formatPeriodStateLabel(period.state)}`)
  }

  function handleOpenResultsDashboard() {
    toast.message('Results dashboard view is not available yet.')
  }

  function handleArchivePeriod() {
    toast.message('Archive assignment action is not available yet.')
  }

  const selectedStatusLabel =
    PERIOD_STATUS_OPTIONS.find((option) => option.value === periodStatusFilter)?.label ??
    'Filter by Status'
  const hasActiveTableFilters = periodStatusFilter !== 'all' || periodSearchTerm.length > 0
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
                resetForm()
                setShowAssignmentComposer(true)
              }}
            >
              <Plus className="mr-2 size-4" aria-hidden="true" />
              New Assignment
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-muted/20 p-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <form onSubmit={handlePeriodSearchSubmit} className="relative w-full sm:max-w-xl">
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
            <div className="flex w-full justify-end sm:w-auto">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    className="h-11 w-full justify-between gap-2 rounded-lg bg-background px-4 sm:w-52"
                  >
                    <span>{periodStatusFilter === 'all' ? 'Filter by Status' : selectedStatusLabel}</span>
                    <ChevronDown className="size-4 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={8}>
                  {PERIOD_STATUS_OPTIONS.map((option) => (
                    <DropdownMenuItem
                      key={option.value}
                      onClick={() => setPeriodStatusFilter(option.value)}
                    >
                      {option.label}
                    </DropdownMenuItem>
                  ))}
                  {periodStatusFilter !== 'all' ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setPeriodStatusFilter('all')}>
                        Clear status filter
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
          <AssignmentTable
            periods={filteredPeriods}
            isLoading={periodsQuery.isLoading && !periodsQuery.data}
            isError={periodsQuery.isError && !periodsQuery.data}
            hasActiveFilters={hasActiveTableFilters}
            allVisibleSelected={allVisibleSelected}
            someVisibleSelected={someVisibleSelected}
            selectedPeriodIds={selectedPeriodIds}
            onToggleSelectAllVisible={toggleSelectAllVisible}
            onToggleSelectPeriod={toggleSelectPeriod}
            onView={handleViewPeriod}
            onEdit={(period) => openComposerWithPeriod(period, 'edit')}
            onDuplicate={(period) => openComposerWithPeriod(period, 'duplicate')}
            onArchive={handleArchivePeriod}
            onViewResults={handleOpenResultsDashboard}
            onDelete={handleCancelPeriod}
            onRetry={() => periodsQuery.refetch()}
            onClearFilters={clearPeriodFilters}
            isCancelling={isCancelling}
          />
          {periodsPagination ? (
            <div className="border-t border-border px-4 py-3">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <p className="text-sm text-muted-foreground">
                  Showing {periodResultsStart} to {periodResultsEnd} of {periodResultCount} results
                </p>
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
                            No modalities are configured yet. Please contact support or a system admin.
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
                        <p className="text-sm font-semibold text-foreground/90">Start Date & Time</p>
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
                                scheduleError && 'border-destructive focus-visible:ring-destructive',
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
                                scheduleError && 'border-destructive focus-visible:ring-destructive',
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
                                scheduleError && 'border-destructive focus-visible:ring-destructive',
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
                                scheduleError && 'border-destructive focus-visible:ring-destructive',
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
          onConfirm={handleSummaryConfirmation}
          isSubmitting={isSaving}
          confirmationPhrase={SUMMARY_CONFIRM_PHRASE}
        />
        <AssignmentConfirmationDialog
          open={showAssignmentConfirmation}
          assignments={assignmentChangeSummary}
          confirmationChecked={confirmationChecked}
          onCheckedChange={setConfirmationChecked}
          onBack={() => {
            setShowAssignmentConfirmation(false)
            setConfirmationChecked(false)
          }}
          onConfirm={handleSecondaryAssignmentConfirmation}
          isSubmitting={isSaving}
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
      </section>

      <div ref={managerSectionRef}>
        {showSchoolYearManager ? (
          <SchoolYearManager onClose={() => setShowSchoolYearManager(false)} />
        ) : null}
      </div>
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
  onToggleSelectAllVisible,
  onToggleSelectPeriod,
  onView,
  onEdit,
  onDuplicate,
  onArchive,
  onViewResults,
  onDelete,
  onRetry,
  onClearFilters,
  isCancelling,
}: {
  periods: PeriodSummary[]
  isLoading: boolean
  isError: boolean
  hasActiveFilters: boolean
  allVisibleSelected: boolean
  someVisibleSelected: boolean
  selectedPeriodIds: number[]
  onToggleSelectAllVisible: (checked: boolean) => void
  onToggleSelectPeriod: (periodId: number, checked: boolean) => void
  onView: (period: PeriodSummary) => void
  onEdit: (period: PeriodSummary) => void
  onDuplicate: (period: PeriodSummary) => void
  onArchive: (period: PeriodSummary) => void
  onViewResults: (period: PeriodSummary) => void
  onDelete: (period: PeriodSummary) => void | Promise<void>
  onRetry: () => void
  onClearFilters: () => void
  isCancelling: boolean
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
        <TableHead className="w-[12%] px-4 py-3 text-right text-xs font-semibold uppercase text-primary">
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
                <div className="flex justify-end gap-2">
                  <Skeleton className="h-8 w-8 rounded-md" />
                  <Skeleton className="h-8 w-8 rounded-md" />
                  <Skeleton className="h-8 w-8 rounded-md" />
                </div>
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
          {hasActiveFilters ? 'No assignments found' : 'No evaluation periods have been scheduled yet'}
        </p>
        <p className="max-w-md text-sm text-muted-foreground">
          {hasActiveFilters
            ? 'Try adjusting your search or filter.'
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
          const hiddenTemplateCount = Math.max(templateNames.length - visibleTemplateNames.length, 0)

          return (
            <TableRow
              key={period.id}
              data-state={selectedPeriodIds.includes(period.id) ? 'selected' : undefined}
              className="h-16 hover:bg-muted/40 data-[state=selected]:bg-primary/10"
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
                <p className="truncate text-sm text-foreground" title={formatDateRange(period.start_at, period.end_at)}>
                  {formatDateRange(period.start_at, period.end_at)}
                </p>
              </TableCell>
              <TableCell className="w-[28%] px-4 py-3 align-middle">
                <div className="space-y-1.5">
                  {visibleTemplateNames.length > 0 ? (
                    visibleTemplateNames.map((templateName, index) => (
                      <div key={`${period.id}-template-${index}`} className="flex items-center gap-2">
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
              <TableCell className="w-[12%] px-4 py-3 text-right align-middle">
                <div className="flex items-center justify-end gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-primary"
                        aria-label={`View ${period.term_label}`}
                        onClick={() => onView(period)}
                      >
                        <Eye className="size-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      View
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-primary"
                        aria-label={`Edit ${period.term_label}`}
                        onClick={() => onEdit(period)}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      Edit
                    </TooltipContent>
                  </Tooltip>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-primary"
                        aria-label={`More actions for ${period.term_label}`}
                        title="More"
                      >
                        <MoreVertical className="size-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={8} className="min-w-[220px]">
                      <DropdownMenuItem className="px-3 py-2" onClick={() => onDuplicate(period)}>
                        <Copy className="size-4" aria-hidden="true" />
                        Duplicate Assignment
                      </DropdownMenuItem>
                      <DropdownMenuItem className="px-3 py-2" onClick={() => onArchive(period)}>
                        <Archive className="size-4" aria-hidden="true" />
                        Archive Assignment
                      </DropdownMenuItem>
                      <DropdownMenuItem className="px-3 py-2" onClick={() => onViewResults(period)}>
                        <BarChart3 className="size-4" aria-hidden="true" />
                        View Results Dashboard
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="px-3 py-2"
                        variant="destructive"
                        onClick={() => onDelete(period)}
                        disabled={isCancelling}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Delete Assignment
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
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
      startTimeLabel: startDate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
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
                                {ROLE_LABELS[assignment.role]}
                              </p>
                              <p className="truncate text-base font-semibold text-foreground">
                                {assignment.template_name}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Assigned to: {ROLE_LABELS[assignment.role].replace(' evaluators', 's')}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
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
                <Label htmlFor="schedule-confirmation-input" className="flex items-center gap-2 text-base font-semibold">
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

function AssignmentConfirmationDialog({
  open,
  assignments,
  confirmationChecked,
  onCheckedChange,
  onBack,
  onConfirm,
  isSubmitting,
}: {
  open: boolean
  assignments: AssignmentChangeSummary[]
  confirmationChecked: boolean
  onCheckedChange: (checked: boolean) => void
  onBack: () => void
  onConfirm: () => Promise<void>
  isSubmitting: boolean
}) {
  const confirmationCheckboxRef = useRef<HTMLInputElement | null>(null)
  const canConfirm = confirmationChecked && !isSubmitting

  return (
    <Dialog open={open} onOpenChange={() => undefined}>
      <DialogContent
        id="confirm_new_assignment_modal"
        showCloseButton={false}
        className="sm:max-w-2xl"
        overlayClassName="backdrop-blur-sm"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          confirmationCheckboxRef.current?.focus()
        }}
      >
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex size-7 items-center justify-center rounded-full bg-blue-100 text-blue-700">
              <Info className="size-4" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <DialogTitle>Confirm New Assignment</DialogTitle>
              <DialogDescription>
                Please review the newly added assignment before proceeding. This action will lock
                the configuration.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="space-y-3">
            {assignments.length > 0 ? (
              assignments.map((assignment) => (
                <article
                  key={`${assignment.role}-${assignment.templateName}-${assignment.changeType}`}
                  className="rounded-xl border border-blue-200/70 bg-blue-50/80 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid flex-1 gap-3 sm:grid-cols-2">
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground">
                          Template name
                        </div>
                        <div className="font-semibold text-foreground">{assignment.templateName}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground">
                          Assigned role
                        </div>
                        <div className="font-medium text-foreground">{ROLE_LABELS[assignment.role]}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground">
                          Target scope
                        </div>
                        <div className="font-medium text-foreground">{assignment.targetScope}</div>
                      </div>
                      <div>
                        <div className="text-xs uppercase tracking-wide text-muted-foreground">Version</div>
                        <div className="font-medium text-foreground">
                          {assignment.version !== null ? `v${assignment.version}` : 'Unavailable'}
                        </div>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                        assignment.changeType === 'new'
                          ? 'border-blue-300 bg-blue-100 text-blue-700'
                          : 'border-amber-300 bg-amber-100 text-amber-700',
                      )}
                    >
                      {assignment.changeType === 'new' ? 'NEW' : 'MODIFIED'}
                    </span>
                  </div>
                </article>
              ))
            ) : (
              <div className="rounded-lg border border-dashed border-border p-3 text-muted-foreground">
                No newly added or modified assignments to review.
              </div>
            )}
          </div>

          <div className="flex items-start gap-3 rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-amber-800">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              Once scheduled, assignments cannot be edited. Please ensure all details are correct.
            </p>
          </div>

          <label
            htmlFor="confirm_assignment_checkbox"
            className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-3"
          >
            <Checkbox
              id="confirm_assignment_checkbox"
              ref={confirmationCheckboxRef}
              checked={confirmationChecked}
              onChange={(event) => onCheckedChange(event.target.checked)}
              required
            />
            <span className="text-sm font-medium text-foreground">
              I confirm that the assignment details are correct and final.
            </span>
          </label>
        </div>

        <DialogFooter className="flex flex-col gap-2 sm:flex-row">
          <Button variant="ghost" onClick={onBack}>
            Back to Edit
          </Button>
          <Button onClick={onConfirm} disabled={!canConfirm}>
            <Lock className="mr-2 size-4" aria-hidden="true" />
            {isSubmitting ? 'Scheduling…' : 'Confirm & Add Assignment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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

function SchoolYearManager({ onClose }: { onClose: () => void }) {
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active')
  const [schoolYearPage, setSchoolYearPage] = useState(1)
  const [schoolYearPageSize, setSchoolYearPageSize] = useState(5)
  const [yearStartInput, setYearStartInput] = useState('')
  const [createActive, setCreateActive] = useState(true)
  const [createError, setCreateError] = useState<string | null>(null)
  const schoolYearsQuery = useSchoolYears({
    status: statusFilter,
    page: schoolYearPage,
    pageSize: schoolYearPageSize,
  })
  const createMutation = useCreateSchoolYear()
  const retireMutation = useRetireSchoolYear()
  const activateMutation = useActivateSchoolYear()
  const currentYear = new Date().getFullYear()
  const createFormRef = useRef<HTMLFormElement | null>(null)
  const yearInputRef = useRef<HTMLInputElement | null>(null)
  const isHistoricalYear = (yearStart: number) => yearStart <= currentYear - 2
  const schoolYearRows = schoolYearsQuery.data?.data ?? []
  const schoolYearPagination = schoolYearsQuery.data?.pagination
  const schoolYearTotalItems = schoolYearPagination?.totalItems ?? 0
  const schoolYearTotalPages = Math.max(schoolYearPagination?.totalPages ?? 0, 0)
  const safeSchoolYearPage =
    schoolYearTotalPages > 0 ? Math.min(Math.max(1, schoolYearPage), schoolYearTotalPages) : 1
  const showInitialSchoolYearsLoading = schoolYearsQuery.isLoading && !schoolYearsQuery.data
  const showSchoolYearsUpdating = useDelayedFlag(
    schoolYearsQuery.isFetching && Boolean(schoolYearsQuery.data),
    250,
  )

  useEffect(() => {
    setSchoolYearPage(1)
  }, [statusFilter])

  useEffect(() => {
    if (schoolYearPage !== safeSchoolYearPage) {
      setSchoolYearPage(safeSchoolYearPage)
    }
  }, [schoolYearPage, safeSchoolYearPage])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreateError(null)
    const parsedYear = Number(yearStartInput)
    if (Number.isNaN(parsedYear)) {
      const message = 'Enter a valid numeric year (e.g., 2027).'
      setCreateError(message)
      toast.error(message)
      return
    }
    if (parsedYear < 1990 || parsedYear > currentYear + 5) {
      const message = 'Year start must be between 1990 and five years ahead of the current year.'
      setCreateError(message)
      toast.error(message)
      return
    }
    try {
      const created = await createMutation.mutateAsync({
        year_start: parsedYear,
        is_active: createActive,
      })
      if (created.is_active) {
        toast.success(`School year ${created.label} created.`)
      } else {
        toast.success(`${created.label} created as inactive for historical use.`)
        setStatusFilter('inactive')
      }
      setYearStartInput('')
      setCreateActive(true)
      setCreateError(null)
    } catch (error) {
      const duplicate =
        isAxiosError(error) && error.response?.data?.error?.code === 'SCHOOL_YEAR_DUPLICATE'
      const message = duplicate
        ? 'A school year with that range already exists. Switch filters to locate it or choose a different year.'
        : 'Unable to create the school year.'
      setCreateError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:create',
      })
    }
  }

  async function handleRetire(year: SchoolYearRecord) {
    try {
      await retireMutation.mutateAsync(year.id)
      toast.success(`${year.label} retired.`)
      setStatusFilter('inactive')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to retire the school year.'
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:retire',
      })
    }
  }

  async function handleActivate(year: SchoolYearRecord) {
    try {
      await activateMutation.mutateAsync(year.id)
      toast.success(`${year.label} activated.`)
      setStatusFilter('active')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to activate the school year.'
      toast.error(message)
      logger.error({
        error,
        context: 'SchoolYearManager:activate',
      })
    }
  }

  return (
    <div className="mt-6 rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm uppercase tracking-wide text-muted-foreground">School years</p>
          <h3 className="text-lg font-semibold text-foreground">
            Manage academic years for this university
          </h3>
          <p className="text-sm text-muted-foreground">
            Tenant-owned years are editable; global/system years remain read-only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Label htmlFor="school-year-status-filter" className="sr-only">
            Filter school years
          </Label>
          <select
            id="school-year-status-filter"
            className="rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => schoolYearsQuery.refetch()}
            disabled={schoolYearsQuery.isFetching}
          >
            {schoolYearsQuery.isFetching ? 'Refreshing…' : 'Refresh'}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Hide
          </Button>
        </div>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          {showInitialSchoolYearsLoading ? (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-muted/20 p-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={`school-year-skeleton-row-${index}`} className="grid grid-cols-12 gap-3">
                  <Skeleton className="col-span-4 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-2 h-4" />
                  <Skeleton className="col-span-4 h-4" />
                </div>
              ))}
              <span className="sr-only">Loading school years</span>
            </div>
          ) : schoolYearsQuery.isError ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              Unable to load school years.
              <Button
                variant="ghost"
                size="sm"
                className="ml-1 align-baseline p-0"
                onClick={() => schoolYearsQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : schoolYearRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No school years match the selected filter.
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border/70">
              <div className="overflow-x-auto">
                <table className="w-full text-sm" aria-label="School year records">
                  <thead>
                    <tr className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-2 pl-3 text-left font-medium">Year</th>
                      <th className="py-2 text-left font-medium">Status</th>
                      <th className="py-2 text-left font-medium">Source</th>
                      <th className="py-2 pr-3 text-left font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schoolYearRows.map((year) => (
                      <tr key={year.id} className="border-t border-border/60">
                        <td className="py-2 pl-3 font-medium text-foreground">{year.label}</td>
                        <td className="py-2 capitalize text-sm">
                          {year.is_active ? (
                            <span className="rounded-full bg-emerald-50/60 px-2 py-0.5 text-xs text-emerald-700">
                              Active
                            </span>
                          ) : (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                              Inactive
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-sm capitalize">{year.source}</td>
                        <td className="py-2 pr-3 text-sm">
                          {year.owned_by_tenant ? (
                            year.is_active ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRetire(year)}
                                disabled={retireMutation.isPending}
                              >
                                Retire
                              </Button>
                            ) : !isHistoricalYear(year.year_start) ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleActivate(year)}
                                disabled={activateMutation.isPending}
                              >
                                Activate
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">Historical only</span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">System</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {schoolYearPagination ? (
                <div className="border-t border-border px-3 py-3">
                  <TablePagination
                    pagination={{
                      page: safeSchoolYearPage,
                      pageSize: schoolYearPagination.pageSize,
                      totalItems: schoolYearTotalItems,
                      totalPages: schoolYearTotalPages,
                    }}
                    onPageChange={setSchoolYearPage}
                    onPageSizeChange={(nextPageSize) => {
                      setSchoolYearPageSize(nextPageSize)
                      setSchoolYearPage(1)
                    }}
                    pageSizeOptions={SCHOOL_YEAR_PAGE_SIZE_OPTIONS}
                    isUpdating={showSchoolYearsUpdating}
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>

        <form
          ref={createFormRef}
          className="space-y-3 rounded-xl border border-border/70 p-4"
          onSubmit={handleCreate}
        >
          <h4 className="text-lg font-semibold text-foreground">Add school year</h4>
          <div>
            <Label htmlFor="year-start-input">Year start</Label>
            <Input
              id="year-start-input"
              type="number"
              min="1990"
              max={currentYear + 5}
              value={yearStartInput}
              onChange={(event) => setYearStartInput(event.target.value)}
              ref={yearInputRef}
              className="mt-2"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Automatically creates AY {yearStartInput || 'YYYY'} -{' '}
              {yearStartInput ? Number(yearStartInput) + 1 : 'YYYY + 1'} with standard semesters.
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={createActive}
              onChange={(event) => setCreateActive(event.target.checked)}
            />
            Active on creation
          </label>
          <p className="text-xs text-muted-foreground">
            Past school years are created as inactive and cannot be reactivated. Present and future
            years can be toggled as needed.
          </p>
          {createError ? (
            <p className="text-sm text-destructive" role="alert">
              {createError}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? 'Creating…' : 'Create school year'}
          </Button>
        </form>
      </div>
    </div>
  )
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
