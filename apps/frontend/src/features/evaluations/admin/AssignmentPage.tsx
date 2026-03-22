import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { isAxiosError } from 'axios'
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  Clock3,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { getMyPreferences, updateMyPreferences, type UserPreferences } from '@/api/users'
import type { TemplateSummary } from '@/api/evaluations/templates'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import {
  KpiHiddenInlineNotice,
  KpiVisibilityToggleButton,
} from '@/components/common/KpiVisibilityControls'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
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
  type AssignmentTemplateDisplayRow,
  buildAssignmentTermLabel,
  getAssignmentTemplateRows,
  type AssignmentAssessmentPeriod,
  type AssignmentTemplateSetupInput,
  type EvaluatorRole,
  type PeriodListSummary,
  type PeriodSummary,
  type PeriodState,
  type TemplateUsage,
  useEvaluationAssignments,
  useTemplateUsage,
} from '@/features/evaluations/admin/assignment-backend-disabled'
import { useAcademicModalities, useAcademicTerms } from '@/hooks/useAcademicReferences'
import { useAssignmentSchedulingTemplates } from '@/hooks/useEvaluationTemplates'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'

const SUMMARY_CONFIRM_PHRASE = 'SCHEDULE'
const PERIOD_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const ASSIGNMENT_TABLE_ROW_SKELETON_COUNT = 5
const ASSIGNMENT_KPI_PREF_SECTION_KEY = 'evaluation_assignment'
const ASSIGNMENT_KPI_PREF_HIDDEN_KEY = 'kpis_hidden'
const MANILA_TIME_ZONE = 'Asia/Manila'
const PST_UTC_OFFSET_HOURS = 8
const PST_UTC_OFFSET_MS = PST_UTC_OFFSET_HOURS * 60 * 60 * 1000

const MANILA_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

const MANILA_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
})

const MANILA_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

const ASSESSMENT_PERIOD_OPTIONS: Array<{
  value: AssignmentAssessmentPeriod
  label: string
}> = [
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

type TemplateMode = 'shared' | 'separate'
type PeriodStatusFilter = 'all' | PeriodState
type PeriodRoleFilter = 'all' | EvaluatorRole
type PeriodSchoolYearFilter = 'all' | `${number}`

type AssignmentRouteSearch = {
  view?: string
  assignmentStatus?: PeriodStatusFilter
  assignmentRole?: PeriodRoleFilter
  assignmentSchoolYearId?: string
  assignmentTemplateId?: string
  assignmentSearch?: string
  assignmentPage?: string
  assignmentPageSize?: string
}

type AssignmentFormState = {
  schoolYearId: string
  termId: string
  modalityId: string
  assessmentPeriod: AssignmentAssessmentPeriod
  startAt: string
  endAt: string
  templateMode: TemplateMode
  sharedTemplateId: string
  studentTemplateId: string
  departmentHeadTemplateId: string
}

type ReviewTemplateRow = AssignmentTemplateDisplayRow

type ReviewSnapshot = {
  schoolYearLabel: string
  semesterLabel: string
  modalityLabel: string
  assessmentLabel: string
  startAt: string
  endAt: string
  notificationEnabled: boolean
  templateMode: TemplateMode
  assignments: ReviewTemplateRow[]
}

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

const TEMPLATE_MODE_OPTIONS: Array<{
  value: TemplateMode
  label: string
  description: string
}> = [
  {
    value: 'separate',
    label: 'Separate templates',
    description: 'Assign one student template and one department-head template.',
  },
  {
    value: 'shared',
    label: 'Shared template',
    description: 'Use one shared template for both evaluator groups.',
  },
]

function defaultPeriodKpiSummary(): PeriodListSummary {
  return {
    total: 0,
    scheduled: 0,
    active: 0,
    ended: 0,
    archived: 0,
  }
}

function readAssignmentKpisHidden(preferences: UserPreferences | undefined): boolean {
  const adminGroupState = preferences?.admin_group_state
  if (!adminGroupState || typeof adminGroupState !== 'object') return false
  const section = adminGroupState[ASSIGNMENT_KPI_PREF_SECTION_KEY]
  if (!section || typeof section !== 'object') return false
  return (section as Record<string, unknown>)[ASSIGNMENT_KPI_PREF_HIDDEN_KEY] === true
}

function buildAdminGroupStateWithAssignmentKpiVisibility(
  adminGroupState: Record<string, unknown> | null | undefined,
  hidden: boolean,
): Record<string, unknown> {
  const nextState =
    adminGroupState && typeof adminGroupState === 'object' ? { ...adminGroupState } : {}
  const existingSection = nextState[ASSIGNMENT_KPI_PREF_SECTION_KEY]
  const nextSection =
    existingSection && typeof existingSection === 'object'
      ? { ...(existingSection as Record<string, unknown>) }
      : {}
  nextSection[ASSIGNMENT_KPI_PREF_HIDDEN_KEY] = hidden
  nextState[ASSIGNMENT_KPI_PREF_SECTION_KEY] = nextSection
  return nextState
}

function AssignmentKpiCard({
  label,
  value,
  icon,
  accentClass,
  iconClass,
  onClick,
  ariaLabel,
}: {
  label: string
  value: number
  icon: ReactNode
  accentClass: string
  iconClass: string
  onClick?: () => void
  ariaLabel?: string
}) {
  const cardContent = (
    <>
      <div className={cn('h-1 w-full', accentClass)} />
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <span
            className={cn('inline-flex h-8 w-8 items-center justify-center rounded-md', iconClass)}
          >
            {icon}
          </span>
        </div>
        <p className="mt-2 text-2xl font-semibold text-foreground">{value.toLocaleString()}</p>
      </div>
    </>
  )

  if (onClick == null) {
    return (
      <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
        {cardContent}
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel ?? label}
      className="w-full cursor-pointer overflow-hidden rounded-xl border border-border bg-background text-left shadow-sm transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {cardContent}
    </button>
  )
}

function resolvePeriodStatusFilter(value: unknown): PeriodStatusFilter {
  return PERIOD_STATUS_OPTIONS.some((option) => option.value === value)
    ? (value as PeriodStatusFilter)
    : 'all'
}

function resolvePeriodRoleFilter(value: unknown): PeriodRoleFilter {
  return PERIOD_ROLE_OPTIONS.some((option) => option.value === value)
    ? (value as PeriodRoleFilter)
    : 'all'
}

function parsePositiveInt(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined
  }
  return parsed
}

function formatAssessmentLabel(value: AssignmentAssessmentPeriod): string {
  return value === 'midterm' ? 'Midterm' : 'Final'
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
  return new Date(Date.UTC(year, month - 1, day, hour - PST_UTC_OFFSET_HOURS, minute))
}

function formatDateTimeForPstInput(date: Date) {
  return new Date(date.getTime() + PST_UTC_OFFSET_MS).toISOString().slice(0, 16)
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

function formatDateOnly(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return MANILA_DATE_FORMATTER.format(date)
}

function formatTimeOnly(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${MANILA_TIME_FORMATTER.format(date)} PST`
}

function formatDateRange(startValue: string, endValue: string): string {
  return `${formatDateOnly(startValue)} - ${formatDateOnly(endValue)}`
}

function formatUsageLabel(usage: TemplateUsage): string {
  const total = usage.active_count + usage.scheduled_count
  const parts: string[] = []
  if (usage.active_count > 0) {
    parts.push(`${usage.active_count} active`)
  }
  if (usage.scheduled_count > 0) {
    parts.push(`${usage.scheduled_count} scheduled`)
  }
  return `${total} assignment${total === 1 ? '' : 's'}${parts.length > 0 ? ` • ${parts.join(' • ')}` : ''}`
}

function supportsTemplateRole(
  template: TemplateSummary,
  role: TemplateSummary['intended_evaluator'],
): boolean {
  return template.intended_evaluator === role
}

type SchedulingTemplateAvailability = {
  eligibleTemplates: TemplateSummary[]
  sharedTemplates: TemplateSummary[]
  studentTemplates: TemplateSummary[]
  departmentHeadTemplates: TemplateSummary[]
  hasAnyEligibleTemplates: boolean
  hasSharedTemplates: boolean
  hasSeparateTemplates: boolean
}

type TemplateAvailabilityNoticeContent = {
  title: string
  description: string
}

function deriveSchedulingTemplateAvailability(
  templates: TemplateSummary[],
): SchedulingTemplateAvailability {
  const eligibleTemplates = templates.filter(
    (template) => template.status === 'active' || template.status === 'assigned',
  )
  const sharedTemplates = eligibleTemplates.filter((template) =>
    supportsTemplateRole(template, 'shared'),
  )
  const studentTemplates = eligibleTemplates.filter((template) =>
    supportsTemplateRole(template, 'student'),
  )
  const departmentHeadTemplates = eligibleTemplates.filter((template) =>
    supportsTemplateRole(template, 'department_head'),
  )

  return {
    eligibleTemplates,
    sharedTemplates,
    studentTemplates,
    departmentHeadTemplates,
    hasAnyEligibleTemplates: eligibleTemplates.length > 0,
    hasSharedTemplates: sharedTemplates.length > 0,
    hasSeparateTemplates: studentTemplates.length > 0 && departmentHeadTemplates.length > 0,
  }
}

function getTemplateAvailabilityNotice(
  mode: TemplateMode,
  availability: SchedulingTemplateAvailability,
): TemplateAvailabilityNoticeContent | null {
  if (mode === 'shared') {
    if (availability.hasSharedTemplates) {
      return null
    }
    return {
      title: 'Shared mode needs one eligible shared template.',
      description:
        'Create or activate a shared Evaluation Form template, then return here to schedule with shared mode.',
    }
  }

  if (availability.hasSeparateTemplates) {
    return null
  }

  const missingStudent = availability.studentTemplates.length === 0
  const missingDepartmentHead = availability.departmentHeadTemplates.length === 0

  if (missingStudent && missingDepartmentHead) {
    return {
      title:
        'Separate mode needs one eligible student template and one eligible department-head template.',
      description:
        'Create or activate the missing role-specific Evaluation Form templates, then return here to schedule in separate mode.',
    }
  }

  if (missingStudent) {
    return {
      title: 'Separate mode needs one eligible student template.',
      description:
        'Create or activate a student Evaluation Form template, then return here to schedule in separate mode.',
    }
  }

  return {
    title: 'Separate mode needs one eligible department-head template.',
    description:
      'Create or activate a department-head Evaluation Form template, then return here to schedule in separate mode.',
  }
}

function resolveInitialTemplateMode(
  hasSeparateTemplates: boolean,
  hasSharedTemplates: boolean,
): TemplateMode {
  if (hasSeparateTemplates) {
    return 'separate'
  }
  if (hasSharedTemplates) {
    return 'shared'
  }
  return 'separate'
}

function buildInitialFormState(templateMode: TemplateMode, defaultNotificationEnabled: boolean) {
  return {
    formState: {
      schoolYearId: '',
      termId: '',
      modalityId: '',
      assessmentPeriod: 'midterm' as const,
      startAt: '',
      endAt: '',
      templateMode,
      sharedTemplateId: '',
      studentTemplateId: '',
      departmentHeadTemplateId: '',
    },
    notificationEnabled: defaultNotificationEnabled,
  }
}

function TemplateAvailabilityNotice({
  onOpenTemplates,
  title = 'No eligible templates are available for scheduling.',
  description = 'Create or activate the missing Evaluation Form templates first, then return here to schedule the assignment.',
}: {
  onOpenTemplates: () => void
  title?: string
  description?: string
}) {
  return (
    <div className="rounded-2xl border border-dashed border-amber-400/60 bg-amber-50/70 p-5 text-sm text-amber-950">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="space-y-2">
          <p className="font-semibold">{title}</p>
          <p>{description}</p>
          <Button type="button" variant="secondary" onClick={onOpenTemplates}>
            Go to Evaluation Form
          </Button>
        </div>
      </div>
    </div>
  )
}

function TemplateModeSelector({
  value,
  hasSeparateTemplates,
  hasSharedTemplates,
  onChange,
}: {
  value: TemplateMode
  hasSeparateTemplates: boolean
  hasSharedTemplates: boolean
  onChange: (value: TemplateMode) => void
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {TEMPLATE_MODE_OPTIONS.map((option) => {
        const unavailable =
          option.value === 'separate' ? !hasSeparateTemplates : !hasSharedTemplates
        const disabled = unavailable && value !== option.value
        return (
          <button
            key={option.value}
            type="button"
            className={cn(
              'rounded-2xl border px-4 py-4 text-left transition-colors',
              value === option.value
                ? 'border-primary bg-primary/5 shadow-sm'
                : 'border-border bg-background hover:bg-muted/30',
              disabled && 'cursor-not-allowed opacity-50',
            )}
            onClick={() => {
              if (!disabled) {
                onChange(option.value)
              }
            }}
            disabled={disabled}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-foreground">{option.label}</p>
                <p className="mt-1 text-sm text-muted-foreground">{option.description}</p>
              </div>
              <span
                className={cn(
                  'mt-0.5 inline-flex size-5 items-center justify-center rounded-full border',
                  value === option.value
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background',
                )}
              >
                {value === option.value ? <CheckCircle2 className="size-3.5" /> : null}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}

function TemplateSelect({
  id,
  label,
  value,
  templates,
  onChange,
  placeholder,
}: {
  id: string
  label: string
  value: string
  templates: TemplateSummary[]
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <option value="">{placeholder}</option>
        {templates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name} ({template.status})
          </option>
        ))}
      </select>
    </div>
  )
}

function AssignmentTable({
  periods,
  isLoading,
  isError,
  hasActiveFilters,
  onRetry,
  onClearFilters,
}: {
  periods: PeriodSummary[]
  isLoading: boolean
  isError: boolean
  hasActiveFilters: boolean
  onRetry: () => void
  onClearFilters: () => void
}) {
  if (isLoading) {
    return (
      <Table className="table-fixed" aria-hidden="true">
        <TableHeader className="bg-muted/35">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[28%] px-4 py-3 text-xs font-semibold uppercase text-primary">
              Academic Slice
            </TableHead>
            <TableHead className="w-[22%] px-4 py-3 text-xs font-semibold uppercase text-primary">
              Schedule Window
            </TableHead>
            <TableHead className="w-[32%] px-4 py-3 text-xs font-semibold uppercase text-primary">
              Templates
            </TableHead>
            <TableHead className="w-[18%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
              Status
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: ASSIGNMENT_TABLE_ROW_SKELETON_COUNT }).map((_, index) => (
            <TableRow key={`assignment-row-skeleton-${index}`} className="hover:bg-transparent">
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="mt-2 h-3 w-3/5" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="mt-2 h-3 w-2/3" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="mt-2 h-4 w-2/3" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-6 w-20 rounded-full" />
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
        <p className="text-base font-semibold text-foreground">No assignments found</p>
        <p className="max-w-md text-sm text-muted-foreground">
          {hasActiveFilters
            ? 'Try adjusting your search or filters.'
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
      <TableHeader className="bg-muted/35">
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-[28%] px-4 py-3 text-xs font-semibold uppercase text-primary">
            Academic Slice
          </TableHead>
          <TableHead className="w-[22%] px-4 py-3 text-xs font-semibold uppercase text-primary">
            Schedule Window
          </TableHead>
          <TableHead className="w-[32%] px-4 py-3 text-xs font-semibold uppercase text-primary">
            Templates
          </TableHead>
          <TableHead className="w-[18%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
            Status
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {periods.map((period) => {
          const templateRows = getAssignmentTemplateRows(period)
          return (
            <TableRow key={period.id} className="hover:bg-muted/40">
              <TableCell className="px-4 py-3 align-middle">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {buildAssignmentTermLabel(period)}
                  </p>
                  <p
                    className="truncate text-xs text-muted-foreground"
                    title={`${formatAssessmentLabel(period.assessment_period)} • ${period.modality_label}`}
                  >
                    {formatAssessmentLabel(period.assessment_period)} • {period.modality_label}
                  </p>
                </div>
              </TableCell>
              <TableCell className="px-4 py-3 align-middle">
                <p className="truncate text-sm text-foreground">
                  {formatDateRange(period.start_at, period.end_at)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatTimeOnly(period.start_at)} - {formatTimeOnly(period.end_at)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  Notifications {period.notification_enabled ? 'enabled' : 'disabled'}
                </p>
              </TableCell>
              <TableCell className="px-4 py-3 align-middle">
                <div className="space-y-2">
                  {templateRows.map((assignment) => (
                    <div
                      key={`${period.id}-${assignment.id}`}
                      className="grid min-w-0 grid-cols-[14px_minmax(0,1fr)] gap-x-2"
                    >
                      <FileText
                        className="mt-0.5 size-3.5 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm text-foreground"
                          title={assignment.templateName}
                        >
                          {assignment.templateName}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {assignment.audienceLabel}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </TableCell>
              <TableCell className="px-4 py-3 align-middle">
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
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function TemplateUsageSummary({
  usage,
  isLoading,
  onOpenAssignment,
}: {
  usage?: TemplateUsage
  isLoading: boolean
  onOpenAssignment: (templateId: number) => void
}) {
  if (isLoading) {
    return (
      <div className="rounded-xl border border-dashed border-muted-foreground/30 p-4 text-sm text-muted-foreground">
        Loading template usage...
      </div>
    )
  }

  if (!usage) {
    return (
      <div className="rounded-xl border border-dashed border-muted-foreground/30 p-4 text-sm text-muted-foreground">
        Select a template to see where it is already scheduled or active.
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-border bg-muted/20 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Template Usage
          </p>
          <p className="mt-1 text-sm text-foreground">{formatUsageLabel(usage)}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onOpenAssignment(usage.filter_context.template_id)}
        >
          Open in Assignment
        </Button>
      </div>
    </div>
  )
}

function SummaryDialog({
  open,
  snapshot,
  errorMessage,
  isSubmitting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  snapshot: ReviewSnapshot | null
  errorMessage: string | null
  isSubmitting: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
}) {
  const [confirmationValue, setConfirmationValue] = useState('')

  useEffect(() => {
    if (!open) {
      setConfirmationValue('')
    }
  }, [open])

  const canConfirm =
    Boolean(snapshot) && confirmationValue.trim() === SUMMARY_CONFIRM_PHRASE && !isSubmitting

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review assignment schedule</DialogTitle>
          <DialogDescription>
            Confirm the academic slice, schedule window, and template setup before the assignment is
            saved.
          </DialogDescription>
        </DialogHeader>
        {snapshot ? (
          <div className="space-y-5">
            <section className="grid gap-3 rounded-2xl border border-border bg-muted/20 p-4 md:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  School year
                </p>
                <p className="mt-1 font-semibold text-foreground">{snapshot.schoolYearLabel}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Semester
                </p>
                <p className="mt-1 font-semibold text-foreground">{snapshot.semesterLabel}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Modality
                </p>
                <p className="mt-1 font-semibold text-foreground">{snapshot.modalityLabel}</p>
              </div>
            </section>

            <section className="rounded-2xl border border-border p-4">
              <div className="flex items-center gap-2">
                <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                <h3 className="font-semibold text-foreground">Schedule window</h3>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-border bg-muted/20 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Starts
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {MANILA_DATE_TIME_FORMATTER.format(new Date(snapshot.startAt))} PST
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/20 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Ends
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {MANILA_DATE_TIME_FORMATTER.format(new Date(snapshot.endAt))} PST
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Template setup
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {snapshot.templateMode === 'shared' ? 'Shared template' : 'Separate templates'}
                  </p>
                </div>
                <span className="rounded-full border border-border bg-muted/30 px-2.5 py-1 text-xs text-muted-foreground">
                  {snapshot.assessmentLabel}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {snapshot.assignments.map((assignment) => (
                  <div
                    key={assignment.id}
                    className="rounded-xl border border-border bg-muted/20 px-3 py-2.5"
                  >
                    <div>
                      <p className="font-medium text-foreground">{assignment.templateName}</p>
                      <p className="text-xs text-muted-foreground">{assignment.audienceLabel}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm text-muted-foreground">
                Notifications: {snapshot.notificationEnabled ? 'Enabled' : 'Disabled'}
              </div>
            </section>

            <section className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
              <Label htmlFor="assignment-confirmation" className="font-semibold text-amber-950">
                Type {SUMMARY_CONFIRM_PHRASE} to confirm
              </Label>
              <Input
                id="assignment-confirmation"
                value={confirmationValue}
                onChange={(event) => setConfirmationValue(event.target.value)}
                placeholder={SUMMARY_CONFIRM_PHRASE}
                className="mt-2"
              />
              <p className="mt-2 text-xs text-amber-900/80">
                The assignment will be scheduled immediately after confirmation.
              </p>
            </section>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {errorMessage}
              </div>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Back
          </Button>
          <Button onClick={() => void onConfirm()} disabled={!canConfirm}>
            {isSubmitting ? (
              <span className="inline-flex items-center">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Scheduling...
              </span>
            ) : (
              'Confirm schedule'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function AssignmentPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const location = useRouterState({ select: (state) => state.location })
  const routeSearch = location.search as AssignmentRouteSearch

  const periodStatusFilter = resolvePeriodStatusFilter(routeSearch.assignmentStatus)
  const periodRoleFilter = resolvePeriodRoleFilter(routeSearch.assignmentRole)
  const periodSchoolYearFilter = routeSearch.assignmentSchoolYearId
    ? (routeSearch.assignmentSchoolYearId as PeriodSchoolYearFilter)
    : 'all'
  const periodTemplateFilter = parsePositiveInt(routeSearch.assignmentTemplateId)
  const periodSearchTerm =
    typeof routeSearch.assignmentSearch === 'string' ? routeSearch.assignmentSearch : ''
  const periodPage = parsePositiveInt(routeSearch.assignmentPage) ?? 1
  const periodPageSize = parsePositiveInt(routeSearch.assignmentPageSize) ?? 5

  const [periodSearchInput, setPeriodSearchInput] = useState(periodSearchTerm)
  const [showAssignmentComposer, setShowAssignmentComposer] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summarySnapshot, setSummarySnapshot] = useState<ReviewSnapshot | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)
  const [optimisticKpisHidden, setOptimisticKpisHidden] = useState<boolean | null>(null)
  const [formState, setFormState] = useState<AssignmentFormState>({
    schoolYearId: '',
    termId: '',
    modalityId: '',
    assessmentPeriod: 'midterm',
    startAt: '',
    endAt: '',
    templateMode: 'separate',
    sharedTemplateId: '',
    studentTemplateId: '',
    departmentHeadTemplateId: '',
  })
  const [notifyParticipants, setNotifyParticipants] = useState(true)

  const debouncedPeriodSearchInput = useDebouncedValue(periodSearchInput, 300)

  const { data: preferences } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const saveKpiVisibilityPreference = useMutation({
    mutationFn: async (hidden: boolean) => {
      const latestPreferences =
        queryClient.getQueryData<UserPreferences>(['users', 'preferences']) ?? preferences
      const adminGroupState = buildAdminGroupStateWithAssignmentKpiVisibility(
        latestPreferences?.admin_group_state ?? null,
        hidden,
      )
      return updateMyPreferences({ admin_group_state: adminGroupState })
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['users', 'preferences'], updated)
      setOptimisticKpisHidden(null)
    },
    onError: () => {
      setOptimisticKpisHidden(null)
      toast.error('Unable to save KPI visibility preference. Please try again.')
    },
  })

  const setRouteSearch = useCallback(
    (
      updater: (prev: AssignmentRouteSearch) => AssignmentRouteSearch,
      options?: { replace?: boolean },
    ) => {
      void router.navigate({
        to: location.pathname,
        search: (prev: AssignmentRouteSearch) => ({
          ...updater(prev),
          view: 'evaluation_assignment',
        }),
        replace: options?.replace ?? false,
      } as unknown as {
        to: string
        search: (prev: AssignmentRouteSearch) => AssignmentRouteSearch
        replace?: boolean
      })
    },
    [location.pathname, router],
  )

  useEffect(() => {
    setPeriodSearchInput(periodSearchTerm)
  }, [periodSearchTerm])

  useEffect(() => {
    const nextValue = debouncedPeriodSearchInput.trim()
    if (nextValue === periodSearchTerm) {
      return
    }
    setRouteSearch(
      (prev) => ({
        ...prev,
        assignmentSearch: nextValue || undefined,
        assignmentPage: '1',
      }),
      { replace: true },
    )
  }, [debouncedPeriodSearchInput, periodSearchTerm, setRouteSearch])

  const selectedPeriodSchoolYearId =
    periodSchoolYearFilter === 'all' ? undefined : Number(periodSchoolYearFilter)

  const { periodsQuery, periodMetaQuery, createPeriod, isSaving } = useEvaluationAssignments({
    state: periodStatusFilter,
    role: periodRoleFilter,
    schoolYearId: selectedPeriodSchoolYearId,
    templateId: periodTemplateFilter,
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
  const assignmentKpiSummary = useMemo<PeriodListSummary>(
    () => periodsQuery.data?.summary ?? defaultPeriodKpiSummary(),
    [periodsQuery.data?.summary],
  )
  const assignmentKpisHidden = optimisticKpisHidden ?? readAssignmentKpisHidden(preferences)

  useEffect(() => {
    if (periodPage !== safePeriodPage) {
      setRouteSearch(
        (prev) => ({
          ...prev,
          assignmentPage: String(safePeriodPage),
        }),
        { replace: true },
      )
    }
  }, [periodPage, safePeriodPage, setRouteSearch])

  const termsQuery = useAcademicTerms()
  const modalitiesQuery = useAcademicModalities()
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()
  const usageQuery = useTemplateUsage(usageTemplateId)

  const templateAvailability = useMemo(
    () => deriveSchedulingTemplateAvailability(schedulingTemplatesQuery.data ?? []),
    [schedulingTemplatesQuery.data],
  )
  const {
    sharedTemplates,
    studentTemplates,
    departmentHeadTemplates,
    hasAnyEligibleTemplates,
    hasSharedTemplates,
    hasSeparateTemplates,
  } = templateAvailability
  const showGenericTemplateRecovery = schedulingTemplatesQuery.isSuccess && !hasAnyEligibleTemplates
  const defaultTemplateMode = resolveInitialTemplateMode(hasSeparateTemplates, hasSharedTemplates)
  const selectedTemplateModeNotice = useMemo(() => {
    if (!schedulingTemplatesQuery.isSuccess || showGenericTemplateRecovery) {
      return null
    }
    return getTemplateAvailabilityNotice(formState.templateMode, templateAvailability)
  }, [
    formState.templateMode,
    schedulingTemplatesQuery.isSuccess,
    showGenericTemplateRecovery,
    templateAvailability,
  ])

  const schoolYears = useMemo(() => termsQuery.data ?? [], [termsQuery.data])
  const modalities = useMemo(() => modalitiesQuery.data ?? [], [modalitiesQuery.data])
  const selectedYear = schoolYears.find((year) => String(year.id) === formState.schoolYearId)
  const termOptions = selectedYear?.terms ?? []
  const selectedTerm = termOptions.find((term) => String(term.id) === formState.termId)
  const selectedModality = modalities.find(
    (modality) => String(modality.id) === formState.modalityId,
  )
  const currentTemplateFilter = schedulingTemplatesQuery.data?.find(
    (template) => template.id === periodTemplateFilter,
  )

  const minStartInputValue = useMemo(() => formatDateTimeForPstInput(new Date()), [])
  const minStartDate = minStartInputValue.slice(0, 10)
  const minStartTime = minStartInputValue.slice(11, 16)
  const startInputParts = splitDateTimeInput(formState.startAt)
  const endInputParts = splitDateTimeInput(formState.endAt)

  const periodSchoolYearFilterOptions = useMemo<
    Array<{ value: PeriodSchoolYearFilter; label: string }>
  >(
    () => [
      { value: 'all', label: 'All school years' },
      ...schoolYears.map((year) => ({ value: String(year.id) as `${number}`, label: year.label })),
    ],
    [schoolYears],
  )

  const hasActiveTableFilters =
    periodStatusFilter !== 'all' ||
    periodRoleFilter !== 'all' ||
    periodSchoolYearFilter !== 'all' ||
    periodTemplateFilter != null ||
    periodSearchInput.trim().length > 0

  const applyPeriodStatusFilter = useCallback(
    (nextStatus: PeriodStatusFilter) => {
      setRouteSearch(
        (prev) => ({
          ...prev,
          assignmentStatus: nextStatus === 'all' ? undefined : nextStatus,
          assignmentPage: '1',
        }),
        { replace: true },
      )
    },
    [setRouteSearch],
  )

  const handleKpiVisibilityChange = useCallback(
    (hidden: boolean) => {
      setOptimisticKpisHidden(hidden)
      saveKpiVisibilityPreference.mutate(hidden)
    },
    [saveKpiVisibilityPreference],
  )

  const clearPeriodFilters = () => {
    setPeriodSearchInput('')
    setRouteSearch(
      (prev) => ({
        ...prev,
        assignmentStatus: undefined,
        assignmentRole: undefined,
        assignmentSchoolYearId: undefined,
        assignmentTemplateId: undefined,
        assignmentSearch: undefined,
        assignmentPage: undefined,
      }),
      { replace: true },
    )
  }

  const openEvaluationTemplates = () => {
    void router.navigate({
      to: location.pathname,
      search: (prev: AssignmentRouteSearch) => ({
        ...prev,
        view: 'evaluation_form',
      }),
    } as unknown as {
      to: string
      search: (prev: AssignmentRouteSearch) => AssignmentRouteSearch
    })
  }

  const openAssignmentTemplateFilter = (templateId: number) => {
    setShowAssignmentComposer(false)
    setSummaryOpen(false)
    setRouteSearch(
      (prev) => ({
        ...prev,
        assignmentTemplateId: String(templateId),
        assignmentPage: '1',
      }),
      { replace: true },
    )
  }

  const resetComposer = () => {
    const initial = buildInitialFormState(
      defaultTemplateMode,
      periodMetaQuery.data?.default_notification_enabled ?? true,
    )
    setFormState(initial.formState)
    setNotifyParticipants(initial.notificationEnabled)
    setUsageTemplateId(null)
    setFormError(null)
    setSummaryError(null)
    setSummarySnapshot(null)
  }

  const openComposer = () => {
    resetComposer()
    setShowAssignmentComposer(true)
  }

  const updateForm = <K extends keyof AssignmentFormState>(
    field: K,
    value: AssignmentFormState[K],
  ) => {
    setFormError(null)
    setSummaryError(null)
    setFormState((prev) => {
      if (field === 'schoolYearId') {
        return {
          ...prev,
          schoolYearId: value as string,
          termId: '',
        }
      }
      if (field === 'templateMode') {
        return {
          ...prev,
          templateMode: value as TemplateMode,
          sharedTemplateId: '',
          studentTemplateId: '',
          departmentHeadTemplateId: '',
        }
      }
      return {
        ...prev,
        [field]: value,
      }
    })
  }

  const handleDateTimePartChange = (
    field: 'startAt' | 'endAt',
    part: 'date' | 'time',
    value: string,
  ) => {
    const current = splitDateTimeInput(formState[field])
    const nextDate = part === 'date' ? value : current.date
    const nextTime = part === 'time' ? value : current.time
    updateForm(field, mergeDateTimeInput(nextDate, nextTime))
  }

  const resolveSelectedTemplates = (): ReviewTemplateRow[] => {
    if (formState.templateMode === 'shared') {
      const template = sharedTemplates.find(
        (item) => item.id === Number(formState.sharedTemplateId),
      )
      if (!template) {
        return []
      }
      return [
        {
          id: `shared-${template.id}`,
          templateId: template.id,
          templateName: template.name,
          intendedEvaluator: template.intended_evaluator,
          audienceLabel: 'Shared',
        },
      ]
    }

    const studentTemplate = studentTemplates.find(
      (item) => item.id === Number(formState.studentTemplateId),
    )
    const departmentHeadTemplate = departmentHeadTemplates.find(
      (item) => item.id === Number(formState.departmentHeadTemplateId),
    )

    if (!studentTemplate || !departmentHeadTemplate) {
      return []
    }

    return [
      {
        id: `student-${studentTemplate.id}`,
        templateId: studentTemplate.id,
        templateName: studentTemplate.name,
        intendedEvaluator: studentTemplate.intended_evaluator,
        audienceLabel: 'Student',
      },
      {
        id: `department-head-${departmentHeadTemplate.id}`,
        templateId: departmentHeadTemplate.id,
        templateName: departmentHeadTemplate.name,
        intendedEvaluator: departmentHeadTemplate.intended_evaluator,
        audienceLabel: 'Department Head',
      },
    ]
  }

  const validateForm = (): string | null => {
    if (termsQuery.isLoading || modalitiesQuery.isLoading || schedulingTemplatesQuery.isLoading) {
      return 'Scheduling references are still loading. Please wait a moment and try again.'
    }
    if (termsQuery.isError || modalitiesQuery.isError || schedulingTemplatesQuery.isError) {
      return 'Unable to load the scheduling references. Retry before scheduling.'
    }
    if (showGenericTemplateRecovery) {
      return 'No eligible templates are available for scheduling.'
    }
    if (selectedTemplateModeNotice) {
      return selectedTemplateModeNotice.title
    }
    if (!formState.schoolYearId) {
      return 'Select a school year before scheduling.'
    }
    if (!formState.termId) {
      return 'Select a semester before scheduling.'
    }
    if (!formState.modalityId) {
      return 'Select a modality before scheduling.'
    }
    const start = parseInputAsPst(formState.startAt)
    const end = parseInputAsPst(formState.endAt)
    if (!start || !end) {
      return 'Enter both start and end date-times.'
    }
    if (end.getTime() <= start.getTime()) {
      return 'End date must be later than the start date.'
    }
    const now = Date.now()
    if (start.getTime() <= now) {
      return 'Start date must be in the future.'
    }
    const minWindowDays = periodMetaQuery.data?.min_window_days ?? 3
    const maxWindowDays = periodMetaQuery.data?.max_window_days ?? 45
    const maxStartLeadDays = periodMetaQuery.data?.max_start_lead_days ?? 365
    const durationDays = (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)
    const leadDays = (start.getTime() - now) / (24 * 60 * 60 * 1000)
    if (durationDays < minWindowDays) {
      return `Evaluation windows must run for at least ${minWindowDays} days.`
    }
    if (durationDays > maxWindowDays) {
      return `Evaluation windows cannot exceed ${maxWindowDays} days.`
    }
    if (leadDays > maxStartLeadDays) {
      return `Evaluation windows cannot start more than ${maxStartLeadDays} days in advance.`
    }
    if (formState.templateMode === 'shared' && !formState.sharedTemplateId) {
      return 'Select a shared template before scheduling.'
    }
    if (formState.templateMode === 'separate') {
      if (!formState.studentTemplateId) {
        return 'Select a student template before scheduling.'
      }
      if (!formState.departmentHeadTemplateId) {
        return 'Select a department-head template before scheduling.'
      }
    }
    if (resolveSelectedTemplates().length === 0) {
      return 'Selected templates are no longer eligible. Refresh the page and try again.'
    }
    return null
  }

  const handleReviewAssignment = () => {
    const validationMessage = validateForm()
    if (validationMessage) {
      setFormError(validationMessage)
      toast.error(validationMessage)
      return
    }

    if (!selectedYear || !selectedTerm || !selectedModality) {
      setFormError('The selected academic references could not be resolved.')
      return
    }

    setSummarySnapshot({
      schoolYearLabel: selectedYear.label,
      semesterLabel: selectedTerm.label,
      modalityLabel: selectedModality.label,
      assessmentLabel: formatAssessmentLabel(formState.assessmentPeriod),
      startAt: parseInputAsPst(formState.startAt)?.toISOString() ?? '',
      endAt: parseInputAsPst(formState.endAt)?.toISOString() ?? '',
      notificationEnabled: notifyParticipants,
      templateMode: formState.templateMode,
      assignments: resolveSelectedTemplates(),
    })
    setSummaryError(null)
    setSummaryOpen(true)
  }

  const submitPeriodSchedule = async () => {
    const startAt = parseInputAsPst(formState.startAt)
    const endAt = parseInputAsPst(formState.endAt)

    if (!startAt || !endAt) {
      setSummaryError('The schedule window could not be parsed. Please review the inputs again.')
      return
    }

    let templateSetup: AssignmentTemplateSetupInput
    if (formState.templateMode === 'shared') {
      templateSetup = {
        mode: 'shared',
        shared_template_id: Number(formState.sharedTemplateId),
      }
    } else {
      templateSetup = {
        mode: 'separate',
        student_template_id: Number(formState.studentTemplateId),
        department_head_template_id: Number(formState.departmentHeadTemplateId),
      }
    }

    try {
      await createPeriod({
        school_year_id: Number(formState.schoolYearId),
        term_id: Number(formState.termId),
        modality_id: Number(formState.modalityId),
        assessment_period: formState.assessmentPeriod,
        start_at: startAt.toISOString(),
        end_at: endAt.toISOString(),
        notification_enabled: notifyParticipants,
        confirmation_phrase: SUMMARY_CONFIRM_PHRASE,
        template_setup: templateSetup,
      })
      toast.success('Evaluation assignment scheduled.')
      setSummaryOpen(false)
      setShowAssignmentComposer(false)
      resetComposer()
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to schedule the assignment. Please try again.'
      setSummaryError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:createPeriod',
      })
    }
  }

  const selectedTemplateIdForUsage =
    formState.templateMode === 'shared'
      ? Number(formState.sharedTemplateId || '0') || null
      : Number(formState.studentTemplateId || formState.departmentHeadTemplateId || '0') || null

  useEffect(() => {
    setUsageTemplateId(selectedTemplateIdForUsage)
  }, [selectedTemplateIdForUsage])

  const scheduleError =
    formError && /(date|window|start|end|time)/i.test(formError) ? formError : null
  const generalFormError = formError && !scheduleError ? formError : null

  const handlePeriodSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextValue = periodSearchInput.trim()
    setRouteSearch(
      (prev) => ({
        ...prev,
        assignmentSearch: nextValue || undefined,
        assignmentPage: '1',
      }),
      { replace: true },
    )
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluations Management"
        title="Evaluation Assignment"
        description="Schedule one-off evaluation windows, review template usage, and keep the workspace synced with live backend data."
        actions={
          <>
            <Button onClick={openComposer}>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              New Assignment
            </Button>
            {!assignmentKpisHidden ? (
              <KpiVisibilityToggleButton
                hidden={assignmentKpisHidden}
                isPending={saveKpiVisibilityPreference.isPending}
                onToggle={handleKpiVisibilityChange}
                className="h-8 px-3 text-xs"
                variant="ghost"
              />
            ) : null}
          </>
        }
      >
        {assignmentKpisHidden ? (
          <KpiHiddenInlineNotice
            onShow={() => handleKpiVisibilityChange(false)}
            isPending={saveKpiVisibilityPreference.isPending}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-5">
            <AssignmentKpiCard
              label="Total Assignments"
              value={assignmentKpiSummary.total}
              icon={<FileText className="h-4 w-4" aria-hidden />}
              accentClass="bg-violet-500/45"
              iconClass="bg-violet-500/15 text-violet-700"
              onClick={() => applyPeriodStatusFilter('all')}
              ariaLabel="Show all assignment statuses"
            />
            <AssignmentKpiCard
              label="Scheduled"
              value={assignmentKpiSummary.scheduled}
              icon={<CalendarDays className="h-4 w-4" aria-hidden />}
              accentClass="bg-blue-500/45"
              iconClass="bg-blue-500/15 text-blue-700"
              onClick={() => applyPeriodStatusFilter('scheduled')}
              ariaLabel="Filter assignments by scheduled status"
            />
            <AssignmentKpiCard
              label="Active"
              value={assignmentKpiSummary.active}
              icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
              accentClass="bg-emerald-500/50"
              iconClass="bg-emerald-500/15 text-emerald-700"
              onClick={() => applyPeriodStatusFilter('active')}
              ariaLabel="Filter assignments by active status"
            />
            <AssignmentKpiCard
              label="Closed"
              value={assignmentKpiSummary.ended}
              icon={<Clock3 className="h-4 w-4" aria-hidden />}
              accentClass="bg-slate-500/50"
              iconClass="bg-slate-500/15 text-slate-700"
              onClick={() => applyPeriodStatusFilter('ended')}
              ariaLabel="Filter assignments by closed status"
            />
            <AssignmentKpiCard
              label="Archived"
              value={assignmentKpiSummary.archived}
              icon={<Archive className="h-4 w-4" aria-hidden />}
              accentClass="bg-amber-500/50"
              iconClass="bg-amber-500/15 text-amber-700"
              onClick={() => applyPeriodStatusFilter('archived')}
              ariaLabel="Filter assignments by archived status"
            />
          </div>
        )}
      </PageSectionIntro>

      {periodTemplateFilter != null ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-950 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-100">
          <div className="flex items-start gap-3">
            <CircleDot className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Filtered by template usage</p>
              <p className="text-blue-900/80 dark:text-blue-200/90">
                Showing assignments linked to{' '}
                <span className="font-medium">
                  {currentTemplateFilter?.name ?? `Template #${periodTemplateFilter}`}
                </span>
                .
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setRouteSearch(
                (prev) => ({
                  ...prev,
                  assignmentTemplateId: undefined,
                  assignmentPage: '1',
                }),
                { replace: true },
              )
            }
          >
            Clear template filter
          </Button>
        </div>
      ) : null}

      <FiltersToolbar
        search={
          <form onSubmit={handlePeriodSearchSubmit} className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={periodSearchInput}
              onChange={(event) => setPeriodSearchInput(event.target.value)}
              placeholder="Search school year, semester, modality, template..."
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
                  setRouteSearch(
                    (prev) => ({
                      ...prev,
                      assignmentSearch: undefined,
                      assignmentPage: '1',
                    }),
                    { replace: true },
                  )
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
                onValueChange={applyPeriodStatusFilter}
                triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                matchTriggerWidth
              />
            </div>
            <div className="w-full sm:w-[200px]">
              <StatusFilterDropdown
                value={periodRoleFilter}
                options={PERIOD_ROLE_OPTIONS}
                allValue="all"
                onValueChange={(value) =>
                  setRouteSearch(
                    (prev) => ({
                      ...prev,
                      assignmentRole: value === 'all' ? undefined : value,
                      assignmentPage: '1',
                    }),
                    { replace: true },
                  )
                }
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
                onValueChange={(value) =>
                  setRouteSearch(
                    (prev) => ({
                      ...prev,
                      assignmentSchoolYearId: value === 'all' ? undefined : value,
                      assignmentPage: '1',
                    }),
                    { replace: true },
                  )
                }
                triggerPlaceholder="Filter by School Year"
                allOptionLabel="All school years"
                ariaLabel="Filter by School Year"
                triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                matchTriggerWidth
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-11 w-11 shrink-0"
              onClick={clearPeriodFilters}
              disabled={!hasActiveTableFilters}
              aria-label="Reset filters"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
            </Button>
          </>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
        <AssignmentTable
          periods={periodsQuery.data?.data ?? []}
          isLoading={periodsQuery.isLoading && !periodsQuery.data}
          isError={periodsQuery.isError && !periodsQuery.data}
          hasActiveFilters={hasActiveTableFilters}
          onRetry={() => periodsQuery.refetch()}
          onClearFilters={clearPeriodFilters}
        />
        {periodsPagination ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={{
                page: safePeriodPage,
                pageSize: periodsPagination.page_size,
                totalItems: periodTotalItems,
                totalPages: periodTotalPages,
              }}
              onPageChange={(nextPage) =>
                setRouteSearch(
                  (prev) => ({
                    ...prev,
                    assignmentPage: String(nextPage),
                  }),
                  { replace: true },
                )
              }
              onPageSizeChange={(nextPageSize) =>
                setRouteSearch(
                  (prev) => ({
                    ...prev,
                    assignmentPageSize: String(nextPageSize),
                    assignmentPage: '1',
                  }),
                  { replace: true },
                )
              }
              pageSizeOptions={PERIOD_PAGE_SIZE_OPTIONS}
              isUpdating={showPeriodsUpdating}
            />
          </div>
        ) : null}
      </div>

      <Dialog
        open={showAssignmentComposer}
        onOpenChange={(open) => {
          setShowAssignmentComposer(open)
          if (!open) {
            setSummaryOpen(false)
            setFormError(null)
            setSummaryError(null)
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="w-[min(92vw,920px)] !max-w-[920px] gap-0 overflow-hidden rounded-2xl p-0 shadow-2xl"
        >
          <div className="flex max-h-[90vh] flex-col">
            <DialogHeader className="border-b border-border bg-background px-6 py-4 text-left">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <DialogTitle className="text-2xl font-semibold text-foreground">
                    Schedule one-off assignment
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-sm text-muted-foreground">
                    Configure one future Midterm or Final window and confirm it with{' '}
                    {SUMMARY_CONFIRM_PHRASE}.
                  </DialogDescription>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  onClick={() => setShowAssignmentComposer(false)}
                  aria-label="Close assignment modal"
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              <div className="space-y-6">
                {showGenericTemplateRecovery ? (
                  <TemplateAvailabilityNotice onOpenTemplates={openEvaluationTemplates} />
                ) : (
                  <>
                    <section className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <CircleDot className="size-3" aria-hidden="true" />
                        </span>
                        <h3 className="text-lg font-semibold text-foreground">Academic slice</h3>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="school-year" className="text-sm font-medium">
                            School year
                          </Label>
                          <select
                            id="school-year"
                            className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="term-id" className="text-sm font-medium">
                            Semester
                          </Label>
                          <select
                            id="term-id"
                            className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            value={formState.termId}
                            onChange={(event) => updateForm('termId', event.target.value)}
                            disabled={!selectedYear}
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
                          <select
                            id="modality-id"
                            className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="assessment-period" className="text-sm font-medium">
                            Assessment period
                          </Label>
                          <select
                            id="assessment-period"
                            className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            value={formState.assessmentPeriod}
                            onChange={(event) =>
                              updateForm(
                                'assessmentPeriod',
                                event.target.value as AssignmentAssessmentPeriod,
                              )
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
                        <h3 className="text-lg font-semibold text-foreground">Schedule window</h3>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <p className="text-sm font-semibold text-foreground/90">
                            Start date & time
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="relative">
                              <Input
                                id="start-date"
                                type="date"
                                aria-label="Start date"
                                value={startInputParts.date}
                                min={minStartDate}
                                className={cn(
                                  'h-11 pr-10',
                                  scheduleError &&
                                    'border-destructive focus-visible:ring-destructive',
                                )}
                                onChange={(event) =>
                                  handleDateTimePartChange('startAt', 'date', event.target.value)
                                }
                              />
                              <CalendarDays className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            </div>
                            <div className="relative">
                              <Input
                                id="start-time"
                                type="time"
                                aria-label="Start time"
                                value={startInputParts.time}
                                min={
                                  startInputParts.date === minStartDate ? minStartTime : undefined
                                }
                                className={cn(
                                  'h-11 pr-10',
                                  scheduleError &&
                                    'border-destructive focus-visible:ring-destructive',
                                )}
                                onChange={(event) =>
                                  handleDateTimePartChange('startAt', 'time', event.target.value)
                                }
                              />
                              <Clock3 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            </div>
                          </div>
                          <p
                            className={cn(
                              'min-h-5 text-xs',
                              scheduleError ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            {scheduleError ||
                              'Times are preserved and reviewed in Philippines Standard Time.'}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-sm font-semibold text-foreground/90">
                            End date & time
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="relative">
                              <Input
                                id="end-date"
                                type="date"
                                aria-label="End date"
                                value={endInputParts.date}
                                min={startInputParts.date || minStartDate}
                                className={cn(
                                  'h-11 pr-10',
                                  scheduleError &&
                                    'border-destructive focus-visible:ring-destructive',
                                )}
                                onChange={(event) =>
                                  handleDateTimePartChange('endAt', 'date', event.target.value)
                                }
                              />
                              <CalendarDays className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            </div>
                            <div className="relative">
                              <Input
                                id="end-time"
                                type="time"
                                aria-label="End time"
                                value={endInputParts.time}
                                min={
                                  endInputParts.date && endInputParts.date === startInputParts.date
                                    ? startInputParts.time || undefined
                                    : undefined
                                }
                                className={cn(
                                  'h-11 pr-10',
                                  scheduleError &&
                                    'border-destructive focus-visible:ring-destructive',
                                )}
                                onChange={(event) =>
                                  handleDateTimePartChange('endAt', 'time', event.target.value)
                                }
                              />
                              <Clock3 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                            </div>
                          </div>
                          <p className="min-h-5 text-xs text-muted-foreground">
                            Boundary-touching windows are allowed; overlapping windows are rejected.
                          </p>
                        </div>
                      </div>
                    </section>

                    <section className="space-y-3 border-t border-border pt-5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <CircleDot className="size-3" aria-hidden="true" />
                        </span>
                        <h3 className="text-lg font-semibold text-foreground">Template setup</h3>
                      </div>
                      {schedulingTemplatesQuery.isLoading ? (
                        <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                          Loading eligible templates for scheduling.
                        </div>
                      ) : schedulingTemplatesQuery.isError ? (
                        <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                          Unable to load eligible templates right now.
                        </div>
                      ) : (
                        <>
                          <TemplateModeSelector
                            value={formState.templateMode}
                            hasSeparateTemplates={hasSeparateTemplates}
                            hasSharedTemplates={hasSharedTemplates}
                            onChange={(value) => updateForm('templateMode', value)}
                          />

                          {formState.templateMode === 'shared' ? (
                            hasSharedTemplates ? (
                              <TemplateSelect
                                id="shared-template"
                                label="Shared template"
                                value={formState.sharedTemplateId}
                                templates={sharedTemplates}
                                onChange={(value) => updateForm('sharedTemplateId', value)}
                                placeholder="Select a shared template"
                              />
                            ) : (
                              <TemplateAvailabilityNotice
                                onOpenTemplates={openEvaluationTemplates}
                                title={
                                  selectedTemplateModeNotice?.title ??
                                  'Shared mode needs one eligible shared template.'
                                }
                                description={
                                  selectedTemplateModeNotice?.description ??
                                  'Create or activate a shared Evaluation Form template, then return here to schedule with shared mode.'
                                }
                              />
                            )
                          ) : hasSeparateTemplates ? (
                            <div className="grid gap-3 md:grid-cols-2">
                              <TemplateSelect
                                id="student-template"
                                label="Student template"
                                value={formState.studentTemplateId}
                                templates={studentTemplates}
                                onChange={(value) => updateForm('studentTemplateId', value)}
                                placeholder="Select a student template"
                              />
                              <TemplateSelect
                                id="department-head-template"
                                label="Department Head template"
                                value={formState.departmentHeadTemplateId}
                                templates={departmentHeadTemplates}
                                onChange={(value) => updateForm('departmentHeadTemplateId', value)}
                                placeholder="Select a department-head template"
                              />
                            </div>
                          ) : (
                            <TemplateAvailabilityNotice
                              onOpenTemplates={openEvaluationTemplates}
                              title={
                                selectedTemplateModeNotice?.title ??
                                'Separate mode needs one eligible student template and one eligible department-head template.'
                              }
                              description={
                                selectedTemplateModeNotice?.description ??
                                'Create or activate the missing role-specific Evaluation Form templates, then return here to schedule in separate mode.'
                              }
                            />
                          )}
                        </>
                      )}
                    </section>

                    <section className="rounded-2xl border border-border bg-muted/20 p-4">
                      <label className="flex items-start gap-3">
                        <Checkbox
                          className="mt-1"
                          checked={notifyParticipants}
                          onChange={(event) => setNotifyParticipants(event.target.checked)}
                          aria-label="Notify participants"
                        />
                        <span>
                          <span className="block text-sm font-medium text-foreground">
                            Notify participants
                          </span>
                          <span className="mt-1 block text-sm text-muted-foreground">
                            Keep the notification preference on the scheduled assignment. Lifecycle
                            jobs are out of scope for this slice, but the saved preference is live.
                          </span>
                        </span>
                      </label>
                    </section>

                    <TemplateUsageSummary
                      usage={usageQuery.data}
                      isLoading={usageQuery.isLoading}
                      onOpenAssignment={openAssignmentTemplateFilter}
                    />

                    {generalFormError ? (
                      <div
                        role="alert"
                        className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                      >
                        {generalFormError}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            <div className="border-t border-border bg-background px-6 py-4">
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Button
                  variant="secondary"
                  className="w-full sm:w-auto"
                  onClick={() => setShowAssignmentComposer(false)}
                >
                  Cancel
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  onClick={handleReviewAssignment}
                  disabled={
                    showGenericTemplateRecovery ||
                    Boolean(selectedTemplateModeNotice) ||
                    schedulingTemplatesQuery.isLoading ||
                    isSaving
                  }
                >
                  {isSaving ? (
                    <span className="inline-flex items-center">
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                      Scheduling...
                    </span>
                  ) : (
                    'Review schedule'
                  )}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <SummaryDialog
        open={summaryOpen}
        snapshot={summarySnapshot}
        errorMessage={summaryError}
        isSubmitting={isSaving}
        onOpenChange={setSummaryOpen}
        onConfirm={submitPeriodSchedule}
      />
    </section>
  )
}
