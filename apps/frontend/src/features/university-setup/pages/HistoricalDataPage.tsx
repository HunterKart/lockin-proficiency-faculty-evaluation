import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ChevronLeft,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Loader2,
  Search,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeHistoricalEvaluationsImport,
  applyHistoricalEvaluationsImport,
  discardHistoricalEvaluationsImportSession,
  downloadHistoricalEvaluationArchiveGroup,
  downloadHistoricalEvaluationsImportTemplate,
  getActiveHistoricalEvaluationsImportSession,
  getHistoricalEvaluationsImportSession,
  listHistoricalEvaluationsImportRows,
  listHistoricalEvaluationArchives,
  revalidateHistoricalEvaluationsImport,
  type HistoricalImportRowResolutionInput,
  type HistoricalPotentialDuplicateMode,
  type HistoricalTaxonomyMappingInput,
  type HistoricalEvaluationsImportSession,
} from '@/api/university-admin/historical-evaluations'
import type { TemplateStatus, TemplateSummary } from '@/api/evaluations/templates'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  SelectField as SharedSelectField,
  type SelectFieldOption,
} from '@/components/ui/select-field'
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
import { useAcademicTerms } from '@/hooks/useAcademicReferences'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useAssignmentSchedulingTemplates } from '@/hooks/useEvaluationTemplates'
import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'
import { listDepartmentsPrograms } from '@/api/university-admin/university-setup'
import { refreshUniversitySetupImportViews } from '@/features/university-setup/components/import-refresh'
import type { UniversitySetupImportIssueRow } from '@/features/university-setup/components/UniversitySetupImportIssueSummary'
import { UniversitySetupImportStatusPanel } from '@/features/university-setup/components/UniversitySetupImportStatusPanel'
import { UniversitySetupImportStepIndicator } from '@/features/university-setup/components/UniversitySetupImportStepIndicator'
import { UniversitySetupTemplateDownloadCard } from '@/features/university-setup/components/UniversitySetupTemplateDownloadCard'
import {
  isUniversitySetupImportDiscardable,
  isUniversitySetupImportPending,
  isUniversitySetupImportTerminal,
  shouldShowUniversitySetupImportReviewSurface,
} from '@/features/university-setup/components/university-setup-import-status'
import {
  formatUniversitySetupImportRowNotes,
  getUniversitySetupImportRowStatusLabel,
  getUniversitySetupImportRowStatusPillClassName,
} from '@/features/university-setup/components/import-row-presentation'
import { useUniversitySetupImportCompletionRefresh } from '@/features/university-setup/hooks/use-university-setup-import-completion-refresh'
import { useUniversitySetupImportGuard } from '@/features/university-setup/hooks/use-university-setup-import-guard'
import {
  UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  ensureUniversitySetupReadinessItem,
  getCachedUniversitySetupReadinessItem,
} from '@/features/university-setup/query-defaults'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'historical-evaluation-archives'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const IMPORT_PAGE_SIZE_OPTIONS = [5, 10, 25, 50]
const HISTORICAL_DUPLICATE_WARNING_MESSAGE =
  'This row looks like a duplicate of an earlier row in the same file.'
const IMPORT_STEPS = [
  { key: 'details', label: 'Details' },
  { key: 'upload', label: 'Upload File' },
  { key: 'link', label: 'Link Historical Labels' },
  { key: 'validate', label: 'Validate & Import' },
] as const

type HistoricalImportMode = 'students_only' | 'separate' | 'shared'
type HistoricalEvaluatorSource = 'student' | 'department_head'
type ImportStep = 'details' | 'upload' | 'link' | 'validate'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'

type HistoricalIssueDigestItem = {
  message: string
  status: 'warning' | 'error'
  count: number
  rowNumbers: number[]
}

type HistoricalTemplateBinding = {
  id: number
  name: string
  status: TemplateStatus
  version: number
}

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  error: string | null
  academicYearLabel: string
  semesterLabel: string
  majorDepartmentId: string
  importMode: HistoricalImportMode | null
  uploadSource: HistoricalEvaluatorSource
  groupId: string | null
  studentTemplateId: string
  departmentHeadTemplateId: string
  sharedTemplateId: string
  showMetaValidation: boolean
  sessionId: number | null
  rowStatusFilter: ImportRowStatusFilter
  rowPage: number
  rowPageSize: number
  taxonomyMappings: HistoricalTaxonomyMappingInput[]
  rowResolutions: HistoricalImportRowResolutionInput[]
  potentialDuplicateMode: HistoricalPotentialDuplicateMode | ''
  completedUploadSources: HistoricalEvaluatorSource[]
}

const SEMESTER_OPTIONS: SelectFieldOption[] = [
  { value: '', label: 'Select semester' },
  { value: '1st Semester', label: '1st Semester' },
  { value: '2nd Semester', label: '2nd Semester' },
  { value: 'Summer', label: 'Summer' },
]

const IMPORT_MODE_OPTIONS: Array<{
  value: HistoricalImportMode
  label: string
}> = [
  {
    value: 'students_only',
    label: 'Students only',
  },
  {
    value: 'separate',
    label: 'Students + dept heads',
  },
  {
    value: 'shared',
    label: 'Shared template',
  },
]

const EVALUATOR_SOURCE_OPTIONS: Array<{
  value: HistoricalEvaluatorSource
  label: string
  description: string
}> = [
  {
    value: 'student',
    label: 'Student file',
    description: 'Upload student evaluator responses.',
  },
  {
    value: 'department_head',
    label: 'Department head file',
    description: 'Upload department head evaluator responses.',
  },
]

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'details',
    file: null,
    error: null,
    academicYearLabel: '',
    semesterLabel: '',
    majorDepartmentId: '',
    importMode: null,
    uploadSource: 'student',
    groupId: null,
    studentTemplateId: '',
    departmentHeadTemplateId: '',
    sharedTemplateId: '',
    showMetaValidation: false,
    sessionId: null,
    rowStatusFilter: 'all',
    rowPage: 1,
    rowPageSize: 5,
    taxonomyMappings: [],
    rowResolutions: [],
    potentialDuplicateMode: '',
    completedUploadSources: [],
  }
}

function getHistoricalImportStepForSession(
  session: HistoricalEvaluationsImportSession,
): ImportStep {
  if (
    session.status === 'analysis_failed' &&
    (session.hasStagedRows || session.globalErrors.length > 0)
  ) {
    return 'link'
  }
  if (
    session.status === 'analysis_queued' ||
    session.status === 'analyzing' ||
    session.status === 'apply_queued' ||
    session.status === 'applying'
  ) {
    return 'link'
  }
  return 'validate'
}

function buildHistoricalIssueDigest(
  rows: UniversitySetupImportIssueRow[],
): HistoricalIssueDigestItem[] {
  const grouped = new Map<string, HistoricalIssueDigestItem>()
  for (const row of rows) {
    for (const message of row.messages) {
      const key = `${row.status}:${message}`
      const existing = grouped.get(key)
      if (existing) {
        existing.count += 1
        existing.rowNumbers.push(row.rowNumber)
        continue
      }
      grouped.set(key, {
        message,
        status: row.status,
        count: 1,
        rowNumbers: [row.rowNumber],
      })
    }
  }
  return Array.from(grouped.values()).sort((left, right) => {
    if (left.status !== right.status) {
      return left.status === 'error' ? -1 : 1
    }
    if (left.count !== right.count) {
      return right.count - left.count
    }
    return left.message.localeCompare(right.message)
  })
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** idx
  return `${value.toFixed(idx === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`
}

function formatUploadDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed)
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  if (typeof error.message === 'string' && error.message.trim().length > 0) {
    if (error.message.trim().toLowerCase() === fallback.trim().toLowerCase()) {
      return fallback
    }
    return `${fallback} ${error.message.trim()}`
  }
  return fallback
}

function searchToObject(search: unknown): Record<string, unknown> {
  if (!search) return {}
  if (typeof search === 'string') {
    const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
    return Object.fromEntries(params.entries())
  }
  if (search instanceof URLSearchParams) {
    return Object.fromEntries(search.entries())
  }
  return search as Record<string, unknown>
}

function parseImportSessionId(search: unknown): number | null {
  const searchObject = searchToObject(search)
  const raw = searchObject.importSessionId
  const parsed = typeof raw === 'string' ? Number(raw) : Number.NaN
  if (!Number.isInteger(parsed) || parsed < 1) {
    return null
  }
  return parsed
}

function createHistoricalGroupId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `hist-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function isEligibleHistoricalTemplate(
  template: TemplateSummary,
  importMode: HistoricalImportMode | null,
  evaluatorSource: HistoricalEvaluatorSource,
): boolean {
  if (importMode == null) {
    return false
  }
  const matchesEvaluator =
    importMode === 'shared'
      ? template.intended_evaluator === 'shared'
      : importMode === 'separate'
        ? template.intended_evaluator === evaluatorSource
        : template.intended_evaluator === 'student'
  return (
    matchesEvaluator &&
    (template.status === 'active' ||
      template.status === 'assigned' ||
      template.status === 'archived')
  )
}

function formatTemplateStatus(status: TemplateStatus): string {
  if (status === 'assigned') return 'Assigned'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function formatTemplateLabel(template: HistoricalTemplateBinding): string {
  return `${template.name} · ${formatTemplateStatus(template.status)} · v${template.version}`
}

function toHistoricalTemplateBinding(template: TemplateSummary): HistoricalTemplateBinding {
  return {
    id: template.id,
    name: template.name,
    status: template.status,
    version: template.version,
  }
}

function SectionReveal({
  open,
  className,
  children,
}: {
  open: boolean
  className?: string
  children: JSX.Element
}): JSX.Element {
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

function formatImportModeLabel(value: HistoricalImportMode | null): string {
  if (value === 'students_only') return 'Students only'
  if (value === 'separate') return 'Separate'
  if (value === 'shared') return 'Shared'
  return 'Legacy'
}

function formatEvaluatorSourceLabel(value: HistoricalEvaluatorSource | null): string {
  if (value === 'student') return 'Student'
  if (value === 'department_head') return 'Department Head'
  return 'Legacy'
}

function formatJoinedLabels(values: string[], emptyLabel = 'None'): string {
  if (values.length === 0) return emptyLabel
  return values.join(', ')
}

function getTemplateRequirementCopy(
  importMode: HistoricalImportMode | null,
  evaluatorSource: HistoricalEvaluatorSource,
): {
  title: string
  description: string
  helper: string
} {
  if (importMode == null) {
    return {
      title: 'Choose import mode first.',
      description: 'Historical import setup reveals template requirements after mode selection.',
      helper: 'Choose import mode to continue.',
    }
  }
  if (importMode === 'shared') {
    return {
      title: 'Shared mode needs one shared evaluation form template.',
      description:
        'This mode needs one shared template reused by both student and department head uploads. Open Evaluation Form to import or create a shared template, then return here.',
      helper: 'Shared mode requires one shared template for both evaluator sources.',
    }
  }
  if (importMode === 'separate' && evaluatorSource === 'department_head') {
    return {
      title:
        'A department head evaluation form template is required before you can import this linked archive.',
      description:
        'Open Evaluation Form to import or create a department head template, then return here to continue.',
      helper: 'Department head uploads require a department head template.',
    }
  }
  return {
    title:
      'A student evaluation form template is required before you can import historical evaluations.',
    description:
      'Open Evaluation Form to import or create a student template, then return here to continue.',
    helper:
      importMode === 'separate'
        ? 'Student uploads in separate mode require a student template.'
        : 'Students-only mode requires a student template.',
  }
}

function getTemplateIdForSource(
  state: Pick<
    ImportState,
    | 'importMode'
    | 'uploadSource'
    | 'sharedTemplateId'
    | 'studentTemplateId'
    | 'departmentHeadTemplateId'
  >,
): string {
  if (state.importMode === 'shared') {
    return state.sharedTemplateId
  }
  if (state.importMode === 'separate') {
    return state.uploadSource === 'student'
      ? state.studentTemplateId
      : state.departmentHeadTemplateId
  }
  return state.studentTemplateId
}

function isHistoricalSetupReady(
  state: Pick<
    ImportState,
    | 'importMode'
    | 'academicYearLabel'
    | 'semesterLabel'
    | 'majorDepartmentId'
    | 'sharedTemplateId'
    | 'studentTemplateId'
    | 'departmentHeadTemplateId'
  >,
): boolean {
  if (state.importMode == null) return false
  if (
    state.academicYearLabel === '' ||
    state.semesterLabel === '' ||
    state.majorDepartmentId === ''
  ) {
    return false
  }
  if (state.importMode === 'shared') {
    return state.sharedTemplateId !== ''
  }
  if (state.importMode === 'separate') {
    return state.studentTemplateId !== '' && state.departmentHeadTemplateId !== ''
  }
  return state.studentTemplateId !== ''
}

function SelectField(props: {
  id: string
  label?: string
  value: string
  onChange: (next: string) => void
  options: SelectFieldOption[]
  placeholder?: string
  disabled?: boolean
  ariaInvalid?: boolean
  containerClassName?: string
  labelClassName?: string
}): JSX.Element {
  const {
    id,
    label,
    value,
    onChange,
    options,
    placeholder,
    disabled,
    ariaInvalid,
    containerClassName,
    labelClassName,
  } = props
  const resolvedPlaceholder = placeholder ?? options[0]?.label ?? 'Select an option'
  const selectOptions = options.filter((option) => option.value !== '')
  return (
    <SharedSelectField
      id={id}
      label={label}
      labelClassName={labelClassName}
      value={value}
      onValueChange={onChange}
      options={selectOptions}
      disabled={disabled}
      placeholder={resolvedPlaceholder}
      ariaInvalid={ariaInvalid}
      containerClassName={containerClassName}
      triggerClassName="h-11 px-4"
    />
  )
}

function EvaluationFormAvailabilityNotice({
  title,
  description,
  actionLabel,
  onOpenTemplates,
}: {
  title: string
  description: string
  actionLabel: string
  onOpenTemplates: () => void
}): JSX.Element {
  return (
    <div className="rounded-xl border border-dashed border-amber-400/60 bg-amber-50/70 p-4 text-sm text-amber-950">
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="space-y-2">
          <p className="font-semibold">{title}</p>
          <p>{description}</p>
          <Button type="button" variant="secondary" onClick={onOpenTemplates}>
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

function EvaluationFormRecoveryChoiceDialog({
  open,
  onOpenChange,
  onImport,
  onCreate,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: () => void
  onCreate: () => void
}): JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(92vw,30rem)] rounded-xl">
        <DialogHeader>
          <DialogTitle>Open Evaluation Form</DialogTitle>
          <DialogDescription>
            Choose how you want to prepare the evaluation form template before returning to
            historical evaluations import.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="button" onClick={onImport}>
            Import Form
          </Button>
          <Button type="button" variant="outline" onClick={onCreate}>
            Create Template
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`historical-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto h-8 w-8 rounded-md" />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function HistoricalDataPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)
  const schedulingTemplatesQuery = useAssignmentSchedulingTemplates()
  const academicTermsQuery = useAcademicTerms({ includeInactive: true })
  const [historicalReadiness, setHistoricalReadiness] = useState(() =>
    getCachedUniversitySetupReadinessItem(queryClient, 'university_setup_historical_data'),
  )
  const majorDepartmentsQuery = useQuery({
    queryKey: [...QUERY_KEY, 'major-departments'],
    queryFn: () =>
      listDepartmentsPrograms({
        page: 1,
        pageSize: 1,
      }),
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [academicYearFilter, setAcademicYearFilter] = useState('all')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [isDragging, setIsDragging] = useState(false)
  const [templateRecoveryChoiceOpen, setTemplateRecoveryChoiceOpen] = useState(false)
  const [downloadingArchiveGroupKey, setDownloadingArchiveGroupKey] = useState<string | null>(null)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const archivesListQueryKey = useMemo(
    () =>
      [...QUERY_KEY, debouncedSearch, academicYearFilter, semesterFilter, page, pageSize] as const,
    [academicYearFilter, debouncedSearch, page, pageSize, semesterFilter],
  )

  const archivesQuery = useQuery({
    queryKey: archivesListQueryKey,
    queryFn: () =>
      listHistoricalEvaluationArchives({
        q: debouncedSearch,
        academicYear: academicYearFilter,
        semester: semesterFilter,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const archiveGroups = useMemo(
    () => archivesQuery.data?.groups ?? [],
    [archivesQuery.data?.groups],
  )
  const historicalBlockedReason =
    historicalReadiness?.status === 'blocked' ? historicalReadiness.message : null

  const importSessionQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
    queryFn: () => getHistoricalEvaluationsImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as HistoricalEvaluationsImportSession | undefined
      if (!session) return false
      return session.status === 'analysis_queued' ||
        session.status === 'analyzing' ||
        session.status === 'apply_queued' ||
        session.status === 'applying'
        ? 5000
        : false
    },
  })
  useUniversitySetupImportCompletionRefresh({
    sessionId: backgroundImportSessionId,
    sourceQueryKey: QUERY_KEY,
    sessionQueryKeyPrefix: [...QUERY_KEY, 'import', 'session'],
    getSession: getHistoricalEvaluationsImportSession,
    onTerminalStatus: (session) => {
      if (session.status === 'analysis_failed' || session.status === 'apply_failed') {
        toast.error(
          session.lastErrorMessage ??
            'Historical import failed. Review latest status and fix file errors.',
        )
      }
      if (isUniversitySetupImportTerminal(session.status)) {
        setImportState(emptyImportState())
        setIsDragging(false)
        setTemplateRecoveryChoiceOpen(false)
      }
    },
    onSettled: () => setBackgroundImportSessionId(null),
  })

  const importRowsQuery = useQuery({
    queryKey: [
      ...QUERY_KEY,
      'import',
      'rows',
      importState.sessionId,
      importState.rowPage,
      importState.rowPageSize,
      importState.rowStatusFilter,
    ],
    queryFn: () =>
      listHistoricalEvaluationsImportRows({
        sessionId: importState.sessionId as number,
        page: importState.rowPage,
        pageSize: importState.rowPageSize,
        status: importState.rowStatusFilter,
      }),
    enabled:
      importState.open &&
      importState.sessionId != null &&
      importSessionQuery.data?.hasStagedRows === true &&
      (importState.step === 'link' || importState.step === 'validate') &&
      importSessionQuery.data.status !== 'analysis_queued' &&
      importSessionQuery.data.status !== 'analyzing',
  })
  const importIssueSummaryQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId, 'issue-summary'],
    queryFn: () =>
      listHistoricalEvaluationsImportRows({
        sessionId: importState.sessionId as number,
        page: 1,
        pageSize: 100,
        status: 'issue',
      }),
    enabled:
      importState.open &&
      importState.step === 'validate' &&
      importState.sessionId != null &&
      importSessionQuery.data?.hasStagedRows === true &&
      shouldShowUniversitySetupImportReviewSurface(importSessionQuery.data),
  })

  const studentTemplates = useMemo(
    () =>
      (schedulingTemplatesQuery.data ?? []).filter((template) =>
        isEligibleHistoricalTemplate(template, 'students_only', 'student'),
      ),
    [schedulingTemplatesQuery.data],
  )
  const departmentHeadTemplates = useMemo(
    () =>
      (schedulingTemplatesQuery.data ?? []).filter((template) =>
        isEligibleHistoricalTemplate(template, 'separate', 'department_head'),
      ),
    [schedulingTemplatesQuery.data],
  )
  const sharedTemplates = useMemo(
    () =>
      (schedulingTemplatesQuery.data ?? []).filter((template) =>
        isEligibleHistoricalTemplate(template, 'shared', 'student'),
      ),
    [schedulingTemplatesQuery.data],
  )
  const hasStudentTemplates = studentTemplates.length > 0
  const hasDepartmentHeadTemplates = departmentHeadTemplates.length > 0
  const hasSharedTemplates = sharedTemplates.length > 0
  const selectedTemplateId = getTemplateIdForSource(importState)
  const currentTemplatePool = useMemo(() => {
    if (importState.importMode === 'shared') return sharedTemplates
    if (importState.importMode === 'separate') {
      return importState.uploadSource === 'student' ? studentTemplates : departmentHeadTemplates
    }
    if (importState.importMode === 'students_only') return studentTemplates
    return []
  }, [
    departmentHeadTemplates,
    importState.importMode,
    importState.uploadSource,
    sharedTemplates,
    studentTemplates,
  ])
  const selectedTemplate = useMemo(
    () =>
      currentTemplatePool.find((template) => String(template.id) === selectedTemplateId) ?? null,
    [currentTemplatePool, selectedTemplateId],
  )
  const selectedTemplateBinding = useMemo(
    () => (selectedTemplate ? toHistoricalTemplateBinding(selectedTemplate) : null),
    [selectedTemplate],
  )
  const importSession = importSessionQuery.data
  const hasActiveTableFilters =
    search.trim().length > 0 || academicYearFilter !== 'all' || semesterFilter !== 'all'
  const templateRequirementCopy = useMemo(
    () => getTemplateRequirementCopy(importState.importMode, importState.uploadSource),
    [importState.importMode, importState.uploadSource],
  )
  const metaReady = isHistoricalSetupReady(importState)

  const academicSchoolYears = useMemo(
    () => academicTermsQuery.data ?? [],
    [academicTermsQuery.data],
  )
  const importAcademicYearOptions = useMemo(() => {
    const years = Array.from(
      new Set([
        ...academicSchoolYears.map((year) => `${year.year_start}-${year.year_end}`),
        ...archiveGroups.map((archiveGroup) => archiveGroup.academicYearLabel),
      ]),
    ).sort((a, b) => b.localeCompare(a))
    return years.map((academicYear) => ({ value: academicYear, label: academicYear }))
  }, [academicSchoolYears, archiveGroups])

  const importSemesterOptions = useMemo(() => {
    const selectedYear = academicSchoolYears.find(
      (year) => `${year.year_start}-${year.year_end}` === importState.academicYearLabel,
    )
    const values = new Set<string>()
    if (selectedYear) {
      selectedYear.terms.forEach((term) => values.add(term.label))
    }
    archiveGroups
      .filter((archiveGroup) => archiveGroup.academicYearLabel === importState.academicYearLabel)
      .forEach((archiveGroup) => {
        if (archiveGroup.semesterLabel.trim().length > 0) {
          values.add(archiveGroup.semesterLabel)
        }
      })
    if (!values.size) {
      SEMESTER_OPTIONS.slice(1).forEach((option) => values.add(option.label))
    }
    return [
      { value: '', label: 'Select semester' },
      ...Array.from(values).map((value) => ({ value, label: value })),
    ]
  }, [academicSchoolYears, archiveGroups, importState.academicYearLabel])

  const studentTemplateOptions = useMemo(
    () =>
      studentTemplates.map((template) => ({
        value: String(template.id),
        label: formatTemplateLabel(toHistoricalTemplateBinding(template)),
      })),
    [studentTemplates],
  )
  const departmentHeadTemplateOptions = useMemo(
    () =>
      departmentHeadTemplates.map((template) => ({
        value: String(template.id),
        label: formatTemplateLabel(toHistoricalTemplateBinding(template)),
      })),
    [departmentHeadTemplates],
  )
  const sharedTemplateOptions = useMemo(
    () =>
      sharedTemplates.map((template) => ({
        value: String(template.id),
        label: formatTemplateLabel(toHistoricalTemplateBinding(template)),
      })),
    [sharedTemplates],
  )
  const majorDepartmentOptions = useMemo(
    () =>
      (majorDepartmentsQuery.data?.majorDepartments ?? []).map((majorDepartment) => ({
        value: String(majorDepartment.id),
        label: majorDepartment.shortName
          ? `${majorDepartment.name} (${majorDepartment.shortName})`
          : majorDepartment.name,
      })),
    [majorDepartmentsQuery.data?.majorDepartments],
  )

  const academicYearOptions = useMemo(() => {
    const values = archivesQuery.data?.academicYearOptions ?? []
    return [
      { value: 'all', label: 'All Academic Years' },
      ...values.map((value) => ({ value, label: value })),
    ]
  }, [archivesQuery.data?.academicYearOptions])

  const semesterOptions = useMemo(() => {
    const values = archivesQuery.data?.semesterOptions ?? []
    return [
      { value: 'all', label: 'All Semesters' },
      ...values.map((value) => ({ value, label: value })),
    ]
  }, [archivesQuery.data?.semesterOptions])

  useEffect(() => {
    setPage(1)
  }, [academicYearFilter, debouncedSearch, semesterFilter])

  useEffect(() => {
    if (!importState.semesterLabel) {
      return
    }
    const stillAvailable = importSemesterOptions.some(
      (option) => option.value === importState.semesterLabel,
    )
    if (stillAvailable) {
      return
    }
    setImportState((current) => ({ ...current, semesterLabel: '' }))
  }, [importSemesterOptions, importState.semesterLabel])

  useEffect(() => {
    setImportState((current) => {
      if (current.importMode == null) {
        return { ...current, groupId: null, uploadSource: 'student' }
      }
      if (current.importMode === 'students_only') {
        if (current.groupId == null && current.uploadSource === 'student') {
          return current
        }
        return { ...current, groupId: null, uploadSource: 'student' }
      }
      if (current.groupId != null) {
        return current
      }
      return { ...current, groupId: createHistoricalGroupId() }
    })
  }, [importState.importMode])

  useEffect(() => {
    if (schedulingTemplatesQuery.isLoading || schedulingTemplatesQuery.isError) {
      return
    }
    if (selectedTemplate == null && selectedTemplateId === '') {
      return
    }
    if (selectedTemplate != null) {
      return
    }
    setImportState((current) => ({
      ...current,
      sharedTemplateId: current.importMode === 'shared' ? '' : current.sharedTemplateId,
      studentTemplateId:
        current.importMode !== 'shared' && current.uploadSource === 'student'
          ? ''
          : current.studentTemplateId,
      departmentHeadTemplateId:
        current.importMode === 'separate' && current.uploadSource === 'department_head'
          ? ''
          : current.departmentHeadTemplateId,
    }))
  }, [
    schedulingTemplatesQuery.isError,
    schedulingTemplatesQuery.isLoading,
    selectedTemplate,
    selectedTemplateId,
  ])

  useEffect(() => {
    if (!importSession) return
    setImportState((current) => ({
      ...current,
      step:
        current.step === 'validate' &&
        getHistoricalImportStepForSession(importSession) !== 'validate'
          ? getHistoricalImportStepForSession(importSession)
          : current.step,
      academicYearLabel: importSession.academicYearLabel,
      semesterLabel: importSession.semesterLabel,
      majorDepartmentId: String(importSession.majorDepartmentId),
      importMode: importSession.importMode,
      uploadSource: importSession.evaluatorSource,
      groupId: importSession.groupId,
      sharedTemplateId:
        importSession.importMode === 'shared'
          ? String(importSession.templateId)
          : current.sharedTemplateId,
      studentTemplateId:
        importSession.importMode === 'students_only' ||
        (importSession.importMode === 'separate' && importSession.evaluatorSource === 'student')
          ? String(importSession.templateId)
          : current.studentTemplateId,
      departmentHeadTemplateId:
        importSession.importMode === 'separate' &&
        importSession.evaluatorSource === 'department_head'
          ? String(importSession.templateId)
          : current.departmentHeadTemplateId,
      taxonomyMappings:
        current.taxonomyMappings.length > 0
          ? current.taxonomyMappings
          : importSession.taxonomyMappings.map((mapping) => ({
              labelType: mapping.labelType,
              sourceLabel: mapping.sourceLabel,
              targetId: mapping.matchedId,
            })),
      rowResolutions:
        current.rowResolutions.length > 0 ? current.rowResolutions : importSession.rowResolutions,
      potentialDuplicateMode:
        current.potentialDuplicateMode !== ''
          ? current.potentialDuplicateMode
          : (importSession.potentialDuplicateMode ?? ''),
    }))
  }, [importSession])

  const pageRows = archiveGroups

  const importStatusErrorMessage = importSessionQuery.isError
    ? resolveApiErrorMessage(importSessionQuery.error, 'Unable to refresh import status.')
    : null
  const canLoadImportIssueRows = importSession?.hasStagedRows === true
  const importIsPending = isUniversitySetupImportPending(importSession?.status)
  const importShowsReviewSurface = shouldShowUniversitySetupImportReviewSurface(importSession)
  const importNeedsStatusPanel =
    importSessionQuery.isLoading ||
    importSessionQuery.isError ||
    importSession == null ||
    importIsPending ||
    importSession.status === 'apply_failed' ||
    importSession.status === 'expired' ||
    (importSession.status === 'analysis_failed' && !importShowsReviewSurface)
  const importCanApply =
    importShowsReviewSurface &&
    importSession != null &&
    importSession.errorCount === 0 &&
    importSession.globalErrors.length === 0 &&
    (importSession.duplicateCandidates.length === 0 || importState.potentialDuplicateMode !== '')
  const importCanRevalidate =
    importShowsReviewSurface &&
    importSession != null &&
    importSession.hasStagedRows &&
    !importIsPending &&
    (importSession.duplicateCandidates.length === 0 || importState.potentialDuplicateMode !== '')
  const importIssueRows = useMemo<UniversitySetupImportIssueRow[]>(() => {
    const duplicateRowNumbers = new Set(
      importSession?.duplicateCandidates.map((candidate) => candidate.rowNumber) ?? [],
    )
    return (importIssueSummaryQuery.data?.rows ?? [])
      .filter((row): row is typeof row & { status: 'warning' | 'error' } => row.status !== 'valid')
      .filter((row) => {
        if (row.status !== 'warning' || !duplicateRowNumbers.has(row.rowNumber)) {
          return true
        }
        return !(
          row.messages.length === 1 && row.messages[0] === HISTORICAL_DUPLICATE_WARNING_MESSAGE
        )
      })
      .map((row) => ({
        rowNumber: row.rowNumber,
        status: row.status,
        messages: row.messages,
      }))
  }, [importIssueSummaryQuery.data?.rows, importSession?.duplicateCandidates])
  const importIssueDigest = useMemo(
    () => buildHistoricalIssueDigest(importIssueRows).slice(0, 8),
    [importIssueRows],
  )
  const importDialogDirty =
    importState.open &&
    (importState.file != null ||
      importState.sessionId != null ||
      importState.importMode != null ||
      importState.academicYearLabel !== '' ||
      importState.semesterLabel !== '' ||
      importState.majorDepartmentId !== '' ||
      importState.sharedTemplateId !== '' ||
      importState.studentTemplateId !== '' ||
      importState.departmentHeadTemplateId !== '')
  const importCanKeepForLater = importState.sessionId != null
  const importCanDiscard =
    importState.sessionId == null || isUniversitySetupImportDiscardable(importSession?.status)

  const discardImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) return
      await discardHistoricalEvaluationsImportSession(importState.sessionId)
    },
    onSuccess: async () => {
      if (importState.sessionId != null) {
        queryClient.removeQueries({
          queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
        })
        queryClient.removeQueries({
          queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId],
        })
      }
      closeImportDialog()
      await refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeReadiness: true,
      })
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to discard this import review.'))
    },
  })

  const keepImportDraft = () => {
    setImportState((current) => ({
      ...current,
      open: false,
      error: null,
    }))
    setIsDragging(false)
    setTemplateRecoveryChoiceOpen(false)
  }

  const discardImportDraft = async () => {
    if (importState.sessionId == null) {
      closeImportDialog()
      return
    }
    if (!isUniversitySetupImportDiscardable(importSession?.status)) {
      throw new Error('This import review cannot be discarded while processing is still active.')
    }
    await discardImportMutation.mutateAsync()
  }

  const importGuard = useUniversitySetupImportGuard({
    isDirty: importDialogDirty,
    canKeepForLater: importCanKeepForLater,
    canDiscard: importCanDiscard,
    isDiscarding: discardImportMutation.isPending,
    onCloseClean: closeImportDialog,
    onKeepForLater: keepImportDraft,
    onDiscard: discardImportDraft,
  })

  useEffect(() => {
    if (searchImportSessionId == null) return
    setImportState((current) => {
      if (current.open && current.sessionId === searchImportSessionId) {
        return current
      }
      return {
        ...emptyImportState(),
        open: true,
        step: 'validate',
        sessionId: searchImportSessionId,
        rowStatusFilter: 'all',
      }
    })
    const searchObject = searchToObject(location.search)
    delete searchObject.importSessionId
    void navigate({ to: location.pathname, search: searchObject, replace: true })
  }, [location.pathname, location.search, navigate, searchImportSessionId])

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) throw new Error('Choose a CSV or XLSX file to analyze.')
      if (importState.sessionId != null) {
        if (!isUniversitySetupImportDiscardable(importSession?.status)) {
          throw new Error(
            'Discard the current review session or wait for it to finish before analyzing a different file.',
          )
        }
        await discardHistoricalEvaluationsImportSession(importState.sessionId)
      }
      if (!metaReady || selectedTemplate == null) {
        throw new Error('Complete the historical import details before analyzing the file.')
      }
      if (importState.importMode == null) {
        throw new Error('Choose import mode before analyzing the file.')
      }
      const validation = validateUniversitySetupImportFile(
        'historical-evaluations',
        importState.file,
      )
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeHistoricalEvaluationsImport(
        {
          sourceLabel: importState.file.name,
          academicYearLabel: importState.academicYearLabel,
          semesterLabel: importState.semesterLabel,
          majorDepartmentId: Number(importState.majorDepartmentId),
          groupId: importState.groupId,
          importMode: importState.importMode,
          evaluatorSource: importState.uploadSource,
          templateId: selectedTemplate.id,
          templateVersionNumber: selectedTemplate.version,
        },
        importState.file,
      )
    },
    onSuccess: (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      setImportState((current) => ({
        ...current,
        open: true,
        step: 'link',
        sessionId: session.sessionId,
        error: null,
        rowPage: 1,
        taxonomyMappings: [],
        rowResolutions: [],
        potentialDuplicateMode: session.potentialDuplicateMode ?? '',
      }))
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      void refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeReadiness: true,
      })
    },
    onError: (error) => {
      const fallback =
        error instanceof Error ? error.message : 'Unable to analyze the historical file.'
      setImportState((current) => ({
        ...current,
        error: resolveApiErrorMessage(error, fallback),
      }))
    },
  })

  const revalidateImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) {
        throw new Error('Analyze the file before revalidating historical links.')
      }
      return revalidateHistoricalEvaluationsImport({
        sessionId: importState.sessionId,
        potentialDuplicateMode:
          importSession?.duplicateCandidates.length && importState.potentialDuplicateMode !== ''
            ? importState.potentialDuplicateMode
            : null,
        taxonomyMappings: importState.taxonomyMappings,
        rowResolutions: importState.rowResolutions.filter(
          (item) => item.departmentTargetId != null || item.majorDepartmentTargetId != null,
        ),
      })
    },
    onSuccess: (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      setImportState((current) => ({
        ...current,
        step: getHistoricalImportStepForSession(session),
        rowPage: 1,
        rowResolutions: current.rowResolutions.filter(
          (item) => item.departmentTargetId != null || item.majorDepartmentTargetId != null,
        ),
        potentialDuplicateMode: session.potentialDuplicateMode ?? current.potentialDuplicateMode,
      }))
    },
    onError: (error) => {
      const fallback =
        error instanceof Error ? error.message : 'Unable to revalidate historical labels right now.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const applyImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) {
        throw new Error('Analyze the file before importing.')
      }
      return applyHistoricalEvaluationsImport({
        sessionId: importState.sessionId,
        duplicateWarningsAcknowledged: false,
        potentialDuplicateMode:
          importSession?.duplicateCandidates.length && importState.potentialDuplicateMode !== ''
            ? importState.potentialDuplicateMode
            : null,
        taxonomyMappings: importState.taxonomyMappings,
        rowResolutions: importState.rowResolutions.filter(
          (item) => item.departmentTargetId != null || item.majorDepartmentTargetId != null,
        ),
      })
    },
    onSuccess: async (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      await refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeReadiness: true,
      })
      if (importState.importMode === 'students_only') {
        closeImportDialog()
        toast.success(
          'Historical evaluations import is continuing in the background. Monitor it from University Setup Overview.',
        )
        return
      }
      const nextCompletedSources = Array.from(
        new Set([...importState.completedUploadSources, importState.uploadSource]),
      )
      if (nextCompletedSources.length >= 2) {
        closeImportDialog()
        toast.success(
          'Linked historical uploads are continuing in the background. Monitor them from University Setup Overview.',
        )
        return
      }
      const nextUploadSource: HistoricalEvaluatorSource =
        importState.uploadSource === 'student' ? 'department_head' : 'student'
      setImportState((current) => ({
        ...current,
        step: 'upload',
        file: null,
        error: null,
        sessionId: null,
        uploadSource: nextUploadSource,
        rowPage: 1,
        taxonomyMappings: [],
        rowResolutions: [],
        potentialDuplicateMode: '',
        completedUploadSources: nextCompletedSources,
      }))
      setIsDragging(false)
      toast.success(
        `${formatEvaluatorSourceLabel(
          importState.uploadSource,
        )} upload queued. Linked group kept open for ${formatEvaluatorSourceLabel(nextUploadSource)} file.`,
      )
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to import the file.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const downloadArchiveMutation = useMutation({
    mutationFn: async (params: { academicYearLabel: string; semesterLabel: string }) => {
      const key = `${params.academicYearLabel}::${params.semesterLabel}`
      setDownloadingArchiveGroupKey(key)
      await downloadHistoricalEvaluationArchiveGroup({
        academicYear: params.academicYearLabel,
        semester: params.semesterLabel,
      })
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to download historical archive group.'))
    },
    onSettled: () => {
      setDownloadingArchiveGroupKey(null)
    },
  })

  const downloadTemplateMutation = useMutation({
    mutationFn: async () => {
      if (selectedTemplate == null) {
        throw new Error(
          'Select an evaluation form template before downloading the import template.',
        )
      }
      await downloadHistoricalEvaluationsImportTemplate({
        templateId: selectedTemplate.id,
        templateVersionNumber: selectedTemplate.version,
      })
    },
    onError: (error) => {
      const fallback =
        error instanceof Error
          ? error.message
          : 'Unable to download the historical import template.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  async function ensureHistoricalImportReady(): Promise<boolean> {
    try {
      const readiness = await ensureUniversitySetupReadinessItem(
        queryClient,
        'university_setup_historical_data',
      )
      setHistoricalReadiness(readiness)
      if (readiness?.status === 'blocked') {
        toast.error(readiness.message)
        return false
      }
      return true
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, 'Unable to check historical import prerequisites.'))
      return false
    }
  }

  async function openImportDialog(): Promise<void> {
    try {
      const activeSession = await getActiveHistoricalEvaluationsImportSession()
      if (activeSession != null && !isUniversitySetupImportTerminal(activeSession.status)) {
        queryClient.setQueryData(
          [...QUERY_KEY, 'import', 'session', activeSession.sessionId],
          activeSession,
        )
        setImportState({
          ...emptyImportState(),
          open: true,
          step: getHistoricalImportStepForSession(activeSession),
          sessionId: activeSession.sessionId,
          potentialDuplicateMode: activeSession.potentialDuplicateMode ?? '',
        })
        setIsDragging(false)
        setTemplateRecoveryChoiceOpen(false)
        return
      }
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, 'Unable to restore the latest import draft.'))
    }
    if (
      importState.sessionId == null &&
      (importState.file != null ||
        importState.importMode != null ||
        importState.academicYearLabel !== '' ||
        importState.semesterLabel !== '' ||
        importState.majorDepartmentId !== '' ||
        importState.sharedTemplateId !== '' ||
        importState.studentTemplateId !== '' ||
        importState.departmentHeadTemplateId !== '')
    ) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    if (!(await ensureHistoricalImportReady())) {
      return
    }
    setImportState({
      ...emptyImportState(),
      open: true,
    })
    setIsDragging(false)
    setTemplateRecoveryChoiceOpen(false)
  }

  function closeImportDialog(): void {
    setImportState(emptyImportState())
    setIsDragging(false)
    setTemplateRecoveryChoiceOpen(false)
  }

  function selectFile(file: File | null): void {
    setIsDragging(false)
    if (file == null) {
      setImportState((current) => ({
        ...current,
        file: null,
        error: null,
        sessionId: null,
      }))
      return
    }
    const validation = validateUniversitySetupImportFile('historical-evaluations', file)
    if (!validation.ok) {
      setImportState((current) => ({
        ...current,
        file: null,
        error: validation.error,
        sessionId: null,
      }))
      return
    }
    setImportState((current) => ({
      ...current,
      file,
      error: null,
      sessionId: null,
      taxonomyMappings: [],
      rowResolutions: [],
      potentialDuplicateMode: '',
    }))
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>): void {
    selectFile(event.target.files?.[0] ?? null)
    event.currentTarget.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    setIsDragging(false)
    selectFile(event.dataTransfer.files?.[0] ?? null)
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('historical-import-file') as HTMLInputElement | null)?.click()
  }

  function openSchoolYearManager(): void {
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_assignment',
        manageSchoolYears: 'open',
      },
    })
  }

  function openEvaluationForm(mode: 'create' | 'import'): void {
    closeImportDialog()
    void navigate({
      to: location.pathname,
      search: {
        ...searchToObject(location.search),
        view: 'evaluation_form',
        templateMode: mode,
      },
    })
  }

  const uploadStepUnlocked = metaReady
  const linkStepUnlocked = importState.sessionId != null || importState.step === 'link'
  const validateStepUnlocked = importState.sessionId != null || importState.step === 'validate'
  const canNavigateToStep = (step: ImportStep): boolean => {
    if (step === 'details') return true
    if (step === 'upload') return uploadStepUnlocked
    if (step === 'link') return linkStepUnlocked
    return validateStepUnlocked
  }

  const shouldShowTemplateSection =
    importState.importMode != null &&
    importState.academicYearLabel !== '' &&
    importState.semesterLabel !== '' &&
    importState.majorDepartmentId !== ''
  const shouldShowTermSection = importState.importMode != null
  const uploadStepHasReviewSession = importState.sessionId != null
  const allHistoricalModesBlocked =
    !schedulingTemplatesQuery.isLoading &&
    !schedulingTemplatesQuery.isError &&
    !hasStudentTemplates &&
    !hasSharedTemplates &&
    !hasDepartmentHeadTemplates

  return (
    <section aria-label="University setup historical evaluations" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Historical Evaluations"
        description="Manage grouped historical evaluation terms."
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button disabled={historicalBlockedReason != null} onClick={openImportDialog}>
                  <Upload className="mr-2 size-4" />
                  Import
                </Button>
              </span>
            </TooltipTrigger>
            {historicalBlockedReason ? (
              <TooltipContent sideOffset={6}>{historicalBlockedReason}</TooltipContent>
            ) : null}
          </Tooltip>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by academic year, semester, major department, or evaluation form"
              aria-label="Search historical evaluation archive groups"
              className="h-11 pl-9"
            />
          </div>
        }
        filters={
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-end">
            <div className="w-full sm:w-60">
              <SelectField
                id="historical-academic-year-filter"
                label="Academic year filter"
                labelClassName="sr-only"
                value={academicYearFilter}
                onChange={setAcademicYearFilter}
                options={academicYearOptions}
                placeholder="All academic years"
              />
            </div>
            <div className="w-full sm:w-52">
              <SelectField
                id="historical-semester-filter"
                label="Semester filter"
                labelClassName="sr-only"
                value={semesterFilter}
                onChange={setSemesterFilter}
                options={semesterOptions}
                placeholder="All semesters"
              />
            </div>
          </div>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table aria-label="Historical evaluation archive groups">
          <TableHeader>
            <TableRow>
              <TableHead>Academic Year</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Major Departments</TableHead>
              <TableHead>Imports</TableHead>
              <TableHead>Evaluation Forms</TableHead>
              <TableHead>Latest Upload</TableHead>
              <TableHead className="w-[72px] text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {archivesQuery.isLoading ? (
              <SkeletonRows count={5} />
            ) : archivesQuery.isError ? (
              <PageTableMessageRow
                colSpan={7}
                pageSize={pageSize}
                className="text-center text-sm text-destructive"
              >
                Unable to load historical evaluation terms.
              </PageTableMessageRow>
            ) : archiveGroups.length === 0 ? (
              <PageTableMessageRow colSpan={7} pageSize={pageSize}>
                {hasActiveTableFilters ? (
                  <OperationalDataEmptyState
                    title="No historical evaluation terms match current filters"
                    description="Clear search or filters to review more grouped historical imports."
                    icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                    actionLabel="Clear filters"
                    actionVariant="outline"
                    onAction={() => {
                      setSearch('')
                      setAcademicYearFilter('all')
                      setSemesterFilter('all')
                      setPage(1)
                    }}
                  />
                ) : (
                  <OperationalDataEmptyState
                    title="No historical evaluation terms yet"
                    description="Import past evaluation spreadsheets to create grouped historical terms for analysis and download."
                    icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                    actionLabel={historicalBlockedReason == null ? 'Import' : undefined}
                    onAction={historicalBlockedReason == null ? openImportDialog : undefined}
                  />
                )}
              </PageTableMessageRow>
            ) : (
              pageRows.map((archiveGroup) => {
                const downloadKey = `${archiveGroup.academicYearLabel}::${archiveGroup.semesterLabel}`
                return (
                  <TableRow key={downloadKey}>
                    <TableCell className="font-semibold text-foreground">
                      {archiveGroup.academicYearLabel}
                    </TableCell>
                    <TableCell className="text-foreground">{archiveGroup.semesterLabel}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatJoinedLabels(archiveGroup.majorDepartmentLabels, 'Unassigned')}
                    </TableCell>
                    <TableCell>
                      <p className="text-foreground">
                        {archiveGroup.archiveCount} file{archiveGroup.archiveCount === 1 ? '' : 's'}{' '}
                        · {archiveGroup.rowCount} row{archiveGroup.rowCount === 1 ? '' : 's'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Modes:{' '}
                        {formatJoinedLabels(archiveGroup.importModes.map(formatImportModeLabel))}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Sources:{' '}
                        {formatJoinedLabels(
                          archiveGroup.evaluatorSources.map(formatEvaluatorSourceLabel),
                        )}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="text-foreground">
                        {formatJoinedLabels(archiveGroup.templateNames, 'No evaluation form')}
                      </p>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <p>{formatUploadDate(archiveGroup.latestCreatedAt)}</p>
                      <p className="text-xs">
                        {archiveGroup.warningCount} warning
                        {archiveGroup.warningCount === 1 ? '' : 's'} · {archiveGroup.errorCount}{' '}
                        error{archiveGroup.errorCount === 1 ? '' : 's'}
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Download grouped archive for ${archiveGroup.academicYearLabel} ${archiveGroup.semesterLabel}`}
                        disabled={
                          !archiveGroup.downloadAvailable ||
                          (downloadArchiveMutation.isPending &&
                            downloadingArchiveGroupKey === downloadKey)
                        }
                        onClick={() =>
                          downloadArchiveMutation.mutate({
                            academicYearLabel: archiveGroup.academicYearLabel,
                            semesterLabel: archiveGroup.semesterLabel,
                          })
                        }
                      >
                        <Download className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })
            )}
            {!archivesQuery.isLoading && !archivesQuery.isError && archiveGroups.length > 0
              ? PageTableFillerRows({
                  colSpan: 7,
                  rowCount: pageRows.length,
                  pageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          archivesQuery.data?.pagination ?? {
            page,
            pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                archivesQuery.data?.pagination ?? {
                  page,
                  pageSize,
                  totalItems: 0,
                  totalPages: 1,
                }
              }
              onPageChange={setPage}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize)
                setPage(1)
              }}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showFirstLastButtons={false}
            />
          </div>
        ) : null}
      </div>

      <Dialog
        open={importState.open}
        onOpenChange={(next) => {
          if (!next) {
            importGuard.requestClose()
          } else {
            setImportState((current) => ({ ...current, open: true }))
          }
        }}
      >
        <DialogContent
          className={cn(
            'max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0',
            importState.step === 'details' ? 'sm:max-w-4xl' : 'lg:max-w-5xl',
          )}
        >
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Historical Evaluations</DialogTitle>
            <DialogDescription>
              Set import details, upload file, then review the analysis.
            </DialogDescription>
          </DialogHeader>

          <UniversitySetupImportStepIndicator
            steps={[...IMPORT_STEPS]}
            currentStep={importState.step}
            onStepChange={(step) =>
              setImportState((current) => ({
                ...current,
                step: step as ImportStep,
              }))
            }
            canNavigateToStep={(step) => canNavigateToStep(step as ImportStep)}
            ariaLabel="Historical import steps"
          />

          <input
            id="historical-import-file"
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={handleFileInput}
          />

          {importState.step === 'details' ? (
            <>
              <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="divide-y divide-border">
                  <div className="space-y-3 px-6 py-5">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">Import mode</p>
                      <p className="text-sm text-muted-foreground">
                        Choose how this import should run.
                      </p>
                    </div>

                    <RadioGroup
                      value={importState.importMode ?? ''}
                      onValueChange={(value) =>
                        setImportState((current) => ({
                          ...current,
                          importMode: value as HistoricalImportMode,
                          uploadSource: 'student',
                          file: null,
                          error: null,
                          sessionId: null,
                          taxonomyMappings: [],
                          rowResolutions: [],
                          potentialDuplicateMode: '',
                          completedUploadSources: [],
                          studentTemplateId: value === 'shared' ? '' : current.studentTemplateId,
                          departmentHeadTemplateId:
                            value === 'separate' ? current.departmentHeadTemplateId : '',
                          sharedTemplateId: value === 'shared' ? current.sharedTemplateId : '',
                        }))
                      }
                      className="grid gap-3 md:grid-cols-3"
                    >
                      {IMPORT_MODE_OPTIONS.map((option) => {
                        const active = importState.importMode === option.value
                        const disabled =
                          !schedulingTemplatesQuery.isLoading &&
                          !schedulingTemplatesQuery.isError &&
                          ((option.value === 'students_only' && !hasStudentTemplates) ||
                            (option.value === 'shared' && !hasSharedTemplates) ||
                            (option.value === 'separate' &&
                              (!hasStudentTemplates || !hasDepartmentHeadTemplates)))
                        return (
                          <label
                            key={option.value}
                            htmlFor={`historical-import-mode-${option.value}`}
                            className={cn(
                              'flex min-h-[4.5rem] flex-col justify-center rounded-lg border px-4 py-2.5 transition-colors',
                              disabled
                                ? 'cursor-not-allowed border-border/60 bg-muted/10 text-muted-foreground'
                                : active
                                  ? 'cursor-pointer border-primary bg-primary/5'
                                  : 'cursor-pointer border-border bg-background hover:border-muted-foreground/40 hover:bg-muted/20',
                            )}
                          >
                            <div className="flex items-start justify-between gap-4">
                              <p className="font-semibold text-foreground">{option.label}</p>
                              <RadioGroupItem
                                id={`historical-import-mode-${option.value}`}
                                value={option.value}
                                aria-label={option.label}
                                disabled={disabled}
                              />
                            </div>
                          </label>
                        )
                      })}
                    </RadioGroup>

                    <div className="min-h-4">
                      {importState.showMetaValidation && importState.importMode == null ? (
                        <p className="text-xs text-destructive">Import mode is required.</p>
                      ) : null}
                    </div>

                    {allHistoricalModesBlocked ? (
                      <EvaluationFormAvailabilityNotice
                        title="Historical imports need evaluation form templates first."
                        description="Prepare at least one student template to unlock students-only imports. Separate mode also needs a department head template, while shared mode needs one shared template."
                        actionLabel="Open Evaluation Form"
                        onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                      />
                    ) : null}
                  </div>

                  <SectionReveal open={shouldShowTermSection} className="border-t border-border">
                    <div className="space-y-5 px-6 py-5">
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-foreground">Academic scope</p>
                          <p className="text-sm leading-6 text-muted-foreground">
                            Choose the top-level major department this historical import belongs to.
                          </p>
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="historical-major-department">Major Department</Label>
                            <SharedSelectField
                              id="historical-major-department"
                              value={importState.majorDepartmentId}
                              onValueChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  majorDepartmentId: value,
                                }))
                              }
                              options={majorDepartmentOptions}
                              placeholder={
                                majorDepartmentsQuery.isLoading
                                  ? 'Loading major departments'
                                  : 'Select major department'
                              }
                              disabled={
                                majorDepartmentsQuery.isLoading ||
                                majorDepartmentsQuery.isError ||
                                majorDepartmentOptions.length === 0
                              }
                              ariaInvalid={
                                importState.showMetaValidation &&
                                importState.majorDepartmentId === ''
                              }
                              triggerClassName="h-11 px-4"
                            />
                            <div className="min-h-4">
                              {majorDepartmentsQuery.isError ? (
                                <p className="text-xs text-destructive">
                                  Unable to load major departments right now.
                                </p>
                              ) : importState.showMetaValidation &&
                                importState.majorDepartmentId === '' ? (
                                <p className="text-xs text-destructive">
                                  Major department is required.
                                </p>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-3 border-t border-border pt-5">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-foreground">Academic period</p>
                          <p className="text-sm leading-6 text-muted-foreground">
                            Set the academic year and semester that this archive must match.
                          </p>
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor="historical-academic-year">Academic Year</Label>
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-auto p-0 text-xs font-medium text-primary underline underline-offset-2 hover:bg-transparent hover:text-primary/80"
                                onClick={openSchoolYearManager}
                              >
                                Manage school years
                              </Button>
                            </div>
                            <SharedSelectField
                              id="historical-academic-year"
                              value={importState.academicYearLabel}
                              onValueChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  academicYearLabel: value,
                                }))
                              }
                              options={importAcademicYearOptions}
                              placeholder="Select academic year"
                              ariaInvalid={
                                importState.showMetaValidation &&
                                importState.academicYearLabel === ''
                              }
                              triggerClassName="h-11 px-4"
                            />
                            <div className="min-h-4">
                              {importState.showMetaValidation &&
                              importState.academicYearLabel === '' ? (
                                <p className="text-xs text-destructive">
                                  Academic year is required.
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <SelectField
                              id="historical-semester"
                              label="Semester"
                              value={importState.semesterLabel}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  semesterLabel: value,
                                }))
                              }
                              options={importSemesterOptions}
                              placeholder="Select semester"
                              ariaInvalid={
                                importState.showMetaValidation && !importState.semesterLabel
                              }
                            />
                            <div className="min-h-4">
                              {importState.showMetaValidation && !importState.semesterLabel ? (
                                <p className="text-xs text-destructive">Semester is required.</p>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </SectionReveal>

                  <SectionReveal
                    open={shouldShowTemplateSection}
                    className="border-t border-border"
                  >
                    <div className="space-y-4 px-6 py-5">
                      {schedulingTemplatesQuery.isLoading ? (
                        <div className="rounded-xl border border-border bg-muted/10 p-4 text-sm text-muted-foreground">
                          Loading evaluation form templates.
                        </div>
                      ) : schedulingTemplatesQuery.isError ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                          Unable to load evaluation form templates right now. Close this dialog and
                          try again.
                        </div>
                      ) : (
                        <>
                          {importState.importMode === 'students_only' && !hasStudentTemplates ? (
                            <EvaluationFormAvailabilityNotice
                              title={templateRequirementCopy.title}
                              description={templateRequirementCopy.description}
                              actionLabel="Open Evaluation Form"
                              onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                            />
                          ) : null}

                          {importState.importMode === 'shared' && !hasSharedTemplates ? (
                            <EvaluationFormAvailabilityNotice
                              title={getTemplateRequirementCopy('shared', 'student').title}
                              description={
                                getTemplateRequirementCopy('shared', 'student').description
                              }
                              actionLabel="Open Evaluation Form"
                              onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                            />
                          ) : null}

                          {importState.importMode === 'separate' &&
                          (!hasStudentTemplates || !hasDepartmentHeadTemplates) ? (
                            <EvaluationFormAvailabilityNotice
                              title="Separate mode needs one student template and one department head template."
                              description="Prepare both role-specific evaluation form templates, then return here to continue with separate-mode historical imports."
                              actionLabel="Open Evaluation Form"
                              onOpenTemplates={() => setTemplateRecoveryChoiceOpen(true)}
                            />
                          ) : null}

                          {importState.importMode === 'students_only' && hasStudentTemplates ? (
                            <div className="space-y-2">
                              <SelectField
                                id="historical-student-template"
                                label="Student template"
                                value={importState.studentTemplateId}
                                onChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    studentTemplateId: value,
                                  }))
                                }
                                options={studentTemplateOptions}
                                placeholder="Select a student template"
                                ariaInvalid={
                                  importState.showMetaValidation &&
                                  importState.studentTemplateId === ''
                                }
                              />
                              <p className="text-sm text-muted-foreground">
                                Students-only mode uses one student template and one file.
                              </p>
                            </div>
                          ) : null}

                          {importState.importMode === 'shared' && hasSharedTemplates ? (
                            <div className="space-y-2">
                              <SelectField
                                id="historical-shared-template"
                                label="Shared template"
                                value={importState.sharedTemplateId}
                                onChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    sharedTemplateId: value,
                                  }))
                                }
                                options={sharedTemplateOptions}
                                placeholder="Select a shared template"
                                ariaInvalid={
                                  importState.showMetaValidation &&
                                  importState.sharedTemplateId === ''
                                }
                              />
                              <p className="text-sm text-muted-foreground">
                                Shared mode reuses same template for student and department head
                                uploads.
                              </p>
                            </div>
                          ) : null}

                          {importState.importMode === 'separate' &&
                          hasStudentTemplates &&
                          hasDepartmentHeadTemplates ? (
                            <div className="grid gap-4 md:grid-cols-2">
                              <SelectField
                                id="historical-student-template"
                                label="Student template"
                                value={importState.studentTemplateId}
                                onChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    studentTemplateId: value,
                                  }))
                                }
                                options={studentTemplateOptions}
                                placeholder="Select a student template"
                                ariaInvalid={
                                  importState.showMetaValidation &&
                                  importState.studentTemplateId === ''
                                }
                              />
                              <SelectField
                                id="historical-department-head-template"
                                label="Department Head template"
                                value={importState.departmentHeadTemplateId}
                                onChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    departmentHeadTemplateId: value,
                                  }))
                                }
                                options={departmentHeadTemplateOptions}
                                placeholder="Select a department head template"
                                ariaInvalid={
                                  importState.showMetaValidation &&
                                  importState.departmentHeadTemplateId === ''
                                }
                              />
                            </div>
                          ) : null}
                        </>
                      )}

                      <div className="min-h-4">
                        {importState.showMetaValidation &&
                        importState.importMode === 'students_only' &&
                        importState.studentTemplateId === '' &&
                        hasStudentTemplates ? (
                          <p className="text-xs text-destructive">Student template is required.</p>
                        ) : null}
                        {importState.showMetaValidation &&
                        importState.importMode === 'shared' &&
                        importState.sharedTemplateId === '' &&
                        hasSharedTemplates ? (
                          <p className="text-xs text-destructive">Shared template is required.</p>
                        ) : null}
                        {importState.showMetaValidation &&
                        importState.importMode === 'separate' &&
                        hasStudentTemplates &&
                        hasDepartmentHeadTemplates &&
                        (importState.studentTemplateId === '' ||
                          importState.departmentHeadTemplateId === '') ? (
                          <p className="text-xs text-destructive">
                            Student and department head templates are required.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </SectionReveal>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <Button
                  onClick={() =>
                    setImportState((current) => ({
                      ...current,
                      step: metaReady ? 'upload' : current.step,
                      showMetaValidation: true,
                    }))
                  }
                  disabled={
                    schedulingTemplatesQuery.isLoading ||
                    schedulingTemplatesQuery.isError ||
                    (importState.importMode === 'students_only' && !hasStudentTemplates) ||
                    (importState.importMode === 'shared' && !hasSharedTemplates) ||
                    (importState.importMode === 'separate' &&
                      (!hasStudentTemplates || !hasDepartmentHeadTemplates))
                  }
                >
                  Continue
                </Button>
              </DialogFooter>
            </>
          ) : importState.step === 'upload' ? (
            <>
              <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/10 p-4 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">MODE</p>
                      <p className="font-medium text-foreground">
                        {formatImportModeLabel(importState.importMode)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">SOURCE</p>
                      <p className="font-medium text-foreground">
                        {formatEvaluatorSourceLabel(importState.uploadSource)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">ACADEMIC YEAR</p>
                      <p className="font-medium text-foreground">
                        {importState.academicYearLabel || '-'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">SEMESTER</p>
                      <p className="font-medium text-foreground">
                        {importState.semesterLabel || '-'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground">
                        MAJOR DEPARTMENT
                      </p>
                      <p className="font-medium text-foreground">
                        {importSession?.majorDepartmentLabel ??
                          majorDepartmentsQuery.data?.majorDepartments.find(
                            (majorDepartment) =>
                              String(majorDepartment.id) === importState.majorDepartmentId,
                          )?.name ??
                          '-'}
                      </p>
                    </div>
                    {importState.groupId ? (
                      <div>
                        <p className="text-xs font-semibold text-muted-foreground">GROUP</p>
                        <p className="break-all font-medium text-foreground">
                          {importState.groupId}
                        </p>
                      </div>
                    ) : null}
                    <div className="sm:col-span-3">
                      <p className="text-xs font-semibold text-muted-foreground">EVALUATION FORM</p>
                      <p className="font-medium text-foreground">
                        {selectedTemplateBinding
                          ? formatTemplateLabel(selectedTemplateBinding)
                          : '-'}
                      </p>
                    </div>
                  </div>

                  {importState.importMode !== 'students_only' ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      {EVALUATOR_SOURCE_OPTIONS.map((option) => {
                        const active = importState.uploadSource === option.value
                        const completed = importState.completedUploadSources.includes(option.value)
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() =>
                              setImportState((current) => ({
                                ...current,
                                uploadSource: option.value,
                                file: null,
                                error: null,
                              }))
                            }
                            className={cn(
                              'rounded-lg border px-4 py-3 text-left transition-colors',
                              active
                                ? 'border-primary bg-primary/5'
                                : 'border-border bg-background hover:bg-muted/20',
                            )}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-medium text-foreground">{option.label}</p>
                              {completed ? (
                                <span className="rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                  Queued
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {option.description}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  ) : null}

                  {!importState.file ? (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload historical evaluation file"
                      onClick={() =>
                        (
                          document.getElementById(
                            'historical-import-file',
                          ) as HTMLInputElement | null
                        )?.click()
                      }
                      onKeyDown={handleDropzoneKeyDown}
                      onDragOver={(event) => {
                        event.preventDefault()
                        setIsDragging(true)
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      className={cn(
                        'rounded-xl border border-dashed px-6 py-14 text-center transition-colors',
                        isDragging
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-muted/10 hover:border-muted-foreground/40',
                      )}
                    >
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
                        <div className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
                          <Upload className="size-5" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-foreground">
                            Click to upload or drag and drop
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {getUniversitySetupImportHelperText('historical-evaluations')}
                          </p>
                        </div>
                        <Button type="button" variant="outline">
                          Browse File
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 rounded-xl border border-border bg-muted/10 p-5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                            <FileSpreadsheet className="size-5" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              {importState.file.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatBytes(importState.file.size)} · READY TO ANALYZE
                            </p>
                          </div>
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => selectFile(null)}>
                          Replace
                        </Button>
                      </div>
                    </div>
                  )}

                  {importState.error ? (
                    <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      {importState.error}
                    </div>
                  ) : null}

                  <UniversitySetupTemplateDownloadCard
                    description="Download the import template for the selected evaluation form."
                    onClick={() => downloadTemplateMutation.mutate()}
                    disabled={selectedTemplate == null || downloadTemplateMutation.isPending}
                  />
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setImportState((current) => ({
                        ...current,
                        step: 'details',
                      }))
                    }
                  >
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button
                    onClick={() => {
                      if (uploadStepHasReviewSession) {
                        setImportState((current) => ({ ...current, step: 'link', error: null }))
                        return
                      }
                      analyzeImportMutation.mutate()
                    }}
                    disabled={
                      uploadStepHasReviewSession
                        ? false
                        : importState.file == null || analyzeImportMutation.isPending
                    }
                  >
                    {!uploadStepHasReviewSession && analyzeImportMutation.isPending ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    {uploadStepHasReviewSession ? 'Continue to links' : 'Analyze File'}
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : importState.step === 'link' ? (
            <>
              <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  {importNeedsStatusPanel ? (
                    <UniversitySetupImportStatusPanel
                      status={importSession?.status}
                      isLoading={importSessionQuery.isLoading}
                      isError={importSessionQuery.isError}
                      errorMessage={
                        importStatusErrorMessage ??
                        importSession?.lastErrorMessage ??
                        importSession?.globalErrors[0] ??
                        null
                      }
                    />
                  ) : null}
                  {!importNeedsStatusPanel ? (
                    <>
                      <div className="rounded-xl border border-border bg-muted/10 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Link review</p>
                            <p className="text-sm text-muted-foreground">
                              Map legacy labels first. This keeps historical snapshots intact while
                              linking major departments, departments, and duplicate handling before
                              final validation.
                            </p>
                          </div>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                              importSession?.errorCount
                                ? 'bg-destructive/10 text-destructive'
                                : importSession?.warningCount
                                  ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                            )}
                          >
                            {importSession?.errorCount
                              ? 'Validation errors'
                              : importSession?.warningCount
                                ? 'Warnings detected'
                                : 'Ready to import'}
                          </span>
                        </div>

                        <div className="mt-5 grid gap-3 sm:grid-cols-4">
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              ROWS DETECTED
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.rowsDetected ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              VALID ROWS
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.validRows ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.warningCount ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.errorCount ?? 0}
                            </p>
                          </div>
                        </div>
                      </div>

                      {importSession?.globalErrors.length ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                          {importSession.globalErrors.map((message) => (
                            <p key={message}>{message}</p>
                          ))}
                          {!canLoadImportIssueRows ? (
                            <p className="mt-3">
                              Row preview is unavailable because the file failed before rows could
                              be staged. Fix the file and analyze again.
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {importSession?.status === 'analysis_queued' ||
                      importSession?.status === 'analyzing' ? (
                        <div className="flex min-h-56 items-center justify-center rounded-xl border border-border bg-background">
                          <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                            <Loader2 className="size-5 animate-spin text-primary" />
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">Analyzing import file</p>
                              <p className="text-sm text-muted-foreground">
                                The spreadsheet is being validated in the background. This dialog
                                will update automatically.
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {importSession?.status === 'apply_queued' ||
                      importSession?.status === 'applying' ? (
                        <div className="flex min-h-40 items-center justify-center rounded-xl border border-border bg-background">
                          <div className="flex max-w-sm flex-col items-center gap-3 text-center">
                            <Loader2 className="size-5 animate-spin text-primary" />
                            <div className="space-y-1">
                              <p className="font-medium text-foreground">Importing archive</p>
                              <p className="text-sm text-muted-foreground">
                                Historical records are being archived in the background. Monitor the
                                latest progress from University Setup Overview.
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {importSession?.duplicateCandidates.length ? (
                        <div className="rounded-xl border border-border bg-background p-4">
                          <p className="font-medium text-foreground">
                            Potential duplicate handling
                          </p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            These rows match an earlier row in the same file by student, offering,
                            and registration timestamp. Choose whether import should keep every
                            flagged row or skip later matches from same file.
                          </p>
                          <div className="mt-4 space-y-2 text-sm">
                            {importSession.duplicateCandidates.map((candidate) => (
                              <div
                                key={candidate.rowNumber}
                                className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                              >
                                <p className="font-medium text-foreground">
                                  Row {candidate.rowNumber}
                                </p>
                                <p className="text-muted-foreground">
                                  Matches earlier row(s): {candidate.matchingRowNumbers.join(', ')}
                                </p>
                              </div>
                            ))}
                          </div>
                          <div className="mt-4 rounded-lg border border-amber-400/40 bg-amber-50/70 p-4 dark:bg-amber-500/10">
                            <RadioGroup
                              value={importState.potentialDuplicateMode}
                              onValueChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  potentialDuplicateMode: value as HistoricalPotentialDuplicateMode,
                                }))
                              }
                              aria-label="Potential duplicate handling"
                              className="grid gap-3 md:grid-cols-2"
                            >
                              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-4 py-3">
                                <RadioGroupItem
                                  value="keep"
                                  id="historical-duplicate-mode-keep"
                                  className="mt-0.5"
                                />
                                <span className="space-y-1">
                                  <span className="block text-sm font-medium text-foreground">
                                    Keep all flagged rows
                                  </span>
                                  <span className="block text-sm text-muted-foreground">
                                    Import every potential duplicate. Use this when rows may be
                                    distinct despite matching key fields.
                                  </span>
                                </span>
                              </label>
                              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background px-4 py-3">
                                <RadioGroupItem
                                  value="skip_later"
                                  id="historical-duplicate-mode-skip"
                                  className="mt-0.5"
                                />
                                <span className="space-y-1">
                                  <span className="block text-sm font-medium text-foreground">
                                    Skip later duplicate rows
                                  </span>
                                  <span className="block text-sm text-muted-foreground">
                                    Keep first matching row. Later flagged matches in same file are
                                    not imported.
                                  </span>
                                </span>
                              </label>
                            </RadioGroup>
                          </div>
                        </div>
                      ) : null}

                      {importSession?.taxonomyMappings.length ? (
                        <div className="rounded-xl border border-border bg-background p-4">
                          <div className="space-y-1">
                            <p className="font-medium text-foreground">Link historical labels</p>
                            <p className="text-sm text-muted-foreground">
                              Keep imported labels as historical snapshots. Use these links so the
                              archive can roll up under current major departments, departments, and
                              programs without rewriting the source labels.
                            </p>
                          </div>
                          <div className="mt-4 space-y-4">
                            {importSession.taxonomyMappings.map((mapping) => {
                              const stateMapping =
                                importState.taxonomyMappings.find(
                                  (item) =>
                                    item.labelType === mapping.labelType &&
                                    item.sourceLabel === mapping.sourceLabel,
                                ) ?? null
                              return (
                                <div
                                  key={`${mapping.labelType}-${mapping.sourceLabel}`}
                                  className="grid gap-3 rounded-lg border border-border bg-muted/10 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]"
                                >
                                  <div className="space-y-1">
                                    <p className="text-sm font-medium text-foreground">
                                      {mapping.sourceLabel}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {mapping.labelType === 'major_department'
                                        ? 'Major department'
                                        : mapping.labelType === 'department'
                                          ? 'Department'
                                          : 'Program'}
                                      {mapping.matchedAutomatically && mapping.matchedLabel
                                        ? ` • auto-linked to ${mapping.matchedLabel}`
                                        : ''}
                                    </p>
                                  </div>
                                  <SharedSelectField
                                    id={`taxonomy-mapping-${mapping.labelType}-${mapping.sourceLabel}`}
                                    label="Linked value"
                                    value={
                                      stateMapping?.targetId != null
                                        ? String(stateMapping.targetId)
                                        : '__none__'
                                    }
                                    onValueChange={(value) =>
                                      setImportState((current) => {
                                        const nextEntry = {
                                          labelType: mapping.labelType,
                                          sourceLabel: mapping.sourceLabel,
                                          targetId: value !== '__none__' ? Number(value) : null,
                                        } satisfies HistoricalTaxonomyMappingInput
                                        const remaining = current.taxonomyMappings.filter(
                                          (item) =>
                                            !(
                                              item.labelType === mapping.labelType &&
                                              item.sourceLabel === mapping.sourceLabel
                                            ),
                                        )
                                        return {
                                          ...current,
                                          taxonomyMappings: [...remaining, nextEntry],
                                        }
                                      })
                                    }
                                    options={[
                                      { value: '__none__', label: 'Keep snapshot label only' },
                                      ...mapping.options.map((option) => ({
                                        value: String(option.id),
                                        label: option.label,
                                      })),
                                    ]}
                                    placeholder="Keep snapshot label only"
                                    triggerClassName="h-11 px-4"
                                  />
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-background p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Resolve row-level links</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                              Fix unresolved row links here first. After that, run validation to
                              refresh grouped issues and unlock final import.
                            </p>
                          </div>
                          <div className="w-full max-w-56">
                            <SelectField
                              id="historical-import-row-status-filter"
                              label="Review filter"
                              value={importState.rowStatusFilter}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  rowStatusFilter: value as ImportRowStatusFilter,
                                  rowPage: 1,
                                }))
                              }
                              options={[
                                { value: 'all', label: 'All rows' },
                                { value: 'issue', label: 'Errors & warnings' },
                                { value: 'error', label: 'Errors only' },
                                { value: 'warning', label: 'Warnings only' },
                                { value: 'valid', label: 'Valid only' },
                              ]}
                              placeholder="Select review filter"
                            />
                          </div>
                        </div>

                        {importRowsQuery.isLoading ? (
                          <div className="mt-4 rounded-lg border border-border bg-muted/10 px-4 py-6 text-center text-sm text-muted-foreground">
                            Loading review rows...
                          </div>
                        ) : importRowsQuery.isError ? (
                          <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                            {resolveApiErrorMessage(
                              importRowsQuery.error,
                              'Unable to load import review rows.',
                            )}
                          </div>
                        ) : (importRowsQuery.data?.rows.length ?? 0) === 0 ? (
                          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
                            No row-level issues were detected. This file is ready to import.
                          </div>
                        ) : (
                          <>
                            <div className="mt-4 space-y-3">
                              {importRowsQuery.data?.rows.map((row) =>
                                (() => {
                                  const rowResolution = importState.rowResolutions.find(
                                    (item) => item.rowNumber === row.rowNumber,
                                  ) ?? {
                                    rowNumber: row.rowNumber,
                                    departmentTargetId: null,
                                    majorDepartmentTargetId: null,
                                  }
                                  const needsDepartmentResolution =
                                    row.departmentResolutionStatus === 'unresolved'

                                  return (
                                    <div
                                      key={row.rowNumber}
                                      className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                                    >
                                      <div className="flex items-center justify-between gap-3">
                                        <p className="font-medium text-foreground">
                                          Row {row.rowNumber}
                                        </p>
                                        <span
                                          className={cn(
                                            'rounded-md px-2 py-1 text-xs font-semibold',
                                            getUniversitySetupImportRowStatusPillClassName(
                                              row.status,
                                            ),
                                          )}
                                        >
                                          {getUniversitySetupImportRowStatusLabel(row.status)}
                                        </span>
                                      </div>
                                      <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                                        <p className="font-medium text-foreground">
                                          {row.studentLastName}, {row.studentFirstName}
                                          {' · '}
                                          {row.subjectOfferingEdpCode ?? 'No offering code'}
                                        </p>
                                        {row.messages.length ? (
                                          row.messages.map((message) => (
                                            <p key={`${row.rowNumber}-${message}`}>{message}</p>
                                          ))
                                        ) : (
                                          <p>
                                            {formatUniversitySetupImportRowNotes(
                                              row.status,
                                              row.messages,
                                            )}
                                          </p>
                                        )}
                                        {row.resolvedDepartmentLabel ||
                                        row.resolvedMajorDepartmentLabel ? (
                                          <p className="text-xs text-muted-foreground">
                                            Snapshot rollup:{' '}
                                            {row.resolvedDepartmentLabel ?? 'No department'}
                                            {' · '}
                                            {row.resolvedMajorDepartmentLabel ??
                                              'No major department'}
                                          </p>
                                        ) : null}
                                      </div>
                                      {needsDepartmentResolution ? (
                                        <div className="mt-4 grid gap-3 border-t border-border/70 pt-4 md:grid-cols-2">
                                          {needsDepartmentResolution ? (
                                            <div className="space-y-2">
                                              <p className="text-sm font-medium text-foreground">
                                                Resolve department
                                              </p>
                                              {row.suggestedDepartmentLabel ? (
                                                <p className="text-xs text-muted-foreground">
                                                  Suggested: {row.suggestedDepartmentLabel}
                                                </p>
                                              ) : null}
                                              <SharedSelectField
                                                id={`historical-row-department-${row.rowNumber}`}
                                                label="Department"
                                                value={
                                                  rowResolution.departmentTargetId != null
                                                    ? String(rowResolution.departmentTargetId)
                                                    : '__none__'
                                                }
                                                onValueChange={(value) =>
                                                  setImportState((current) => {
                                                    const nextEntry = {
                                                      ...rowResolution,
                                                      departmentTargetId:
                                                        value !== '__none__' ? Number(value) : null,
                                                    }
                                                    const remaining = current.rowResolutions.filter(
                                                      (item) => item.rowNumber !== row.rowNumber,
                                                    )
                                                    return {
                                                      ...current,
                                                      rowResolutions:
                                                        nextEntry.departmentTargetId != null ||
                                                        nextEntry.majorDepartmentTargetId != null
                                                          ? [...remaining, nextEntry]
                                                          : remaining,
                                                    }
                                                  })
                                                }
                                                options={[
                                                  {
                                                    value: '__none__',
                                                    label: 'Leave unresolved',
                                                  },
                                                  ...importSession.departmentResolutionOptions.map(
                                                    (option) => ({
                                                      value: String(option.id),
                                                      label: option.label,
                                                    }),
                                                  ),
                                                ]}
                                                placeholder="Leave unresolved"
                                                triggerClassName="h-11 px-4"
                                              />
                                            </div>
                                          ) : null}
                                          {row.majorDepartmentResolutionStatus === 'unresolved' ? (
                                            <div className="space-y-2">
                                              <p className="text-sm font-medium text-foreground">
                                                Resolve major department
                                              </p>
                                              {row.suggestedMajorDepartmentLabel ? (
                                                <p className="text-xs text-muted-foreground">
                                                  Suggested: {row.suggestedMajorDepartmentLabel}
                                                </p>
                                              ) : null}
                                              <SharedSelectField
                                                id={`historical-row-major-${row.rowNumber}`}
                                                label="Major department"
                                                value={
                                                  rowResolution.majorDepartmentTargetId != null
                                                    ? String(rowResolution.majorDepartmentTargetId)
                                                    : '__none__'
                                                }
                                                onValueChange={(value) =>
                                                  setImportState((current) => {
                                                    const nextEntry = {
                                                      ...rowResolution,
                                                      majorDepartmentTargetId:
                                                        value !== '__none__' ? Number(value) : null,
                                                    }
                                                    const remaining = current.rowResolutions.filter(
                                                      (item) => item.rowNumber !== row.rowNumber,
                                                    )
                                                    return {
                                                      ...current,
                                                      rowResolutions:
                                                        nextEntry.departmentTargetId != null ||
                                                        nextEntry.majorDepartmentTargetId != null
                                                          ? [...remaining, nextEntry]
                                                          : remaining,
                                                    }
                                                  })
                                                }
                                                options={[
                                                  {
                                                    value: '__none__',
                                                    label: 'Leave unresolved',
                                                  },
                                                  ...importSession.majorDepartmentResolutionOptions.map(
                                                    (option) => ({
                                                      value: String(option.id),
                                                      label: option.label,
                                                    }),
                                                  ),
                                                ]}
                                                placeholder="Leave unresolved"
                                                triggerClassName="h-11 px-4"
                                              />
                                            </div>
                                          ) : null}
                                        </div>
                                      ) : null}
                                    </div>
                                  )
                                })(),
                              )}
                            </div>
                            {shouldRenderTablePagination(
                              importRowsQuery.data?.pagination ?? {
                                page: 1,
                                pageSize: importState.rowPageSize,
                                totalItems: 0,
                                totalPages: 1,
                              },
                            ) ? (
                              <div className="mt-4 border-t border-border pt-4">
                                <TablePagination
                                  pagination={
                                    importRowsQuery.data?.pagination ?? {
                                      page: 1,
                                      pageSize: importState.rowPageSize,
                                      totalItems: 0,
                                      totalPages: 1,
                                    }
                                  }
                                  onPageChange={(nextPage) =>
                                    setImportState((current) => ({ ...current, rowPage: nextPage }))
                                  }
                                  onPageSizeChange={(nextPageSize) =>
                                    setImportState((current) => ({
                                      ...current,
                                      rowPageSize: nextPageSize,
                                      rowPage: 1,
                                    }))
                                  }
                                  pageSizeOptions={IMPORT_PAGE_SIZE_OPTIONS}
                                  showFirstLastButtons={false}
                                />
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setImportState((current) => ({
                        ...current,
                        step: 'upload',
                      }))
                    }
                    disabled={
                      importSession?.status === 'apply_queued' ||
                      importSession?.status === 'applying'
                    }
                  >
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button
                    onClick={() => revalidateImportMutation.mutate()}
                    disabled={!importCanRevalidate || revalidateImportMutation.isPending}
                  >
                    {revalidateImportMutation.isPending ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    Validate links
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : (
            <>
              <div data-testid="historical-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  {importNeedsStatusPanel ? (
                    <UniversitySetupImportStatusPanel
                      status={importSession?.status}
                      isLoading={importSessionQuery.isLoading}
                      isError={importSessionQuery.isError}
                      errorMessage={
                        importStatusErrorMessage ??
                        importSession?.lastErrorMessage ??
                        importSession?.globalErrors[0] ??
                        null
                      }
                    />
                  ) : null}
                  {!importNeedsStatusPanel ? (
                    <>
                      <div className="rounded-xl border border-border bg-muted/10 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Validation and import</p>
                            <p className="text-sm text-muted-foreground">
                              Review grouped issues first, then inspect explicit row feedback below
                              before importing this historical archive.
                            </p>
                          </div>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold',
                              importSession?.errorCount
                                ? 'bg-destructive/10 text-destructive'
                                : importSession?.warningCount
                                  ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                            )}
                          >
                            {importSession?.errorCount
                              ? 'Blocking issues remain'
                              : importSession?.warningCount
                                ? 'Warnings remain'
                                : 'Ready to import'}
                          </span>
                        </div>

                        <div className="mt-5 grid gap-3 sm:grid-cols-4">
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              ROWS DETECTED
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.rowsDetected ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">
                              VALID ROWS
                            </p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.validRows ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">WARNINGS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.warningCount ?? 0}
                            </p>
                          </div>
                          <div className="rounded-lg border border-border bg-background px-4 py-3">
                            <p className="text-xs font-semibold text-muted-foreground">ERRORS</p>
                            <p className="mt-1 text-lg font-semibold text-foreground">
                              {importSession?.errorCount ?? 0}
                            </p>
                          </div>
                        </div>
                      </div>

                      {importSession?.globalErrors.length ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                          {importSession.globalErrors.map((message) => (
                            <p key={message}>{message}</p>
                          ))}
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-background p-4">
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">Issue digest</p>
                          <p className="text-sm text-muted-foreground">
                            Similar row issues are grouped here first so you do not need to scan
                            every row card immediately.
                          </p>
                        </div>
                        {importIssueDigest.length > 0 ? (
                          <div className="mt-4 grid gap-3 md:grid-cols-2">
                            {importIssueDigest.map((item) => (
                              <div
                                key={`${item.status}-${item.message}`}
                                className="rounded-lg border border-border bg-muted/10 px-4 py-3"
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <p className="text-sm font-medium text-foreground">
                                    {item.status === 'error' ? 'Error group' : 'Warning group'}
                                  </p>
                                  <span
                                    className={cn(
                                      'rounded-md px-2 py-1 text-xs font-semibold',
                                      item.status === 'error'
                                        ? 'bg-destructive/10 text-destructive'
                                        : 'bg-orange-500/10 text-orange-700 dark:text-orange-300',
                                    )}
                                  >
                                    {item.count} row{item.count === 1 ? '' : 's'}
                                  </span>
                                </div>
                                <p className="mt-2 text-sm text-foreground">{item.message}</p>
                                <p className="mt-2 text-xs text-muted-foreground">
                                  Sample rows: {item.rowNumbers.slice(0, 5).join(', ')}
                                  {item.rowNumbers.length > 5 ? ', ...' : ''}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
                            No grouped row issues remain. This archive is ready for import.
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-border bg-background p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">Explicit row feedback</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                              Use this when you need exact row-level messages after reading the
                              grouped digest above.
                            </p>
                          </div>
                          <div className="w-full max-w-56">
                            <SelectField
                              id="historical-import-row-status-filter"
                              label="Review filter"
                              value={importState.rowStatusFilter}
                              onChange={(value) =>
                                setImportState((current) => ({
                                  ...current,
                                  rowStatusFilter: value as ImportRowStatusFilter,
                                  rowPage: 1,
                                }))
                              }
                              options={[
                                { value: 'all', label: 'All rows' },
                                { value: 'issue', label: 'Errors & warnings' },
                                { value: 'error', label: 'Errors only' },
                                { value: 'warning', label: 'Warnings only' },
                                { value: 'valid', label: 'Valid only' },
                              ]}
                              placeholder="Select review filter"
                            />
                          </div>
                        </div>

                        {importRowsQuery.isLoading ? (
                          <div className="mt-4 rounded-lg border border-border bg-muted/10 px-4 py-6 text-center text-sm text-muted-foreground">
                            Loading review rows...
                          </div>
                        ) : importRowsQuery.isError ? (
                          <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                            {resolveApiErrorMessage(
                              importRowsQuery.error,
                              'Unable to load import review rows.',
                            )}
                          </div>
                        ) : (importRowsQuery.data?.rows.length ?? 0) === 0 ? (
                          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
                            No row-level issues were detected. This file is ready to import.
                          </div>
                        ) : (
                          <>
                            <div className="mt-4 overflow-x-auto rounded-lg border border-border">
                              <Table className="min-w-[960px]">
                                <TableHeader className="bg-muted/40">
                                  <TableRow>
                                    <TableHead className="w-[90px]">Row</TableHead>
                                    <TableHead>Student</TableHead>
                                    <TableHead>Offering</TableHead>
                                    <TableHead>Rollup</TableHead>
                                    <TableHead className="w-[120px]">Status</TableHead>
                                    <TableHead>Notes</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {importRowsQuery.data?.rows.map((row) => (
                                    <TableRow key={row.rowNumber}>
                                      <TableCell className="font-medium text-foreground">
                                        {row.rowNumber}
                                      </TableCell>
                                      <TableCell>
                                        {row.studentLastName}, {row.studentFirstName}
                                      </TableCell>
                                      <TableCell>
                                        <div>
                                          <p className="font-medium text-foreground">
                                            {row.subjectOfferingEdpCode ?? 'No offering code'}
                                          </p>
                                          <p className="text-xs text-muted-foreground">
                                            {row.subjectTitle}
                                          </p>
                                        </div>
                                      </TableCell>
                                      <TableCell>
                                        <span className="text-sm text-muted-foreground">
                                          {row.resolvedDepartmentLabel ?? 'No department'}
                                          {' · '}
                                          {row.resolvedMajorDepartmentLabel ??
                                            'No major department'}
                                        </span>
                                      </TableCell>
                                      <TableCell>
                                        <span
                                          className={cn(
                                            'inline-flex rounded-md px-2 py-1 text-xs font-semibold',
                                            getUniversitySetupImportRowStatusPillClassName(
                                              row.status,
                                            ),
                                          )}
                                        >
                                          {getUniversitySetupImportRowStatusLabel(row.status)}
                                        </span>
                                      </TableCell>
                                      <TableCell className="text-sm text-muted-foreground">
                                        {formatUniversitySetupImportRowNotes(
                                          row.status,
                                          row.messages,
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                            {shouldRenderTablePagination(
                              importRowsQuery.data?.pagination ?? {
                                page: 1,
                                pageSize: importState.rowPageSize,
                                totalItems: 0,
                                totalPages: 1,
                              },
                            ) ? (
                              <div className="mt-4 border-t border-border pt-4">
                                <TablePagination
                                  pagination={
                                    importRowsQuery.data?.pagination ?? {
                                      page: 1,
                                      pageSize: importState.rowPageSize,
                                      totalItems: 0,
                                      totalPages: 1,
                                    }
                                  }
                                  onPageChange={(nextPage) =>
                                    setImportState((current) => ({ ...current, rowPage: nextPage }))
                                  }
                                  onPageSizeChange={(nextPageSize) =>
                                    setImportState((current) => ({
                                      ...current,
                                      rowPageSize: nextPageSize,
                                      rowPage: 1,
                                    }))
                                  }
                                  pageSizeOptions={IMPORT_PAGE_SIZE_OPTIONS}
                                  showFirstLastButtons={false}
                                />
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void importGuard.requestDiscardConfirmation()}
                    disabled={!importCanDiscard || discardImportMutation.isPending}
                  >
                    Discard Review
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      setImportState((current) => ({
                        ...current,
                        step: 'link',
                      }))
                    }
                    disabled={
                      importSession?.status === 'apply_queued' ||
                      importSession?.status === 'applying'
                    }
                  >
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button
                    onClick={() => applyImportMutation.mutate()}
                    disabled={!importCanApply || applyImportMutation.isPending}
                  >
                    {applyImportMutation.isPending ||
                    importSession?.status === 'apply_queued' ||
                    importSession?.status === 'applying' ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    {importSession?.status === 'apply_queued' ||
                    importSession?.status === 'applying'
                      ? 'Importing...'
                      : 'Import Historical Evaluations'}
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {importGuard.dialog}

      <EvaluationFormRecoveryChoiceDialog
        open={templateRecoveryChoiceOpen}
        onOpenChange={setTemplateRecoveryChoiceOpen}
        onImport={() => openEvaluationForm('import')}
        onCreate={() => openEvaluationForm('create')}
      />
    </section>
  )
}
