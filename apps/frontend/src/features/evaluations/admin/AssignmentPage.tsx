import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { isAxiosError } from 'axios'
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'

import type { SchoolYearRecord, SchoolYearTermSemester } from '@/api/academic'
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
import { UnsavedChangesDialog } from '@/components/common/UnsavedChangesDialog'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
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
  type AssignmentTemplateDisplayRow,
  buildAssignmentTermLabel,
  getAssignmentTemplateRows,
  type AssignmentAssessmentPeriod,
  type AssignmentTemplateSetupInput,
  type AssignmentValidationInput,
  type RecurringAssignmentPlanCreateInput,
  type RecurringAssignmentPlanSemester,
  type RecurringAssignmentPlanSlotInput,
  useEvaluationAssignmentBatches,
  useEvaluationAssignmentDetail,
  type EvaluatorRole,
  type PeriodRead,
  type PeriodListSummary,
  type PeriodSummary,
  type PeriodState,
  type TemplateUsage,
  useEvaluationAssignments,
  useTemplateUsage,
} from '@/features/evaluations/admin/assignment-backend-disabled'
import {
  formatTimeFor12HourDisplay,
  formatTimeInputLabel,
  getTimePickerParts,
  normalizeTimeInputValue,
  parseTimeInputValue,
  toCanonicalTimeFrom12HourParts,
  type TimePickerPeriod,
} from '@/features/evaluations/admin/assignment-time-utils'
import {
  useAcademicModalities,
  useAcademicTerms,
  useSchoolYearCreateValidation,
  useSchoolYearManager,
  useSchoolYearTermsEditState,
} from '@/hooks/useAcademicReferences'
import { useAssignmentSchedulingTemplates } from '@/hooks/useEvaluationTemplates'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { useIsMobile } from '@/hooks/use-mobile'
import { useNavigationGuard } from '@/hooks/use-navigation-guard'
import { cn } from '@/lib/utils'
import { logger } from '@/lib/logger'

const SUMMARY_CONFIRM_PHRASE = 'SCHEDULE'
const RECURRING_SUMMARY_CONFIRM_PHRASE = 'SCHEDULE MULTIPLE'
const ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE = 'Archive Assignment'
const PERIOD_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const SCHOOL_YEAR_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]
const DEFAULT_SCHOOL_YEAR_MANAGER_STATUS: SchoolYearManagerStatusFilter = 'all'
const DEFAULT_SCHOOL_YEAR_MANAGER_PAGE = 1
const DEFAULT_SCHOOL_YEAR_MANAGER_PAGE_SIZE = 5
const ASSIGNMENT_TABLE_ROW_SKELETON_COUNT = 5
const SCHOOL_YEAR_TABLE_ROW_SKELETON_COUNT = 4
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

const MANILA_YEAR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: MANILA_TIME_ZONE,
  year: 'numeric',
})

const ASSESSMENT_PERIOD_OPTIONS: Array<{
  value: AssignmentAssessmentPeriod
  label: string
}> = [
  { value: 'midterm', label: 'Midterm' },
  { value: 'final', label: 'Final' },
]

type TemplateMode = 'shared' | 'separate'
type TemplateWizardMode = 'create' | 'import'
type AssignmentMutationMode = 'create' | 'edit'
type AssignmentPlannerMode = 'one_off' | 'recurring'
type AssignmentDetailAction = 'archive' | 'restore'
type PeriodStatusFilter = 'all' | PeriodState
type PeriodRoleFilter = 'all' | EvaluatorRole
type PeriodSchoolYearFilter = 'all' | `${number}`
type SchoolYearManagerStatusFilter = 'active' | 'inactive' | 'all'
type ComposerSection = 'academic' | 'schedule' | 'template'
type ComposerPickerSurface = string | null

type AssignmentRouteSearch = {
  view?: string
  templateMode?: 'create' | 'edit' | 'import'
  templateId?: string
  assignmentStatus?: PeriodStatusFilter
  assignmentRole?: PeriodRoleFilter
  assignmentSchoolYearId?: string
  assignmentTemplateId?: string
  assignmentSearch?: string
  assignmentPage?: string
  assignmentPageSize?: string
  schoolYearStatus?: SchoolYearManagerStatusFilter
  schoolYearSearch?: string
  schoolYearPage?: string
  schoolYearPageSize?: string
}

type AssignmentFormState = {
  schoolYearId: string
  termId: string
  modalityId: string
  academicYearCount: string
  assessmentPeriod: AssignmentAssessmentPeriod
  startAt: string
  endAt: string
  templateMode: TemplateMode | null
  sharedTemplateId: string
  studentTemplateId: string
  departmentHeadTemplateId: string
}

type RecurringSlotFormState = {
  id: RecurringSlotId
  semester: RecurringAssignmentPlanSemester
  assessmentPeriod: AssignmentAssessmentPeriod
  enabled: boolean
  startAt: string
  endAt: string
}

type RecurringSlotId =
  | 'first_midterm'
  | 'first_final'
  | 'second_midterm'
  | 'second_final'
  | 'summer_midterm'
  | 'summer_final'

type StructuralAssignmentField = 'schoolYearId' | 'termId' | 'modalityId' | 'assessmentPeriod'
type ComposerDraftState = {
  plannerMode: AssignmentPlannerMode
  formState: AssignmentFormState
  recurringSlots: RecurringSlotFormState[]
  notificationEnabled: boolean
  startTimeDraft: string
  endTimeDraft: string
}
type EditingAssignmentContext = {
  id: number
  version: number
}
type PendingComposerExit =
  | { type: 'close' }
  | { type: 'assignmentFilter'; templateId: number }
  | { type: 'templateWizard'; mode: TemplateWizardMode }

type ReviewTemplateRow = AssignmentTemplateDisplayRow
type AssignmentReviewSnapshot = {
  kind: 'single'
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

type RecurringSlotReviewSnapshot = {
  id: RecurringSlotId
  label: string
  assessmentLabel: string
  startAt: string
  endAt: string
}

type RecurringPlanReviewSnapshot = {
  kind: 'recurring'
  startSchoolYearLabel: string
  modalityLabel: string
  academicYearCount: number
  coveredSpanLabel: string
  notificationEnabled: boolean
  template: ReviewTemplateRow
  autoCreatedSchoolYears: Array<{ label: string }>
  slots: RecurringSlotReviewSnapshot[]
}

type ReviewSnapshot = AssignmentReviewSnapshot | RecurringPlanReviewSnapshot
type RecurringSlotErrorState = Record<RecurringSlotId, string | null>
type AnchoredScheduleAvailability = {
  expectedYear: number | null
  anchorMessage: string | null
  isUnavailable: boolean
  unavailableMessage: string | null
  shortUnavailableReason: string | null
}
type RecurringSlotAvailabilityState = Record<RecurringSlotId, AnchoredScheduleAvailability>
type OneOffSemesterAvailabilityState = Record<SchoolYearTermSemester, AnchoredScheduleAvailability>
type RecurringStartYearEligibility = {
  isEligible: boolean
  availableSlotIds: RecurringSlotId[]
  blockedReason: string | null
}
type PlannerWindowRange = {
  periodId: number
  semester: RecurringAssignmentPlanSemester
  assessmentPeriod: AssignmentAssessmentPeriod
  startAt: string
  endAt: string
  startDate: string
  endDate: string
}
type RecurringCoverageState = {
  hasCoreCoverage: boolean
  allowsSingleSlotGapFill: boolean
  missingYearLabels: string[]
}
type OneOffTermAvailability = {
  isUnavailable: boolean
  unavailableMessage: string | null
  shortUnavailableReason: string | null
  availableAssessmentPeriods: AssignmentAssessmentPeriod[]
}

type ComposerSectionErrors = Record<ComposerSection, string | null>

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

const SCHOOL_YEAR_STATUS_OPTIONS: Array<{
  value: SchoolYearManagerStatusFilter
  label: string
}> = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All' },
]

const SCHOOL_YEAR_TERM_OPTIONS: Array<{
  value: SchoolYearTermSemester
  label: string
}> = [
  { value: '1st Semester', label: '1st Semester' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: 'Summer', label: 'Summer' },
]

const DEFAULT_CREATE_SCHOOL_YEAR_TERMS = SCHOOL_YEAR_TERM_OPTIONS.map((option) => option.value)
const SCHOOL_YEAR_TERM_ORDER = new Map(
  DEFAULT_CREATE_SCHOOL_YEAR_TERMS.map((term, index) => [term, index]),
)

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

const PLANNER_MODE_OPTIONS: Array<{
  value: AssignmentPlannerMode
  label: string
  description: string
}> = [
  {
    value: 'one_off',
    label: 'One-off assignment',
    description: 'Single schedule',
  },
  {
    value: 'recurring',
    label: 'Multi-year schedule',
    description: 'Fixed slots across years',
  },
]

const RECURRING_SLOT_DEFINITIONS: Array<{
  id: RecurringSlotId
  semester: RecurringAssignmentPlanSemester
  assessmentPeriod: AssignmentAssessmentPeriod
  label: string
}> = [
  {
    id: 'first_midterm',
    semester: '1st Semester',
    assessmentPeriod: 'midterm',
    label: '1st Semester - Midterm',
  },
  {
    id: 'first_final',
    semester: '1st Semester',
    assessmentPeriod: 'final',
    label: '1st Semester - Final',
  },
  {
    id: 'second_midterm',
    semester: '2nd Semester',
    assessmentPeriod: 'midterm',
    label: '2nd Semester - Midterm',
  },
  {
    id: 'second_final',
    semester: '2nd Semester',
    assessmentPeriod: 'final',
    label: '2nd Semester - Final',
  },
  {
    id: 'summer_midterm',
    semester: 'Summer',
    assessmentPeriod: 'midterm',
    label: 'Summer - Midterm',
  },
  {
    id: 'summer_final',
    semester: 'Summer',
    assessmentPeriod: 'final',
    label: 'Summer - Final',
  },
]

function getRecurringSlotId(
  semester: RecurringAssignmentPlanSemester,
  assessmentPeriod: AssignmentAssessmentPeriod,
): RecurringSlotId {
  const match = RECURRING_SLOT_DEFINITIONS.find(
    (slot) => slot.semester === semester && slot.assessmentPeriod === assessmentPeriod,
  )
  return match?.id ?? 'first_midterm'
}

const EMPTY_SECTION_ERRORS: ComposerSectionErrors = {
  academic: null,
  schedule: null,
  template: null,
}

const STRUCTURAL_ASSIGNMENT_FIELDS = new Set<StructuralAssignmentField>([
  'schoolYearId',
  'termId',
  'modalityId',
  'assessmentPeriod',
])

const ACADEMIC_ERROR_CODES = new Set([
  'ASSIGNMENT_ACADEMIC_SLICE_INVALID',
  'ASSIGNMENT_TERM_SCHOOL_YEAR_MISMATCH',
  'ASSIGNMENT_ACADEMIC_SLICE_FORBIDDEN',
  'ASSIGNMENT_MODALITY_INVALID',
  'ASSIGNMENT_ASSESSMENT_PERIOD_INVALID',
])

const TEMPLATE_ERROR_CODES = new Set([
  'ASSIGNMENT_SHARED_TEMPLATE_UNAVAILABLE',
  'ASSIGNMENT_SEPARATE_TEMPLATES_UNAVAILABLE',
  'ASSIGNMENT_TEMPLATE_NOT_FOUND',
  'ASSIGNMENT_TEMPLATE_FORBIDDEN',
  'ASSIGNMENT_TEMPLATE_INTENDED_EVALUATOR_MISMATCH',
  'ASSIGNMENT_TEMPLATE_NOT_ELIGIBLE',
])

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
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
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

function resolveSchoolYearManagerStatusFilter(value: unknown): SchoolYearManagerStatusFilter {
  return value === 'active' || value === 'inactive' || value === 'all' ? value : 'all'
}

function parsePositiveInt(value: unknown): number | undefined {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1) {
    return undefined
  }
  return parsed
}

function updateSchoolYearManagerSearchState(
  search: AssignmentRouteSearch,
  updates: Partial<
    Pick<
      AssignmentRouteSearch,
      'schoolYearStatus' | 'schoolYearSearch' | 'schoolYearPage' | 'schoolYearPageSize'
    >
  >,
): AssignmentRouteSearch {
  const next = { ...search }

  if ('schoolYearStatus' in updates) {
    if (updates.schoolYearStatus === undefined) {
      delete next.schoolYearStatus
    } else {
      next.schoolYearStatus = updates.schoolYearStatus
    }
  }

  if ('schoolYearSearch' in updates) {
    if (updates.schoolYearSearch === undefined) {
      delete next.schoolYearSearch
    } else {
      next.schoolYearSearch = updates.schoolYearSearch
    }
  }

  if ('schoolYearPage' in updates) {
    if (updates.schoolYearPage === undefined) {
      delete next.schoolYearPage
    } else {
      next.schoolYearPage = updates.schoolYearPage
    }
  }

  if ('schoolYearPageSize' in updates) {
    if (updates.schoolYearPageSize === undefined) {
      delete next.schoolYearPageSize
    } else {
      next.schoolYearPageSize = updates.schoolYearPageSize
    }
  }

  return next
}

function resetSchoolYearManagerSearchState(search: AssignmentRouteSearch): AssignmentRouteSearch {
  return updateSchoolYearManagerSearchState(search, {
    schoolYearStatus: undefined,
    schoolYearSearch: undefined,
    schoolYearPage: undefined,
    schoolYearPageSize: undefined,
  })
}

function getCurrentManilaYear(): number {
  return Number(MANILA_YEAR_FORMATTER.format(new Date()))
}

function isPastSchoolYearRecord(
  year: Pick<SchoolYearRecord, 'year_end'>,
  currentYear: number,
): boolean {
  return year.year_end < currentYear
}

function validateSchoolYearStartInput(value: string): string | null {
  const trimmed = value.trim()
  if (!/^\d{4}$/.test(trimmed)) {
    return 'Enter a valid four-digit starting year.'
  }

  if (Number(trimmed) < 1990) {
    return 'Enter a valid four-digit starting year.'
  }

  return null
}

function formatSchoolYearPreview(value: string): string | null {
  const trimmed = value.trim()
  if (!/^\d{4}$/.test(trimmed)) {
    return null
  }
  const startYear = Number(trimmed)
  return `AY ${startYear} - ${startYear + 1}`
}

function sortSchoolYearTerms(terms: SchoolYearTermSemester[]): SchoolYearTermSemester[] {
  return [...terms].sort(
    (left, right) =>
      (SCHOOL_YEAR_TERM_ORDER.get(left) ?? 0) - (SCHOOL_YEAR_TERM_ORDER.get(right) ?? 0),
  )
}

function validateSchoolYearTermsInput(terms: SchoolYearTermSemester[]): string | null {
  return terms.length === 0 ? 'Select at least one available term.' : null
}

type SchoolYearTermSelectionOption = {
  value: SchoolYearTermSemester
  label: string
  locked?: boolean
  lockedReason?: string | null
}

function SchoolYearPreviewCard({ preview }: { preview: string }) {
  return (
    <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
      <p className="text-xs font-medium text-muted-foreground">Academic year</p>
      <p className="mt-1 text-base font-semibold text-foreground">{preview}</p>
    </div>
  )
}

function SchoolYearTermsChecklist({
  options,
  selectedTerms,
  onCheckedChange,
}: {
  options: SchoolYearTermSelectionOption[]
  selectedTerms: SchoolYearTermSemester[]
  onCheckedChange: (term: SchoolYearTermSemester, checked: boolean) => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
      {options.map((option) => {
        const isSelected = selectedTerms.includes(option.value)
        const isLocked = Boolean(option.locked && isSelected)

        return (
          <label
            key={option.value}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-md px-1 py-1.5',
              isLocked && 'cursor-not-allowed',
            )}
          >
            <Checkbox
              className="mt-0.5"
              checked={isSelected}
              disabled={isLocked}
              onChange={(event) => onCheckedChange(option.value, event.target.checked)}
              aria-label={`Enable ${option.label}`}
            />
            <span className="min-w-0">
              <span className="text-sm font-medium text-foreground">{option.label}</span>
              {isLocked && option.lockedReason ? (
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {option.lockedReason}
                </span>
              ) : null}
            </span>
          </label>
        )
      })}
    </div>
  )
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
  return `${date}T${normalizeTimeInputValue(time || '00:00') || '00:00'}`
}

function parseCalendarDateValue(value: string): Date | undefined {
  if (!value) return undefined
  const [year, month, day] = value.split('-').map((segment) => Number(segment))
  if (
    [year, month, day].some((segment) => Number.isNaN(segment)) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return undefined
  }
  return new Date(year, month - 1, day)
}

function formatCalendarDateValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatCalendarDateLabel(value: string): string {
  const date = parseCalendarDateValue(value)
  if (!date) return value
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatCalendarRangeLabel(startValue: string, endValue: string): string {
  return `${formatCalendarDateLabel(startValue)} - ${formatCalendarDateLabel(endValue)}`
}

function resolveAnchorCalendarYear(
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester,
  schoolYear: Pick<SchoolYearRecord, 'year_start' | 'year_end'> | null | undefined,
): number | null {
  if (!schoolYear) {
    return null
  }
  return semester === '1st Semester' ? schoolYear.year_start : schoolYear.year_end
}

function buildAnchorRuleMessage(
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester,
  schoolYearLabel: string,
  expectedYear: number,
): string {
  return `${semester} dates for ${schoolYearLabel} must use calendar year ${expectedYear}.`
}

function validateAnchoredWindowYears({
  semester,
  schoolYear,
  startAt,
  endAt,
}: {
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester
  schoolYear: Pick<SchoolYearRecord, 'label' | 'year_start' | 'year_end'> | null | undefined
  startAt: Date | null
  endAt: Date | null
}): string | null {
  if (!schoolYear || !startAt || !endAt) {
    return null
  }
  const expectedYear = resolveAnchorCalendarYear(semester, schoolYear)
  if (expectedYear == null) {
    return null
  }
  if (startAt.getFullYear() === expectedYear && endAt.getFullYear() === expectedYear) {
    return null
  }
  return buildAnchorRuleMessage(semester, schoolYear.label, expectedYear)
}

function buildPastOnlyAnchoredSlotMessage(
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester,
  schoolYearLabel: string,
  expectedYear: number,
): string {
  return `${buildAnchorRuleMessage(semester, schoolYearLabel, expectedYear)} New schedules cannot start in the past, so this slot is unavailable for ${schoolYearLabel}.`
}

function buildAnchoredUnavailableSummary(expectedYear: number): string {
  return `Year ${expectedYear} has passed.`
}

function buildAcademicYearLabel(yearStart: number, yearEnd = yearStart + 1): string {
  return `AY ${yearStart} - ${yearEnd}`
}

function getRecurringCoveredYearStarts(startYear: number, additionalYears: number): number[] {
  return Array.from({ length: additionalYears + 1 }, (_value, index) => startYear + index)
}

function getRecurringSlotKey(
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester,
  assessmentPeriod: AssignmentAssessmentPeriod,
): string {
  return `${semester}::${assessmentPeriod}`
}

function getAnchorSliceBounds(
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester,
  schoolYear: Pick<SchoolYearRecord, 'year_start' | 'year_end'> | null | undefined,
): { expectedYear: number; startDate: Date; endDate: Date } | null {
  const expectedYear = resolveAnchorCalendarYear(semester, schoolYear)
  if (expectedYear == null) {
    return null
  }
  return {
    expectedYear,
    startDate: new Date(expectedYear, 0, 1),
    endDate: new Date(expectedYear, 11, 31),
  }
}

function clampCalendarDateToBounds(value: Date, minDate: Date, maxDate: Date): Date {
  if (value.getTime() < minDate.getTime()) {
    return minDate
  }
  if (value.getTime() > maxDate.getTime()) {
    return maxDate
  }
  return value
}

function resolveCalendarDefaultMonth({
  selectedDate,
  minDate,
  maxDate,
}: {
  selectedDate?: Date
  minDate?: Date
  maxDate?: Date
}): Date | undefined {
  if (!minDate || !maxDate) {
    return selectedDate ?? minDate ?? maxDate
  }
  if (selectedDate) {
    return clampCalendarDateToBounds(selectedDate, minDate, maxDate)
  }
  return minDate
}

function buildCalendarRangeMatcher(startDate: string, endDate: string) {
  const from = parseCalendarDateValue(startDate)
  const to = parseCalendarDateValue(endDate)
  if (!from || !to) {
    return null
  }
  return { from, to }
}

function calendarDateRangesOverlap(
  startDate: string,
  endDate: string,
  range: Pick<PlannerWindowRange, 'startDate' | 'endDate'>,
): boolean {
  if (!startDate || !endDate || !range.startDate || !range.endDate) {
    return false
  }
  return !(endDate < range.startDate || startDate > range.endDate)
}

function toPstCalendarDateValue(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return ''
  }
  return formatDateTimeForPstInput(parsed).slice(0, 10)
}

function buildDefaultAnchoredScheduleAvailability(): AnchoredScheduleAvailability {
  return {
    expectedYear: null,
    anchorMessage: null,
    isUnavailable: false,
    unavailableMessage: null,
    shortUnavailableReason: null,
  }
}

function resolveAnchoredScheduleAvailability({
  semester,
  schoolYear,
  minimumStartAt,
  minEndOffsetDays,
}: {
  semester: RecurringAssignmentPlanSemester | SchoolYearTermSemester
  schoolYear: Pick<SchoolYearRecord, 'label' | 'year_start' | 'year_end'> | null | undefined
  minimumStartAt: Date
  minEndOffsetDays: number
}): AnchoredScheduleAvailability {
  const expectedYear = resolveAnchorCalendarYear(semester, schoolYear)
  if (!schoolYear || expectedYear == null) {
    return {
      expectedYear: null,
      anchorMessage: null,
      isUnavailable: false,
      unavailableMessage: null,
      shortUnavailableReason: null,
    }
  }

  const latestValidStartDate = new Date(expectedYear, 11, 31)
  latestValidStartDate.setDate(latestValidStartDate.getDate() - minEndOffsetDays)
  const latestValidStartAt = parseInputAsPst(
    mergeDateTimeInput(formatCalendarDateValue(latestValidStartDate), '23:59'),
  )
  const isUnavailable =
    latestValidStartAt == null || minimumStartAt.getTime() > latestValidStartAt.getTime()
  const anchorMessage = buildAnchorRuleMessage(semester, schoolYear.label, expectedYear)

  return {
    expectedYear,
    anchorMessage,
    isUnavailable,
    unavailableMessage: isUnavailable
      ? buildPastOnlyAnchoredSlotMessage(semester, schoolYear.label, expectedYear)
      : null,
    shortUnavailableReason: isUnavailable ? buildAnchoredUnavailableSummary(expectedYear) : null,
  }
}

function resolveRecurringSlotAvailability({
  slot,
  schoolYear,
  minimumStartAt,
  minEndOffsetDays,
}: {
  slot: Pick<RecurringSlotFormState, 'id' | 'semester'>
  schoolYear: Pick<SchoolYearRecord, 'label' | 'year_start' | 'year_end'> | null | undefined
  minimumStartAt: Date
  minEndOffsetDays: number
}): RecurringSlotAvailabilityState[RecurringSlotId] {
  return resolveAnchoredScheduleAvailability({
    semester: slot.semester,
    schoolYear,
    minimumStartAt,
    minEndOffsetDays,
  })
}

function buildRecurringStartYearIneligibleMessage(
  schoolYearLabel: string,
  nextEligibleYearLabel: string | null,
  blockedReason: string | null = null,
): string {
  const nextStep = nextEligibleYearLabel
    ? `Choose ${nextEligibleYearLabel}, or use one-off mode for ${schoolYearLabel}.`
    : `Choose the next eligible year, or use one-off mode for ${schoolYearLabel}.`
  if (blockedReason) {
    return `${blockedReason} ${nextStep}`
  }
  return `${schoolYearLabel} can't be the first year for a multi-year schedule anymore. ${nextStep}`
}

function addDaysToCalendarDate(value: string, days: number): string {
  const date = parseCalendarDateValue(value)
  if (!date) return ''
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return formatCalendarDateValue(next)
}

function toTotalMinutes(value: string): number | null {
  const parsed = parseTimeInputValue(value)
  if (!parsed) return null
  return parsed.hour * 60 + parsed.minute
}

function isTimeValueAllowed(value: string, min?: string, max?: string): boolean {
  const target = toTotalMinutes(value)
  if (target == null) return false
  const minimum = min ? toTotalMinutes(min) : null
  const maximum = max ? toTotalMinutes(max) : null
  if (minimum != null && target < minimum) return false
  if (maximum != null && target > maximum) return false
  return true
}

function clampTimeValue(value: string, min?: string, max?: string, fallback?: string): string {
  const normalized = normalizeTimeInputValue(value)
  if (isTimeValueAllowed(normalized, min, max)) {
    return normalized
  }
  if (min && isTimeValueAllowed(min, min, max)) {
    return min
  }
  if (max && isTimeValueAllowed(max, min, max)) {
    return max
  }
  return fallback ?? normalized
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

type SchedulingDefaults = {
  serverNow: string
  minStartLeadHours: number
  defaultStartTime: string
  defaultEndTime: string
  minEndOffsetDays: number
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
        'Open Evaluation Form to import a shared template or create one manually, then return here to schedule with shared mode.',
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
        'Open Evaluation Form to import or create the missing role-specific templates, then return here to schedule in separate mode.',
    }
  }

  if (missingStudent) {
    return {
      title: 'Separate mode needs one eligible student template.',
      description:
        'Open Evaluation Form to import a student template or create one manually, then return here to schedule in separate mode.',
    }
  }

  return {
    title: 'Separate mode needs one eligible department-head template.',
    description:
      'Open Evaluation Form to import a department-head template or create one manually, then return here to schedule in separate mode.',
  }
}

function buildInitialFormState(
  defaultNotificationEnabled: boolean,
  defaults?: Pick<SchedulingDefaults, 'defaultStartTime' | 'defaultEndTime'>,
): ComposerDraftState {
  return {
    plannerMode: 'one_off' as const,
    formState: {
      schoolYearId: '',
      termId: '',
      modalityId: '',
      academicYearCount: '3',
      assessmentPeriod: 'midterm' as const,
      startAt: '',
      endAt: '',
      templateMode: null,
      sharedTemplateId: '',
      studentTemplateId: '',
      departmentHeadTemplateId: '',
    },
    recurringSlots: buildInitialRecurringSlots(),
    notificationEnabled: defaultNotificationEnabled,
    startTimeDraft: defaults?.defaultStartTime ?? '06:00',
    endTimeDraft: defaults?.defaultEndTime ?? '23:59',
  }
}

function buildEditFormState(period: PeriodRead) {
  const startAt = formatDateTimeForPstInput(new Date(period.start_at))
  const endAt = formatDateTimeForPstInput(new Date(period.end_at))
  const startParts = splitDateTimeInput(startAt)
  const endParts = splitDateTimeInput(endAt)

  return {
    plannerMode: 'one_off' as const,
    formState: {
      schoolYearId: String(period.school_year_id),
      termId: String(period.term_id),
      modalityId: String(period.modality_id),
      academicYearCount: '3',
      assessmentPeriod: period.assessment_period,
      startAt,
      endAt,
      templateMode: period.template_setup.mode,
      sharedTemplateId:
        period.template_setup.mode === 'shared'
          ? String(period.template_setup.shared_template.template_id)
          : '',
      studentTemplateId:
        period.template_setup.mode === 'separate'
          ? String(period.template_setup.student_template.template_id)
          : '',
      departmentHeadTemplateId:
        period.template_setup.mode === 'separate'
          ? String(period.template_setup.department_head_template.template_id)
          : '',
    },
    recurringSlots: buildInitialRecurringSlots(),
    notificationEnabled: period.notification_enabled,
    startTimeDraft: startParts.time || '06:00',
    endTimeDraft: endParts.time || '23:59',
  }
}

function buildInitialRecurringSlots(): RecurringSlotFormState[] {
  return RECURRING_SLOT_DEFINITIONS.map((slot) => ({
    id: slot.id,
    semester: slot.semester,
    assessmentPeriod: slot.assessmentPeriod,
    enabled: false,
    startAt: '',
    endAt: '',
  }))
}

function buildComposerDraftState(
  plannerMode: AssignmentPlannerMode,
  formState: AssignmentFormState,
  recurringSlots: RecurringSlotFormState[],
  notificationEnabled: boolean,
  startTimeDraft: string,
  endTimeDraft: string,
): ComposerDraftState {
  return {
    plannerMode,
    formState: { ...formState },
    recurringSlots: recurringSlots.map((slot) => ({ ...slot })),
    notificationEnabled,
    startTimeDraft,
    endTimeDraft,
  }
}

function serializeComposerDraftState(state: ComposerDraftState): string {
  return JSON.stringify(state)
}

function TemplateAvailabilityNotice({
  onOpenTemplates,
  title = 'No eligible templates are available for scheduling.',
  description = 'Open Evaluation Form to import a template or create one manually, then return here to schedule the assignment.',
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
            Open Evaluation Form
          </Button>
        </div>
      </div>
    </div>
  )
}

function TemplateRecoveryChoiceDialog({
  open,
  onOpenChange,
  onImport,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: () => void
  onCreate: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(92vw,30rem)] rounded-xl">
        <DialogHeader>
          <DialogTitle>Open Evaluation Form</DialogTitle>
          <DialogDescription>
            Choose how you want to prepare the template you need before returning to assignment
            scheduling.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="button" onClick={onImport}>
            Import form
          </Button>
          <Button type="button" variant="outline" onClick={onCreate}>
            Create template
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function TemplateModeSelector({
  value,
  hasSeparateTemplates,
  hasSharedTemplates,
  onChange,
}: {
  value: TemplateMode | null
  hasSeparateTemplates: boolean
  hasSharedTemplates: boolean
  onChange: (value: TemplateMode) => void
}) {
  return (
    <RadioGroup
      value={value ?? ''}
      onValueChange={(nextValue) => onChange(nextValue as TemplateMode)}
      className="grid gap-3 md:grid-cols-2"
    >
      {TEMPLATE_MODE_OPTIONS.map((option) => {
        const unavailable =
          option.value === 'separate' ? !hasSeparateTemplates : !hasSharedTemplates
        const disabled = unavailable
        const selected = value === option.value
        return (
          <label
            key={option.value}
            htmlFor={`template-mode-${option.value}`}
            className={cn(
              'flex cursor-pointer items-start justify-between gap-4 rounded-xl border px-4 py-4 transition-colors',
              selected
                ? 'border-primary bg-primary/5'
                : 'border-border bg-background hover:bg-muted/30',
              disabled && 'cursor-not-allowed opacity-50 hover:bg-background',
            )}
          >
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{option.label}</p>
              <p className="mt-1 text-sm text-muted-foreground">{option.description}</p>
            </div>
            <div className="flex shrink-0 items-start pt-0.5">
              <RadioGroupItem
                id={`template-mode-${option.value}`}
                value={option.value}
                disabled={disabled}
                aria-label={option.label}
              />
            </div>
          </label>
        )
      })}
    </RadioGroup>
  )
}

function ComposerSelectField({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled,
  ariaInvalid,
}: {
  id: string
  label: string
  value: string
  options: SelectFieldOption[]
  onChange: (value: string) => void
  placeholder: string
  disabled?: boolean
  ariaInvalid?: boolean
}) {
  return (
    <SelectField
      id={id}
      label={label}
      value={value}
      options={options}
      onValueChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      ariaInvalid={ariaInvalid}
    />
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
    <ComposerSelectField
      id={id}
      label={label}
      value={value}
      options={templates.map((template) => ({
        value: String(template.id),
        label: `${template.name} (${template.status})`,
      }))}
      onChange={onChange}
      placeholder={placeholder}
    />
  )
}

function ScheduleDateField({
  id,
  label,
  value,
  placeholder,
  open,
  onOpenChange,
  onChange,
  error,
  calendarDisabled,
  fieldDisabled = false,
  minDate,
  maxDate,
  defaultMonth,
  rangeStart,
  rangeEnd,
  closeOnSelect = true,
}: {
  id: string
  label: string
  value: string
  placeholder: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (value: string) => void
  error: boolean
  calendarDisabled?: React.ComponentProps<typeof Calendar>['disabled']
  fieldDisabled?: boolean
  minDate?: Date
  maxDate?: Date
  defaultMonth?: Date
  rangeStart: string
  rangeEnd: string
  closeOnSelect?: boolean
}) {
  const selectedDate = parseCalendarDateValue(value)
  const rangeStartDate = parseCalendarDateValue(rangeStart)
  const rangeEndDate = parseCalendarDateValue(rangeEnd)
  const showRangeMiddle =
    rangeStartDate && rangeEndDate && rangeStartDate.getTime() < rangeEndDate.getTime()
  const dropdownStartMonth = minDate ?? new Date(new Date().getFullYear(), 0, 1)
  const dropdownEndMonth = maxDate ?? new Date((minDate ?? new Date()).getFullYear() + 10, 11, 31)

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            aria-label={label}
            disabled={fieldDisabled}
            className={cn(
              'h-11 w-full justify-between rounded-md px-3 font-normal shadow-sm',
              !value && 'text-muted-foreground',
              error && 'border-destructive focus-visible:ring-destructive',
            )}
          >
            <span>{value ? formatCalendarDateLabel(value) : placeholder}</span>
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <div className="rounded-md bg-popover">
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={(date) => {
                if (!date) return
                onChange(formatCalendarDateValue(date))
                if (closeOnSelect) {
                  onOpenChange(false)
                }
              }}
              disabled={calendarDisabled}
              modifiers={{
                range_start: rangeStartDate,
                range_end: rangeEndDate,
                range_middle:
                  showRangeMiddle && rangeStartDate && rangeEndDate
                    ? { after: rangeStartDate, before: rangeEndDate }
                    : undefined,
              }}
              captionLayout="dropdown"
              defaultMonth={defaultMonth}
              startMonth={dropdownStartMonth}
              endMonth={dropdownEndMonth}
              initialFocus
            />
            <div className="border-t border-border px-4 py-3 text-sm leading-5 text-muted-foreground">
              {rangeStart && rangeEnd
                ? `Selected range: ${formatCalendarRangeLabel(rangeStart, rangeEnd)}`
                : 'Choose a schedule date.'}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function ScheduleTimeField({
  id,
  label,
  value,
  open,
  onOpenChange,
  onChange,
  onCommit,
  error,
  min,
  max,
  disabled = false,
}: {
  id: string
  label: string
  value: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (value: string) => void
  onCommit: (value: string) => void
  error: boolean
  min?: string
  max?: string
  disabled?: boolean
}) {
  const [inputValue, setInputValue] = useState(() => formatTimeFor12HourDisplay(value))
  const [inputFocused, setInputFocused] = useState(false)

  useEffect(() => {
    if (inputFocused) {
      return
    }
    setInputValue(formatTimeFor12HourDisplay(value))
  }, [inputFocused, value])

  const fallback = normalizeTimeInputValue(min ?? max ?? '00:00') || '00:00'
  const {
    hour: pickerHour,
    minute: pickerMinute,
    period: pickerPeriod,
  } = getTimePickerParts(value, fallback)

  const hourOptions = Array.from({ length: 12 }, (_, hourIndex) => {
    const hourValue = String(hourIndex + 1)
    const hasAvailableMinute = Array.from({ length: 60 }, (_, minute) =>
      isTimeValueAllowed(
        toCanonicalTimeFrom12HourParts(hourValue, String(minute).padStart(2, '0'), pickerPeriod),
        min,
        max,
      ),
    ).some(Boolean)

    return {
      value: hourValue,
      label: hourValue,
      disabled: !hasAvailableMinute,
    }
  })

  const minuteOptions = Array.from({ length: 60 }, (_, minute) => {
    const minuteValue = String(minute).padStart(2, '0')
    return {
      value: minuteValue,
      label: minuteValue,
      disabled: !isTimeValueAllowed(
        toCanonicalTimeFrom12HourParts(pickerHour, minuteValue, pickerPeriod),
        min,
        max,
      ),
    }
  })

  const periodOptions: Array<{
    value: TimePickerPeriod
    label: TimePickerPeriod
    disabled: boolean
  }> = (['AM', 'PM'] as const).map((periodValue) => ({
    value: periodValue,
    label: periodValue,
    disabled: !Array.from({ length: 60 }, (_, minute) =>
      isTimeValueAllowed(
        toCanonicalTimeFrom12HourParts(pickerHour, String(minute).padStart(2, '0'), periodValue),
        min,
        max,
      ),
    ).some(Boolean),
  }))

  const commitPickerValue = (
    hourValue: string,
    minuteValue: string,
    periodValue: TimePickerPeriod,
  ) => {
    const nextCanonicalValue = toCanonicalTimeFrom12HourParts(hourValue, minuteValue, periodValue)
    setInputValue(formatTimeFor12HourDisplay(nextCanonicalValue))
    onChange(nextCanonicalValue)
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm font-medium">
        {label}
      </Label>
      <div
        className={cn(
          'flex h-11 items-center rounded-md border border-input bg-background shadow-sm transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
          error &&
            'border-destructive focus-within:border-destructive focus-within:ring-destructive/20',
        )}
      >
        <Input
          id={id}
          type="text"
          aria-label={label}
          placeholder="9:00 AM"
          value={inputValue}
          onFocus={() => setInputFocused(true)}
          onChange={(event) => {
            const nextValue = event.target.value
            setInputValue(nextValue)
            onChange(nextValue)
          }}
          onBlur={() => {
            const normalizedValue = normalizeTimeInputValue(inputValue)
            setInputFocused(false)
            setInputValue(formatTimeFor12HourDisplay(normalizedValue))
            onCommit(inputValue)
          }}
          disabled={disabled}
          className="h-full border-0 bg-transparent px-3 shadow-none focus-visible:ring-0"
        />
        <Popover open={disabled ? false : open} onOpenChange={onOpenChange}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              className="mr-1 size-9 shrink-0 text-muted-foreground"
              aria-label={`Open ${label.toLowerCase()} picker`}
            >
              <Clock3 className="size-4" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[20.5rem] space-y-2 p-3">
            <div>
              <p className="text-sm font-medium text-foreground">{label}</p>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">
                Type `9:00 AM` or choose the time below.
              </p>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7.25rem] gap-2.5">
              <ComposerSelectField
                id={`${id}-hour`}
                label="Hour"
                value={pickerHour}
                options={hourOptions}
                onChange={(nextHour) => commitPickerValue(nextHour, pickerMinute, pickerPeriod)}
                placeholder="Hour"
              />
              <ComposerSelectField
                id={`${id}-minute`}
                label="Minute"
                value={pickerMinute}
                options={minuteOptions}
                onChange={(nextMinute) => commitPickerValue(pickerHour, nextMinute, pickerPeriod)}
                placeholder="Minute"
              />
              <ComposerSelectField
                id={`${id}-period`}
                label="Period"
                value={pickerPeriod}
                options={periodOptions}
                onChange={(nextPeriod) =>
                  commitPickerValue(pickerHour, pickerMinute, nextPeriod as TimePickerPeriod)
                }
                placeholder="AM/PM"
              />
            </div>
            <div className="rounded-md border border-border bg-muted/20 px-3 py-2 text-sm leading-5 text-muted-foreground">
              {value
                ? `Current time: ${formatTimeInputLabel(value)}`
                : 'Times are reviewed in PST.'}
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}

function mapAssignmentErrorToSection(code: string | undefined): ComposerSection {
  if (code && ACADEMIC_ERROR_CODES.has(code)) {
    return 'academic'
  }
  if (code && TEMPLATE_ERROR_CODES.has(code)) {
    return 'template'
  }
  return 'schedule'
}

function renderSectionHeading(title: string, Icon: LucideIcon) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <h3 className="text-lg font-semibold text-foreground">{title}</h3>
    </div>
  )
}

function renderSectionError(message: string | null) {
  if (!message) {
    return null
  }

  return (
    <div
      role="alert"
      className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {message}
    </div>
  )
}

function SectionReveal({
  open,
  className,
  children,
}: {
  open: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <Collapsible open={open}>
      <CollapsibleContent
        className={cn(
          'overflow-hidden transition-opacity duration-[var(--motion-normal)] ease-[var(--motion-ease-out)] data-[state=open]:animate-collapsible-down data-[state=closed]:animate-collapsible-up data-[state=open]:opacity-100 data-[state=closed]:opacity-0 motion-reduce:animate-none motion-reduce:transition-none',
          className,
        )}
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

function AssignmentTable({
  periods,
  isLoading,
  isError,
  hasActiveFilters,
  onRetry,
  onClearFilters,
  onOpenDetail,
}: {
  periods: PeriodSummary[]
  isLoading: boolean
  isError: boolean
  hasActiveFilters: boolean
  onRetry: () => void
  onClearFilters: () => void
  onOpenDetail: (periodId: number) => void
}) {
  if (isLoading) {
    return (
      <Table className="table-fixed" aria-hidden="true">
        <TableHeader className="bg-muted/35">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[25%] px-4 py-3">Academic Slice</TableHead>
            <TableHead className="w-[22%] px-4 py-3">Schedule Window</TableHead>
            <TableHead className="w-[27%] px-4 py-3">Templates</TableHead>
            <TableHead className="w-[12%] px-4 py-3 text-center">Status</TableHead>
            <TableHead className="w-[8%] px-4 py-3 text-center">Action</TableHead>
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
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-8 w-8 rounded-md" />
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
    <Table className="table-fixed min-w-[1040px]" aria-label="Evaluation assignments">
      <TableHeader className="bg-muted/35">
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-[25%] px-4 py-3">Academic Slice</TableHead>
          <TableHead className="w-[22%] px-4 py-3">Schedule Window</TableHead>
          <TableHead className="w-[27%] px-4 py-3">Templates</TableHead>
          <TableHead className="w-[12%] px-4 py-3 text-center">Status</TableHead>
          <TableHead className="w-[8%] px-4 py-3 text-center">Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {periods.map((period) => {
          const templateRows = getAssignmentTemplateRows(period)
          return (
            <TableRow key={period.id}>
              <TableCell className="px-4 py-3 align-middle">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    {buildAssignmentTermLabel(period)}
                  </p>
                  <p
                    className="truncate text-xs leading-5 text-muted-foreground"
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
                <p className="truncate text-xs leading-5 text-muted-foreground">
                  {formatTimeOnly(period.start_at)} - {formatTimeOnly(period.end_at)}
                </p>
                <p className="truncate text-xs leading-5 text-muted-foreground">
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
                        <p className="text-xs leading-5 text-muted-foreground">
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
                      'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
                      periodStatePillClass(period.state),
                    )}
                  >
                    {formatPeriodStateLabel(period.state)}
                  </span>
                </div>
              </TableCell>
              <TableCell className="px-4 py-3 align-middle text-center">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 text-muted-foreground hover:text-primary"
                      aria-label={`View details for ${buildAssignmentTermLabel(period)} ${formatAssessmentLabel(period.assessment_period)}`}
                      onClick={() => onOpenDetail(period.id)}
                    >
                      <Eye className="size-4" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    View details
                  </TooltipContent>
                </Tooltip>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function schoolYearStatusPillClass(isActive: boolean) {
  return isActive
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200'
    : 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-400/30 dark:bg-slate-500/10 dark:text-slate-200'
}

function SchoolYearStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
        schoolYearStatusPillClass(isActive),
      )}
    >
      {isActive ? 'Active' : 'Inactive'}
    </span>
  )
}

function SchoolYearRowActions({
  row,
  isPastYear,
  isUpdating,
  isUpdatingTerms,
  onEditTerms,
  onToggleActive,
  className,
}: {
  row: SchoolYearRecord
  isPastYear: boolean
  isUpdating: boolean
  isUpdatingTerms: boolean
  onEditTerms: (row: SchoolYearRecord) => void
  onToggleActive: (row: SchoolYearRecord, nextActive: boolean) => void
  className?: string
}) {
  const actionLabel = row.is_active ? 'Retire' : 'Activate'

  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-primary"
            onClick={() => onEditTerms(row)}
            disabled={isUpdatingTerms}
            aria-label={`Edit terms for ${row.label}`}
          >
            {isUpdatingTerms ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Pencil className="size-4" aria-hidden="true" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          Edit terms
        </TooltipContent>
      </Tooltip>
      {isPastYear && !row.is_active ? (
        <span className="text-sm text-muted-foreground">Past year</span>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-primary"
              onClick={() => onToggleActive(row, !row.is_active)}
              disabled={isUpdating}
              aria-label={`${actionLabel} ${row.label}`}
            >
              {isUpdating ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : row.is_active ? (
                <Archive className="size-4" aria-hidden="true" />
              ) : (
                <RotateCcw className="size-4" aria-hidden="true" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            {actionLabel}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function SchoolYearManagerTable({
  rows,
  isLoading,
  isError,
  hasActiveFilters,
  currentYear,
  updatingSchoolYearId,
  updatingSchoolYearTermsId,
  onRetry,
  onClearFilters,
  onToggleActive,
  onEditTerms,
}: {
  rows: SchoolYearRecord[]
  isLoading: boolean
  isError: boolean
  hasActiveFilters: boolean
  currentYear: number
  updatingSchoolYearId: number | null
  updatingSchoolYearTermsId: number | null
  onRetry: () => void
  onClearFilters: () => void
  onToggleActive: (row: SchoolYearRecord, nextActive: boolean) => void
  onEditTerms: (row: SchoolYearRecord) => void
}) {
  if (isLoading) {
    return (
      <Table className="table-fixed" aria-hidden="true">
        <TableHeader className="bg-muted/35">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[34%] px-4 py-3">School year</TableHead>
            <TableHead className="w-[28%] px-4 py-3">Terms</TableHead>
            <TableHead className="w-[18%] px-4 py-3 text-center">Status</TableHead>
            <TableHead className="w-[20%] px-4 py-3 text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: SCHOOL_YEAR_TABLE_ROW_SKELETON_COUNT }).map((_, index) => (
            <TableRow key={`school-year-row-skeleton-${index}`} className="hover:bg-transparent">
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="h-4 w-5/6" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <Skeleton className="mx-auto h-6 w-16 rounded-full" />
              </TableCell>
              <TableCell className="px-4 py-4">
                <div className="ml-auto flex justify-end gap-1.5">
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
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <p className="text-base font-semibold text-foreground">Unable to load school years</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Retry to refresh the planner inventory for this university.
        </p>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <p className="text-base font-semibold text-foreground">No school years found</p>
        <p className="max-w-md text-sm text-muted-foreground">
          {hasActiveFilters
            ? 'Try adjusting the manager search or status filter.'
            : 'Create a new school year to extend the planning horizon.'}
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
    <>
      <div className="space-y-3 p-3 md:hidden">
        {rows.map((row) => {
          const isPastYear = isPastSchoolYearRecord(row, currentYear)
          const isUpdating = updatingSchoolYearId === row.id
          const isUpdatingTerms = updatingSchoolYearTermsId === row.id

          return (
            <article
              key={row.id}
              className="rounded-xl border border-border bg-background px-4 py-3 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{row.label}</p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Starts in {row.year_start} and ends in {row.year_end}
                    {isPastYear ? ' • Past year' : ''}
                  </p>
                </div>
                <SchoolYearStatusBadge isActive={row.is_active} />
              </div>
              <div className="mt-3 space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Terms</p>
                <p className="text-sm text-foreground">
                  {row.terms.map((term) => term.label).join(' · ')}
                </p>
              </div>
              <SchoolYearRowActions
                row={row}
                isPastYear={isPastYear}
                isUpdating={isUpdating}
                isUpdatingTerms={isUpdatingTerms}
                onEditTerms={onEditTerms}
                onToggleActive={onToggleActive}
                className="mt-4 justify-end"
              />
            </article>
          )
        })}
      </div>

      <div className="hidden md:block">
        <Table className="table-fixed min-w-[760px]" aria-label="School year manager">
          <TableHeader className="bg-muted/35">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[34%] px-4 py-3">School year</TableHead>
              <TableHead className="w-[28%] px-4 py-3">Terms</TableHead>
              <TableHead className="w-[18%] px-4 py-3 text-center">Status</TableHead>
              <TableHead className="w-[20%] px-4 py-3 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const isPastYear = isPastSchoolYearRecord(row, currentYear)
              const isUpdating = updatingSchoolYearId === row.id
              const isUpdatingTerms = updatingSchoolYearTermsId === row.id

              return (
                <TableRow key={row.id} className="hover:bg-muted/40">
                  <TableCell className="px-4 py-3 align-middle">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground">{row.label}</p>
                      <p className="text-xs leading-5 text-muted-foreground">
                        Starts in {row.year_start} and ends in {row.year_end}
                        {isPastYear ? ' • Past year' : ''}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 align-middle">
                    <p className="text-sm text-foreground">
                      {row.terms.map((term) => term.label).join(' · ')}
                    </p>
                  </TableCell>
                  <TableCell className="px-4 py-3 align-middle">
                    <div className="flex justify-center">
                      <SchoolYearStatusBadge isActive={row.is_active} />
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 align-middle text-right">
                    <SchoolYearRowActions
                      row={row}
                      isPastYear={isPastYear}
                      isUpdating={isUpdating}
                      isUpdatingTerms={isUpdatingTerms}
                      onEditTerms={onEditTerms}
                      onToggleActive={onToggleActive}
                      className="justify-end"
                    />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </>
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
          <p className="text-xs font-medium text-muted-foreground">Template Usage</p>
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

function readAuditChangedFields(details: Record<string, unknown> | null | undefined): string[] {
  const changedFields = details?.changed_fields
  if (!Array.isArray(changedFields)) {
    return []
  }
  return changedFields.filter((value): value is string => typeof value === 'string')
}

function getAssignmentDetailStatusMessage(
  period: PeriodRead,
  actionLockMinutes: number,
): string | null {
  if (period.state === 'scheduled' && !period.can_edit && !period.can_archive) {
    return `This assignment is view-only because it is within ${actionLockMinutes} minutes of its start time.`
  }
  if (period.state === 'active') {
    return 'This assignment is view-only because it has already started.'
  }
  if (period.state === 'ended') {
    return 'This assignment is view-only because it has already ended.'
  }
  if (period.state === 'archived' && period.can_restore) {
    return 'This assignment is archived. Restore it to scheduled before making changes.'
  }
  if (period.state === 'archived') {
    return 'This assignment is archived and can no longer be restored.'
  }
  return null
}

function AssignmentAuditHistoryBody({
  period,
  isLoading,
  isError,
  onRetry,
}: {
  period: PeriodRead | null | undefined
  isLoading: boolean
  isError: boolean
  onRetry: () => void
}) {
  if (isLoading && !period) {
    return (
      <div className="space-y-3" aria-hidden="true">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    )
  }

  if (isError && !period) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-destructive">Unable to load audit entries.</p>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </div>
    )
  }

  if (!period || period.audit_events.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/10 p-4 text-sm text-muted-foreground">
        No persisted audit events are available yet.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {period.audit_events.map((event) => {
        const changedFields = readAuditChangedFields(event.details)
        const description =
          typeof event.details?.description === 'string' ? event.details.description : null
        return (
          <div key={event.id} className="rounded-lg border border-border bg-background p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-foreground">{event.label}</p>
                <p className="text-xs text-muted-foreground">{event.actor_name ?? 'System'}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                {MANILA_DATE_TIME_FORMATTER.format(new Date(event.happened_at))} PST
              </p>
            </div>
            {description ? (
              <p className="mt-2 text-sm text-muted-foreground">{description}</p>
            ) : null}
            {changedFields.length > 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Changed: {changedFields.join(', ')}
              </p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function AssignmentDetailDialog({
  open,
  period,
  actionLockMinutes,
  isLoading,
  isError,
  auditOpen,
  isMobile,
  actionError,
  onOpenChange,
  onAuditOpenChange,
  onRetry,
  onEdit,
  onArchive,
  onRestore,
  isArchiving,
  isRestoring,
}: {
  open: boolean
  period: PeriodRead | null | undefined
  actionLockMinutes: number
  isLoading: boolean
  isError: boolean
  auditOpen: boolean
  isMobile: boolean
  actionError: string | null
  onOpenChange: (open: boolean) => void
  onAuditOpenChange: (open: boolean) => void
  onRetry: () => void
  onEdit: () => void
  onArchive: () => void
  onRestore: () => void
  isArchiving: boolean
  isRestoring: boolean
}) {
  const templateRows = period ? getAssignmentTemplateRows(period) : []
  const statusMessage = period ? getAssignmentDetailStatusMessage(period, actionLockMinutes) : null
  const showDesktopAudit = auditOpen && !isMobile
  const auditEntryLabel =
    period == null
      ? 'Audit history is available from the persisted assignment activity log.'
      : period.audit_events.length === 0
        ? 'No persisted audit events are available yet.'
        : `${period.audit_events.length} persisted audit ${period.audit_events.length === 1 ? 'event is' : 'events are'} available for review.`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'max-h-[calc(100vh-4rem)] overflow-visible border-0 bg-transparent p-0 shadow-none',
          showDesktopAudit ? 'md:max-w-[1100px]' : 'md:max-w-[760px]',
        )}
      >
        <div className={cn('flex flex-col gap-6', showDesktopAudit && 'md:flex-row')}>
          <div
            className={cn(
              'flex w-full flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm',
              showDesktopAudit && 'md:w-[760px]',
            )}
          >
            <DialogHeader className="border-b border-border px-5 py-4 text-left sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <DialogTitle>Assignment details</DialogTitle>
                  <DialogDescription>
                    Review the assignment configuration, current status, and any pre-start actions.
                  </DialogDescription>
                </div>
                <div className="flex items-start gap-2">
                  {period ? (
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
                        periodStatePillClass(period.state),
                      )}
                    >
                      {formatPeriodStateLabel(period.state)}
                    </span>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Close"
                    onClick={() => onOpenChange(false)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </DialogHeader>

            <div className="max-h-[calc(100vh-12rem)] flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              {isLoading ? (
                <div className="space-y-4" aria-hidden="true">
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-32 w-full rounded-lg" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              ) : null}

              {isError ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border px-6 py-12 text-center">
                  <p className="text-base font-semibold text-foreground">
                    Unable to load assignment details
                  </p>
                  <p className="max-w-md text-sm text-muted-foreground">
                    Refresh the detail view and try again.
                  </p>
                  <Button variant="outline" onClick={onRetry}>
                    Retry
                  </Button>
                </div>
              ) : null}

              {!isLoading && !isError && period ? (
                <div className="space-y-5">
                  <section className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4 md:grid-cols-2">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Academic term</p>
                      <p className="text-sm font-semibold text-foreground">
                        {buildAssignmentTermLabel(period)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatAssessmentLabel(period.assessment_period)} • {period.modality_label}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Schedule window</p>
                      <p className="text-sm font-semibold text-foreground">
                        {formatDateRange(period.start_at, period.end_at)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatTimeOnly(period.start_at)} - {formatTimeOnly(period.end_at)}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Notifications</p>
                      <p className="text-sm text-foreground">
                        {period.notification_enabled ? 'Enabled' : 'Disabled'}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Version</p>
                      <p className="text-sm text-foreground">v{period.version}</p>
                      <p className="text-xs text-muted-foreground">
                        Updated {MANILA_DATE_TIME_FORMATTER.format(new Date(period.updated_at))} PST
                      </p>
                    </div>
                  </section>

                  {statusMessage ? (
                    <div className="rounded-lg border border-border bg-muted/15 px-4 py-3 text-sm text-muted-foreground">
                      {statusMessage}
                    </div>
                  ) : null}

                  {actionError ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
                    >
                      {actionError}
                    </div>
                  ) : null}

                  <section className="space-y-3 rounded-lg border border-border p-4">
                    <div className="flex items-center gap-2">
                      <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-foreground">Template setup</h3>
                    </div>
                    <div className="space-y-2">
                      {templateRows.map((assignment) => (
                        <div
                          key={`${period.id}-${assignment.id}`}
                          className="rounded-lg border border-border bg-muted/20 px-3 py-2.5"
                        >
                          <p className="text-sm font-medium text-foreground">
                            {assignment.templateName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {assignment.audienceLabel}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="space-y-3 rounded-lg border border-border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
                          <h3 className="text-sm font-semibold text-foreground">Audit history</h3>
                        </div>
                        <p className="text-sm text-muted-foreground">{auditEntryLabel}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={() => onAuditOpenChange(true)}
                        disabled={showDesktopAudit}
                      >
                        <Clock3 className="size-4" aria-hidden="true" />
                        {showDesktopAudit ? 'Audit log open' : 'View audit log'}
                      </Button>
                    </div>
                  </section>
                </div>
              ) : null}
            </div>

            <DialogFooter className="border-t border-border px-5 py-4 sm:px-6">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              {period?.can_restore ? (
                <Button onClick={onRestore} disabled={isRestoring || isArchiving} className="gap-2">
                  {isRestoring ? (
                    <span className="inline-flex items-center">
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                      Restoring...
                    </span>
                  ) : (
                    <>
                      <RotateCcw className="size-4" aria-hidden="true" />
                      Restore assignment
                    </>
                  )}
                </Button>
              ) : null}
              {period?.can_archive ? (
                <Button
                  variant="outline"
                  onClick={onArchive}
                  disabled={isRestoring || isArchiving}
                  className="gap-2"
                >
                  {isArchiving ? (
                    <span className="inline-flex items-center">
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                      Archiving...
                    </span>
                  ) : (
                    <>
                      <Archive className="size-4" aria-hidden="true" />
                      Archive assignment
                    </>
                  )}
                </Button>
              ) : null}
              {period?.can_edit ? (
                <Button
                  variant="outline"
                  onClick={onEdit}
                  disabled={isRestoring || isArchiving}
                  className="gap-2"
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  Edit assignment
                </Button>
              ) : null}
            </DialogFooter>
          </div>

          {showDesktopAudit ? (
            <div className="flex w-full flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm md:w-[320px]">
              <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Audit log</p>
                  <p className="mt-1 text-sm leading-5 text-muted-foreground">
                    History for {period ? buildAssignmentTermLabel(period) : 'this assignment'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close audit log"
                  onClick={() => onAuditOpenChange(false)}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="max-h-[calc(100vh-12rem)] flex-1 overflow-y-auto px-5 py-5">
                <AssignmentAuditHistoryBody
                  period={period}
                  isLoading={isLoading}
                  isError={isError}
                  onRetry={onRetry}
                />
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function AssignmentLifecycleActionDialog({
  open,
  action,
  errorMessage,
  isSubmitting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  action: AssignmentDetailAction | null
  errorMessage: string | null
  isSubmitting: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (confirmationPhrase?: string) => void
}) {
  const isArchive = action === 'archive'
  const title = isArchive ? 'Archive assignment' : 'Restore assignment'
  const description = isArchive
    ? 'Archive this scheduled assignment before it reaches its start lock window. It will stay viewable with a persisted audit entry.'
    : 'Restore this archived pre-start assignment back to scheduled status.'
  const actionLabel = isArchive ? 'Archive assignment' : 'Restore assignment'
  const [confirmationValue, setConfirmationValue] = useState('')
  const canConfirm =
    !isSubmitting &&
    (!isArchive || confirmationValue.trim() === ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE)

  useEffect(() => {
    if (!open) {
      setConfirmationValue('')
      return
    }
    if (!isArchive) {
      setConfirmationValue('')
    }
  }, [isArchive, open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {isArchive ? (
          <div className="space-y-3">
            <Label htmlFor="assignment-archive-confirmation">
              Type {ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE} to confirm
            </Label>
            <Input
              id="assignment-archive-confirmation"
              value={confirmationValue}
              onChange={(event) => setConfirmationValue(event.target.value)}
              placeholder={ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE}
              aria-label="Archive assignment confirmation phrase"
            />
          </div>
        ) : null}
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            {errorMessage}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={() =>
              onConfirm(isArchive ? ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE : undefined)
            }
            disabled={!canConfirm}
          >
            {isSubmitting ? (
              <span className="inline-flex items-center">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Saving...
              </span>
            ) : (
              actionLabel
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SummaryDialog({
  open,
  snapshot,
  mode,
  confirmationValue,
  errorMessage,
  isSubmitting,
  onOpenChange,
  onConfirmationChange,
  onConfirm,
}: {
  open: boolean
  snapshot: ReviewSnapshot | null
  mode: AssignmentMutationMode
  confirmationValue: string
  errorMessage: string | null
  isSubmitting: boolean
  onOpenChange: (open: boolean) => void
  onConfirmationChange: (value: string) => void
  onConfirm: () => Promise<void>
}) {
  const confirmationPhrase =
    snapshot?.kind === 'recurring' ? RECURRING_SUMMARY_CONFIRM_PHRASE : SUMMARY_CONFIRM_PHRASE
  const canConfirm =
    Boolean(snapshot) &&
    (mode === 'edit' || confirmationValue.trim() === confirmationPhrase) &&
    !isSubmitting
  const isRecurringSnapshot = snapshot?.kind === 'recurring'
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canConfirm) return
    void onConfirm()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!flex max-h-[min(90dvh,52rem)] flex-col overflow-hidden p-0 sm:max-w-3xl">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-5">
            <DialogTitle>
              {mode === 'edit'
                ? 'Review assignment changes'
                : isRecurringSnapshot
                  ? 'Review multi-year schedule'
                  : 'Review assignment schedule'}
            </DialogTitle>
            <DialogDescription>
              {mode === 'edit'
                ? 'Review the replacement details before the scheduled assignment is updated.'
                : isRecurringSnapshot
                  ? 'Confirm the academic span, fixed slots, and shared template before assignments are generated.'
                  : 'Confirm the academic term, schedule window, and template specification before the assignment is saved.'}
            </DialogDescription>
          </DialogHeader>
          {snapshot ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <div className="space-y-5">
                {snapshot.kind === 'single' ? (
                  <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-3">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">School year</p>
                      <p className="mt-1 font-semibold text-foreground">
                        {snapshot.schoolYearLabel}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Semester</p>
                      <p className="mt-1 font-semibold text-foreground">{snapshot.semesterLabel}</p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Modality</p>
                      <p className="mt-1 font-semibold text-foreground">{snapshot.modalityLabel}</p>
                    </div>
                  </section>
                ) : (
                  <section className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-2">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">
                        Starting academic year
                      </p>
                      <p className="mt-1 font-semibold text-foreground">
                        {snapshot.startSchoolYearLabel}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Additional years</p>
                      <p className="mt-1 font-semibold text-foreground">
                        {snapshot.academicYearCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Resulting span</p>
                      <p className="mt-1 font-semibold text-foreground">
                        {snapshot.coveredSpanLabel}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground">Modality</p>
                      <p className="mt-1 font-semibold text-foreground">{snapshot.modalityLabel}</p>
                    </div>
                  </section>
                )}

                {snapshot.kind === 'single' ? (
                  <section className="rounded-xl border border-border p-4">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 className="font-semibold text-foreground">Schedule window</h3>
                    </div>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-border bg-muted/20 p-3">
                        <p className="text-sm font-medium text-muted-foreground">Starts</p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {MANILA_DATE_TIME_FORMATTER.format(new Date(snapshot.startAt))} PST
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/20 p-3">
                        <p className="text-sm font-medium text-muted-foreground">Ends</p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {MANILA_DATE_TIME_FORMATTER.format(new Date(snapshot.endAt))} PST
                        </p>
                      </div>
                    </div>
                  </section>
                ) : (
                  <>
                    <section className="rounded-xl border border-border p-4">
                      <div className="rounded-xl border border-border bg-muted/20 p-3">
                        <p className="text-sm font-medium text-muted-foreground">
                          Shared evaluation form
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {snapshot.template.templateName}
                        </p>
                      </div>
                      <div className="mt-3 rounded-xl border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
                        {snapshot.autoCreatedSchoolYears.length > 0
                          ? `Will create: ${snapshot.autoCreatedSchoolYears.map((year) => year.label).join(', ')}.`
                          : 'No new academic years needed.'}
                      </div>
                    </section>

                    <section className="rounded-xl border border-border p-4">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                        <h3 className="font-semibold text-foreground">
                          Multi-year assessment slots
                        </h3>
                      </div>
                      <div className="mt-3 space-y-3">
                        {snapshot.slots.map((slot) => (
                          <div
                            key={slot.id}
                            className="rounded-xl border border-border bg-muted/20 px-3 py-3"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-medium text-foreground">{slot.label}</p>
                              <span className="text-xs leading-5 text-muted-foreground">
                                {slot.assessmentLabel}
                              </span>
                            </div>
                            <div className="mt-2 grid gap-3 md:grid-cols-2">
                              <div>
                                <p className="text-sm font-medium text-muted-foreground">Starts</p>
                                <p className="mt-1 text-sm font-semibold text-foreground">
                                  {MANILA_DATE_TIME_FORMATTER.format(new Date(slot.startAt))} PST
                                </p>
                              </div>
                              <div>
                                <p className="text-sm font-medium text-muted-foreground">Ends</p>
                                <p className="mt-1 text-sm font-semibold text-foreground">
                                  {MANILA_DATE_TIME_FORMATTER.format(new Date(slot.endAt))} PST
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </>
                )}

                {snapshot.kind === 'single' ? (
                  <section className="rounded-xl border border-border p-4">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 className="font-semibold text-foreground">Template specification</h3>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-muted-foreground">
                          Template specification
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {snapshot.templateMode === 'shared'
                            ? 'Shared template'
                            : 'Separate templates'}
                        </p>
                      </div>
                      <span className="rounded-full border border-border bg-muted/30 px-2.5 py-1 text-xs leading-5 text-muted-foreground">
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
                            <p className="text-xs leading-5 text-muted-foreground">
                              {assignment.audienceLabel}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm text-muted-foreground">
                      Notifications: {snapshot.notificationEnabled ? 'Enabled' : 'Disabled'}
                    </div>
                  </section>
                ) : null}

                {mode === 'create' ? (
                  <section className="rounded-xl border border-amber-300 bg-amber-50/70 p-4">
                    <Label
                      htmlFor="assignment-confirmation"
                      className="font-semibold text-amber-950"
                    >
                      Type {confirmationPhrase} to confirm
                    </Label>
                    <Input
                      id="assignment-confirmation"
                      value={confirmationValue}
                      onChange={(event) => onConfirmationChange(event.target.value)}
                      placeholder={confirmationPhrase}
                      className="mt-2"
                      sensitive
                    />
                    <p className="mt-2 text-sm leading-5 text-amber-900/80">
                      {snapshot.kind === 'recurring'
                        ? 'This plan will be scheduled after confirmation.'
                        : 'This schedule will be saved after confirmation.'}
                    </p>
                  </section>
                ) : (
                  <section className="rounded-xl border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
                    Ordinary pre-start edits use full replacement and optimistic locking. A typed
                    confirmation phrase is not required for this update.
                  </section>
                )}

                {errorMessage ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    {errorMessage}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          <DialogFooter className="shrink-0 border-t border-border px-6 py-4">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Back
            </Button>
            <Button type="submit" disabled={!canConfirm}>
              {isSubmitting ? (
                <span className="inline-flex items-center">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  {mode === 'edit' ? 'Saving...' : 'Scheduling...'}
                </span>
              ) : mode === 'edit' ? (
                'Save changes'
              ) : snapshot?.kind === 'recurring' ? (
                'Confirm schedule'
              ) : (
                'Confirm schedule'
              )}
            </Button>
          </DialogFooter>
        </form>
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
  const schoolYearStatusFilter = resolveSchoolYearManagerStatusFilter(routeSearch.schoolYearStatus)
  const schoolYearSearchTerm =
    typeof routeSearch.schoolYearSearch === 'string' ? routeSearch.schoolYearSearch : ''
  const schoolYearPage =
    parsePositiveInt(routeSearch.schoolYearPage) ?? DEFAULT_SCHOOL_YEAR_MANAGER_PAGE
  const schoolYearPageSize =
    parsePositiveInt(routeSearch.schoolYearPageSize) ?? DEFAULT_SCHOOL_YEAR_MANAGER_PAGE_SIZE
  const currentSchoolYearReference = getCurrentManilaYear()

  const [periodSearchInput, setPeriodSearchInput] = useState(periodSearchTerm)
  const [schoolYearSearchInput, setSchoolYearSearchInput] = useState(schoolYearSearchTerm)
  const [showSchoolYearManager, setShowSchoolYearManager] = useState(false)
  const [showCreateSchoolYearDialog, setShowCreateSchoolYearDialog] = useState(false)
  const [showEditSchoolYearTermsDialog, setShowEditSchoolYearTermsDialog] = useState(false)
  const [editingSchoolYear, setEditingSchoolYear] = useState<SchoolYearRecord | null>(null)
  const [createSchoolYearStart, setCreateSchoolYearStart] = useState('')
  const [createSchoolYearTerms, setCreateSchoolYearTerms] = useState<SchoolYearTermSemester[]>(
    () => [...DEFAULT_CREATE_SCHOOL_YEAR_TERMS],
  )
  const [createSchoolYearYearError, setCreateSchoolYearYearError] = useState<string | null>(null)
  const [createSchoolYearTermsError, setCreateSchoolYearTermsError] = useState<string | null>(null)
  const [createSchoolYearSubmitError, setCreateSchoolYearSubmitError] = useState<string | null>(
    null,
  )
  const [showSingleTermSchoolYearConfirmDialog, setShowSingleTermSchoolYearConfirmDialog] =
    useState(false)
  const [editSchoolYearTerms, setEditSchoolYearTerms] = useState<SchoolYearTermSemester[]>([])
  const [editSchoolYearTermsError, setEditSchoolYearTermsError] = useState<string | null>(null)
  const [editSchoolYearSubmitError, setEditSchoolYearSubmitError] = useState<string | null>(null)
  const [showSingleTermEditSchoolYearConfirmDialog, setShowSingleTermEditSchoolYearConfirmDialog] =
    useState(false)
  const [showAssignmentComposer, setShowAssignmentComposer] = useState(false)
  const [editingAssignment, setEditingAssignment] = useState<EditingAssignmentContext | null>(null)
  const [selectedPeriodId, setSelectedPeriodId] = useState<number | null>(null)
  const [assignmentAuditOpen, setAssignmentAuditOpen] = useState(false)
  const [detailActionError, setDetailActionError] = useState<string | null>(null)
  const [pendingDetailAction, setPendingDetailAction] = useState<AssignmentDetailAction | null>(
    null,
  )
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summarySnapshot, setSummarySnapshot] = useState<ReviewSnapshot | null>(null)
  const [summaryConfirmationValue, setSummaryConfirmationValue] = useState('')
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [sectionErrors, setSectionErrors] = useState<ComposerSectionErrors>(EMPTY_SECTION_ERRORS)
  const [recurringSlotErrors, setRecurringSlotErrors] = useState<RecurringSlotErrorState>({
    first_midterm: null,
    first_final: null,
    second_midterm: null,
    second_final: null,
    summer_midterm: null,
    summer_final: null,
  })
  const [usageTemplateId, setUsageTemplateId] = useState<number | null>(null)
  const [optimisticKpisHidden, setOptimisticKpisHidden] = useState<boolean | null>(null)
  const [activeComposerPicker, setActiveComposerPicker] = useState<ComposerPickerSurface>(null)
  const [templateSectionUnlocked, setTemplateSectionUnlocked] = useState(false)
  const [templateRecoveryChoiceOpen, setTemplateRecoveryChoiceOpen] = useState(false)
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false)
  const [pendingComposerExit, setPendingComposerExit] = useState<PendingComposerExit | null>(null)
  const [liveClockNowMs, setLiveClockNowMs] = useState(() => Date.now())
  const [serverNowBaseline, setServerNowBaseline] = useState<{
    clientNowMs: number
    serverNowMs: number
  } | null>(null)
  const [plannerMode, setPlannerMode] = useState<AssignmentPlannerMode>('one_off')
  const [formState, setFormState] = useState<AssignmentFormState>({
    schoolYearId: '',
    termId: '',
    modalityId: '',
    academicYearCount: '3',
    assessmentPeriod: 'midterm',
    startAt: '',
    endAt: '',
    templateMode: null,
    sharedTemplateId: '',
    studentTemplateId: '',
    departmentHeadTemplateId: '',
  })
  const [recurringSlots, setRecurringSlots] = useState<RecurringSlotFormState[]>(
    buildInitialRecurringSlots,
  )
  const [expandedRecurringSlotIds, setExpandedRecurringSlotIds] = useState<RecurringSlotId[]>([])
  const [startTimeDraft, setStartTimeDraft] = useState('06:00')
  const [endTimeDraft, setEndTimeDraft] = useState('23:59')
  const [notifyParticipants, setNotifyParticipants] = useState(true)
  const isMobile = useIsMobile()
  const composerBaselineRef = useRef('')
  const allowNavigationRef = useRef(false)

  const debouncedPeriodSearchInput = useDebouncedValue(periodSearchInput, 300)
  const debouncedSchoolYearSearchInput = useDebouncedValue(schoolYearSearchInput, 300)
  const debouncedCreateSchoolYearStart = useDebouncedValue(createSchoolYearStart, 300)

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
    setSchoolYearSearchInput(schoolYearSearchTerm)
  }, [schoolYearSearchTerm])

  useEffect(() => {
    if (showSchoolYearManager) {
      return
    }

    setShowCreateSchoolYearDialog(false)
    setShowEditSchoolYearTermsDialog(false)
    setEditingSchoolYear(null)
    setCreateSchoolYearStart('')
    setCreateSchoolYearTerms([...DEFAULT_CREATE_SCHOOL_YEAR_TERMS])
    setCreateSchoolYearYearError(null)
    setCreateSchoolYearTermsError(null)
    setCreateSchoolYearSubmitError(null)
    setShowSingleTermSchoolYearConfirmDialog(false)
    setEditSchoolYearTerms([])
    setEditSchoolYearTermsError(null)
    setEditSchoolYearSubmitError(null)
    setShowSingleTermEditSchoolYearConfirmDialog(false)
  }, [showSchoolYearManager])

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

  useEffect(() => {
    const nextValue = debouncedSchoolYearSearchInput.trim()
    if (nextValue !== schoolYearSearchInput.trim()) {
      return
    }
    if (nextValue === schoolYearSearchTerm) {
      return
    }
    setRouteSearch(
      (prev) =>
        updateSchoolYearManagerSearchState(prev, {
          schoolYearSearch: nextValue || undefined,
          schoolYearPage: '1',
        }),
      { replace: true },
    )
  }, [debouncedSchoolYearSearchInput, schoolYearSearchInput, schoolYearSearchTerm, setRouteSearch])

  const selectedPeriodSchoolYearId =
    periodSchoolYearFilter === 'all' ? undefined : Number(periodSchoolYearFilter)
  const assignmentMutationMode: AssignmentMutationMode =
    editingAssignment == null ? 'create' : 'edit'
  const assignmentDetailOpen = selectedPeriodId != null && !showAssignmentComposer

  const {
    periodsQuery,
    periodMetaQuery,
    createPeriod,
    validatePeriod,
    isSaving,
    isValidatingSchedule,
  } = useEvaluationAssignments({
    state: periodStatusFilter,
    role: periodRoleFilter,
    schoolYearId: selectedPeriodSchoolYearId,
    templateId: periodTemplateFilter,
    q: periodSearchTerm || undefined,
    page: periodPage,
    pageSize: periodPageSize,
  })
  const {
    createAssignmentBatch,
    validateAssignmentBatch,
    isCreatingRecurringPlan,
    isValidatingRecurringPlan,
  } = useEvaluationAssignmentBatches()
  const {
    detailQuery: assignmentDetailQuery,
    replacePeriod,
    archivePeriod,
    restorePeriod,
    isReplacing,
    isArchiving,
    isRestoring,
  } = useEvaluationAssignmentDetail(selectedPeriodId)

  const periodsPagination = periodsQuery.data?.pagination
  const periodTotalItems = periodsPagination?.total_items ?? 0
  const periodTotalPages = Math.max(periodsPagination?.total_pages ?? 0, 0)
  const safePeriodPage =
    periodTotalPages > 0 ? Math.min(Math.max(1, periodPage), periodTotalPages) : 1
  const showPeriodsUpdating = useDelayedFlag(
    periodsQuery.isFetching && Boolean(periodsQuery.data),
    250,
  )
  const {
    schoolYearsQuery: schoolYearManagerQuery,
    createSchoolYear,
    updateSchoolYear,
    updateSchoolYearTerms,
    isCreatingSchoolYear,
    isUpdatingSchoolYear,
    isUpdatingSchoolYearTerms,
    updatingSchoolYearVariables,
    updatingSchoolYearTermsVariables,
  } = useSchoolYearManager({
    status: schoolYearStatusFilter,
    q: schoolYearSearchTerm || undefined,
    page: schoolYearPage,
    pageSize: schoolYearPageSize,
  })
  const schoolYearManagerPagination = schoolYearManagerQuery.data?.pagination
  const schoolYearTotalItems = schoolYearManagerPagination?.totalItems ?? 0
  const schoolYearTotalPages = Math.max(schoolYearManagerPagination?.totalPages ?? 0, 0)
  const safeSchoolYearPage =
    schoolYearTotalPages > 0 ? Math.min(Math.max(1, schoolYearPage), schoolYearTotalPages) : 1
  const showSchoolYearsUpdating = useDelayedFlag(
    schoolYearManagerQuery.isFetching && Boolean(schoolYearManagerQuery.data),
    250,
  )
  const isAssignmentMutationPending = isSaving || isCreatingRecurringPlan || isReplacing
  const isDetailActionPending =
    pendingDetailAction === 'archive'
      ? isArchiving
      : pendingDetailAction === 'restore'
        ? isRestoring
        : false
  const updatingSchoolYearId = isUpdatingSchoolYear
    ? (updatingSchoolYearVariables?.schoolYearId ?? null)
    : null
  const updatingSchoolYearTermsId = isUpdatingSchoolYearTerms
    ? (updatingSchoolYearTermsVariables?.schoolYearId ?? null)
    : null
  const editSchoolYearTermsQuery = useSchoolYearTermsEditState({
    schoolYearId: editingSchoolYear?.id,
    enabled: showEditSchoolYearTermsDialog && editingSchoolYear != null,
  })
  useEffect(() => {
    if (!showEditSchoolYearTermsDialog || !editSchoolYearTermsQuery.data) {
      return
    }

    setEditSchoolYearTerms(
      sortSchoolYearTerms(
        editSchoolYearTermsQuery.data.termOptions
          .filter((option) => option.selected)
          .map((option) => option.semester),
      ),
    )
    setEditSchoolYearTermsError(null)
    setEditSchoolYearSubmitError(null)
    setShowSingleTermEditSchoolYearConfirmDialog(false)
  }, [
    editSchoolYearTermsQuery.data,
    editSchoolYearTermsQuery.data?.schoolYearId,
    editSchoolYearTermsQuery.data?.version,
    showEditSchoolYearTermsDialog,
  ])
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

  useEffect(() => {
    if (schoolYearPage !== safeSchoolYearPage) {
      setRouteSearch(
        (prev) => ({
          ...prev,
          schoolYearPage: String(safeSchoolYearPage),
        }),
        { replace: true },
      )
    }
  }, [schoolYearPage, safeSchoolYearPage, setRouteSearch])

  const termsQuery = useAcademicTerms()
  const modalitiesQuery = useAcademicModalities()
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()
  const usageQuery = useTemplateUsage(usageTemplateId)

  const templateAvailability = useMemo(
    () => deriveSchedulingTemplateAvailability(schedulingTemplatesQuery.data ?? []),
    [schedulingTemplatesQuery.data],
  )
  const backendTemplateAvailability = periodMetaQuery.data?.template_availability
  const hasAnyEligibleTemplates =
    backendTemplateAvailability?.has_any_eligible_templates ??
    templateAvailability.hasAnyEligibleTemplates
  const hasSharedTemplates =
    backendTemplateAvailability?.has_shared_templates ?? templateAvailability.hasSharedTemplates
  const hasSeparateTemplates =
    backendTemplateAvailability?.has_separate_templates ?? templateAvailability.hasSeparateTemplates
  const hasZeroSchedulingTemplates = backendTemplateAvailability
    ? !backendTemplateAvailability.has_any_eligible_templates
    : schedulingTemplatesQuery.isSuccess && !templateAvailability.hasAnyEligibleTemplates
  const { sharedTemplates, studentTemplates, departmentHeadTemplates } = templateAvailability
  const selectedTemplateModeNotice = useMemo(() => {
    if (!schedulingTemplatesQuery.isSuccess || formState.templateMode == null) {
      return null
    }
    return getTemplateAvailabilityNotice(formState.templateMode, {
      ...templateAvailability,
      hasAnyEligibleTemplates,
      hasSharedTemplates,
      hasSeparateTemplates,
    })
  }, [
    formState.templateMode,
    hasAnyEligibleTemplates,
    hasSeparateTemplates,
    hasSharedTemplates,
    schedulingTemplatesQuery.isSuccess,
    templateAvailability,
  ])

  const schoolYears = useMemo(() => termsQuery.data ?? [], [termsQuery.data])
  const modalities = useMemo(() => modalitiesQuery.data ?? [], [modalitiesQuery.data])
  const selectedYear = schoolYears.find((year) => String(year.id) === formState.schoolYearId)
  const termOptions = useMemo(() => selectedYear?.terms ?? [], [selectedYear])
  const selectedTerm = termOptions.find((term) => String(term.id) === formState.termId)
  const selectedModality = modalities.find(
    (modality) => String(modality.id) === formState.modalityId,
  )
  const currentTemplateFilter = schedulingTemplatesQuery.data?.find(
    (template) => template.id === periodTemplateFilter,
  )
  const nextSchoolYearPreview = formatSchoolYearPreview(createSchoolYearStart)
  const createSchoolYearStartValidation = validateSchoolYearStartInput(createSchoolYearStart)
  const createSchoolYearTermsValidation = validateSchoolYearTermsInput(createSchoolYearTerms)
  const createSchoolYearValidationYearStart =
    validateSchoolYearStartInput(debouncedCreateSchoolYearStart) == null
      ? Number(debouncedCreateSchoolYearStart.trim())
      : undefined
  const createSchoolYearValidationQuery = useSchoolYearCreateValidation({
    yearStart: createSchoolYearValidationYearStart,
    enabled: showCreateSchoolYearDialog,
  })
  const createSchoolYearDuplicateMessage =
    createSchoolYearValidationQuery.data && !createSchoolYearValidationQuery.data.can_create
      ? createSchoolYearValidationQuery.data.message
      : null
  const createSchoolYearYearMessage = createSchoolYearYearError ?? createSchoolYearDuplicateMessage
  const isCreateSchoolYearValidationPending =
    showCreateSchoolYearDialog &&
    createSchoolYearValidationYearStart != null &&
    createSchoolYearValidationQuery.isFetching
  const hasSingleCreateSchoolYearTerm = createSchoolYearTerms.length === 1
  const selectedCreateSchoolYearTermLabel = hasSingleCreateSchoolYearTerm
    ? createSchoolYearTerms[0]
    : null
  const editSchoolYearTermOptions = useMemo<SchoolYearTermSelectionOption[]>(
    () =>
      editSchoolYearTermsQuery.data?.termOptions.map((option) => ({
        value: option.semester,
        label: option.label,
        locked: option.locked,
        lockedReason: option.lockedReason,
      })) ?? [],
    [editSchoolYearTermsQuery.data?.termOptions],
  )
  const editSchoolYearTermsValidation = validateSchoolYearTermsInput(editSchoolYearTerms)
  const hasSingleEditSchoolYearTerm = editSchoolYearTerms.length === 1
  const selectedEditSchoolYearTermLabel = hasSingleEditSchoolYearTerm
    ? editSchoolYearTerms[0]
    : null
  const initialEditSchoolYearTermsKey = useMemo(() => {
    const selectedTerms =
      editSchoolYearTermsQuery.data?.termOptions
        .filter((option) => option.selected)
        .map((option) => option.semester) ?? []
    return sortSchoolYearTerms(selectedTerms).join('|')
  }, [editSchoolYearTermsQuery.data?.termOptions])
  const currentEditSchoolYearTermsKey = sortSchoolYearTerms(editSchoolYearTerms).join('|')
  const isEditSchoolYearTermsDirty =
    Boolean(editSchoolYearTermsQuery.data) &&
    currentEditSchoolYearTermsKey !== initialEditSchoolYearTermsKey
  const composerDraftSnapshot = useMemo(
    () =>
      serializeComposerDraftState(
        buildComposerDraftState(
          plannerMode,
          formState,
          recurringSlots,
          notifyParticipants,
          startTimeDraft,
          endTimeDraft,
        ),
      ),
    [endTimeDraft, formState, notifyParticipants, plannerMode, recurringSlots, startTimeDraft],
  )
  const isComposerDirty =
    showAssignmentComposer && composerDraftSnapshot !== composerBaselineRef.current
  const shouldBlockComposerNavigation = useCallback(() => !allowNavigationRef.current, [])
  const navigationGuard = useNavigationGuard({
    isDirty: isComposerDirty,
    disabled: !showAssignmentComposer,
    enableBeforeUnload: showAssignmentComposer,
    shouldBlockFn: shouldBlockComposerNavigation,
  })

  const schedulingDefaults = useMemo<SchedulingDefaults>(
    () => ({
      serverNow: periodMetaQuery.data?.server_now ?? new Date().toISOString(),
      minStartLeadHours: periodMetaQuery.data?.min_start_lead_hours ?? 2,
      defaultStartTime: periodMetaQuery.data?.default_start_time ?? '06:00',
      defaultEndTime: periodMetaQuery.data?.default_end_time ?? '23:59',
      minEndOffsetDays: periodMetaQuery.data?.min_end_offset_days ?? 3,
    }),
    [
      periodMetaQuery.data?.default_end_time,
      periodMetaQuery.data?.default_start_time,
      periodMetaQuery.data?.min_end_offset_days,
      periodMetaQuery.data?.min_start_lead_hours,
      periodMetaQuery.data?.server_now,
    ],
  )

  useEffect(() => {
    const serverNowMs = Date.parse(schedulingDefaults.serverNow)
    if (Number.isNaN(serverNowMs)) {
      setServerNowBaseline(null)
      return
    }
    const clientNowMs = Date.now()
    setServerNowBaseline({ serverNowMs, clientNowMs })
    setLiveClockNowMs(clientNowMs)
  }, [schedulingDefaults.serverNow])

  useEffect(() => {
    if (!showAssignmentComposer || serverNowBaseline == null) {
      return
    }
    setLiveClockNowMs(Date.now())
    const intervalId = window.setInterval(() => {
      setLiveClockNowMs(Date.now())
    }, 30_000)
    return () => {
      window.clearInterval(intervalId)
    }
  }, [showAssignmentComposer, serverNowBaseline])

  const roundedServerNow = useMemo(() => {
    const next = serverNowBaseline
      ? new Date(serverNowBaseline.serverNowMs + (liveClockNowMs - serverNowBaseline.clientNowMs))
      : new Date(schedulingDefaults.serverNow)
    next.setSeconds(0, 0)
    return next
  }, [liveClockNowMs, schedulingDefaults.serverNow, serverNowBaseline])
  const minimumStartAt = useMemo(
    () =>
      new Date(roundedServerNow.getTime() + schedulingDefaults.minStartLeadHours * 60 * 60 * 1000),
    [roundedServerNow, schedulingDefaults.minStartLeadHours],
  )
  const minStartInputValue = formatDateTimeForPstInput(minimumStartAt)
  const minStartDate = minStartInputValue.slice(0, 10)
  const minStartTime = minStartInputValue.slice(11, 16)
  const additionalAcademicYears = Number.isInteger(Number(formState.academicYearCount))
    ? Math.max(0, Number(formState.academicYearCount))
    : 0
  const startInputParts = splitDateTimeInput(formState.startAt)
  const endInputParts = splitDateTimeInput(formState.endAt)
  const displayedStartTime = startInputParts.time || startTimeDraft
  const displayedEndTime = endInputParts.time || endTimeDraft
  const startDateTimeValue = startInputParts.date
    ? mergeDateTimeInput(startInputParts.date, displayedStartTime)
    : ''
  const endDateTimeValue = endInputParts.date
    ? mergeDateTimeInput(endInputParts.date, displayedEndTime)
    : ''
  const minStartCalendarDate = parseCalendarDateValue(minStartDate)
  const plannerOccupiedSlotKeysByYearStart = useMemo(() => {
    const next = new Map<number, Set<string>>()
    for (const slot of periodMetaQuery.data?.planner_occupancy?.occupied_slots ?? []) {
      const key = getRecurringSlotKey(slot.semester, slot.assessment_period)
      const yearSlots = next.get(slot.year_start) ?? new Set<string>()
      yearSlots.add(key)
      next.set(slot.year_start, yearSlots)
    }
    return next
  }, [periodMetaQuery.data?.planner_occupancy?.occupied_slots])
  const plannerOccupiedWindowsByTermId = useMemo(() => {
    const next = new Map<number, PlannerWindowRange[]>()
    for (const window of periodMetaQuery.data?.planner_occupancy?.occupied_windows ?? []) {
      const startDate = toPstCalendarDateValue(window.start_at)
      const endDate = toPstCalendarDateValue(window.end_at)
      const termWindows = next.get(window.term_id) ?? []
      termWindows.push({
        periodId: window.period_id,
        semester: window.semester,
        assessmentPeriod: window.assessment_period,
        startAt: window.start_at,
        endAt: window.end_at,
        startDate,
        endDate,
      })
      next.set(window.term_id, termWindows)
    }
    return next
  }, [periodMetaQuery.data?.planner_occupancy?.occupied_windows])
  const recurringStartYearEligibilityById = useMemo(
    () =>
      Object.fromEntries(
        schoolYears.map((year) => {
          const coveredYearStarts = getRecurringCoveredYearStarts(
            year.year_start,
            additionalAcademicYears,
          )
          const availableSlotIds = RECURRING_SLOT_DEFINITIONS.filter((slot) => {
            const anchorAvailability = resolveAnchoredScheduleAvailability({
              semester: slot.semester,
              schoolYear: year,
              minimumStartAt,
              minEndOffsetDays: schedulingDefaults.minEndOffsetDays,
            })
            if (anchorAvailability.isUnavailable) {
              return false
            }
            const slotKey = getRecurringSlotKey(slot.semester, slot.assessmentPeriod)
            return coveredYearStarts.every(
              (yearStart) => !plannerOccupiedSlotKeysByYearStart.get(yearStart)?.has(slotKey),
            )
          }).map((slot) => slot.id)
          const spanEnd = coveredYearStarts.at(-1) ?? year.year_start
          return [
            year.id,
            {
              isEligible: availableSlotIds.length > 0,
              availableSlotIds,
              blockedReason:
                availableSlotIds.length > 0
                  ? null
                  : `No slots are left across ${buildAcademicYearLabel(year.year_start)} to ${buildAcademicYearLabel(spanEnd)}.`,
            } satisfies RecurringStartYearEligibility,
          ]
        }),
      ) as Record<number, RecurringStartYearEligibility>,
    [
      additionalAcademicYears,
      minimumStartAt,
      plannerOccupiedSlotKeysByYearStart,
      schedulingDefaults.minEndOffsetDays,
      schoolYears,
    ],
  )
  const sortedEligibleRecurringSchoolYears = useMemo(
    () =>
      schoolYears
        .filter((year) => recurringStartYearEligibilityById[year.id]?.isEligible)
        .sort((left, right) => left.year_start - right.year_start),
    [recurringStartYearEligibilityById, schoolYears],
  )
  const selectedRecurringStartYearEligibility =
    plannerMode === 'recurring' && assignmentMutationMode === 'create' && selectedYear
      ? (recurringStartYearEligibilityById[selectedYear.id] ?? null)
      : null
  const nextEligibleRecurringSchoolYear = useMemo(() => {
    if (sortedEligibleRecurringSchoolYears.length === 0) {
      return null
    }
    if (!selectedYear) {
      return sortedEligibleRecurringSchoolYears[0] ?? null
    }
    return (
      sortedEligibleRecurringSchoolYears.find(
        (year) => year.year_start > selectedYear.year_start,
      ) ?? null
    )
  }, [selectedYear, sortedEligibleRecurringSchoolYears])
  const recurringStartYearHelperMessage = useMemo(() => {
    if (plannerMode !== 'recurring' || assignmentMutationMode !== 'create') {
      return null
    }
    const hasIneligibleYears = schoolYears.some(
      (year) => !recurringStartYearEligibilityById[year.id]?.isEligible,
    )
    if (!hasIneligibleYears) {
      return null
    }
    if (sortedEligibleRecurringSchoolYears.length === 0) {
      return 'Multi-year scheduling needs a full first year. No loaded year works right now. Use one-off mode or create the next academic year first.'
    }
    const recommendedYear =
      selectedYear && !selectedRecurringStartYearEligibility?.isEligible
        ? (nextEligibleRecurringSchoolYear ?? sortedEligibleRecurringSchoolYears[0])
        : sortedEligibleRecurringSchoolYears[0]
    return `Choose ${recommendedYear.label} for multi-year scheduling, or use one-off mode for the current year.`
  }, [
    assignmentMutationMode,
    nextEligibleRecurringSchoolYear,
    plannerMode,
    recurringStartYearEligibilityById,
    schoolYears,
    selectedRecurringStartYearEligibility?.isEligible,
    selectedYear,
    sortedEligibleRecurringSchoolYears,
  ])
  const selectedRecurringStartYearBlockingMessage =
    selectedYear &&
    selectedRecurringStartYearEligibility &&
    !selectedRecurringStartYearEligibility.isEligible
      ? buildRecurringStartYearIneligibleMessage(
          selectedYear.label,
          nextEligibleRecurringSchoolYear?.label ?? null,
          selectedRecurringStartYearEligibility.blockedReason,
        )
      : null
  const selectedRecurringCoveredYearStarts = useMemo(
    () =>
      selectedYear
        ? getRecurringCoveredYearStarts(selectedYear.year_start, additionalAcademicYears)
        : [],
    [additionalAcademicYears, selectedYear],
  )
  const oneOffSemesterAvailabilityBySemester = useMemo<OneOffSemesterAvailabilityState>(() => {
    const base: OneOffSemesterAvailabilityState = {
      '1st Semester': buildDefaultAnchoredScheduleAvailability(),
      '2nd Semester': buildDefaultAnchoredScheduleAvailability(),
      Summer: buildDefaultAnchoredScheduleAvailability(),
    }
    if (!selectedYear) {
      return base
    }
    return selectedYear.terms.reduce<OneOffSemesterAvailabilityState>((accumulator, term) => {
      accumulator[term.semester] = resolveAnchoredScheduleAvailability({
        semester: term.semester,
        schoolYear: selectedYear,
        minimumStartAt,
        minEndOffsetDays: schedulingDefaults.minEndOffsetDays,
      })
      return accumulator
    }, base)
  }, [minimumStartAt, schedulingDefaults.minEndOffsetDays, selectedYear])
  const oneOffTermAvailabilityById = useMemo(() => {
    const next = new Map<number, OneOffTermAvailability>()
    if (assignmentMutationMode !== 'create' || !selectedYear) {
      return next
    }
    const occupiedYearSlots = plannerOccupiedSlotKeysByYearStart.get(selectedYear.year_start)
    for (const term of termOptions) {
      const anchorAvailability = oneOffSemesterAvailabilityBySemester[term.semester]
      if (anchorAvailability.isUnavailable) {
        next.set(term.id, {
          isUnavailable: true,
          unavailableMessage: anchorAvailability.unavailableMessage,
          shortUnavailableReason: anchorAvailability.shortUnavailableReason,
          availableAssessmentPeriods: [],
        })
        continue
      }
      const availableAssessmentPeriods = ASSESSMENT_PERIOD_OPTIONS.filter(
        (option) => !occupiedYearSlots?.has(getRecurringSlotKey(term.semester, option.value)),
      ).map((option) => option.value)
      const isUnavailable = availableAssessmentPeriods.length === 0
      next.set(term.id, {
        isUnavailable,
        unavailableMessage: isUnavailable
          ? `${term.label} already has Midterm and Final assignments scheduled.`
          : null,
        shortUnavailableReason: isUnavailable ? 'All slots already used.' : null,
        availableAssessmentPeriods,
      })
    }
    return next
  }, [
    assignmentMutationMode,
    oneOffSemesterAvailabilityBySemester,
    plannerOccupiedSlotKeysByYearStart,
    selectedYear,
    termOptions,
  ])
  const oneOffYearHasRemainingSlotsById = useMemo(
    () =>
      new Map(
        schoolYears.map((year) => {
          const occupiedYearSlots = plannerOccupiedSlotKeysByYearStart.get(year.year_start)
          const hasRemainingSlots = year.terms.some((term) => {
            const anchorAvailability = resolveAnchoredScheduleAvailability({
              semester: term.semester,
              schoolYear: year,
              minimumStartAt,
              minEndOffsetDays: schedulingDefaults.minEndOffsetDays,
            })
            if (anchorAvailability.isUnavailable) {
              return false
            }
            return ASSESSMENT_PERIOD_OPTIONS.some(
              (option) => !occupiedYearSlots?.has(getRecurringSlotKey(term.semester, option.value)),
            )
          })
          return [year.id, hasRemainingSlots] as const
        }),
      ),
    [
      minimumStartAt,
      plannerOccupiedSlotKeysByYearStart,
      schedulingDefaults.minEndOffsetDays,
      schoolYears,
    ],
  )
  const disabledOneOffSemesterHints = useMemo(
    () =>
      assignmentMutationMode === 'create'
        ? termOptions
            .filter((term) => oneOffTermAvailabilityById.get(term.id)?.isUnavailable)
            .map(
              (term) =>
                `${term.label}: ${oneOffTermAvailabilityById.get(term.id)?.shortUnavailableReason ?? oneOffTermAvailabilityById.get(term.id)?.unavailableMessage}`,
            )
        : [],
    [assignmentMutationMode, oneOffTermAvailabilityById, termOptions],
  )
  const schoolYearSelectOptions = schoolYears.map((year) => {
    const recurringStartYearEligibility = recurringStartYearEligibilityById[year.id]
    const yearHasRemainingOneOffSlots = oneOffYearHasRemainingSlotsById.get(year.id) ?? true
    const isRecurringUnavailable =
      plannerMode === 'recurring' &&
      assignmentMutationMode === 'create' &&
      recurringStartYearEligibility != null &&
      !recurringStartYearEligibility.isEligible
    const isOneOffUnavailable =
      plannerMode === 'one_off' &&
      assignmentMutationMode === 'create' &&
      !yearHasRemainingOneOffSlots
    return {
      value: String(year.id),
      label: isRecurringUnavailable
        ? `${year.label} · Unavailable for multi-year scheduling`
        : isOneOffUnavailable
          ? `${year.label} · Fully scheduled`
          : year.label,
      disabled: isRecurringUnavailable || isOneOffUnavailable,
    } satisfies SelectFieldOption
  })
  const termSelectOptions = termOptions.map((term) => {
    const availability = oneOffTermAvailabilityById.get(term.id)
    const isUnavailable =
      assignmentMutationMode === 'create' && Boolean(availability?.isUnavailable)
    return {
      value: String(term.id),
      label: isUnavailable ? `${term.label} · Unavailable` : term.label,
      disabled: isUnavailable,
    } satisfies SelectFieldOption
  })
  const modalitySelectOptions = modalities.map((modality) => ({
    value: String(modality.id),
    label: modality.label,
  }))
  const assessmentPeriodSelectOptions = ASSESSMENT_PERIOD_OPTIONS.map((option) => {
    const isUnavailable =
      assignmentMutationMode === 'create' &&
      plannerMode === 'one_off' &&
      selectedTerm != null &&
      !oneOffTermAvailabilityById
        .get(selectedTerm.id)
        ?.availableAssessmentPeriods.includes(option.value)
    return {
      value: option.value,
      label: isUnavailable ? `${option.label} · Unavailable` : option.label,
      disabled: isUnavailable,
    } satisfies SelectFieldOption
  })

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
  const hasActiveSchoolYearFilters =
    schoolYearStatusFilter !== DEFAULT_SCHOOL_YEAR_MANAGER_STATUS ||
    schoolYearSearchTerm.length > 0 ||
    schoolYearSearchInput.trim().length > 0 ||
    schoolYearPage !== DEFAULT_SCHOOL_YEAR_MANAGER_PAGE ||
    schoolYearPageSize !== DEFAULT_SCHOOL_YEAR_MANAGER_PAGE_SIZE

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

  const clearSchoolYearFilters = () => {
    setSchoolYearSearchInput('')
    setRouteSearch((prev) => resetSchoolYearManagerSearchState(prev), {
      replace: true,
    })
  }

  const handleSchoolYearManagerOpenChange = useCallback(
    (open: boolean) => {
      setShowSchoolYearManager(open)
      if (!open) {
        setSchoolYearSearchInput('')
        setRouteSearch((prev) => resetSchoolYearManagerSearchState(prev), {
          replace: true,
        })
      }
    },
    [setRouteSearch],
  )

  const openAssignmentTemplateFilter = (templateId: number) => {
    attemptComposerExit({ type: 'assignmentFilter', templateId })
  }

  const resetCreateSchoolYearState = () => {
    setCreateSchoolYearStart('')
    setCreateSchoolYearTerms([...DEFAULT_CREATE_SCHOOL_YEAR_TERMS])
    setCreateSchoolYearYearError(null)
    setCreateSchoolYearTermsError(null)
    setCreateSchoolYearSubmitError(null)
    setShowSingleTermSchoolYearConfirmDialog(false)
  }

  const resetEditSchoolYearTermsState = () => {
    setEditSchoolYearTerms([])
    setEditSchoolYearTermsError(null)
    setEditSchoolYearSubmitError(null)
    setShowSingleTermEditSchoolYearConfirmDialog(false)
  }

  const openCreateSchoolYearDialog = () => {
    resetCreateSchoolYearState()
    setShowCreateSchoolYearDialog(true)
  }

  const openEditSchoolYearTermsDialog = (row: SchoolYearRecord) => {
    setEditingSchoolYear(row)
    resetEditSchoolYearTermsState()
    setShowEditSchoolYearTermsDialog(true)
  }

  const handleCreateSchoolYearDialogOpenChange = (open: boolean) => {
    setShowCreateSchoolYearDialog(open)
    if (!open) {
      resetCreateSchoolYearState()
    }
  }

  const handleEditSchoolYearTermsDialogOpenChange = (open: boolean) => {
    setShowEditSchoolYearTermsDialog(open)
    if (!open) {
      setEditingSchoolYear(null)
      resetEditSchoolYearTermsState()
    }
  }

  const submitCreateSchoolYear = async () => {
    const trimmed = createSchoolYearStart.trim()
    const validationError = validateSchoolYearStartInput(trimmed)
    const termValidationError = validateSchoolYearTermsInput(createSchoolYearTerms)
    if (validationError) {
      setCreateSchoolYearYearError(validationError)
      return
    }

    if (termValidationError) {
      setCreateSchoolYearTermsError(termValidationError)
      return
    }

    if (createSchoolYearDuplicateMessage) {
      setCreateSchoolYearYearError(createSchoolYearDuplicateMessage)
      return
    }

    setCreateSchoolYearSubmitError(null)

    try {
      await createSchoolYear({
        year_start: Number(trimmed),
        terms: sortSchoolYearTerms(createSchoolYearTerms),
      })
      handleCreateSchoolYearDialogOpenChange(false)
      toast.success('School year created.')
      setRouteSearch((prev) => resetSchoolYearManagerSearchState(prev), {
        replace: true,
      })
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to create the school year. Please try again.'
      setCreateSchoolYearSubmitError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:createSchoolYear',
      })
    }
  }

  const handleCreateSchoolYearSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const validationError = validateSchoolYearStartInput(createSchoolYearStart)
    const termValidationError = validateSchoolYearTermsInput(createSchoolYearTerms)
    setCreateSchoolYearYearError(validationError ?? createSchoolYearDuplicateMessage)
    setCreateSchoolYearTermsError(termValidationError)
    if (validationError || termValidationError || createSchoolYearDuplicateMessage) {
      return
    }

    if (createSchoolYearTerms.length === 1) {
      setShowSingleTermSchoolYearConfirmDialog(true)
      return
    }

    await submitCreateSchoolYear()
  }

  const handleCreateSchoolYearTermCheckedChange = (
    term: SchoolYearTermSemester,
    checked: boolean,
  ) => {
    const nextTerms = checked
      ? sortSchoolYearTerms(
          createSchoolYearTerms.includes(term)
            ? createSchoolYearTerms
            : [...createSchoolYearTerms, term],
        )
      : createSchoolYearTerms.filter((item) => item !== term)
    setCreateSchoolYearTerms(nextTerms)
    setCreateSchoolYearTermsError(validateSchoolYearTermsInput(nextTerms))
    setCreateSchoolYearSubmitError(null)
  }

  const submitEditSchoolYearTerms = async () => {
    if (!editingSchoolYear || !editSchoolYearTermsQuery.data) {
      return
    }

    const termValidationError = validateSchoolYearTermsInput(editSchoolYearTerms)
    if (termValidationError) {
      setEditSchoolYearTermsError(termValidationError)
      return
    }

    setEditSchoolYearSubmitError(null)

    try {
      await updateSchoolYearTerms({
        schoolYearId: editingSchoolYear.id,
        payload: {
          version: editSchoolYearTermsQuery.data.version,
          terms: sortSchoolYearTerms(editSchoolYearTerms),
        },
      })
      handleEditSchoolYearTermsDialogOpenChange(false)
      toast.success('School year terms updated.')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to update school year terms. Please try again.'
      setEditSchoolYearSubmitError(message)
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:updateSchoolYearTerms',
      })
    }
  }

  const handleEditSchoolYearTermsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const termValidationError = validateSchoolYearTermsInput(editSchoolYearTerms)
    setEditSchoolYearTermsError(termValidationError)
    if (termValidationError) {
      return
    }

    if (editSchoolYearTerms.length === 1) {
      setShowSingleTermEditSchoolYearConfirmDialog(true)
      return
    }

    await submitEditSchoolYearTerms()
  }

  const handleEditSchoolYearTermCheckedChange = (
    term: SchoolYearTermSemester,
    checked: boolean,
  ) => {
    const nextTerms = checked
      ? sortSchoolYearTerms(
          editSchoolYearTerms.includes(term) ? editSchoolYearTerms : [...editSchoolYearTerms, term],
        )
      : editSchoolYearTerms.filter((item) => item !== term)
    setEditSchoolYearTerms(nextTerms)
    setEditSchoolYearTermsError(validateSchoolYearTermsInput(nextTerms))
    setEditSchoolYearSubmitError(null)
  }

  const handleToggleSchoolYearActive = async (row: SchoolYearRecord, nextActive: boolean) => {
    try {
      await updateSchoolYear({
        schoolYearId: row.id,
        payload: { version: row.version, is_active: nextActive },
      })
      toast.success(nextActive ? 'School year activated.' : 'School year retired.')
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to update the school year. Please try again.'
      toast.error(message)
      logger.error({
        error,
        context: 'AssignmentPage:updateSchoolYear',
      })
    }
  }

  const allowNavigationOnce = useCallback((action: () => void) => {
    allowNavigationRef.current = true
    try {
      action()
    } finally {
      window.setTimeout(() => {
        allowNavigationRef.current = false
      }, 0)
    }
  }, [])

  const resetComposer = useCallback(
    (baselineMode: 'clear' | 'capture' = 'clear') => {
      const initial = buildInitialFormState(
        periodMetaQuery.data?.default_notification_enabled ?? true,
        {
          defaultStartTime: schedulingDefaults.defaultStartTime,
          defaultEndTime: schedulingDefaults.defaultEndTime,
        },
      )
      setPlannerMode(initial.plannerMode)
      setFormState(initial.formState)
      setRecurringSlots(initial.recurringSlots)
      setExpandedRecurringSlotIds([])
      setEditingAssignment(null)
      setNotifyParticipants(initial.notificationEnabled)
      setStartTimeDraft(initial.startTimeDraft)
      setEndTimeDraft(initial.endTimeDraft)
      setRecurringSlotErrors({
        first_midterm: null,
        first_final: null,
        second_midterm: null,
        second_final: null,
        summer_midterm: null,
        summer_final: null,
      })
      setUsageTemplateId(null)
      setSectionErrors(EMPTY_SECTION_ERRORS)
      setSummaryConfirmationValue('')
      setSummaryError(null)
      setSummarySnapshot(null)
      setSummaryOpen(false)
      setActiveComposerPicker(null)
      setTemplateSectionUnlocked(false)
      setTemplateRecoveryChoiceOpen(false)
      setUnsavedPromptOpen(false)
      setPendingComposerExit(null)
      setAssignmentAuditOpen(false)
      setDetailActionError(null)
      setPendingDetailAction(null)
      composerBaselineRef.current =
        baselineMode === 'capture'
          ? serializeComposerDraftState(
              buildComposerDraftState(
                initial.plannerMode,
                initial.formState,
                initial.recurringSlots,
                initial.notificationEnabled,
                initial.startTimeDraft,
                initial.endTimeDraft,
              ),
            )
          : ''
    },
    [
      periodMetaQuery.data?.default_notification_enabled,
      schedulingDefaults.defaultEndTime,
      schedulingDefaults.defaultStartTime,
    ],
  )

  const closeComposerImmediately = useCallback(() => {
    setShowAssignmentComposer(false)
    resetComposer()
  }, [resetComposer])

  const navigateToAssignmentTemplateFilter = useCallback(
    (templateId: number) => {
      allowNavigationOnce(() => {
        closeComposerImmediately()
        setRouteSearch(
          (prev) => ({
            ...prev,
            assignmentTemplateId: String(templateId),
            assignmentPage: '1',
          }),
          { replace: true },
        )
      })
    },
    [allowNavigationOnce, closeComposerImmediately, setRouteSearch],
  )

  const navigateToTemplateWizard = useCallback(
    (mode: TemplateWizardMode) => {
      allowNavigationOnce(() => {
        closeComposerImmediately()
        void router.navigate({
          to: location.pathname,
          search: (prev: AssignmentRouteSearch) => ({
            ...prev,
            view: 'evaluation_form',
            templateMode: mode,
            templateId: undefined,
          }),
        } as unknown as {
          to: string
          search: (prev: AssignmentRouteSearch) => AssignmentRouteSearch
        })
      })
    },
    [allowNavigationOnce, closeComposerImmediately, location.pathname, router],
  )

  const executePendingComposerExit = useCallback(
    (exit: PendingComposerExit) => {
      if (exit.type === 'close') {
        closeComposerImmediately()
        return
      }
      if (exit.type === 'assignmentFilter') {
        navigateToAssignmentTemplateFilter(exit.templateId)
        return
      }
      navigateToTemplateWizard(exit.mode)
    },
    [closeComposerImmediately, navigateToAssignmentTemplateFilter, navigateToTemplateWizard],
  )

  const attemptComposerExit = useCallback(
    (exit: PendingComposerExit) => {
      if (!showAssignmentComposer) {
        return
      }
      if (!isComposerDirty) {
        executePendingComposerExit(exit)
        return
      }
      if (exit.type === 'templateWizard') {
        setTemplateRecoveryChoiceOpen(false)
      }
      setPendingComposerExit(exit)
      setUnsavedPromptOpen(true)
    },
    [executePendingComposerExit, isComposerDirty, showAssignmentComposer],
  )

  const handleContinueEditing = useCallback(() => {
    if (navigationGuard.isBlocked) {
      navigationGuard.reset?.()
    }
    setUnsavedPromptOpen(false)
    setPendingComposerExit(null)
  }, [navigationGuard])

  const handleUnsavedPromptOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        setUnsavedPromptOpen(true)
        return
      }
      handleContinueEditing()
    },
    [handleContinueEditing],
  )

  const handleDiscardChanges = useCallback(() => {
    setUnsavedPromptOpen(false)
    setPendingComposerExit(null)
    if (navigationGuard.isBlocked) {
      allowNavigationOnce(() => {
        closeComposerImmediately()
        navigationGuard.proceed?.()
      })
      return
    }
    executePendingComposerExit(pendingComposerExit ?? { type: 'close' })
  }, [
    allowNavigationOnce,
    closeComposerImmediately,
    executePendingComposerExit,
    navigationGuard,
    pendingComposerExit,
  ])

  const openComposerWithDraft = useCallback(
    (
      draft: {
        plannerMode: AssignmentPlannerMode
        formState: AssignmentFormState
        recurringSlots: RecurringSlotFormState[]
        notificationEnabled: boolean
        startTimeDraft: string
        endTimeDraft: string
      },
      nextEditingAssignment: EditingAssignmentContext | null,
    ) => {
      setEditingAssignment(nextEditingAssignment)
      setPlannerMode(draft.plannerMode)
      setFormState(draft.formState)
      setRecurringSlots(draft.recurringSlots)
      setExpandedRecurringSlotIds(
        draft.recurringSlots.filter((slot) => slot.enabled).map((slot) => slot.id),
      )
      setNotifyParticipants(draft.notificationEnabled)
      setStartTimeDraft(draft.startTimeDraft)
      setEndTimeDraft(draft.endTimeDraft)
      setRecurringSlotErrors({
        first_midterm: null,
        first_final: null,
        second_midterm: null,
        second_final: null,
        summer_midterm: null,
        summer_final: null,
      })
      setUsageTemplateId(null)
      setSectionErrors(EMPTY_SECTION_ERRORS)
      setSummaryConfirmationValue('')
      setSummaryError(null)
      setSummarySnapshot(null)
      setSummaryOpen(false)
      setActiveComposerPicker(null)
      setTemplateSectionUnlocked(false)
      setTemplateRecoveryChoiceOpen(false)
      setUnsavedPromptOpen(false)
      setPendingComposerExit(null)
      setAssignmentAuditOpen(false)
      setDetailActionError(null)
      setPendingDetailAction(null)
      composerBaselineRef.current = serializeComposerDraftState(
        buildComposerDraftState(
          draft.plannerMode,
          draft.formState,
          draft.recurringSlots,
          draft.notificationEnabled,
          draft.startTimeDraft,
          draft.endTimeDraft,
        ),
      )
      setShowAssignmentComposer(true)
    },
    [],
  )

  const openCreateComposer = useCallback(() => {
    setSelectedPeriodId(null)
    openComposerWithDraft(
      buildInitialFormState(periodMetaQuery.data?.default_notification_enabled ?? true, {
        defaultStartTime: schedulingDefaults.defaultStartTime,
        defaultEndTime: schedulingDefaults.defaultEndTime,
      }),
      null,
    )
  }, [
    openComposerWithDraft,
    periodMetaQuery.data?.default_notification_enabled,
    schedulingDefaults.defaultEndTime,
    schedulingDefaults.defaultStartTime,
  ])

  const handleAssignmentDetailOpenChange = useCallback((open: boolean) => {
    if (open) {
      return
    }
    setSelectedPeriodId(null)
    setAssignmentAuditOpen(false)
    setDetailActionError(null)
    setPendingDetailAction(null)
  }, [])

  const openAssignmentDetail = useCallback((periodId: number) => {
    setSelectedPeriodId(periodId)
    setAssignmentAuditOpen(false)
    setDetailActionError(null)
    setPendingDetailAction(null)
  }, [])

  const openEditComposer = useCallback(() => {
    const period = assignmentDetailQuery.data
    if (!period) {
      return
    }

    setAssignmentAuditOpen(false)
    openComposerWithDraft(buildEditFormState(period), {
      id: period.id,
      version: period.version,
    })
  }, [assignmentDetailQuery.data, openComposerWithDraft])

  const openAssignmentDetailAction = useCallback((action: AssignmentDetailAction) => {
    setDetailActionError(null)
    setPendingDetailAction(action)
  }, [])

  const handleAssignmentDetailActionDialogOpenChange = useCallback((open: boolean) => {
    if (open) {
      return
    }
    setPendingDetailAction(null)
    setDetailActionError(null)
  }, [])

  const submitAssignmentDetailAction = useCallback(
    async (confirmationPhrase?: string) => {
      const period = assignmentDetailQuery.data
      if (!period || pendingDetailAction == null) {
        return
      }

      try {
        if (pendingDetailAction === 'archive') {
          await archivePeriod({
            periodId: period.id,
            payload: {
              version: period.version,
              confirmation_phrase: (confirmationPhrase ??
                ARCHIVE_ASSIGNMENT_CONFIRMATION_PHRASE) as 'Archive Assignment',
            },
          })
          toast.success('Assignment archived.')
        } else {
          await restorePeriod({
            periodId: period.id,
            payload: { version: period.version },
          })
          toast.success('Assignment restored.')
        }
        setDetailActionError(null)
        setPendingDetailAction(null)
      } catch (error) {
        const message =
          isAxiosError(error) && error.response?.data?.error?.message
            ? error.response.data.error.message
            : `Unable to ${pendingDetailAction} the assignment. Please try again.`
        setDetailActionError(message)
        if (isAxiosError(error) && error.response?.status === 409) {
          void queryClient.invalidateQueries({ queryKey: ['evaluation-period', period.id] })
          void queryClient.invalidateQueries({ queryKey: ['evaluation-periods'] })
        }
        logger.error({
          error,
          context: `AssignmentPage:${pendingDetailAction}Period`,
        })
      }
    },
    [archivePeriod, assignmentDetailQuery.data, pendingDetailAction, queryClient, restorePeriod],
  )

  const openEvaluationTemplates = () => {
    setTemplateRecoveryChoiceOpen(true)
  }

  const clearSectionErrors = useCallback((...sections: ComposerSection[]) => {
    if (sections.length === 0) {
      return
    }
    setSectionErrors((prev) => {
      let changed = false
      const next = { ...prev }
      for (const section of sections) {
        if (next[section] !== null) {
          next[section] = null
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  const updateForm = <K extends keyof AssignmentFormState>(
    field: K,
    value: AssignmentFormState[K],
  ) => {
    setSummaryError(null)
    const isStructuralField = STRUCTURAL_ASSIGNMENT_FIELDS.has(field as StructuralAssignmentField)
    const isEditingExistingAssignment = editingAssignment != null
    if (isStructuralField) {
      clearSectionErrors('academic', 'schedule', 'template')
    } else if (field === 'startAt' || field === 'endAt') {
      clearSectionErrors('schedule', 'template')
    } else {
      clearSectionErrors('template')
    }
    if (!isEditingExistingAssignment && isStructuralField && formState[field] !== value) {
      setStartTimeDraft(schedulingDefaults.defaultStartTime)
      setEndTimeDraft(schedulingDefaults.defaultEndTime)
      setActiveComposerPicker(null)
      setTemplateSectionUnlocked(false)
      if (field === 'schoolYearId' && plannerMode === 'recurring') {
        setRecurringSlotErrors({
          first_midterm: null,
          first_final: null,
          second_midterm: null,
          second_final: null,
          summer_midterm: null,
          summer_final: null,
        })
        setRecurringSlots(buildInitialRecurringSlots())
        setExpandedRecurringSlotIds([])
      }
    }
    setFormState((prev) => {
      if (field === 'schoolYearId') {
        if (prev.schoolYearId === value) {
          return prev
        }
        if (isEditingExistingAssignment) {
          return {
            ...prev,
            schoolYearId: value as string,
            termId: '',
          }
        }
        return {
          ...prev,
          schoolYearId: value as string,
          termId: '',
          startAt: '',
          endAt: '',
          templateMode: null,
          sharedTemplateId: '',
          studentTemplateId: '',
          departmentHeadTemplateId: '',
        }
      }
      if (isStructuralField) {
        if (prev[field] === value) {
          return prev
        }
        if (isEditingExistingAssignment) {
          return {
            ...prev,
            [field]: value,
          }
        }
        return {
          ...prev,
          [field]: value,
          startAt: '',
          endAt: '',
          templateMode: null,
          sharedTemplateId: '',
          studentTemplateId: '',
          departmentHeadTemplateId: '',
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

  const handleSummaryOpenChange = (open: boolean) => {
    setSummaryOpen(open)
    if (!open) {
      setSummaryConfirmationValue('')
      setSummaryError(null)
    }
  }

  const handleNotifyParticipantsChange = (checked: boolean) => {
    setNotifyParticipants(checked)
    setSummaryError(null)
    clearSectionErrors('template')
  }

  const setPlannerModeForCreate = useCallback(
    (nextMode: AssignmentPlannerMode) => {
      if (editingAssignment != null || plannerMode === nextMode) {
        return
      }
      setPlannerMode(nextMode)
      setSummaryError(null)
      setSummaryOpen(false)
      setSummarySnapshot(null)
      setSummaryConfirmationValue('')
      setSectionErrors(EMPTY_SECTION_ERRORS)
      setRecurringSlotErrors({
        first_midterm: null,
        first_final: null,
        second_midterm: null,
        second_final: null,
        summer_midterm: null,
        summer_final: null,
      })
      setTemplateSectionUnlocked(false)
      setActiveComposerPicker(null)
      setFormState((prev) => ({
        ...prev,
        academicYearCount: nextMode === 'recurring' ? prev.academicYearCount || '3' : '3',
        assessmentPeriod: 'midterm',
        startAt: '',
        endAt: '',
      }))
      setStartTimeDraft(schedulingDefaults.defaultStartTime)
      setEndTimeDraft(schedulingDefaults.defaultEndTime)
      setRecurringSlots(buildInitialRecurringSlots())
      setExpandedRecurringSlotIds([])
    },
    [
      editingAssignment,
      plannerMode,
      setExpandedRecurringSlotIds,
      schedulingDefaults.defaultEndTime,
      schedulingDefaults.defaultStartTime,
    ],
  )

  const recurringSlotAvailabilityById = useMemo(
    () =>
      Object.fromEntries(
        recurringSlots.map((slot) => {
          const baseAvailability = resolveRecurringSlotAvailability({
            slot,
            schoolYear: selectedYear,
            minimumStartAt,
            minEndOffsetDays: schedulingDefaults.minEndOffsetDays,
          })
          const slotIsAvailableAcrossSpan =
            selectedRecurringStartYearEligibility?.availableSlotIds.includes(slot.id) ?? true
          if (baseAvailability.isUnavailable || selectedYear == null || slotIsAvailableAcrossSpan) {
            return [slot.id, baseAvailability]
          }
          const occupiedLabels = selectedRecurringCoveredYearStarts
            .filter((yearStart) =>
              plannerOccupiedSlotKeysByYearStart
                .get(yearStart)
                ?.has(getRecurringSlotKey(slot.semester, slot.assessmentPeriod)),
            )
            .map((yearStart) => buildAcademicYearLabel(yearStart))
          return [
            slot.id,
            {
              ...baseAvailability,
              isUnavailable: true,
              unavailableMessage: `This slot already exists in ${occupiedLabels.join(', ')}.`,
              shortUnavailableReason: 'Already scheduled.',
            },
          ]
        }),
      ) as RecurringSlotAvailabilityState,
    [
      minimumStartAt,
      plannerOccupiedSlotKeysByYearStart,
      recurringSlots,
      schedulingDefaults.minEndOffsetDays,
      selectedRecurringCoveredYearStarts,
      selectedRecurringStartYearEligibility?.availableSlotIds,
      selectedYear,
    ],
  )
  const enabledRecurringSlots = useMemo(
    () => recurringSlots.filter((slot) => slot.enabled),
    [recurringSlots],
  )
  const enabledRecurringSlotKeys = useMemo(
    () =>
      enabledRecurringSlots.map((slot) =>
        getRecurringSlotKey(slot.semester, slot.assessmentPeriod),
      ),
    [enabledRecurringSlots],
  )
  const recurringCoverageState = useMemo<RecurringCoverageState>(() => {
    if (plannerMode !== 'recurring' || selectedRecurringCoveredYearStarts.length === 0) {
      return {
        hasCoreCoverage: false,
        allowsSingleSlotGapFill: false,
        missingYearLabels: [],
      }
    }
    const missingYearLabels = selectedRecurringCoveredYearStarts.filter((yearStart) => {
      const combinedKeys = new Set([
        ...Array.from(plannerOccupiedSlotKeysByYearStart.get(yearStart) ?? new Set<string>()),
        ...enabledRecurringSlotKeys,
      ])
      const hasFirstSemester = Array.from(combinedKeys).some((key) =>
        key.startsWith(`${'1st Semester'}::`),
      )
      const hasSecondSemester = Array.from(combinedKeys).some((key) =>
        key.startsWith(`${'2nd Semester'}::`),
      )
      return !hasFirstSemester || !hasSecondSemester
    })
    return {
      hasCoreCoverage: missingYearLabels.length === 0,
      allowsSingleSlotGapFill: enabledRecurringSlots.length === 1 && missingYearLabels.length === 0,
      missingYearLabels: missingYearLabels.map((yearStart) => buildAcademicYearLabel(yearStart)),
    }
  }, [
    enabledRecurringSlotKeys,
    enabledRecurringSlots.length,
    plannerMode,
    plannerOccupiedSlotKeysByYearStart,
    selectedRecurringCoveredYearStarts,
  ])

  const updateRecurringSlot = useCallback(
    (
      slotId: RecurringSlotId,
      updater: (slot: RecurringSlotFormState) => RecurringSlotFormState,
    ) => {
      setSummaryError(null)
      setRecurringSlotErrors((prev) => ({ ...prev, [slotId]: null }))
      clearSectionErrors('schedule', 'template')
      setRecurringSlots((prev) => prev.map((slot) => (slot.id === slotId ? updater(slot) : slot)))
    },
    [clearSectionErrors],
  )
  const setRecurringSlotExpanded = useCallback((slotId: RecurringSlotId, open: boolean) => {
    setExpandedRecurringSlotIds((prev) => {
      if (open) {
        return prev.includes(slotId) ? prev : [...prev, slotId]
      }
      return prev.filter((current) => current !== slotId)
    })
  }, [])

  const getRecurringSlotValidationError = useCallback(
    (slot: RecurringSlotFormState): string | null => {
      if (!slot.enabled) {
        return null
      }
      if (periodMetaQuery.isLoading) {
        return 'Scheduling rules are still loading. Please wait a moment and try again.'
      }
      if (periodMetaQuery.isError) {
        return 'Unable to load scheduling rules. Retry before scheduling.'
      }
      if (!slot.startAt) {
        return 'Enter a start date and time.'
      }
      if (!slot.endAt) {
        return 'Enter an end date and time.'
      }

      const startAt = parseInputAsPst(slot.startAt)
      const endAt = parseInputAsPst(slot.endAt)
      if (!startAt || !endAt) {
        return 'Enter a valid schedule window.'
      }
      const slotAvailability = recurringSlotAvailabilityById[slot.id]
      if (slotAvailability?.isUnavailable) {
        return slotAvailability.unavailableMessage
      }
      const anchorError = validateAnchoredWindowYears({
        semester: slot.semester,
        schoolYear: selectedYear,
        startAt,
        endAt,
      })
      if (anchorError) {
        return anchorError
      }
      if (startAt.getTime() < roundedServerNow.getTime()) {
        return 'Start time cannot be in the past.'
      }
      if (startAt.getTime() < minimumStartAt.getTime()) {
        return `Start time must be at least ${schedulingDefaults.minStartLeadHours} hours ahead.`
      }
      if (endAt.getTime() <= startAt.getTime()) {
        return 'End date must be later than the start date.'
      }

      const minimumEndAt = parseInputAsPst(
        mergeDateTimeInput(
          addDaysToCalendarDate(slot.startAt.slice(0, 10), schedulingDefaults.minEndOffsetDays),
          schedulingDefaults.defaultEndTime,
        ),
      )
      if (!minimumEndAt || endAt.getTime() < minimumEndAt.getTime()) {
        return `End date must be at least ${schedulingDefaults.minEndOffsetDays} days later and stay at ${schedulingDefaults.defaultEndTime} on the earliest allowed end day.`
      }

      const maximumEndAt = new Date(
        startAt.getTime() + (periodMetaQuery.data?.max_window_days ?? 365) * 24 * 60 * 60 * 1000,
      )
      if (endAt.getTime() > maximumEndAt.getTime()) {
        return `Evaluation windows cannot exceed ${periodMetaQuery.data?.max_window_days ?? 365} days.`
      }
      const slotTermId = selectedYear?.terms.find((term) => term.semester === slot.semester)?.id
      const slotStartDate = slot.startAt.slice(0, 10)
      const slotEndDate = slot.endAt.slice(0, 10)
      if (
        assignmentMutationMode === 'create' &&
        slotTermId != null &&
        plannerOccupiedWindowsByTermId
          .get(slotTermId)
          ?.some((window) => calendarDateRangesOverlap(slotStartDate, slotEndDate, window))
      ) {
        return 'This schedule overlaps an existing assignment in the same semester.'
      }
      const overlappingSibling = recurringSlots.some((otherSlot) => {
        if (
          otherSlot.id === slot.id ||
          !otherSlot.enabled ||
          otherSlot.semester !== slot.semester ||
          !otherSlot.startAt ||
          !otherSlot.endAt
        ) {
          return false
        }
        return calendarDateRangesOverlap(slotStartDate, slotEndDate, {
          startDate: otherSlot.startAt.slice(0, 10),
          endDate: otherSlot.endAt.slice(0, 10),
        })
      })
      if (overlappingSibling) {
        return 'This schedule overlaps another enabled slot in the same semester.'
      }
      return null
    },
    [
      assignmentMutationMode,
      minimumStartAt,
      plannerOccupiedWindowsByTermId,
      periodMetaQuery.data?.max_window_days,
      periodMetaQuery.isError,
      periodMetaQuery.isLoading,
      recurringSlots,
      recurringSlotAvailabilityById,
      roundedServerNow,
      selectedYear,
      schedulingDefaults.defaultEndTime,
      schedulingDefaults.minEndOffsetDays,
      schedulingDefaults.minStartLeadHours,
    ],
  )

  const resolveStartTimeForDate = (dateValue: string, candidateTime: string): string => {
    const normalizedCandidate = normalizeTimeInputValue(candidateTime || displayedStartTime)
    if (dateValue === minStartDate) {
      return clampTimeValue(normalizedCandidate, minStartTime, undefined, minStartTime)
    }
    const parsed = parseTimeInputValue(normalizedCandidate)
    if (parsed) {
      return normalizedCandidate
    }
    return schedulingDefaults.defaultStartTime
  }

  const handleStartDateChange = (value: string) => {
    if (!value) {
      setStartTimeDraft(schedulingDefaults.defaultStartTime)
      updateForm('startAt', '')
      return
    }
    const nextTime = resolveStartTimeForDate(value, displayedStartTime)
    setStartTimeDraft(nextTime)
    updateForm('startAt', mergeDateTimeInput(value, nextTime))
  }

  const handleStartTimeChange = (value: string) => {
    setSummaryError(null)
    clearSectionErrors('schedule', 'template')
    setStartTimeDraft(value)
    if (!startInputParts.date) {
      return
    }
    updateForm('startAt', mergeDateTimeInput(startInputParts.date, value))
  }

  const handleStartTimeBlur = (value: string) => {
    const normalizedTime = normalizeTimeInputValue(value)
    const nextTime = normalizedTime || schedulingDefaults.defaultStartTime
    setStartTimeDraft(nextTime)
    if (!startInputParts.date) {
      return
    }
    updateForm('startAt', mergeDateTimeInput(startInputParts.date, nextTime))
  }

  const startAtDate = parseInputAsPst(startDateTimeValue)
  const endAtDate = parseInputAsPst(endDateTimeValue)
  const minEndInputValue = startInputParts.date
    ? mergeDateTimeInput(
        addDaysToCalendarDate(startInputParts.date, schedulingDefaults.minEndOffsetDays),
        schedulingDefaults.defaultEndTime,
      )
    : ''
  const maxEndInputValue = startAtDate
    ? formatDateTimeForPstInput(
        new Date(
          startAtDate.getTime() +
            (periodMetaQuery.data?.max_window_days ?? 365) * 24 * 60 * 60 * 1000,
        ),
      )
    : ''
  const minEndDate = minEndInputValue.slice(0, 10)
  const minEndTime = minEndInputValue.slice(11, 16)
  const maxEndDate = maxEndInputValue.slice(0, 10)
  const maxEndTime = maxEndInputValue.slice(11, 16)
  const minimumEndAtDate = parseInputAsPst(minEndInputValue)
  const maximumEndAtDate = parseInputAsPst(maxEndInputValue)
  const minEndCalendarDate = parseCalendarDateValue(minEndDate)
  const maxEndCalendarDate = parseCalendarDateValue(maxEndDate)
  const oneOffAnchorSlice =
    assignmentMutationMode === 'create' && selectedYear && selectedTerm
      ? getAnchorSliceBounds(selectedTerm.semester, selectedYear)
      : null
  const oneOffStartMinDate = oneOffAnchorSlice
    ? minStartCalendarDate
      ? new Date(Math.max(oneOffAnchorSlice.startDate.getTime(), minStartCalendarDate.getTime()))
      : oneOffAnchorSlice.startDate
    : minStartCalendarDate
  const oneOffStartMaxDate = oneOffAnchorSlice
    ? new Date(
        oneOffAnchorSlice.endDate.getFullYear(),
        oneOffAnchorSlice.endDate.getMonth(),
        oneOffAnchorSlice.endDate.getDate() - schedulingDefaults.minEndOffsetDays,
      )
    : undefined
  const oneOffStartCalendarDefaultMonth = resolveCalendarDefaultMonth({
    selectedDate: parseCalendarDateValue(startInputParts.date),
    minDate: oneOffStartMinDate,
    maxDate: oneOffStartMaxDate,
  })
  const selectedTermOccupiedWindows =
    assignmentMutationMode === 'create' && selectedTerm
      ? (plannerOccupiedWindowsByTermId.get(selectedTerm.id) ?? [])
      : []
  const oneOffStartDateDisabled = [
    oneOffStartMinDate ? { before: oneOffStartMinDate } : null,
    oneOffStartMaxDate ? { after: oneOffStartMaxDate } : null,
    ...selectedTermOccupiedWindows
      .map((window) => buildCalendarRangeMatcher(window.startDate, window.endDate))
      .filter((matcher): matcher is { from: Date; to: Date } => matcher != null),
  ].filter(
    (rule): rule is { before: Date } | { after: Date } | { from: Date; to: Date } => rule != null,
  )
  const oneOffEndMaxDate =
    oneOffAnchorSlice && maxEndCalendarDate
      ? new Date(Math.min(oneOffAnchorSlice.endDate.getTime(), maxEndCalendarDate.getTime()))
      : (oneOffAnchorSlice?.endDate ?? maxEndCalendarDate)
  const oneOffEndDateDisabled =
    startAtDate != null
      ? [
          minEndCalendarDate ? { before: minEndCalendarDate } : null,
          oneOffEndMaxDate ? { after: oneOffEndMaxDate } : null,
          ...selectedTermOccupiedWindows
            .map((window) =>
              startInputParts.date && startInputParts.date <= window.endDate
                ? buildCalendarRangeMatcher(
                    window.startDate,
                    oneOffEndMaxDate ? formatCalendarDateValue(oneOffEndMaxDate) : window.endDate,
                  )
                : buildCalendarRangeMatcher(window.startDate, window.endDate),
            )
            .filter((matcher): matcher is { from: Date; to: Date } => matcher != null),
        ].filter(
          (rule): rule is { before: Date } | { after: Date } | { from: Date; to: Date } =>
            rule != null,
        )
      : undefined
  const oneOffEndCalendarDefaultMonth = resolveCalendarDefaultMonth({
    selectedDate: parseCalendarDateValue(endInputParts.date),
    minDate: minEndCalendarDate ?? oneOffStartMinDate,
    maxDate: oneOffEndMaxDate,
  })
  const selectedScheduleRangeLabel =
    startInputParts.date && endInputParts.date
      ? formatCalendarRangeLabel(startInputParts.date, endInputParts.date)
      : null
  const oneOffAnchorGuidanceMessage =
    assignmentMutationMode === 'create' && selectedYear && selectedTerm
      ? buildAnchorRuleMessage(
          selectedTerm.semester,
          selectedYear.label,
          resolveAnchorCalendarYear(selectedTerm.semester, selectedYear) ?? selectedYear.year_start,
        )
      : null
  const recurringSlotValidationById = useMemo(
    () =>
      Object.fromEntries(
        recurringSlots.map((slot) => [slot.id, getRecurringSlotValidationError(slot)]),
      ) as RecurringSlotErrorState,
    [getRecurringSlotValidationError, recurringSlots],
  )
  const recurringSlotSectionError =
    enabledRecurringSlots.length === 0
      ? 'Enable at least 1 slot before review.'
      : !recurringCoverageState.hasCoreCoverage
        ? 'Cover 1st Semester and 2nd Semester across the selected years before review.'
        : enabledRecurringSlots.length < 2 && !recurringCoverageState.allowsSingleSlotGapFill
          ? 'Enable at least 2 slots unless this run is only filling an uncovered gap.'
          : enabledRecurringSlots.find((slot) => recurringSlotValidationById[slot.id] != null)
            ? 'Resolve the highlighted recurring slot issues before review.'
            : null
  const recurringStartYearBlocked =
    plannerMode === 'recurring' &&
    assignmentMutationMode === 'create' &&
    selectedRecurringStartYearEligibility != null &&
    !selectedRecurringStartYearEligibility.isEligible
  const academicSliceComplete = Boolean(
    formState.schoolYearId &&
      formState.modalityId &&
      (plannerMode === 'recurring'
        ? formState.academicYearCount
        : formState.termId && formState.assessmentPeriod),
  )

  const startValidationError = (): string | null => {
    if (periodMetaQuery.isLoading) {
      return 'Scheduling rules are still loading. Please wait a moment and try again.'
    }
    if (periodMetaQuery.isError) {
      return 'Unable to load scheduling rules. Retry before scheduling.'
    }
    if (!startInputParts.date || !displayedStartTime) {
      return 'Enter a start date and time.'
    }
    if (!startAtDate) {
      return 'Enter a valid start date and time.'
    }
    if (assignmentMutationMode === 'create') {
      if (startAtDate.getTime() < roundedServerNow.getTime()) {
        return 'Start time cannot be in the past.'
      }
      if (startAtDate.getTime() < minimumStartAt.getTime()) {
        return `Start time must be at least ${schedulingDefaults.minStartLeadHours} hours ahead.`
      }
    }
    return null
  }

  const validStartWindow = academicSliceComplete && startValidationError() == null
  const canEditEndWindow = academicSliceComplete && Boolean(startAtDate)
  useEffect(() => {
    if (editingAssignment != null) {
      return
    }
    if (academicSliceComplete) {
      return
    }
    setFormState((prev) => {
      if (
        !prev.startAt &&
        !prev.endAt &&
        prev.templateMode == null &&
        !prev.sharedTemplateId &&
        !prev.studentTemplateId &&
        !prev.departmentHeadTemplateId
      ) {
        return prev
      }
      return {
        ...prev,
        startAt: '',
        endAt: '',
        templateMode: null,
        sharedTemplateId: '',
        studentTemplateId: '',
        departmentHeadTemplateId: '',
      }
    })
    setStartTimeDraft(schedulingDefaults.defaultStartTime)
    setEndTimeDraft(schedulingDefaults.defaultEndTime)
    setTemplateSectionUnlocked(false)
    clearSectionErrors('schedule', 'template')
  }, [
    academicSliceComplete,
    clearSectionErrors,
    editingAssignment,
    schedulingDefaults.defaultEndTime,
    schedulingDefaults.defaultStartTime,
  ])

  useEffect(() => {
    if (plannerMode !== 'recurring' || assignmentMutationMode !== 'create') {
      return
    }
    const unavailableEnabledSlotIds = recurringSlots
      .filter(
        (slot) =>
          slot.enabled &&
          (recurringStartYearBlocked || recurringSlotAvailabilityById[slot.id]?.isUnavailable),
      )
      .map((slot) => slot.id)
    if (unavailableEnabledSlotIds.length === 0) {
      return
    }
    setSummaryError(null)
    clearSectionErrors('schedule', 'template')
    setRecurringSlotErrors((prev) => ({
      ...prev,
      ...Object.fromEntries(unavailableEnabledSlotIds.map((slotId) => [slotId, null])),
    }))
    setRecurringSlots((prev) =>
      prev.map((slot) =>
        unavailableEnabledSlotIds.includes(slot.id)
          ? { ...slot, enabled: false, startAt: '', endAt: '' }
          : slot,
      ),
    )
    setExpandedRecurringSlotIds((prev) =>
      prev.filter((slotId) => !unavailableEnabledSlotIds.includes(slotId)),
    )
  }, [
    assignmentMutationMode,
    clearSectionErrors,
    plannerMode,
    recurringStartYearBlocked,
    recurringSlotAvailabilityById,
    recurringSlots,
  ])

  useEffect(() => {
    const slotIdsWithErrors = recurringSlots
      .filter((slot) => recurringSlotValidationById[slot.id] || recurringSlotErrors[slot.id])
      .map((slot) => slot.id)
    if (slotIdsWithErrors.length === 0) {
      return
    }
    setExpandedRecurringSlotIds((prev) => Array.from(new Set([...prev, ...slotIdsWithErrors])))
  }, [recurringSlotErrors, recurringSlotValidationById, recurringSlots])

  useEffect(() => {
    if (!validStartWindow) {
      return
    }
    setTemplateSectionUnlocked(true)
  }, [validStartWindow])

  useEffect(() => {
    if (!validStartWindow || !minimumEndAtDate || !minEndInputValue) {
      return
    }
    const endWithinBounds =
      endAtDate != null &&
      endAtDate.getTime() >= minimumEndAtDate.getTime() &&
      (!maximumEndAtDate || endAtDate.getTime() <= maximumEndAtDate.getTime())
    if (endWithinBounds) {
      return
    }
    setFormState((prev) =>
      prev.endAt === minEndInputValue
        ? prev
        : {
            ...prev,
            endAt: minEndInputValue,
          },
    )
    setEndTimeDraft(schedulingDefaults.defaultEndTime)
  }, [
    endAtDate,
    maxEndInputValue,
    maximumEndAtDate,
    minEndInputValue,
    minimumEndAtDate,
    schedulingDefaults.defaultEndTime,
    validStartWindow,
  ])

  const handleEndDateChange = (value: string) => {
    if (!value) {
      setEndTimeDraft(schedulingDefaults.defaultEndTime)
      updateForm('endAt', '')
      return
    }
    const minimumTimeForDate = value === minEndDate ? schedulingDefaults.defaultEndTime : undefined
    const maximumTimeForDate = value === maxEndDate ? maxEndTime || undefined : undefined
    const nextTime =
      value === minEndDate
        ? schedulingDefaults.defaultEndTime
        : clampTimeValue(
            displayedEndTime,
            minimumTimeForDate,
            maximumTimeForDate,
            schedulingDefaults.defaultEndTime,
          )
    setEndTimeDraft(nextTime)
    updateForm('endAt', mergeDateTimeInput(value, nextTime))
  }

  const handleEndTimeChange = (value: string) => {
    setSummaryError(null)
    clearSectionErrors('schedule', 'template')
    setEndTimeDraft(value)
    if (!endInputParts.date) {
      return
    }
    updateForm('endAt', mergeDateTimeInput(endInputParts.date, value))
  }

  const handleEndTimeBlur = (value: string) => {
    const minimumTimeForDate =
      endInputParts.date === minEndDate ? minEndTime || undefined : undefined
    const maximumTimeForDate =
      endInputParts.date === maxEndDate ? maxEndTime || undefined : undefined
    const nextTime = clampTimeValue(
      value,
      minimumTimeForDate,
      maximumTimeForDate,
      schedulingDefaults.defaultEndTime,
    )
    setEndTimeDraft(nextTime)
    if (!endInputParts.date) {
      return
    }
    updateForm('endAt', mergeDateTimeInput(endInputParts.date, nextTime))
  }

  const resolveSelectedTemplates = (): ReviewTemplateRow[] => {
    if (formState.templateMode == null) {
      return []
    }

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

  const academicValidationError = (): string | null => {
    if (termsQuery.isLoading || modalitiesQuery.isLoading) {
      return 'Academic scheduling references are still loading. Please wait a moment and try again.'
    }
    if (termsQuery.isError || modalitiesQuery.isError) {
      return 'Unable to load school years, semesters, or modalities. Retry before scheduling.'
    }
    if (!formState.schoolYearId) {
      return plannerMode === 'recurring'
        ? 'Select the starting academic year before scheduling.'
        : 'Select a school year before scheduling.'
    }
    if (plannerMode !== 'recurring' && !formState.termId) {
      return 'Select a semester before scheduling.'
    }
    if (!formState.modalityId) {
      return 'Select a modality before scheduling.'
    }
    if (!selectedYear || (plannerMode !== 'recurring' && !selectedTerm) || !selectedModality) {
      return 'The selected academic references could not be resolved.'
    }
    if (plannerMode === 'recurring') {
      if (selectedRecurringStartYearBlockingMessage) {
        return selectedRecurringStartYearBlockingMessage
      }
      const years = Number(formState.academicYearCount)
      if (!Number.isInteger(years) || years < 0) {
        return 'Enter how many additional academic years the multi-year schedule should cover.'
      }
      return null
    }
    return null
  }

  const scheduleValidationError = (): string | null => {
    const startError = startValidationError()
    if (startError) {
      return startError
    }
    if (!endInputParts.date || !displayedEndTime) {
      return 'Enter an end date and time.'
    }
    if (!startAtDate || !endAtDate || !minimumEndAtDate) {
      return 'Enter a valid end date and time.'
    }
    const anchorError =
      assignmentMutationMode === 'create' && selectedTerm
        ? validateAnchoredWindowYears({
            semester: selectedTerm.semester,
            schoolYear: selectedYear,
            startAt: startAtDate,
            endAt: endAtDate,
          })
        : null
    if (anchorError) {
      return anchorError
    }
    if (endAtDate.getTime() <= startAtDate.getTime()) {
      return 'End date must be later than the start date.'
    }
    if (endAtDate.getTime() < minimumEndAtDate.getTime()) {
      return `End date must be at least ${schedulingDefaults.minEndOffsetDays} days later and stay at ${schedulingDefaults.defaultEndTime} on the earliest allowed end day.`
    }
    if (maximumEndAtDate && endAtDate.getTime() > maximumEndAtDate.getTime()) {
      return `Evaluation windows cannot exceed ${periodMetaQuery.data?.max_window_days ?? 365} days.`
    }
    if (
      assignmentMutationMode === 'create' &&
      selectedTerm &&
      !oneOffTermAvailabilityById
        .get(selectedTerm.id)
        ?.availableAssessmentPeriods.includes(formState.assessmentPeriod)
    ) {
      return 'This semester and assessment period already has a scheduled assignment.'
    }
    if (
      assignmentMutationMode === 'create' &&
      startInputParts.date &&
      endInputParts.date &&
      selectedTermOccupiedWindows.some((window) =>
        calendarDateRangesOverlap(startInputParts.date, endInputParts.date, window),
      )
    ) {
      return 'This schedule overlaps an existing assignment in the same semester.'
    }
    return null
  }

  const scheduleSectionVisible = academicSliceComplete || editingAssignment != null
  const templateSectionVisible =
    editingAssignment != null ||
    (plannerMode === 'recurring'
      ? academicSliceComplete && !recurringStartYearBlocked && recurringSlotSectionError == null
      : academicSliceComplete && (templateSectionUnlocked || scheduleValidationError() == null))

  const templateValidationError = (): string | null => {
    if (schedulingTemplatesQuery.isLoading) {
      return 'Eligible templates are still loading. Please wait a moment and try again.'
    }
    if (schedulingTemplatesQuery.isError) {
      return 'Unable to load eligible templates right now.'
    }
    if (!hasAnyEligibleTemplates) {
      return 'No Evaluation Form templates are ready for scheduling yet.'
    }
    if (formState.templateMode == null) {
      return 'Choose whether this assignment uses separate templates or a shared template.'
    }
    if (plannerMode === 'recurring' && formState.templateMode !== 'shared') {
      return 'Multi-year scheduling reuses one shared evaluation form template.'
    }
    if (selectedTemplateModeNotice) {
      return selectedTemplateModeNotice.title
    }
    if (formState.templateMode === 'shared' && !formState.sharedTemplateId) {
      return 'Select a shared template before scheduling.'
    }
    if (formState.templateMode === 'separate' && !formState.studentTemplateId) {
      return 'Select a student template before scheduling.'
    }
    if (formState.templateMode === 'separate' && !formState.departmentHeadTemplateId) {
      return 'Select a department-head template before scheduling.'
    }
    if (resolveSelectedTemplates().length === 0) {
      return 'Selected templates are no longer eligible. Refresh the page and try again.'
    }
    return null
  }

  const reviewValidationFailure = (): { section: ComposerSection; message: string } | null => {
    const academicError = academicValidationError()
    if (academicError) {
      return { section: 'academic', message: academicError }
    }
    if (plannerMode === 'recurring') {
      if (recurringSlotSectionError) {
        return { section: 'schedule', message: recurringSlotSectionError }
      }
    } else {
      const scheduleError = scheduleValidationError()
      if (scheduleError) {
        return { section: 'schedule', message: scheduleError }
      }
    }
    const templateError = templateValidationError()
    if (templateError) {
      return { section: 'template', message: templateError }
    }
    return null
  }

  const canReviewSchedule =
    !reviewValidationFailure() &&
    !isSaving &&
    !isCreatingRecurringPlan &&
    !isReplacing &&
    !isValidatingSchedule &&
    !isValidatingRecurringPlan
  const composerBlockedByMissingTemplates =
    showAssignmentComposer &&
    !periodMetaQuery.isLoading &&
    !periodMetaQuery.isError &&
    hasZeroSchedulingTemplates &&
    assignmentMutationMode === 'create'

  const buildValidationPayload = (): AssignmentValidationInput | null => {
    if (!startAtDate || !endAtDate || formState.templateMode == null) {
      return null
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

    return {
      school_year_id: Number(formState.schoolYearId),
      term_id: Number(formState.termId),
      modality_id: Number(formState.modalityId),
      assessment_period: formState.assessmentPeriod,
      start_at: startAtDate.toISOString(),
      end_at: endAtDate.toISOString(),
      notification_enabled: notifyParticipants,
      template_setup: templateSetup,
    }
  }

  const buildRecurringPlanPayload = (): RecurringAssignmentPlanCreateInput | null => {
    if (
      formState.templateMode !== 'shared' ||
      !selectedYear ||
      !selectedModality ||
      !formState.sharedTemplateId
    ) {
      return null
    }
    const academicYearCount = Number(formState.academicYearCount)
    if (!Number.isInteger(academicYearCount) || academicYearCount < 0) {
      return null
    }
    const slots: RecurringAssignmentPlanSlotInput[] = recurringSlots
      .filter((slot) => slot.enabled)
      .map((slot) => ({
        semester: slot.semester,
        assessment_period: slot.assessmentPeriod,
        start_at: parseInputAsPst(slot.startAt)?.toISOString() ?? '',
        end_at: parseInputAsPst(slot.endAt)?.toISOString() ?? '',
      }))
    if (slots.length < 1 || slots.some((slot) => !slot.start_at || !slot.end_at)) {
      return null
    }
    return {
      start_school_year_id: Number(formState.schoolYearId),
      academic_year_count: academicYearCount,
      modality_id: Number(formState.modalityId),
      shared_template_id: Number(formState.sharedTemplateId),
      notification_enabled: notifyParticipants,
      slots,
      confirmation_phrase: RECURRING_SUMMARY_CONFIRM_PHRASE,
    }
  }

  const handleReviewAssignment = async () => {
    const validationFailure = reviewValidationFailure()
    if (validationFailure) {
      setSectionErrors({
        ...EMPTY_SECTION_ERRORS,
        [validationFailure.section]: validationFailure.message,
      })
      return
    }

    if (plannerMode === 'recurring') {
      const payload = buildRecurringPlanPayload()
      const selectedTemplate = resolveSelectedTemplates()[0]
      if (!payload || !selectedYear || !selectedModality || !selectedTemplate) {
        const message = 'The selected assignment details could not be prepared for review.'
        setSectionErrors({ ...EMPTY_SECTION_ERRORS, academic: message })
        return
      }
      try {
        const preview = await validateAssignmentBatch(payload)
        const recurringSnapshot: RecurringPlanReviewSnapshot = {
          kind: 'recurring',
          startSchoolYearLabel: preview.start_school_year_label,
          modalityLabel: preview.modality_label,
          academicYearCount: preview.academic_year_count,
          coveredSpanLabel: preview.covered_span_label,
          notificationEnabled: preview.notification_enabled,
          template: selectedTemplate,
          autoCreatedSchoolYears: preview.auto_created_school_years.map((year) => ({
            label: year.label,
          })),
          slots: preview.slots.map((slot) => ({
            id: getRecurringSlotId(slot.semester, slot.assessment_period),
            label: `${slot.semester} - ${slot.assessment_label}`,
            assessmentLabel: slot.assessment_label,
            startAt: slot.first_start_at,
            endAt: slot.first_end_at,
          })),
        }
        setSectionErrors(EMPTY_SECTION_ERRORS)
        setSummaryConfirmationValue('')
        setSummaryError(null)
        setSummarySnapshot(recurringSnapshot)
        setSummaryOpen(true)
      } catch (error) {
        const code =
          isAxiosError(error) && typeof error.response?.data?.error?.code === 'string'
            ? error.response.data.error.code
            : undefined
        const message =
          isAxiosError(error) && error.response?.data?.error?.message
            ? error.response.data.error.message
            : 'Unable to validate the multi-year schedule. Please review the plan and try again.'
        const section = mapAssignmentErrorToSection(code)
        setSummaryOpen(false)
        setSummaryConfirmationValue('')
        setSummaryError(null)
        setSectionErrors({ ...EMPTY_SECTION_ERRORS, [section]: message })
        logger.error({
          error,
          context: 'AssignmentPage:validateAssignmentBatch',
        })
      }
      return
    }

    const payload = buildValidationPayload()
    if (
      !payload ||
      !selectedYear ||
      !selectedTerm ||
      !selectedModality ||
      formState.templateMode == null
    ) {
      const message = 'The selected assignment details could not be prepared for review.'
      setSectionErrors({ ...EMPTY_SECTION_ERRORS, academic: message })
      return
    }

    const reviewSnapshot: AssignmentReviewSnapshot = {
      kind: 'single',
      schoolYearLabel: selectedYear.label,
      semesterLabel: selectedTerm.label,
      modalityLabel: selectedModality.label,
      assessmentLabel: formatAssessmentLabel(formState.assessmentPeriod),
      startAt: payload.start_at,
      endAt: payload.end_at,
      notificationEnabled: notifyParticipants,
      templateMode: formState.templateMode,
      assignments: resolveSelectedTemplates(),
    }

    if (assignmentMutationMode === 'edit') {
      setSectionErrors(EMPTY_SECTION_ERRORS)
      setSummaryConfirmationValue('')
      setSummaryError(null)
      setSummarySnapshot(reviewSnapshot)
      setSummaryOpen(true)
      return
    }

    try {
      await validatePeriod(payload)
      setSectionErrors(EMPTY_SECTION_ERRORS)
      setSummaryConfirmationValue('')
      setSummaryError(null)
      setSummarySnapshot(reviewSnapshot)
      setSummaryOpen(true)
    } catch (error) {
      const code =
        isAxiosError(error) && typeof error.response?.data?.error?.code === 'string'
          ? error.response.data.error.code
          : undefined
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to validate the schedule. Please review the draft and try again.'
      const section = mapAssignmentErrorToSection(code)
      setSummaryOpen(false)
      setSummaryConfirmationValue('')
      setSummaryError(null)
      setSectionErrors({ ...EMPTY_SECTION_ERRORS, [section]: message })
      logger.error({
        error,
        context: 'AssignmentPage:validatePeriod',
      })
    }
  }

  const submitPeriodSchedule = async () => {
    if (plannerMode === 'recurring' && assignmentMutationMode === 'create') {
      const payload = buildRecurringPlanPayload()
      if (!payload) {
        setSummaryConfirmationValue('')
        setSummaryError('The multi-year schedule could not be prepared for scheduling.')
        return
      }

      try {
        await createAssignmentBatch(payload)
        toast.success('Evaluation assignments scheduled.')
        closeComposerImmediately()
      } catch (error) {
        const message =
          isAxiosError(error) && error.response?.data?.error?.message
            ? error.response.data.error.message
            : 'Unable to schedule the multi-year assignments. Please try again.'
        setSummaryConfirmationValue('')
        setSummaryError(message)
        logger.error({
          error,
          context: 'AssignmentPage:createAssignmentBatch',
        })
      }
      return
    }

    const payload = buildValidationPayload()
    if (!payload) {
      setSummaryConfirmationValue('')
      setSummaryError('The schedule window could not be parsed. Please review the inputs again.')
      return
    }

    if (editingAssignment) {
      try {
        await replacePeriod({
          periodId: editingAssignment.id,
          payload: {
            ...payload,
            version: editingAssignment.version,
          },
        })
        toast.success('Assignment updated.')
        closeComposerImmediately()
      } catch (error) {
        const code =
          isAxiosError(error) && typeof error.response?.data?.error?.code === 'string'
            ? error.response.data.error.code
            : undefined
        const message =
          isAxiosError(error) && error.response?.data?.error?.message
            ? error.response.data.error.message
            : 'Unable to update the assignment. Please try again.'
        if (code === 'ASSIGNMENT_VERSION_CONFLICT') {
          void queryClient.invalidateQueries({
            queryKey: ['evaluation-period', editingAssignment.id],
          })
          void queryClient.invalidateQueries({ queryKey: ['evaluation-periods'] })
        }
        setSummaryError(message)
        logger.error({
          error,
          context: 'AssignmentPage:replacePeriod',
        })
      }
      return
    }

    try {
      await createPeriod({
        ...payload,
        confirmation_phrase: SUMMARY_CONFIRM_PHRASE,
      })
      toast.success('Evaluation assignment scheduled.')
      closeComposerImmediately()
    } catch (error) {
      const message =
        isAxiosError(error) && error.response?.data?.error?.message
          ? error.response.data.error.message
          : 'Unable to schedule the assignment. Please try again.'
      setSummaryConfirmationValue('')
      setSummaryError(message)
      logger.error({
        error,
        context: 'AssignmentPage:createPeriod',
      })
    }
  }

  const selectedTemplateIdForUsage =
    formState.templateMode == null
      ? null
      : formState.templateMode === 'shared'
        ? Number(formState.sharedTemplateId || '0') || null
        : Number(formState.studentTemplateId || formState.departmentHeadTemplateId || '0') || null

  useEffect(() => {
    setUsageTemplateId(selectedTemplateIdForUsage)
  }, [selectedTemplateIdForUsage])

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
        description="Schedule one-off or multi-year evaluation assignments and keep the workspace synced with live backend data."
        actions={
          <>
            <Button variant="outline" onClick={() => handleSchoolYearManagerOpenChange(true)}>
              Manage School Years
            </Button>
            <Button onClick={openCreateComposer}>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              New Assignment
            </Button>
            {!assignmentKpisHidden ? (
              <KpiVisibilityToggleButton
                hidden={assignmentKpisHidden}
                isPending={saveKpiVisibilityPreference.isPending}
                onToggle={handleKpiVisibilityChange}
                className="h-8 px-3"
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
            <FileText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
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
          onOpenDetail={openAssignmentDetail}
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

      <AssignmentDetailDialog
        open={assignmentDetailOpen}
        period={assignmentDetailQuery.data}
        actionLockMinutes={periodMetaQuery.data?.action_lock_minutes ?? 30}
        isLoading={assignmentDetailQuery.isLoading}
        isError={assignmentDetailQuery.isError && !assignmentDetailQuery.data}
        auditOpen={assignmentAuditOpen}
        isMobile={isMobile}
        actionError={detailActionError}
        onOpenChange={handleAssignmentDetailOpenChange}
        onAuditOpenChange={setAssignmentAuditOpen}
        onRetry={() => assignmentDetailQuery.refetch()}
        onEdit={openEditComposer}
        onArchive={() => openAssignmentDetailAction('archive')}
        onRestore={() => openAssignmentDetailAction('restore')}
        isArchiving={isArchiving}
        isRestoring={isRestoring}
      />
      <Sheet
        open={assignmentDetailOpen && isMobile && assignmentAuditOpen}
        onOpenChange={setAssignmentAuditOpen}
      >
        <SheetContent
          side="right"
          aria-label="Assignment audit log"
          className="w-[88vw] sm:max-w-md"
        >
          <SheetHeader className="border-b border-border px-5 py-5">
            <SheetTitle>Audit log</SheetTitle>
            <SheetDescription>
              History for{' '}
              {assignmentDetailQuery.data
                ? buildAssignmentTermLabel(assignmentDetailQuery.data)
                : 'this assignment'}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-5 py-5">
            <AssignmentAuditHistoryBody
              period={assignmentDetailQuery.data}
              isLoading={assignmentDetailQuery.isLoading}
              isError={assignmentDetailQuery.isError && !assignmentDetailQuery.data}
              onRetry={() => assignmentDetailQuery.refetch()}
            />
          </div>
        </SheetContent>
      </Sheet>

      <AssignmentLifecycleActionDialog
        open={pendingDetailAction != null}
        action={pendingDetailAction}
        errorMessage={detailActionError}
        isSubmitting={isDetailActionPending}
        onOpenChange={handleAssignmentDetailActionDialogOpenChange}
        onConfirm={(confirmationPhrase) => void submitAssignmentDetailAction(confirmationPhrase)}
      />

      <Dialog open={showSchoolYearManager} onOpenChange={handleSchoolYearManagerOpenChange}>
        <DialogContent className="w-[min(96vw,1100px)] !max-w-[1100px] gap-0 overflow-hidden p-0">
          <div className="flex max-h-[88vh] flex-col">
            <DialogHeader className="border-b border-border px-4 py-5 pr-[4.75rem] text-left sm:px-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <DialogTitle>Manage School Years</DialogTitle>
                  <DialogDescription>
                    Create, search, and update planning years without leaving the assignment
                    workspace.
                  </DialogDescription>
                </div>

                <Button
                  type="button"
                  onClick={openCreateSchoolYearDialog}
                  className="w-full sm:mt-1 sm:mr-3 sm:w-auto sm:shrink-0"
                >
                  <Plus className="mr-2 size-4" aria-hidden="true" />
                  Create School Year
                </Button>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
              <div className="space-y-4">
                <FiltersToolbar
                  search={
                    <div className="relative w-full">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={schoolYearSearchInput}
                        onChange={(event) => setSchoolYearSearchInput(event.target.value)}
                        placeholder="Search school years"
                        className="h-11 bg-background pl-10 pr-10"
                        aria-label="Search school years"
                      />
                      {schoolYearSearchInput ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="absolute right-1 top-1/2 size-8 -translate-y-1/2"
                          aria-label="Clear school year search"
                          onClick={() => {
                            setSchoolYearSearchInput('')
                            setRouteSearch(
                              (prev) =>
                                updateSchoolYearManagerSearchState(prev, {
                                  schoolYearSearch: undefined,
                                  schoolYearPage: '1',
                                }),
                              { replace: true },
                            )
                          }}
                        >
                          <X className="size-4 text-muted-foreground" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  }
                  filtersClassName="justify-start lg:justify-end"
                  filters={
                    <>
                      <div className="w-full sm:w-[220px]">
                        <StatusFilterDropdown
                          value={schoolYearStatusFilter}
                          options={SCHOOL_YEAR_STATUS_OPTIONS}
                          allValue="all"
                          onValueChange={(value) =>
                            setRouteSearch(
                              (prev) =>
                                updateSchoolYearManagerSearchState(prev, {
                                  schoolYearStatus: value === 'all' ? undefined : value,
                                  schoolYearPage: '1',
                                }),
                              { replace: true },
                            )
                          }
                          triggerPlaceholder="All school years"
                          allOptionLabel="All school years"
                          ariaLabel="Filter school years by status"
                          triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                          matchTriggerWidth
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-11 w-11 shrink-0"
                        onClick={clearSchoolYearFilters}
                        disabled={!hasActiveSchoolYearFilters}
                        aria-label="Reset school year filters"
                      >
                        <RotateCcw className="size-4" aria-hidden="true" />
                      </Button>
                    </>
                  }
                />

                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <div className="md:overflow-x-auto">
                    <SchoolYearManagerTable
                      rows={schoolYearManagerQuery.data?.data ?? []}
                      isLoading={schoolYearManagerQuery.isLoading && !schoolYearManagerQuery.data}
                      isError={schoolYearManagerQuery.isError && !schoolYearManagerQuery.data}
                      hasActiveFilters={hasActiveSchoolYearFilters}
                      currentYear={currentSchoolYearReference}
                      updatingSchoolYearId={updatingSchoolYearId}
                      updatingSchoolYearTermsId={updatingSchoolYearTermsId}
                      onRetry={() => schoolYearManagerQuery.refetch()}
                      onClearFilters={clearSchoolYearFilters}
                      onEditTerms={openEditSchoolYearTermsDialog}
                      onToggleActive={(row, nextActive) =>
                        void handleToggleSchoolYearActive(row, nextActive)
                      }
                    />
                  </div>

                  {schoolYearManagerPagination ? (
                    <div className="border-t border-border px-4 py-3">
                      <TablePagination
                        pagination={{
                          page: safeSchoolYearPage,
                          pageSize: schoolYearManagerPagination.pageSize,
                          totalItems: schoolYearTotalItems,
                          totalPages: schoolYearTotalPages,
                        }}
                        onPageChange={(nextPage) =>
                          setRouteSearch(
                            (prev) => ({
                              ...prev,
                              schoolYearPage: String(nextPage),
                            }),
                            { replace: true },
                          )
                        }
                        onPageSizeChange={(nextPageSize) =>
                          setRouteSearch(
                            (prev) => ({
                              ...prev,
                              schoolYearPageSize: String(nextPageSize),
                              schoolYearPage: '1',
                            }),
                            { replace: true },
                          )
                        }
                        pageSizeOptions={SCHOOL_YEAR_PAGE_SIZE_OPTIONS}
                        isUpdating={showSchoolYearsUpdating}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showCreateSchoolYearDialog}
        onOpenChange={handleCreateSchoolYearDialogOpenChange}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>Create School Year</DialogTitle>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={(event) => void handleCreateSchoolYearSubmit(event)}
          >
            <div className="space-y-2">
              <Label htmlFor="create-school-year-start-input">Start year</Label>
              <Input
                id="create-school-year-start-input"
                value={createSchoolYearStart}
                onChange={(event) => {
                  setCreateSchoolYearStart(event.target.value.replace(/\D+/g, '').slice(0, 4))
                  setCreateSchoolYearYearError(null)
                  setCreateSchoolYearSubmitError(null)
                }}
                inputMode="numeric"
                placeholder="Enter starting school year"
                autoFocus
                aria-invalid={createSchoolYearYearMessage != null}
              />
              {nextSchoolYearPreview ? (
                <SchoolYearPreviewCard preview={nextSchoolYearPreview} />
              ) : null}
              {isCreateSchoolYearValidationPending && createSchoolYearStartValidation == null ? (
                <p className="text-sm text-muted-foreground">Checking school year availability…</p>
              ) : null}
              {createSchoolYearYearMessage ? (
                <p className="text-sm text-destructive">{createSchoolYearYearMessage}</p>
              ) : null}
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-foreground">Available terms</legend>
              <SchoolYearTermsChecklist
                options={SCHOOL_YEAR_TERM_OPTIONS}
                selectedTerms={createSchoolYearTerms}
                onCheckedChange={handleCreateSchoolYearTermCheckedChange}
              />

              {hasSingleCreateSchoolYearTerm ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>
                    One-term school years are allowed, but most academic years include more than one
                    term.
                  </p>
                </div>
              ) : null}

              {createSchoolYearTermsError ? (
                <p className="text-sm text-destructive">{createSchoolYearTermsError}</p>
              ) : null}
            </fieldset>

            {createSchoolYearSubmitError ? (
              <p className="text-sm text-destructive">{createSchoolYearSubmitError}</p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleCreateSchoolYearDialogOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  isCreatingSchoolYear ||
                  createSchoolYearStartValidation != null ||
                  createSchoolYearTermsValidation != null ||
                  isCreateSchoolYearValidationPending ||
                  createSchoolYearDuplicateMessage != null
                }
              >
                {isCreatingSchoolYear ? (
                  <span className="inline-flex items-center">
                    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    Creating
                  </span>
                ) : (
                  'Create school year'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showEditSchoolYearTermsDialog}
        onOpenChange={handleEditSchoolYearTermsDialogOpenChange}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>Edit School Year Terms</DialogTitle>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={(event) => void handleEditSchoolYearTermsSubmit(event)}
          >
            {editingSchoolYear ? <SchoolYearPreviewCard preview={editingSchoolYear.label} /> : null}

            {editSchoolYearTermsQuery.isLoading ? (
              <div className="space-y-3" aria-hidden="true">
                <Skeleton className="h-4 w-32" />
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                  {Array.from({ length: SCHOOL_YEAR_TERM_OPTIONS.length }).map((_, index) => (
                    <Skeleton key={`edit-school-year-term-${index}`} className="h-11 w-full" />
                  ))}
                </div>
              </div>
            ) : editSchoolYearTermsQuery.isError ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              >
                Unable to load school year terms. Refresh and try again.
              </div>
            ) : (
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium text-foreground">Available terms</legend>
                <SchoolYearTermsChecklist
                  options={editSchoolYearTermOptions}
                  selectedTerms={editSchoolYearTerms}
                  onCheckedChange={handleEditSchoolYearTermCheckedChange}
                />

                {hasSingleEditSchoolYearTerm ? (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p>
                      One-term school years are allowed, but most academic years include more than
                      one term.
                    </p>
                  </div>
                ) : null}

                {editSchoolYearTermsError ? (
                  <p className="text-sm text-destructive">{editSchoolYearTermsError}</p>
                ) : null}
              </fieldset>
            )}

            {editSchoolYearSubmitError ? (
              <p className="text-sm text-destructive">{editSchoolYearSubmitError}</p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleEditSchoolYearTermsDialogOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  editSchoolYearTermsQuery.isLoading ||
                  editSchoolYearTermsQuery.isError ||
                  !isEditSchoolYearTermsDirty ||
                  editSchoolYearTermsValidation != null ||
                  isUpdatingSchoolYearTerms
                }
              >
                {isUpdatingSchoolYearTerms ? (
                  <span className="inline-flex items-center">
                    <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                    Saving
                  </span>
                ) : (
                  'Save terms'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showSingleTermSchoolYearConfirmDialog}
        onOpenChange={setShowSingleTermSchoolYearConfirmDialog}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>Create school year with one term?</DialogTitle>
            <DialogDescription>
              {nextSchoolYearPreview && selectedCreateSchoolYearTermLabel
                ? `${nextSchoolYearPreview} will include only ${selectedCreateSchoolYearTermLabel}. One-term school years are allowed, but uncommon.`
                : 'One-term school years are allowed, but uncommon.'}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowSingleTermSchoolYearConfirmDialog(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isCreatingSchoolYear}
              onClick={() => {
                setShowSingleTermSchoolYearConfirmDialog(false)
                void submitCreateSchoolYear()
              }}
            >
              {isCreatingSchoolYear ? (
                <span className="inline-flex items-center">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Creating
                </span>
              ) : (
                'Proceed'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showSingleTermEditSchoolYearConfirmDialog}
        onOpenChange={setShowSingleTermEditSchoolYearConfirmDialog}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>Save school year with one term?</DialogTitle>
            <DialogDescription>
              {editingSchoolYear && selectedEditSchoolYearTermLabel
                ? `${editingSchoolYear.label} will include only ${selectedEditSchoolYearTermLabel}. One-term school years are allowed, but uncommon.`
                : 'One-term school years are allowed, but uncommon.'}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowSingleTermEditSchoolYearConfirmDialog(false)}
            >
              Go back
            </Button>
            <Button
              type="button"
              onClick={() => void submitEditSchoolYearTerms()}
              disabled={isUpdatingSchoolYearTerms}
            >
              {isUpdatingSchoolYearTerms ? (
                <span className="inline-flex items-center">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Saving
                </span>
              ) : (
                'Proceed'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showAssignmentComposer}
        onOpenChange={(open) => {
          if (open) {
            setShowAssignmentComposer(true)
            return
          }
          attemptComposerExit({ type: 'close' })
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="w-[min(92vw,920px)] !max-w-[920px] gap-0 overflow-hidden rounded-xl p-0 shadow-xl"
        >
          <div className="flex max-h-[90vh] flex-col">
            <DialogHeader className="border-b border-border bg-background px-6 py-4 text-left">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <DialogTitle className="text-2xl font-semibold text-foreground">
                    {assignmentMutationMode === 'edit'
                      ? 'Edit assignment'
                      : plannerMode === 'recurring'
                        ? 'Schedule multi-year evaluation assignments'
                        : 'Schedule one-off assignment'}
                  </DialogTitle>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  onClick={() => attemptComposerExit({ type: 'close' })}
                  aria-label="Close assignment modal"
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </DialogHeader>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              {composerBlockedByMissingTemplates ? (
                <div>
                  <TemplateAvailabilityNotice
                    onOpenTemplates={openEvaluationTemplates}
                    title="You cannot create an evaluation assignment yet."
                    description="This university does not have any active or assigned Evaluation Form templates that are ready for scheduling. Open Evaluation Form to import a template or create one manually, then return here to schedule the assignment."
                  />
                </div>
              ) : (
                <div className="space-y-6">
                  {assignmentMutationMode === 'create' ? (
                    <section className="space-y-3">
                      {renderSectionHeading('Planning mode', Clock3)}
                      <RadioGroup
                        value={plannerMode}
                        onValueChange={(value) =>
                          setPlannerModeForCreate(value as AssignmentPlannerMode)
                        }
                        className="grid gap-3 md:grid-cols-2"
                      >
                        {PLANNER_MODE_OPTIONS.map((option) => {
                          const selected = plannerMode === option.value
                          return (
                            <label
                              key={option.value}
                              className={cn(
                                'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-4 transition-colors',
                                selected
                                  ? 'border-foreground/30 bg-muted/30'
                                  : 'border-border bg-background hover:bg-muted/20',
                              )}
                            >
                              <RadioGroupItem value={option.value} className="mt-0.5" />
                              <span className="space-y-1">
                                <span className="block text-sm font-medium text-foreground">
                                  {option.label}
                                </span>
                                <span className="block text-sm text-muted-foreground">
                                  {option.description}
                                </span>
                              </span>
                            </label>
                          )
                        })}
                      </RadioGroup>
                    </section>
                  ) : null}

                  <section className="space-y-3">
                    {renderSectionHeading(
                      plannerMode === 'recurring' ? 'Multi-Year Schedule Scope' : 'Academic Term',
                      GraduationCap,
                    )}
                    <div
                      className={cn(
                        'grid grid-cols-1 gap-3 md:grid-cols-2',
                        plannerMode === 'recurring' && assignmentMutationMode === 'create'
                          ? 'lg:grid-cols-3'
                          : 'lg:grid-cols-4',
                      )}
                    >
                      <ComposerSelectField
                        id="school-year"
                        label={
                          plannerMode === 'recurring' ? 'Starting academic year' : 'School year'
                        }
                        value={formState.schoolYearId}
                        options={schoolYearSelectOptions}
                        onChange={(value) => updateForm('schoolYearId', value)}
                        placeholder={
                          plannerMode === 'recurring'
                            ? 'Select a starting academic year'
                            : 'Select a school year'
                        }
                        ariaInvalid={sectionErrors.academic != null}
                      />
                      {plannerMode === 'recurring' && assignmentMutationMode === 'create' ? (
                        <div className="space-y-2">
                          <Label htmlFor="academic-year-count">Additional academic years</Label>
                          <Input
                            id="academic-year-count"
                            value={formState.academicYearCount}
                            onChange={(event) =>
                              updateForm(
                                'academicYearCount',
                                event.target.value.replace(/\D+/g, '').slice(0, 2),
                              )
                            }
                            inputMode="numeric"
                            placeholder="Enter additional years"
                            aria-invalid={sectionErrors.academic != null}
                          />
                        </div>
                      ) : (
                        <ComposerSelectField
                          id="term-id"
                          label="Semester"
                          value={formState.termId}
                          options={termSelectOptions}
                          onChange={(value) => updateForm('termId', value)}
                          placeholder="Select a semester"
                          disabled={!selectedYear}
                          ariaInvalid={sectionErrors.academic != null}
                        />
                      )}
                      <ComposerSelectField
                        id="modality-id"
                        label="Modality"
                        value={formState.modalityId}
                        options={modalitySelectOptions}
                        onChange={(value) => updateForm('modalityId', value)}
                        placeholder="Select a modality"
                        ariaInvalid={sectionErrors.academic != null}
                      />
                      {plannerMode === 'one_off' || assignmentMutationMode === 'edit' ? (
                        <ComposerSelectField
                          id="assessment-period"
                          label="Assessment period"
                          value={formState.assessmentPeriod}
                          options={assessmentPeriodSelectOptions}
                          onChange={(value) =>
                            updateForm('assessmentPeriod', value as AssignmentAssessmentPeriod)
                          }
                          placeholder="Select an assessment period"
                        />
                      ) : null}
                    </div>
                    {plannerMode === 'recurring' &&
                    assignmentMutationMode === 'create' &&
                    recurringStartYearHelperMessage &&
                    !selectedRecurringStartYearBlockingMessage ? (
                      <div className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                        {recurringStartYearHelperMessage}
                      </div>
                    ) : null}
                    {plannerMode === 'recurring' &&
                    assignmentMutationMode === 'create' &&
                    selectedRecurringStartYearBlockingMessage ? (
                      <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-100">
                        <div className="flex items-start gap-3">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          <p>{selectedRecurringStartYearBlockingMessage}</p>
                        </div>
                      </div>
                    ) : null}
                    {plannerMode === 'one_off' &&
                    assignmentMutationMode === 'create' &&
                    disabledOneOffSemesterHints.length > 0 ? (
                      <div className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                        {disabledOneOffSemesterHints.map((hint) => (
                          <p key={hint}>{hint}</p>
                        ))}
                      </div>
                    ) : null}
                    {renderSectionError(
                      sectionErrors.academic ||
                        (termsQuery.isError || modalitiesQuery.isError
                          ? academicValidationError()
                          : null),
                    )}
                  </section>

                  <SectionReveal
                    open={scheduleSectionVisible}
                    className="border-t border-border pt-5"
                  >
                    {plannerMode === 'recurring' && assignmentMutationMode === 'create' ? (
                      <section className="space-y-3">
                        {renderSectionHeading('Recurring assessment slots', CalendarDays)}
                        {recurringStartYearBlocked ? (
                          <div className="rounded-xl border border-amber-300/70 bg-amber-50/80 px-4 py-4 text-sm text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-100">
                            <div className="flex items-start gap-3">
                              <AlertTriangle
                                className="mt-0.5 size-4 shrink-0"
                                aria-hidden="true"
                              />
                              <div className="space-y-2">
                                <p className="font-medium">Start year unavailable</p>
                                <p>{selectedRecurringStartYearBlockingMessage}</p>
                              </div>
                            </div>
                          </div>
                        ) : null}
                        <div className="rounded-xl border border-border bg-muted/20 px-4 py-3">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-sm font-medium text-foreground">
                              Enabled slots: {enabledRecurringSlots.length} of{' '}
                              {RECURRING_SLOT_DEFINITIONS.length}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              2 slots minimum unless filling a gap.
                            </p>
                          </div>
                        </div>
                        <div className="space-y-3">
                          {recurringSlots.map((slot) => {
                            const slotDefinition = RECURRING_SLOT_DEFINITIONS.find(
                              (definition) => definition.id === slot.id,
                            )
                            const slotAvailability = recurringSlotAvailabilityById[slot.id]
                            const startParts = splitDateTimeInput(slot.startAt)
                            const endParts = splitDateTimeInput(slot.endAt)
                            const startTimeValue =
                              startParts.time || schedulingDefaults.defaultStartTime
                            const endTimeValue = endParts.time || schedulingDefaults.defaultEndTime
                            const rowError =
                              recurringSlotValidationById[slot.id] ?? recurringSlotErrors[slot.id]
                            const minSlotEndInputValue = startParts.date
                              ? mergeDateTimeInput(
                                  addDaysToCalendarDate(
                                    startParts.date,
                                    schedulingDefaults.minEndOffsetDays,
                                  ),
                                  schedulingDefaults.defaultEndTime,
                                )
                              : ''
                            const maxSlotEndInputValue = startParts.date
                              ? formatDateTimeForPstInput(
                                  new Date(
                                    (parseInputAsPst(slot.startAt)?.getTime() ?? 0) +
                                      (periodMetaQuery.data?.max_window_days ?? 365) *
                                        24 *
                                        60 *
                                        60 *
                                        1000,
                                  ),
                                )
                              : ''
                            const slotMinEndDate = minSlotEndInputValue.slice(0, 10)
                            const slotMinEndTime = minSlotEndInputValue.slice(11, 16)
                            const slotMaxEndDate = maxSlotEndInputValue.slice(0, 10)
                            const slotMaxEndTime = maxSlotEndInputValue.slice(11, 16)
                            const slotMinEndCalendarDate = parseCalendarDateValue(slotMinEndDate)
                            const slotMaxEndCalendarDate = parseCalendarDateValue(slotMaxEndDate)
                            const slotAnchorSlice = selectedYear
                              ? getAnchorSliceBounds(slot.semester, selectedYear)
                              : null
                            const slotStartMinDate = slotAnchorSlice
                              ? minStartCalendarDate
                                ? new Date(
                                    Math.max(
                                      slotAnchorSlice.startDate.getTime(),
                                      minStartCalendarDate.getTime(),
                                    ),
                                  )
                                : slotAnchorSlice.startDate
                              : minStartCalendarDate
                            const slotStartMaxDate = slotAnchorSlice
                              ? new Date(
                                  slotAnchorSlice.endDate.getFullYear(),
                                  slotAnchorSlice.endDate.getMonth(),
                                  slotAnchorSlice.endDate.getDate() -
                                    schedulingDefaults.minEndOffsetDays,
                                )
                              : undefined
                            const slotTermId = selectedYear?.terms.find(
                              (term) => term.semester === slot.semester,
                            )?.id
                            const siblingOccupiedWindows: PlannerWindowRange[] = recurringSlots
                              .filter(
                                (otherSlot) =>
                                  otherSlot.id !== slot.id &&
                                  otherSlot.enabled &&
                                  otherSlot.semester === slot.semester &&
                                  Boolean(otherSlot.startAt) &&
                                  Boolean(otherSlot.endAt),
                              )
                              .map((otherSlot) => ({
                                periodId: 0,
                                semester: otherSlot.semester,
                                assessmentPeriod: otherSlot.assessmentPeriod,
                                startAt: otherSlot.startAt,
                                endAt: otherSlot.endAt,
                                startDate: otherSlot.startAt.slice(0, 10),
                                endDate: otherSlot.endAt.slice(0, 10),
                              }))
                            const slotBlockedWindows = [
                              ...(slotTermId != null
                                ? (plannerOccupiedWindowsByTermId.get(slotTermId) ?? [])
                                : []),
                              ...siblingOccupiedWindows,
                            ]
                            const slotStartDateDisabled = [
                              slotStartMinDate ? { before: slotStartMinDate } : null,
                              slotStartMaxDate ? { after: slotStartMaxDate } : null,
                              ...slotBlockedWindows
                                .map((window) =>
                                  buildCalendarRangeMatcher(window.startDate, window.endDate),
                                )
                                .filter(
                                  (matcher): matcher is { from: Date; to: Date } => matcher != null,
                                ),
                            ].filter(
                              (
                                rule,
                              ): rule is
                                | { before: Date }
                                | { after: Date }
                                | { from: Date; to: Date } => rule != null,
                            )
                            const slotEndMaxDate =
                              slotAnchorSlice && slotMaxEndCalendarDate
                                ? new Date(
                                    Math.min(
                                      slotAnchorSlice.endDate.getTime(),
                                      slotMaxEndCalendarDate.getTime(),
                                    ),
                                  )
                                : (slotAnchorSlice?.endDate ?? slotMaxEndCalendarDate)
                            const slotEndDateDisabled = [
                              slotMinEndCalendarDate ? { before: slotMinEndCalendarDate } : null,
                              slotEndMaxDate ? { after: slotEndMaxDate } : null,
                              ...slotBlockedWindows
                                .map((window) =>
                                  startParts.date && startParts.date <= window.endDate
                                    ? buildCalendarRangeMatcher(
                                        window.startDate,
                                        slotEndMaxDate
                                          ? formatCalendarDateValue(slotEndMaxDate)
                                          : window.endDate,
                                      )
                                    : buildCalendarRangeMatcher(window.startDate, window.endDate),
                                )
                                .filter(
                                  (matcher): matcher is { from: Date; to: Date } => matcher != null,
                                ),
                            ]
                            const slotStartDefaultMonth = resolveCalendarDefaultMonth({
                              selectedDate: parseCalendarDateValue(startParts.date),
                              minDate: slotStartMinDate,
                              maxDate: slotStartMaxDate,
                            })
                            const slotEndDefaultMonth = resolveCalendarDefaultMonth({
                              selectedDate: parseCalendarDateValue(endParts.date),
                              minDate: slotMinEndCalendarDate ?? slotStartMinDate,
                              maxDate: slotEndMaxDate,
                            })
                            const slotLabel =
                              slotDefinition?.label ??
                              `${slot.semester} - ${formatAssessmentLabel(slot.assessmentPeriod)}`
                            const slotBlockedByStartYear = recurringStartYearBlocked
                            const slotIsUnavailable =
                              slotBlockedByStartYear || Boolean(slotAvailability?.isUnavailable)
                            const slotSummary = slotBlockedByStartYear
                              ? 'Choose a different starting academic year first.'
                              : slotAvailability?.isUnavailable
                                ? slotAvailability.shortUnavailableReason
                                : slot.enabled && startParts.date && endParts.date
                                  ? `Configured: ${formatCalendarRangeLabel(
                                      startParts.date,
                                      endParts.date,
                                    )}`
                                  : slot.enabled
                                    ? 'Enabled. Expand to choose the first-year schedule.'
                                    : 'Not enabled'
                            const isExpanded = expandedRecurringSlotIds.includes(slot.id)

                            return (
                              <Collapsible
                                key={slot.id}
                                open={isExpanded}
                                onOpenChange={(open) => setRecurringSlotExpanded(slot.id, open)}
                              >
                                <div
                                  className={cn(
                                    'rounded-xl border p-4 transition-colors',
                                    rowError
                                      ? 'border-destructive/40 bg-destructive/5'
                                      : slotIsUnavailable
                                        ? 'border-border bg-muted/10 text-muted-foreground opacity-85'
                                        : 'border-border bg-muted/15',
                                  )}
                                >
                                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                    <div className="min-w-0 space-y-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p
                                          className={cn(
                                            'font-medium',
                                            slotIsUnavailable
                                              ? 'text-foreground/70'
                                              : 'text-foreground',
                                          )}
                                        >
                                          {slotLabel}
                                        </p>
                                        <span
                                          className={cn(
                                            'inline-flex rounded-md border px-2 py-1 text-xs font-medium',
                                            'border-border bg-background text-muted-foreground',
                                          )}
                                        >
                                          {slotIsUnavailable ? 'Unavailable' : 'Available'}
                                        </span>
                                        <span
                                          className={cn(
                                            'inline-flex rounded-md border px-2 py-1 text-xs font-medium',
                                            slot.enabled && !slotIsUnavailable
                                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-400/40 dark:bg-emerald-500/10 dark:text-emerald-200'
                                              : 'border-border bg-background text-muted-foreground',
                                          )}
                                        >
                                          {slot.enabled && !slotIsUnavailable
                                            ? 'Enabled'
                                            : 'Not enabled'}
                                        </span>
                                      </div>
                                      <p className="text-sm text-muted-foreground">{slotSummary}</p>
                                    </div>
                                    <div className="flex items-center justify-end gap-2">
                                      <label
                                        className={cn(
                                          'flex items-center gap-2 text-sm font-medium',
                                          slotIsUnavailable
                                            ? 'cursor-not-allowed text-muted-foreground/80'
                                            : 'cursor-pointer text-foreground',
                                        )}
                                      >
                                        <Checkbox
                                          checked={slot.enabled}
                                          disabled={slotIsUnavailable}
                                          className={cn(
                                            slotIsUnavailable &&
                                              'border-border bg-muted text-muted-foreground opacity-60',
                                          )}
                                          onChange={(event) => {
                                            const nextEnabled = event.target.checked
                                            updateRecurringSlot(slot.id, (current) => ({
                                              ...current,
                                              enabled: nextEnabled,
                                              startAt: nextEnabled ? current.startAt : '',
                                              endAt: nextEnabled ? current.endAt : '',
                                            }))
                                            if (nextEnabled) {
                                              setRecurringSlotExpanded(slot.id, true)
                                            } else {
                                              setRecurringSlotExpanded(slot.id, false)
                                            }
                                          }}
                                          aria-label={`Enable ${slotLabel}`}
                                        />
                                        Enable
                                      </label>
                                      <CollapsibleTrigger asChild>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          aria-label={`${isExpanded ? 'Hide' : 'Show'} details for ${slotLabel}`}
                                          className={cn(
                                            'gap-2 px-2.5',
                                            slotIsUnavailable
                                              ? 'text-muted-foreground/80 hover:bg-transparent hover:text-muted-foreground'
                                              : 'text-muted-foreground',
                                          )}
                                        >
                                          Details
                                          <ChevronDown
                                            className={cn(
                                              'size-4 transition-transform',
                                              isExpanded && 'rotate-180',
                                            )}
                                            aria-hidden="true"
                                          />
                                        </Button>
                                      </CollapsibleTrigger>
                                    </div>
                                  </div>
                                  <CollapsibleContent className="pt-4">
                                    <div className="space-y-3">
                                      {slotAvailability?.anchorMessage ? (
                                        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
                                          {slotAvailability.anchorMessage}
                                        </div>
                                      ) : null}
                                      {slotBlockedByStartYear ? (
                                        <div className="rounded-lg border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-sm text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-100">
                                          {slotAvailability?.unavailableMessage ??
                                            selectedRecurringStartYearBlockingMessage}
                                        </div>
                                      ) : slot.enabled ? (
                                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                                          <div className="space-y-3 rounded-xl border border-border bg-background/70 p-4">
                                            <p className="text-sm font-semibold text-foreground/90">
                                              Start date & time
                                            </p>
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                              <ScheduleDateField
                                                id={`${slot.id}-start-date`}
                                                label="Start date"
                                                value={startParts.date}
                                                placeholder="Pick a start date"
                                                open={
                                                  activeComposerPicker === `${slot.id}-startDate`
                                                }
                                                onOpenChange={(open) =>
                                                  setActiveComposerPicker(
                                                    open ? `${slot.id}-startDate` : null,
                                                  )
                                                }
                                                onChange={(value) =>
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    startAt: value
                                                      ? mergeDateTimeInput(value, startTimeValue)
                                                      : '',
                                                  }))
                                                }
                                                error={rowError != null}
                                                calendarDisabled={slotStartDateDisabled}
                                                minDate={slotStartMinDate}
                                                maxDate={slotStartMaxDate}
                                                defaultMonth={slotStartDefaultMonth}
                                                rangeStart={startParts.date}
                                                rangeEnd={endParts.date}
                                                closeOnSelect={false}
                                              />
                                              <ScheduleTimeField
                                                id={`${slot.id}-start-time`}
                                                label="Start time"
                                                value={startTimeValue}
                                                open={
                                                  activeComposerPicker === `${slot.id}-startTime`
                                                }
                                                onOpenChange={(open) =>
                                                  setActiveComposerPicker(
                                                    open ? `${slot.id}-startTime` : null,
                                                  )
                                                }
                                                onChange={(value) =>
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    startAt: startParts.date
                                                      ? mergeDateTimeInput(startParts.date, value)
                                                      : current.startAt,
                                                  }))
                                                }
                                                onCommit={(value) => {
                                                  const normalized =
                                                    normalizeTimeInputValue(value) ||
                                                    schedulingDefaults.defaultStartTime
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    startAt: startParts.date
                                                      ? mergeDateTimeInput(
                                                          startParts.date,
                                                          normalized,
                                                        )
                                                      : current.startAt,
                                                  }))
                                                }}
                                                error={rowError != null}
                                                min={
                                                  startParts.date === minStartDate
                                                    ? minStartTime
                                                    : undefined
                                                }
                                              />
                                            </div>
                                          </div>

                                          <div className="space-y-3 rounded-xl border border-border bg-background/70 p-4">
                                            <p className="text-sm font-semibold text-foreground/90">
                                              End date & time
                                            </p>
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                              <ScheduleDateField
                                                id={`${slot.id}-end-date`}
                                                label="End date"
                                                value={endParts.date}
                                                placeholder="Pick an end date"
                                                open={activeComposerPicker === `${slot.id}-endDate`}
                                                onOpenChange={(open) =>
                                                  setActiveComposerPicker(
                                                    open ? `${slot.id}-endDate` : null,
                                                  )
                                                }
                                                onChange={(value) =>
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    endAt: value
                                                      ? mergeDateTimeInput(value, endTimeValue)
                                                      : '',
                                                  }))
                                                }
                                                error={rowError != null}
                                                calendarDisabled={slotEndDateDisabled.filter(
                                                  (
                                                    rule,
                                                  ): rule is
                                                    | { before: Date }
                                                    | { after: Date }
                                                    | { from: Date; to: Date } => rule != null,
                                                )}
                                                minDate={slotMinEndCalendarDate}
                                                maxDate={slotEndMaxDate}
                                                defaultMonth={slotEndDefaultMonth}
                                                rangeStart={startParts.date}
                                                rangeEnd={endParts.date}
                                                closeOnSelect={false}
                                              />
                                              <ScheduleTimeField
                                                id={`${slot.id}-end-time`}
                                                label="End time"
                                                value={endTimeValue}
                                                open={activeComposerPicker === `${slot.id}-endTime`}
                                                onOpenChange={(open) =>
                                                  setActiveComposerPicker(
                                                    open ? `${slot.id}-endTime` : null,
                                                  )
                                                }
                                                onChange={(value) =>
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    endAt: endParts.date
                                                      ? mergeDateTimeInput(endParts.date, value)
                                                      : current.endAt,
                                                  }))
                                                }
                                                onCommit={(value) => {
                                                  const nextTime = clampTimeValue(
                                                    value,
                                                    endParts.date === slotMinEndDate
                                                      ? slotMinEndTime || undefined
                                                      : undefined,
                                                    endParts.date === slotMaxEndDate
                                                      ? slotMaxEndTime || undefined
                                                      : undefined,
                                                    schedulingDefaults.defaultEndTime,
                                                  )
                                                  updateRecurringSlot(slot.id, (current) => ({
                                                    ...current,
                                                    endAt: endParts.date
                                                      ? mergeDateTimeInput(endParts.date, nextTime)
                                                      : current.endAt,
                                                  }))
                                                }}
                                                error={rowError != null}
                                                min={
                                                  endParts.date === slotMinEndDate
                                                    ? slotMinEndTime || undefined
                                                    : undefined
                                                }
                                                max={
                                                  endParts.date === slotMaxEndDate
                                                    ? slotMaxEndTime || undefined
                                                    : undefined
                                                }
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      ) : slotAvailability?.isUnavailable ? (
                                        <div className="rounded-lg border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-sm text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-100">
                                          {slotAvailability.unavailableMessage}
                                        </div>
                                      ) : (
                                        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
                                          Enable to set dates.
                                        </div>
                                      )}
                                      {slot.enabled && startParts.date && endParts.date ? (
                                        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground">
                                          Range:{' '}
                                          {formatCalendarRangeLabel(startParts.date, endParts.date)}
                                        </div>
                                      ) : null}
                                      {rowError ? (
                                        <div
                                          role="alert"
                                          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                                        >
                                          {rowError}
                                        </div>
                                      ) : null}
                                    </div>
                                  </CollapsibleContent>
                                </div>
                              </Collapsible>
                            )
                          })}
                        </div>
                        {renderSectionError(sectionErrors.schedule)}
                      </section>
                    ) : (
                      <section className="space-y-3">
                        {renderSectionHeading('Schedule window', CalendarDays)}
                        {oneOffAnchorGuidanceMessage ? (
                          <div className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                            {oneOffAnchorGuidanceMessage}
                          </div>
                        ) : null}
                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                          <div className="space-y-3 rounded-xl border border-border bg-muted/15 p-4">
                            <p className="text-sm font-semibold text-foreground/90">
                              Start date & time
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <ScheduleDateField
                                id="start-date"
                                label="Start date"
                                value={startInputParts.date}
                                placeholder="Pick a start date"
                                open={activeComposerPicker === 'startDate'}
                                onOpenChange={(open) =>
                                  setActiveComposerPicker(open ? 'startDate' : null)
                                }
                                onChange={handleStartDateChange}
                                error={sectionErrors.schedule != null}
                                calendarDisabled={oneOffStartDateDisabled}
                                minDate={oneOffStartMinDate}
                                maxDate={oneOffStartMaxDate}
                                defaultMonth={oneOffStartCalendarDefaultMonth}
                                rangeStart={startInputParts.date}
                                rangeEnd={endInputParts.date}
                                closeOnSelect={false}
                              />
                              <ScheduleTimeField
                                id="start-time"
                                label="Start time"
                                value={displayedStartTime}
                                open={activeComposerPicker === 'startTime'}
                                onOpenChange={(open) =>
                                  setActiveComposerPicker(open ? 'startTime' : null)
                                }
                                onChange={handleStartTimeChange}
                                onCommit={handleStartTimeBlur}
                                error={sectionErrors.schedule != null}
                                min={
                                  startInputParts.date === minStartDate ? minStartTime : undefined
                                }
                              />
                            </div>
                          </div>

                          <div className="space-y-3 rounded-xl border border-border bg-muted/15 p-4">
                            <p className="text-sm font-semibold text-foreground/90">
                              End date & time
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <ScheduleDateField
                                id="end-date"
                                label="End date"
                                value={endInputParts.date}
                                placeholder="Pick an end date"
                                open={activeComposerPicker === 'endDate'}
                                onOpenChange={(open) =>
                                  setActiveComposerPicker(open ? 'endDate' : null)
                                }
                                onChange={handleEndDateChange}
                                error={sectionErrors.schedule != null}
                                calendarDisabled={oneOffEndDateDisabled}
                                fieldDisabled={!canEditEndWindow}
                                minDate={minEndCalendarDate}
                                maxDate={oneOffEndMaxDate}
                                defaultMonth={oneOffEndCalendarDefaultMonth}
                                rangeStart={startInputParts.date}
                                rangeEnd={endInputParts.date}
                                closeOnSelect={false}
                              />
                              <ScheduleTimeField
                                id="end-time"
                                label="End time"
                                value={displayedEndTime}
                                open={activeComposerPicker === 'endTime'}
                                onOpenChange={(open) =>
                                  setActiveComposerPicker(open ? 'endTime' : null)
                                }
                                onChange={handleEndTimeChange}
                                onCommit={handleEndTimeBlur}
                                error={sectionErrors.schedule != null}
                                disabled={!canEditEndWindow}
                                min={
                                  endInputParts.date === minEndDate
                                    ? minEndTime || undefined
                                    : undefined
                                }
                                max={
                                  endInputParts.date === maxEndDate
                                    ? maxEndTime || undefined
                                    : undefined
                                }
                              />
                            </div>
                          </div>
                        </div>
                        {selectedScheduleRangeLabel ? (
                          <div className="rounded-md border border-border bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
                            Range: {selectedScheduleRangeLabel}
                          </div>
                        ) : null}
                        {renderSectionError(
                          sectionErrors.schedule ||
                            (startInputParts.date || endInputParts.date
                              ? scheduleValidationError()
                              : null),
                        )}
                      </section>
                    )}
                  </SectionReveal>

                  <SectionReveal
                    open={templateSectionVisible}
                    className="border-t border-border pt-5"
                  >
                    <section className="space-y-3">
                      {renderSectionHeading('Template specification', FileText)}
                      <TemplateModeSelector
                        value={formState.templateMode}
                        hasSeparateTemplates={
                          plannerMode === 'recurring' ? false : hasSeparateTemplates
                        }
                        hasSharedTemplates={hasSharedTemplates}
                        onChange={(value) => updateForm('templateMode', value)}
                      />

                      {schedulingTemplatesQuery.isLoading ? (
                        <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                          Loading eligible templates for scheduling.
                        </div>
                      ) : null}

                      {schedulingTemplatesQuery.isError ? (
                        <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                          Unable to load eligible templates right now.
                        </div>
                      ) : null}

                      {!schedulingTemplatesQuery.isLoading &&
                      !schedulingTemplatesQuery.isError &&
                      !hasAnyEligibleTemplates ? (
                        <TemplateAvailabilityNotice onOpenTemplates={openEvaluationTemplates} />
                      ) : null}

                      {!schedulingTemplatesQuery.isLoading &&
                      !schedulingTemplatesQuery.isError &&
                      hasAnyEligibleTemplates &&
                      !hasSharedTemplates &&
                      !hasSeparateTemplates ? (
                        <TemplateAvailabilityNotice
                          onOpenTemplates={openEvaluationTemplates}
                          title={
                            getTemplateAvailabilityNotice('separate', {
                              ...templateAvailability,
                              hasAnyEligibleTemplates,
                              hasSharedTemplates,
                              hasSeparateTemplates,
                            })?.title ??
                            'Separate mode needs one eligible student template and one eligible department-head template.'
                          }
                          description={
                            getTemplateAvailabilityNotice('separate', {
                              ...templateAvailability,
                              hasAnyEligibleTemplates,
                              hasSharedTemplates,
                              hasSeparateTemplates,
                            })?.description ??
                            'Create or activate the missing role-specific Evaluation Form templates, then return here to schedule in separate mode.'
                          }
                        />
                      ) : null}

                      <SectionReveal open={formState.templateMode != null}>
                        <div className="space-y-3 pt-1">
                          {formState.templateMode === 'shared' && !selectedTemplateModeNotice ? (
                            <TemplateSelect
                              id="shared-template"
                              label="Shared template"
                              value={formState.sharedTemplateId}
                              templates={sharedTemplates}
                              onChange={(value) => updateForm('sharedTemplateId', value)}
                              placeholder="Select a shared template"
                            />
                          ) : null}

                          {formState.templateMode === 'separate' && !selectedTemplateModeNotice ? (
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
                          ) : null}

                          {selectedTemplateModeNotice ? (
                            <TemplateAvailabilityNotice
                              onOpenTemplates={openEvaluationTemplates}
                              title={selectedTemplateModeNotice.title}
                              description={selectedTemplateModeNotice.description}
                            />
                          ) : null}

                          {!selectedTemplateModeNotice ? (
                            <section className="rounded-xl border border-border bg-muted/20 p-4">
                              <label className="flex items-start gap-3">
                                <Checkbox
                                  className="mt-1"
                                  checked={notifyParticipants}
                                  onChange={(event) =>
                                    handleNotifyParticipantsChange(event.target.checked)
                                  }
                                  aria-label="Notify participants"
                                />
                                <span>
                                  <span className="block text-sm font-medium text-foreground">
                                    Notify participants
                                  </span>
                                  <span className="mt-1 block text-sm text-muted-foreground">
                                    Keep the notification preference on the scheduled assignment.
                                    Lifecycle jobs are out of scope for this slice, but the saved
                                    preference is live.
                                  </span>
                                </span>
                              </label>
                            </section>
                          ) : null}

                          {!selectedTemplateModeNotice &&
                          (selectedTemplateIdForUsage != null || usageQuery.isLoading) ? (
                            <TemplateUsageSummary
                              usage={usageQuery.data}
                              isLoading={usageQuery.isLoading}
                              onOpenAssignment={openAssignmentTemplateFilter}
                            />
                          ) : null}
                        </div>
                      </SectionReveal>

                      {renderSectionError(sectionErrors.template)}
                    </section>
                  </SectionReveal>
                </div>
              )}
            </div>

            <div className="border-t border-border bg-background px-6 py-4">
              {composerBlockedByMissingTemplates ? (
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    onClick={() => attemptComposerExit({ type: 'close' })}
                  >
                    Close
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    variant="secondary"
                    className="w-full sm:w-auto"
                    onClick={() => attemptComposerExit({ type: 'close' })}
                  >
                    Cancel
                  </Button>
                  <Button
                    className="w-full sm:w-auto"
                    onClick={() => void handleReviewAssignment()}
                    disabled={!canReviewSchedule}
                  >
                    {assignmentMutationMode === 'create' &&
                    (plannerMode === 'recurring'
                      ? isValidatingRecurringPlan
                      : isValidatingSchedule) ? (
                      <span className="inline-flex items-center">
                        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        Checking schedule...
                      </span>
                    ) : assignmentMutationMode === 'edit' ? (
                      'Review changes'
                    ) : (
                      'Review schedule'
                    )}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <TemplateRecoveryChoiceDialog
        open={templateRecoveryChoiceOpen}
        onOpenChange={setTemplateRecoveryChoiceOpen}
        onImport={() => attemptComposerExit({ type: 'templateWizard', mode: 'import' })}
        onCreate={() => attemptComposerExit({ type: 'templateWizard', mode: 'create' })}
      />

      <SummaryDialog
        open={summaryOpen}
        snapshot={summarySnapshot}
        mode={assignmentMutationMode}
        confirmationValue={summaryConfirmationValue}
        errorMessage={summaryError}
        isSubmitting={
          assignmentMutationMode === 'edit'
            ? isReplacing
            : plannerMode === 'recurring'
              ? isCreatingRecurringPlan
              : isSaving
        }
        onOpenChange={handleSummaryOpenChange}
        onConfirmationChange={setSummaryConfirmationValue}
        onConfirm={submitPeriodSchedule}
      />

      <UnsavedChangesDialog
        open={unsavedPromptOpen || navigationGuard.isBlocked}
        onOpenChange={handleUnsavedPromptOpenChange}
        title="Leave assignment scheduling?"
        description="You have an in-progress evaluation assignment draft. If you leave now, the current inputs will be discarded."
        continueLabel="Continue editing"
        leaveLabel="Discard Changes"
        onContinue={handleContinueEditing}
        onLeave={handleDiscardChanges}
        isLeaveDisabled={isAssignmentMutationPending}
        isContinueDisabled={isAssignmentMutationPending}
      />
    </section>
  )
}
