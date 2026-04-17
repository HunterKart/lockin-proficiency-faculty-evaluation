import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Archive,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  RefreshCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import { fetchAcademicTerms } from '@/api/academic'
import {
  getUniversitySetupReadiness,
  listUniversitySetupImportSessions,
  type UniversitySetupImportOverviewItem,
} from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  archiveUniversitySetupEnrollment,
  archiveUniversitySetupClosedTermEnrollments,
  createUniversitySetupEnrollment,
  discardUniversitySetupEnrollmentImportSession,
  downloadEnrollmentImportTemplate,
  getUniversitySetupEnrollmentClosedTermArchivePreview,
  getActiveUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentImportSession,
  listUniversitySetupEnrollmentStudentOptions,
  listUniversitySetupEnrollmentSubjectOfferingOptions,
  listUniversitySetupEnrollmentImportRows,
  listUniversitySetupEnrollments,
  restoreUniversitySetupEnrollment,
  updateUniversitySetupEnrollment,
  type UniversitySetupEnrollment,
  type UniversitySetupEnrollmentClosedTermArchiveOption,
  type UniversitySetupEnrollmentImportSession,
  type UniversitySetupEnrollmentStudentOption,
  type UniversitySetupEnrollmentSubjectOfferingOption,
} from '@/api/university-admin/enrollments'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectField as SharedSelectField } from '@/components/ui/select-field'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'
import {
  refreshUniversitySetupImportViews,
  refreshUniversitySetupReadiness,
} from '@/features/university-setup/components/import-refresh'
import { UniversitySetupImportGuidanceCard } from '@/features/university-setup/components/UniversitySetupImportGuidanceCard'
import {
  UniversitySetupImportIssueSummary,
  type UniversitySetupImportIssueRow,
} from '@/features/university-setup/components/UniversitySetupImportIssueSummary'
import { UniversitySetupImportStatusPanel } from '@/features/university-setup/components/UniversitySetupImportStatusPanel'
import { UniversitySetupImportStepIndicator } from '@/features/university-setup/components/UniversitySetupImportStepIndicator'
import { UniversitySetupTemplateDownloadCard } from '@/features/university-setup/components/UniversitySetupTemplateDownloadCard'
import {
  isUniversitySetupImportDiscardable,
  isUniversitySetupImportPending,
  shouldShowUniversitySetupImportReviewSurface,
} from '@/features/university-setup/components/university-setup-import-status'
import { useUniversitySetupImportCompletionRefresh } from '@/features/university-setup/hooks/use-university-setup-import-completion-refresh'
import { useUniversitySetupImportGuard } from '@/features/university-setup/hooks/use-university-setup-import-guard'
import {
  UNIVERSITY_SETUP_READINESS_QUERY_KEY,
  UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
} from '@/features/university-setup/query-defaults'
import {
  LookupSelectField,
  type LookupSelectOption,
} from '@/features/university-setup/components/LookupSelectField'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { cn } from '@/lib/utils'

const HISTORY_QUERY_KEY = ['university-setup', 'enrollment-import-batches'] as const
const RECORDS_QUERY_KEY = ['university-setup', 'enrollments', 'records'] as const
const CLOSED_TERM_ARCHIVE_PREVIEW_QUERY_KEY = [
  'university-setup',
  'enrollments',
  'closed-term-archive-preview',
] as const
const STUDENT_OPTIONS_QUERY_KEY = ['university-setup', 'enrollments', 'student-options'] as const
const OFFERING_OPTIONS_QUERY_KEY = [
  'university-setup',
  'enrollments',
  'subject-offering-options',
] as const
const ACADEMIC_TERMS_QUERY_KEY = ['academic', 'terms', 'all'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const CURRENT_TERM_FILTER_VALUE = 'current'
const ALL_TERM_FILTER_VALUE = 'all'
const IMPORT_STEPS = [
  { key: 'upload', label: 'Upload File' },
  { key: 'analyze', label: 'Review & Import' },
] as const

type EnrollmentsTab = 'records' | 'history'
type EnrollmentStatusFilter = 'active' | 'archived' | 'all'
type EnrollmentDialogMode = 'add' | 'edit'
type ImportStep = 'upload' | 'analyze'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'
type EnrollmentTermFilter =
  | typeof CURRENT_TERM_FILTER_VALUE
  | typeof ALL_TERM_FILTER_VALUE
  | `${number}`

type EnrollmentFormState = {
  studentId: string
  subjectOfferingId: string
}

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  sessionId: number | null
  error: string | null
  rowStatusFilter: ImportRowStatusFilter
  rowPage: number
  rowPageSize: number
}

function emptyEnrollmentForm(): EnrollmentFormState {
  return {
    studentId: '',
    subjectOfferingId: '',
  }
}

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'upload',
    file: null,
    sessionId: null,
    error: null,
    rowStatusFilter: 'all',
    rowPage: 1,
    rowPageSize: 5,
  }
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
  const raw = searchToObject(search).importSessionId
  const parsed = typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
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

function formatImportStatusLabel(status: UniversitySetupImportOverviewItem['status']): string {
  switch (status) {
    case 'analysis_queued':
      return 'Queued for analysis'
    case 'analyzing':
      return 'Analyzing'
    case 'ready_for_apply':
      return 'Ready for review'
    case 'analysis_failed':
      return 'Analysis failed'
    case 'apply_queued':
      return 'Queued for import'
    case 'applying':
      return 'Importing'
    case 'apply_failed':
      return 'Import failed'
    case 'completed':
      return 'Completed'
    case 'expired':
      return 'Expired'
  }
}

function importStatusClassName(status: UniversitySetupImportOverviewItem['status']): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    case 'ready_for_apply':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    case 'analysis_failed':
    case 'apply_failed':
      return 'border-destructive/30 bg-destructive/10 text-destructive'
    default:
      return 'border-border bg-muted text-muted-foreground'
  }
}

function formatArchivedDate(value: string | null): string {
  if (!value) return 'Active'
  return `Archived ${formatUploadDate(value)}`
}

function formatStudentMeta(enrollment: UniversitySetupEnrollment): string {
  const parts = [enrollment.departmentName, enrollment.programName].filter(Boolean)
  return parts.length > 0 ? parts.join(' • ') : 'No department or program'
}

function formatSubjectMeta(enrollment: UniversitySetupEnrollment): string {
  const title = enrollment.descriptiveTitle?.trim()
  return title && title.length > 0 ? `${enrollment.edpCode} • ${title}` : enrollment.edpCode
}

function formatStudentOptionLabel(option: UniversitySetupEnrollmentStudentOption): string {
  return `${option.schoolId} • ${option.fullName}`
}

function formatOfferingOptionLabel(option: UniversitySetupEnrollmentSubjectOfferingOption): string {
  const title = option.descriptiveTitle?.trim()
  const titlePart = title && title.length > 0 ? ` • ${title}` : ''
  return `${option.edpCode} • ${option.courseCode}${titlePart}`
}

function buildEnrollmentTermFilterOptions(
  terms: Awaited<ReturnType<typeof fetchAcademicTerms>>,
): Array<{ value: EnrollmentTermFilter; label: string }> {
  const options: Array<{ value: EnrollmentTermFilter; label: string }> = [
    { value: CURRENT_TERM_FILTER_VALUE, label: 'Current / active terms' },
    { value: ALL_TERM_FILTER_VALUE, label: 'All terms' },
  ]
  for (const schoolYear of terms) {
    for (const term of schoolYear.terms) {
      options.push({
        value: String(term.id) as EnrollmentTermFilter,
        label: `${schoolYear.year_start}-${schoolYear.year_end} · ${term.label}`,
      })
    }
  }
  return options
}

function buildStudentOptions(
  base: UniversitySetupEnrollmentStudentOption[],
  current: UniversitySetupEnrollment | null,
): UniversitySetupEnrollmentStudentOption[] {
  if (current == null || base.some((option) => option.id === current.studentId)) {
    return base
  }
  return [
    {
      id: current.studentId,
      schoolId: current.studentSchoolId,
      fullName: current.studentName,
      departmentName: current.departmentName,
      programName: current.programName,
    },
    ...base,
  ]
}

function buildOfferingOptions(
  base: UniversitySetupEnrollmentSubjectOfferingOption[],
  current: UniversitySetupEnrollment | null,
): UniversitySetupEnrollmentSubjectOfferingOption[] {
  if (current == null || base.some((option) => option.id === current.subjectOfferingId)) {
    return base
  }
  return [
    {
      id: current.subjectOfferingId,
      edpCode: current.edpCode,
      courseCode: current.courseCode,
      descriptiveTitle: current.descriptiveTitle,
      instructorName: current.instructorName,
      academicTermLabel: current.academicTermLabel,
      scheduleLabel: current.scheduleLabel,
    },
    ...base,
  ]
}

function EnrollmentSkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-record-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-32" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-36" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-32" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-6 w-24 rounded-full" />
          </TableCell>
          <TableCell className="text-right">
            <div className="ml-auto flex w-fit gap-2">
              <Skeleton className="h-8 w-8 rounded-md" />
              <Skeleton className="h-8 w-8 rounded-md" />
            </div>
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

function HistorySkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-history-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-28" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-20" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto h-8 w-14 rounded-md" />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function EnrollmentsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)

  const [activeTab, setActiveTab] = useState<EnrollmentsTab>('records')

  const [recordsSearch, setRecordsSearch] = useState('')
  const debouncedRecordsSearch = useDebouncedValue(recordsSearch, 250)
  const [recordsStatusFilter, setRecordsStatusFilter] = useState<EnrollmentStatusFilter>('active')
  const [recordsTermFilter, setRecordsTermFilter] =
    useState<EnrollmentTermFilter>(CURRENT_TERM_FILTER_VALUE)
  const [recordsPage, setRecordsPage] = useState(1)
  const [recordsPageSize, setRecordsPageSize] = useState(5)

  const [historySearch, setHistorySearch] = useState('')
  const debouncedHistorySearch = useDebouncedValue(historySearch, 250)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyPageSize, setHistoryPageSize] = useState(5)

  const [enrollmentDialogOpen, setEnrollmentDialogOpen] = useState(false)
  const [enrollmentDialogMode, setEnrollmentDialogMode] = useState<EnrollmentDialogMode>('add')
  const [editingEnrollment, setEditingEnrollment] = useState<UniversitySetupEnrollment | null>(null)
  const [enrollmentForm, setEnrollmentForm] = useState<EnrollmentFormState>(emptyEnrollmentForm)
  const [showFormValidation, setShowFormValidation] = useState(false)
  const [studentLookupSearch, setStudentLookupSearch] = useState('')
  const [subjectOfferingLookupSearch, setSubjectOfferingLookupSearch] = useState('')
  const debouncedStudentLookupSearch = useDebouncedValue(studentLookupSearch, 250)
  const debouncedSubjectOfferingLookupSearch = useDebouncedValue(subjectOfferingLookupSearch, 250)

  const [archiveTarget, setArchiveTarget] = useState<UniversitySetupEnrollment | null>(null)
  const [closedTermArchiveDialogOpen, setClosedTermArchiveDialogOpen] = useState(false)
  const [closedTermArchiveTermId, setClosedTermArchiveTermId] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const selectedRecordsTermId =
    recordsTermFilter !== CURRENT_TERM_FILTER_VALUE && recordsTermFilter !== ALL_TERM_FILTER_VALUE
      ? Number.parseInt(recordsTermFilter, 10)
      : null
  const recordsUseCurrentScope = recordsTermFilter === CURRENT_TERM_FILTER_VALUE
  const recordsListQueryKey = useMemo(
    () =>
      [
        ...RECORDS_QUERY_KEY,
        debouncedRecordsSearch,
        recordsStatusFilter,
        recordsTermFilter,
        recordsPage,
        recordsPageSize,
      ] as const,
    [debouncedRecordsSearch, recordsPage, recordsPageSize, recordsStatusFilter, recordsTermFilter],
  )
  const historyListQueryKey = useMemo(
    () => [...HISTORY_QUERY_KEY, debouncedHistorySearch, historyPage, historyPageSize] as const,
    [debouncedHistorySearch, historyPage, historyPageSize],
  )

  const recordsQuery = useQuery({
    queryKey: recordsListQueryKey,
    queryFn: () =>
      listUniversitySetupEnrollments({
        q: debouncedRecordsSearch,
        status: recordsStatusFilter,
        schoolTermId: Number.isInteger(selectedRecordsTermId) ? selectedRecordsTermId : null,
        currentOnly: recordsUseCurrentScope,
        includeOptions: false,
        includeRecords: true,
        page: recordsPage,
        pageSize: recordsPageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const enrollmentStudentOptionsQuery = useQuery({
    queryKey: [...STUDENT_OPTIONS_QUERY_KEY, debouncedStudentLookupSearch] as const,
    queryFn: () =>
      listUniversitySetupEnrollmentStudentOptions({
        q: debouncedStudentLookupSearch,
        limit: 25,
      }),
    enabled: enrollmentDialogOpen,
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })
  const enrollmentSubjectOfferingOptionsQuery = useQuery({
    queryKey: [
      ...OFFERING_OPTIONS_QUERY_KEY,
      debouncedSubjectOfferingLookupSearch,
      recordsTermFilter,
    ] as const,
    queryFn: () =>
      listUniversitySetupEnrollmentSubjectOfferingOptions({
        q: debouncedSubjectOfferingLookupSearch,
        schoolTermId: Number.isInteger(selectedRecordsTermId) ? selectedRecordsTermId : null,
        currentOnly: recordsUseCurrentScope,
        limit: 25,
      }),
    enabled: enrollmentDialogOpen,
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const batchesQuery = useQuery({
    queryKey: historyListQueryKey,
    queryFn: () =>
      listUniversitySetupImportSessions({
        type: 'enrollments',
        status: 'all',
        q: debouncedHistorySearch,
        page: historyPage,
        pageSize: historyPageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const termsQuery = useQuery({
    queryKey: ACADEMIC_TERMS_QUERY_KEY,
    queryFn: () => fetchAcademicTerms({ includeInactive: true }),
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const readinessQuery = useQuery({
    queryKey: UNIVERSITY_SETUP_READINESS_QUERY_KEY,
    queryFn: getUniversitySetupReadiness,
    refetchOnWindowFocus: true,
  })
  const closedTermArchivePreviewQuery = useQuery({
    queryKey: CLOSED_TERM_ARCHIVE_PREVIEW_QUERY_KEY,
    queryFn: getUniversitySetupEnrollmentClosedTermArchivePreview,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const importSessionQuery = useQuery({
    queryKey: [...HISTORY_QUERY_KEY, 'import', 'session', importState.sessionId],
    queryFn: () => getUniversitySetupEnrollmentImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as UniversitySetupEnrollmentImportSession | undefined
      if (!session) return false
      return session.status === 'analysis_queued' ||
        session.status === 'analyzing' ||
        session.status === 'apply_queued' ||
        session.status === 'applying'
        ? 2000
        : false
    },
  })
  useUniversitySetupImportCompletionRefresh({
    sessionId: backgroundImportSessionId,
    sourceQueryKey: HISTORY_QUERY_KEY,
    additionalSourceQueryKeys: [RECORDS_QUERY_KEY],
    sessionQueryKeyPrefix: [...HISTORY_QUERY_KEY, 'import', 'session'],
    getSession: getUniversitySetupEnrollmentImportSession,
    onSettled: () => setBackgroundImportSessionId(null),
  })

  const importRowsQuery = useQuery({
    queryKey: [
      ...HISTORY_QUERY_KEY,
      'import',
      'rows',
      importState.sessionId,
      importState.rowPage,
      importState.rowPageSize,
      importState.rowStatusFilter,
    ],
    queryFn: () =>
      listUniversitySetupEnrollmentImportRows({
        sessionId: importState.sessionId as number,
        page: importState.rowPage,
        pageSize: importState.rowPageSize,
        status: importState.rowStatusFilter,
      }),
    enabled:
      importState.open &&
      importState.sessionId != null &&
      importSessionQuery.data?.hasStagedRows === true &&
      importSessionQuery.data.status !== 'analysis_queued' &&
      importSessionQuery.data.status !== 'analyzing',
    placeholderData: keepPreviousData,
  })

  const enrollmentsReadiness = useMemo(
    () =>
      readinessQuery.data?.items.find((item) => item.view === 'university_setup_enrollments') ??
      null,
    [readinessQuery.data?.items],
  )
  const enrollmentsBlockedReason =
    enrollmentsReadiness?.status === 'blocked' ? enrollmentsReadiness.message : null

  const enrollmentRecords = useMemo(
    () => recordsQuery.data?.enrollments ?? [],
    [recordsQuery.data?.enrollments],
  )
  const academicTerms = useMemo(() => termsQuery.data ?? [], [termsQuery.data])
  const studentOptions = useMemo(
    () => buildStudentOptions(enrollmentStudentOptionsQuery.data ?? [], editingEnrollment),
    [editingEnrollment, enrollmentStudentOptionsQuery.data],
  )
  const subjectOfferingOptions = useMemo(
    () => buildOfferingOptions(enrollmentSubjectOfferingOptionsQuery.data ?? [], editingEnrollment),
    [editingEnrollment, enrollmentSubjectOfferingOptionsQuery.data],
  )
  const termFilterOptions = useMemo(
    () => buildEnrollmentTermFilterOptions(academicTerms),
    [academicTerms],
  )
  const selectedStudent = useMemo(
    () => studentOptions.find((option) => String(option.id) === enrollmentForm.studentId) ?? null,
    [enrollmentForm.studentId, studentOptions],
  )
  const selectedOffering = useMemo(
    () =>
      subjectOfferingOptions.find(
        (option) => String(option.id) === enrollmentForm.subjectOfferingId,
      ) ?? null,
    [enrollmentForm.subjectOfferingId, subjectOfferingOptions],
  )
  const selectedStudentOption = useMemo<LookupSelectOption | null>(
    () =>
      selectedStudent
        ? {
            value: String(selectedStudent.id),
            label: formatStudentOptionLabel(selectedStudent),
          }
        : null,
    [selectedStudent],
  )
  const selectedOfferingOption = useMemo<LookupSelectOption | null>(
    () =>
      selectedOffering
        ? {
            value: String(selectedOffering.id),
            label: formatOfferingOptionLabel(selectedOffering),
          }
        : null,
    [selectedOffering],
  )
  const isEnrollmentsBootstrapPending =
    readinessQuery.isLoading || (recordsQuery.isLoading && recordsQuery.data == null)
  const importActionDisabled = isEnrollmentsBootstrapPending || enrollmentsBlockedReason != null
  const createActionDisabled = isEnrollmentsBootstrapPending || enrollmentsBlockedReason != null
  const formReady = enrollmentForm.studentId !== '' && enrollmentForm.subjectOfferingId !== ''

  const historySessions = useMemo(() => batchesQuery.data?.items ?? [], [batchesQuery.data?.items])
  const closedTermArchiveOptions = useMemo(
    () => closedTermArchivePreviewQuery.data?.terms ?? [],
    [closedTermArchivePreviewQuery.data?.terms],
  )
  const selectedClosedTermArchive =
    useMemo<UniversitySetupEnrollmentClosedTermArchiveOption | null>(
      () =>
        closedTermArchiveOptions.find(
          (option) => String(option.schoolTermId) === closedTermArchiveTermId,
        ) ?? null,
      [closedTermArchiveOptions, closedTermArchiveTermId],
    )

  const importSession = importSessionQuery.data
  const importRows = useMemo(() => importRowsQuery.data?.rows ?? [], [importRowsQuery.data?.rows])
  const importHasBlockingErrors =
    importSession != null && (importSession.errorCount > 0 || importSession.globalErrors.length > 0)
  const importStatusErrorMessage = importSessionQuery.isError
    ? resolveApiErrorMessage(importSessionQuery.error, 'Unable to refresh import status.')
    : null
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
  const importCanApply = importSession?.status === 'ready_for_apply' && !importHasBlockingErrors
  const importDialogDirty =
    importState.open && (importState.file != null || importState.sessionId != null)
  const importCanKeepForLater = importState.sessionId != null
  const importCanDiscard =
    importState.sessionId == null || isUniversitySetupImportDiscardable(importSession?.status)
  const uploadStepHasReviewSession = importState.sessionId != null
  const importIssueSummaryQuery = useQuery({
    queryKey: [...HISTORY_QUERY_KEY, 'import', 'rows', importState.sessionId, 'issue-summary'],
    queryFn: () =>
      listUniversitySetupEnrollmentImportRows({
        sessionId: importState.sessionId as number,
        page: 1,
        pageSize: 25,
        status: 'issue',
      }),
    enabled:
      importState.open &&
      importState.step === 'analyze' &&
      importState.sessionId != null &&
      shouldShowUniversitySetupImportReviewSurface(importSessionQuery.data),
  })
  const importIssueRows = useMemo<UniversitySetupImportIssueRow[]>(
    () =>
      (importIssueSummaryQuery.data?.rows ?? [])
        .filter(
          (row): row is typeof row & { status: 'warning' | 'error' } => row.status !== 'valid',
        )
        .map((row) => ({
          rowNumber: row.rowNumber,
          status: row.status,
          messages: row.messages,
        })),
    [importIssueSummaryQuery.data?.rows],
  )

  const discardImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) return
      await discardUniversitySetupEnrollmentImportSession(importState.sessionId)
    },
    onSuccess: async () => {
      if (importState.sessionId != null) {
        queryClient.removeQueries({
          queryKey: [...HISTORY_QUERY_KEY, 'import', 'session', importState.sessionId],
        })
        queryClient.removeQueries({
          queryKey: [...HISTORY_QUERY_KEY, 'import', 'rows', importState.sessionId],
        })
      }
      resetImportFlow()
      await refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: HISTORY_QUERY_KEY,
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
  }

  const discardImportDraft = async () => {
    if (importState.sessionId == null) {
      resetImportFlow()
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
    onCloseClean: resetImportFlow,
    onKeepForLater: keepImportDraft,
    onDiscard: discardImportDraft,
  })

  useEffect(() => {
    setRecordsPage(1)
  }, [debouncedRecordsSearch, recordsStatusFilter, recordsTermFilter])

  useEffect(() => {
    setHistoryPage(1)
  }, [debouncedHistorySearch])

  useEffect(() => {
    if (searchImportSessionId == null) return
    setActiveTab('history')
    setImportState((current) => ({
      ...current,
      open: true,
      step: 'analyze',
      sessionId: searchImportSessionId,
      error: null,
    }))
    const searchObject = searchToObject(location.search)
    delete searchObject.importSessionId
    void navigate({ to: location.pathname, search: searchObject, replace: true })
  }, [location.pathname, location.search, navigate, searchImportSessionId])

  useEffect(() => {
    if (!closedTermArchiveDialogOpen) return
    if (
      closedTermArchiveTermId &&
      closedTermArchiveOptions.some(
        (option) => String(option.schoolTermId) === closedTermArchiveTermId,
      )
    ) {
      return
    }
    setClosedTermArchiveTermId(
      closedTermArchiveOptions[0] ? String(closedTermArchiveOptions[0].schoolTermId) : '',
    )
  }, [closedTermArchiveDialogOpen, closedTermArchiveOptions, closedTermArchiveTermId])

  const refreshRecords = async (): Promise<void> => {
    await queryClient.refetchQueries({
      queryKey: recordsListQueryKey,
      exact: true,
    })
  }

  const refreshHistory = async (): Promise<void> => {
    await queryClient.refetchQueries({
      queryKey: historyListQueryKey,
      exact: true,
    })
  }

  const saveEnrollmentMutation = useMutation({
    mutationFn: async () => {
      if (!formReady) {
        throw new Error('Select both a student and a subject offering.')
      }
      const payload = {
        studentId: Number(enrollmentForm.studentId),
        subjectOfferingId: Number(enrollmentForm.subjectOfferingId),
      }
      if (enrollmentDialogMode === 'edit' && editingEnrollment != null) {
        return updateUniversitySetupEnrollment(editingEnrollment.id, payload)
      }
      return createUniversitySetupEnrollment(payload)
    },
    onSuccess: async () => {
      await refreshRecords()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success(enrollmentDialogMode === 'edit' ? 'Enrollment updated.' : 'Enrollment created.')
      setEnrollmentDialogOpen(false)
      setEditingEnrollment(null)
      setEnrollmentForm(emptyEnrollmentForm())
      setShowFormValidation(false)
    },
    onError: (error) => {
      const fallback =
        enrollmentDialogMode === 'edit'
          ? 'Unable to update enrollment.'
          : 'Unable to create enrollment.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const archiveEnrollmentMutation = useMutation({
    mutationFn: async () => {
      if (archiveTarget == null) return
      await archiveUniversitySetupEnrollment(archiveTarget.id)
    },
    onSuccess: async () => {
      await refreshRecords()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Enrollment archived.')
      setArchiveTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to archive enrollment.'))
    },
  })
  const archiveClosedTermMutation = useMutation({
    mutationFn: async () => {
      const schoolTermId = Number.parseInt(closedTermArchiveTermId, 10)
      if (!Number.isInteger(schoolTermId) || schoolTermId <= 0) {
        throw new Error('Select a closed academic term to archive.')
      }
      return archiveUniversitySetupClosedTermEnrollments({ schoolTermId })
    },
    onSuccess: async (result) => {
      await Promise.all([
        refreshRecords(),
        queryClient.invalidateQueries({
          queryKey: CLOSED_TERM_ARCHIVE_PREVIEW_QUERY_KEY,
          exact: true,
        }),
        refreshUniversitySetupReadiness(queryClient),
      ])
      setClosedTermArchiveDialogOpen(false)
      setClosedTermArchiveTermId('')
      toast.success(
        `${result.archivedEnrollmentCount} enrollment${result.archivedEnrollmentCount === 1 ? '' : 's'} archived for ${result.academicTermLabel}.`,
      )
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to archive the selected closed term.'))
    },
  })

  const restoreEnrollmentMutation = useMutation({
    mutationFn: async (enrollmentId: number) => restoreUniversitySetupEnrollment(enrollmentId),
    onSuccess: async () => {
      await refreshRecords()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Enrollment restored.')
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to restore enrollment.'))
    },
  })

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) throw new Error('Choose a CSV file to analyze.')
      if (importState.sessionId != null) {
        if (!isUniversitySetupImportDiscardable(importSession?.status)) {
          throw new Error(
            'Discard the current review session or wait for it to finish before analyzing a different file.',
          )
        }
        await discardUniversitySetupEnrollmentImportSession(importState.sessionId)
      }
      const validation = validateUniversitySetupImportFile('enrollments', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeUniversitySetupEnrollmentImport(importState.file)
    },
    onSuccess: (session) => {
      queryClient.setQueryData(
        [...HISTORY_QUERY_KEY, 'import', 'session', session.sessionId],
        session,
      )
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        sessionId: session.sessionId,
        error: null,
        rowPage: 1,
      }))
      void refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: HISTORY_QUERY_KEY,
        includeSourceData: false,
        includeReadiness: true,
      })
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to analyze the import file.'
      setImportState((current) => ({
        ...current,
        error: resolveApiErrorMessage(error, fallback),
      }))
    },
  })

  const applyImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) {
        throw new Error('Analyze the CSV file before importing.')
      }
      return applyUniversitySetupEnrollmentImport({ sessionId: importState.sessionId })
    },
    onSuccess: async (session) => {
      queryClient.setQueryData(
        [...HISTORY_QUERY_KEY, 'import', 'session', session.sessionId],
        session,
      )
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      const summary = session.result
      setImportState(emptyImportState())
      setIsDragging(false)
      setActiveTab('records')
      if (summary) {
        await Promise.all([
          refreshHistory(),
          refreshRecords(),
          refreshUniversitySetupImportViews({
            queryClient,
            sourceQueryKey: HISTORY_QUERY_KEY,
            additionalSourceQueryKeys: [RECORDS_QUERY_KEY],
            includeReadiness: true,
          }),
        ])
        toast.success(
          [`${summary.enrollmentsCreated} created`, `${summary.enrollmentsSkipped} skipped`].join(
            ' • ',
          ),
        )
      } else {
        void refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: HISTORY_QUERY_KEY,
          additionalSourceQueryKeys: [RECORDS_QUERY_KEY],
          includeSourceData: false,
          includeReadiness: true,
        })
        toast.success('Enrollment import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  function openAddEnrollment(): void {
    setEnrollmentDialogMode('add')
    setEditingEnrollment(null)
    setEnrollmentForm(emptyEnrollmentForm())
    setShowFormValidation(false)
    setEnrollmentDialogOpen(true)
  }

  function openEditEnrollment(enrollment: UniversitySetupEnrollment): void {
    setEnrollmentDialogMode('edit')
    setEditingEnrollment(enrollment)
    setEnrollmentForm({
      studentId: String(enrollment.studentId),
      subjectOfferingId: String(enrollment.subjectOfferingId),
    })
    setShowFormValidation(false)
    setEnrollmentDialogOpen(true)
  }

  function resetImportFlow(): void {
    setImportState(emptyImportState())
    setIsDragging(false)
  }

  async function openImportDialog(): Promise<void> {
    setActiveTab('history')
    if (importState.file != null || importState.sessionId != null) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    try {
      const activeSession = await getActiveUniversitySetupEnrollmentImportSession()
      if (activeSession != null) {
        queryClient.setQueryData(
          [...HISTORY_QUERY_KEY, 'import', 'session', activeSession.sessionId],
          activeSession,
        )
        setImportState({
          ...emptyImportState(),
          open: true,
          step: 'analyze',
          sessionId: activeSession.sessionId,
        })
        return
      }
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, 'Unable to restore the latest import draft.'))
    }
    setImportState({
      ...emptyImportState(),
      open: true,
    })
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
    const validation = validateUniversitySetupImportFile('enrollments', file)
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
    }))
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0] ?? null
    selectFile(file)
    event.currentTarget.value = ''
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0] ?? null
    selectFile(file)
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('enrollments-import-file') as HTMLInputElement | null)?.click()
  }

  function clearRecordFilters(): void {
    setRecordsSearch('')
    setRecordsStatusFilter('active')
    setRecordsTermFilter(CURRENT_TERM_FILTER_VALUE)
    setRecordsPage(1)
  }

  function clearHistoryFilters(): void {
    setHistorySearch('')
    setHistoryPage(1)
  }

  function openImportHistorySession(sessionId: number): void {
    setActiveTab('history')
    setImportState({
      ...emptyImportState(),
      open: true,
      step: 'analyze',
      sessionId,
    })
  }

  return (
    <section aria-label="University setup enrollments" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Enrollments"
        description="Manage live enrollment records and enrollment import history."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Button
                    variant="outline"
                    disabled={importActionDisabled}
                    onClick={openImportDialog}
                  >
                    <Upload className="mr-2 size-4" />
                    Import
                  </Button>
                </span>
              </TooltipTrigger>
              {enrollmentsBlockedReason ? (
                <TooltipContent sideOffset={6}>{enrollmentsBlockedReason}</TooltipContent>
              ) : null}
            </Tooltip>
            {closedTermArchiveOptions.length > 0 ? (
              <Button
                variant="outline"
                onClick={() => setClosedTermArchiveDialogOpen(true)}
                disabled={
                  closedTermArchivePreviewQuery.isLoading || archiveClosedTermMutation.isPending
                }
              >
                <Archive className="mr-2 size-4" />
                Archive Closed Terms
              </Button>
            ) : null}
            <Button onClick={openAddEnrollment} disabled={createActionDisabled}>
              <Plus className="mr-2 size-4" />
              Add Enrollment
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as EnrollmentsTab)}>
        <TabsList className="h-auto w-full justify-start rounded-xl border border-border bg-muted/40 p-1 sm:w-auto">
          <TabsTrigger value="records" className="min-w-[140px] rounded-lg px-4 py-2">
            Records
          </TabsTrigger>
          <TabsTrigger value="history" className="min-w-[140px] rounded-lg px-4 py-2">
            Import History
          </TabsTrigger>
        </TabsList>

        <TabsContent value="records" className="mt-6 space-y-6">
          <FiltersToolbar
            search={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={recordsSearch}
                  onChange={(event) => setRecordsSearch(event.target.value)}
                  placeholder="Search by student, school ID, EDP code, subject, or instructor"
                  aria-label="Search enrollment records"
                  className="h-11 pl-9"
                />
              </div>
            }
            filters={
              <>
                <div className="w-full sm:w-64">
                  <SharedSelectField
                    id="enrollment-record-term-filter"
                    label="Enrollment academic term filter"
                    labelClassName="sr-only"
                    value={recordsTermFilter}
                    onValueChange={(value) => setRecordsTermFilter(value as EnrollmentTermFilter)}
                    options={termFilterOptions}
                    placeholder="Current / active terms"
                    triggerClassName="h-11 px-4"
                  />
                </div>
                <div className="w-full sm:w-56">
                  <SharedSelectField
                    id="enrollment-record-status-filter"
                    label="Enrollment status filter"
                    labelClassName="sr-only"
                    value={recordsStatusFilter}
                    onValueChange={(value) =>
                      setRecordsStatusFilter(value as EnrollmentStatusFilter)
                    }
                    options={[
                      { value: 'active', label: 'Active only' },
                      { value: 'archived', label: 'Archived only' },
                      { value: 'all', label: 'All records' },
                    ]}
                    placeholder="Active only"
                    triggerClassName="h-11 px-4"
                  />
                </div>
              </>
            }
          />

          <div className="overflow-hidden rounded-xl border border-border bg-background">
            <Table aria-label="Enrollment records">
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>School ID</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Academic Term</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[104px] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recordsQuery.isLoading ? (
                  <EnrollmentSkeletonRows count={recordsPageSize} />
                ) : recordsQuery.isError ? (
                  <PageTableMessageRow
                    colSpan={6}
                    pageSize={recordsPageSize}
                    className="text-center text-sm text-destructive"
                  >
                    {resolveApiErrorMessage(
                      recordsQuery.error,
                      'Unable to load enrollment records.',
                    )}
                  </PageTableMessageRow>
                ) : enrollmentRecords.length === 0 ? (
                  <PageTableMessageRow colSpan={6} pageSize={recordsPageSize}>
                    <OperationalDataEmptyState
                      title={
                        recordsSearch.trim().length > 0 ||
                        recordsStatusFilter !== 'active' ||
                        recordsTermFilter !== CURRENT_TERM_FILTER_VALUE
                          ? 'No enrollment records match current filters'
                          : 'No enrollment records yet'
                      }
                      description={
                        recordsSearch.trim().length > 0 ||
                        recordsStatusFilter !== 'active' ||
                        recordsTermFilter !== CURRENT_TERM_FILTER_VALUE
                          ? 'Clear search or filters to review more enrollment records.'
                          : 'Add an enrollment manually or import a CSV to build this list.'
                      }
                      icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                      actionLabel={
                        recordsSearch.trim().length > 0 ||
                        recordsStatusFilter !== 'active' ||
                        recordsTermFilter !== CURRENT_TERM_FILTER_VALUE
                          ? 'Clear filters'
                          : !createActionDisabled
                            ? 'Add Enrollment'
                            : undefined
                      }
                      actionVariant={
                        recordsSearch.trim().length > 0 ||
                        recordsStatusFilter !== 'active' ||
                        recordsTermFilter !== CURRENT_TERM_FILTER_VALUE
                          ? 'outline'
                          : 'default'
                      }
                      onAction={
                        recordsSearch.trim().length > 0 ||
                        recordsStatusFilter !== 'active' ||
                        recordsTermFilter !== CURRENT_TERM_FILTER_VALUE
                          ? clearRecordFilters
                          : !createActionDisabled
                            ? openAddEnrollment
                            : undefined
                      }
                    />
                  </PageTableMessageRow>
                ) : (
                  enrollmentRecords.map((enrollment) => (
                    <TableRow key={enrollment.id}>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">{enrollment.studentName}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatStudentMeta(enrollment)}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">
                        {enrollment.studentSchoolId}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">{enrollment.courseCode}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatSubjectMeta(enrollment)}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="text-foreground">{enrollment.academicTermLabel}</p>
                          <p className="text-xs text-muted-foreground">
                            {enrollment.scheduleLabel ?? enrollment.instructorName}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
                            enrollment.archivedAt
                              ? 'border-border bg-muted text-muted-foreground'
                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                          )}
                        >
                          {enrollment.archivedAt ? 'Archived' : 'Active'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            aria-label={`Edit enrollment for ${enrollment.studentSchoolId}`}
                            onClick={() => openEditEnrollment(enrollment)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          {enrollment.archivedAt ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Restore enrollment for ${enrollment.studentSchoolId}`}
                              disabled={restoreEnrollmentMutation.isPending}
                              onClick={() => restoreEnrollmentMutation.mutate(enrollment.id)}
                            >
                              <RefreshCcw className="size-4" />
                            </Button>
                          ) : (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Archive enrollment for ${enrollment.studentSchoolId}`}
                              onClick={() => setArchiveTarget(enrollment)}
                            >
                              <Archive className="size-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
                {!recordsQuery.isLoading && !recordsQuery.isError && enrollmentRecords.length > 0
                  ? PageTableFillerRows({
                      colSpan: 6,
                      rowCount: enrollmentRecords.length,
                      pageSize: recordsPageSize,
                    })
                  : null}
              </TableBody>
            </Table>

            {shouldRenderTablePagination(
              recordsQuery.data?.pagination ?? {
                page: recordsPage,
                pageSize: recordsPageSize,
                totalItems: 0,
                totalPages: 1,
              },
            ) ? (
              <div className="border-t border-border px-4 py-3">
                <TablePagination
                  pagination={
                    recordsQuery.data?.pagination ?? {
                      page: recordsPage,
                      pageSize: recordsPageSize,
                      totalItems: 0,
                      totalPages: 1,
                    }
                  }
                  onPageChange={setRecordsPage}
                  onPageSizeChange={(nextPageSize) => {
                    setRecordsPageSize(nextPageSize)
                    setRecordsPage(1)
                  }}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  showFirstLastButtons={false}
                />
              </div>
            ) : null}
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-6 space-y-6">
          <FiltersToolbar
            search={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Search by file name, session ID, import type, or started by"
                  aria-label="Search enrollment import history"
                  className="h-11 pl-9"
                />
              </div>
            }
            filters={null}
          />

          <div className="overflow-hidden rounded-xl border border-border bg-background">
            <Table aria-label="Enrollment import history">
              <TableHeader>
                <TableRow>
                  <TableHead>Imported File</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Rows</TableHead>
                  <TableHead>Issues</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Started By</TableHead>
                  <TableHead className="w-[96px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batchesQuery.isLoading ? (
                  <HistorySkeletonRows count={historyPageSize} />
                ) : batchesQuery.isError ? (
                  <PageTableMessageRow
                    colSpan={7}
                    pageSize={historyPageSize}
                    className="text-center text-sm text-destructive"
                  >
                    Unable to load enrollment import history.
                  </PageTableMessageRow>
                ) : historySessions.length === 0 ? (
                  <PageTableMessageRow colSpan={7} pageSize={historyPageSize}>
                    <OperationalDataEmptyState
                      title={
                        historySearch.trim().length > 0
                          ? 'No enrollment imports match current filters'
                          : 'No enrollment import history yet'
                      }
                      description={
                        historySearch.trim().length > 0
                          ? 'Clear search or filters to review more enrollment imports.'
                          : 'Completed and failed enrollment import sessions appear here.'
                      }
                      icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                      actionLabel={
                        historySearch.trim().length > 0
                          ? 'Clear filters'
                          : !importActionDisabled
                            ? 'Import'
                            : undefined
                      }
                      actionVariant={historySearch.trim().length > 0 ? 'outline' : 'default'}
                      onAction={
                        historySearch.trim().length > 0
                          ? clearHistoryFilters
                          : !importActionDisabled
                            ? openImportDialog
                            : undefined
                      }
                    />
                  </PageTableMessageRow>
                ) : (
                  historySessions.map((historySession) => (
                    <TableRow key={historySession.sessionId}>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">
                            {historySession.sourceFilename}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Session #{historySession.sessionId}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
                            importStatusClassName(historySession.status),
                          )}
                        >
                          {formatImportStatusLabel(historySession.status)}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {historySession.validRows} valid / {historySession.rowsDetected} detected
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {historySession.errorCount} errors • {historySession.warningCount} warnings
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatUploadDate(historySession.completedAt ?? historySession.updatedAt)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {historySession.createdByDisplayName ?? 'System'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openImportHistorySession(historySession.sessionId)}
                        >
                          Open
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
                {!batchesQuery.isLoading && !batchesQuery.isError && historySessions.length > 0
                  ? PageTableFillerRows({
                      colSpan: 7,
                      rowCount: historySessions.length,
                      pageSize: historyPageSize,
                    })
                  : null}
              </TableBody>
            </Table>

            {shouldRenderTablePagination(
              batchesQuery.data?.pagination ?? {
                page: historyPage,
                pageSize: historyPageSize,
                totalItems: 0,
                totalPages: 1,
              },
            ) ? (
              <div className="border-t border-border px-4 py-3">
                <TablePagination
                  pagination={
                    batchesQuery.data?.pagination ?? {
                      page: historyPage,
                      pageSize: historyPageSize,
                      totalItems: 0,
                      totalPages: 1,
                    }
                  }
                  onPageChange={setHistoryPage}
                  onPageSizeChange={(nextPageSize) => {
                    setHistoryPageSize(nextPageSize)
                    setHistoryPage(1)
                  }}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  showFirstLastButtons={false}
                />
              </div>
            ) : null}
          </div>
        </TabsContent>
      </Tabs>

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
        <DialogContent className="grid max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Enrollments</DialogTitle>
            <DialogDescription>
              Upload CSV, review results, then import enrollments.
            </DialogDescription>
          </DialogHeader>

          <UniversitySetupImportStepIndicator
            steps={[...IMPORT_STEPS]}
            currentStep={importState.step}
            onStepChange={(step) =>
              setImportState((current) => ({ ...current, step: step as ImportStep }))
            }
            canNavigateToStep={(step) => step === 'upload' || importState.sessionId != null}
            ariaLabel="Enrollments import steps"
          />

          <input
            id="enrollments-import-file"
            type="file"
            accept=".csv"
            className="hidden"
            onChange={handleFileInput}
          />

          {importState.step === 'upload' ? (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <UniversitySetupImportGuidanceCard
                    summary="One row means one student enrolled in one offering."
                    columnEntries={[
                      {
                        label: 'student_school_id',
                        content: (
                          <>student school ID, exactly as stored in University Setup Users.</>
                        ),
                      },
                      {
                        label: 'edp_code',
                        content: (
                          <>subject offering code, exactly as stored in Subject Offerings.</>
                        ),
                      },
                      {
                        label: 'optional context',
                        content: (
                          <>
                            student name, academic year, semester, subject details, schedule, room,
                            major department, department, or program for warning-only cross-checks.
                          </>
                        ),
                      },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            Academic year and semester are still derived from matched subject
                            offering records, not from a required import column.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            Optional context mismatches are warnings only. Required key mismatches
                            still block import.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>Keep first header row intact and save file as CSV before uploading.</>
                        ),
                      },
                    ]}
                  />

                  {!importState.file ? (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload enrollment file"
                      onClick={() =>
                        (
                          document.getElementById(
                            'enrollments-import-file',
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
                            {getUniversitySetupImportHelperText('enrollments')}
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
                              {formatBytes(importState.file.size)} • ready to analyze
                            </p>
                          </div>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9"
                          aria-label="Remove file"
                          onClick={() => selectFile(null)}
                        >
                          <Trash2 className="size-4" />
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
                    description="Download the current enrollment CSV template."
                    onClick={downloadEnrollmentImportTemplate}
                  />
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={importGuard.requestClose}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (uploadStepHasReviewSession) {
                      setImportState((current) => ({ ...current, step: 'analyze', error: null }))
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
                  {uploadStepHasReviewSession ? 'Continue' : 'Analyze File'}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-5 px-6 py-6">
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
                        <div className="space-y-2">
                          <p className="font-medium text-foreground">Validation summary</p>
                          <p className="text-sm text-muted-foreground">
                            Review row warnings, duplicates, and blocking issues before you import.
                          </p>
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

                      <UniversitySetupImportIssueSummary
                        rows={importIssueRows}
                        totalRows={importIssueSummaryQuery.data?.pagination.totalItems}
                      />

                      {importSession?.globalErrors.length ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                          {importSession.globalErrors.map((message) => (
                            <p key={message}>{message}</p>
                          ))}
                        </div>
                      ) : null}

                      {importSession?.duplicateMatches.length ? (
                        <div className="rounded-xl border border-border bg-background p-4">
                          <p className="font-medium text-foreground">
                            Existing active enrollments found
                          </p>
                          <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                            {importSession.duplicateMatches.map((match) => (
                              <p
                                key={`${match.rowNumber}-${match.studentSchoolId}-${match.edpCode}`}
                              >
                                Row {match.rowNumber}: {match.studentSchoolId} already matches{' '}
                                {match.existingCourseCode ?? match.edpCode} for{' '}
                                {match.existingAcademicTermLabel ?? 'current term'}.
                              </p>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-background p-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="font-medium text-foreground">Row feedback</p>
                            <p className="mt-1 text-sm text-muted-foreground">
                              Filter analyzed rows when you need to inspect only issues.
                            </p>
                          </div>
                          <div className="w-full sm:max-w-56">
                            <SharedSelectField
                              id="enrollment-import-row-status-filter"
                              label="Row review filter"
                              value={importState.rowStatusFilter}
                              onValueChange={(value) =>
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
                              placeholder="All rows"
                              triggerClassName="h-11 px-4"
                            />
                          </div>
                        </div>

                        <div className="mt-4 overflow-hidden rounded-lg border border-border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Row</TableHead>
                                <TableHead>Student</TableHead>
                                <TableHead>Offering</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Notes</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {importRowsQuery.isLoading ? (
                                <PageTableMessageRow
                                  colSpan={5}
                                  pageSize={importState.rowPageSize}
                                  className="text-center text-sm text-muted-foreground"
                                >
                                  Loading review rows...
                                </PageTableMessageRow>
                              ) : importRowsQuery.isError ? (
                                <PageTableMessageRow
                                  colSpan={5}
                                  pageSize={importState.rowPageSize}
                                  className="text-center text-sm text-destructive"
                                >
                                  {resolveApiErrorMessage(
                                    importRowsQuery.error,
                                    'Unable to load import review rows.',
                                  )}
                                </PageTableMessageRow>
                              ) : importRows.length === 0 ? (
                                <PageTableMessageRow colSpan={5} pageSize={importState.rowPageSize}>
                                  No rows match this review filter.
                                </PageTableMessageRow>
                              ) : (
                                importRows.map((row) => (
                                  <TableRow
                                    key={`${row.rowNumber}-${row.studentSchoolId}-${row.edpCode}`}
                                  >
                                    <TableCell>{row.rowNumber}</TableCell>
                                    <TableCell>
                                      <div className="space-y-1">
                                        <p className="font-medium text-foreground">
                                          {row.studentSchoolId}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                          {row.studentName ?? 'No matched student'}
                                        </p>
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      <div className="space-y-1">
                                        <p className="font-medium text-foreground">{row.edpCode}</p>
                                        <p className="text-xs text-muted-foreground">
                                          {row.courseCode
                                            ? `${row.courseCode} • ${row.academicTermLabel ?? 'No term'}`
                                            : 'No matched offering'}
                                        </p>
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      <span
                                        className={cn(
                                          'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
                                          row.status === 'error'
                                            ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                            : row.status === 'warning'
                                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                                        )}
                                      >
                                        {row.status}
                                      </span>
                                    </TableCell>
                                    <TableCell className="text-sm text-muted-foreground">
                                      {row.messages.length > 0
                                        ? row.messages.join(' ')
                                        : 'Ready to import.'}
                                    </TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        </div>

                        {shouldRenderTablePagination(
                          importRowsQuery.data?.pagination ?? {
                            page: importState.rowPage,
                            pageSize: importState.rowPageSize,
                            totalItems: 0,
                            totalPages: 1,
                          },
                        ) ? (
                          <div className="mt-4 border-t border-border pt-4">
                            <TablePagination
                              pagination={
                                importRowsQuery.data?.pagination ?? {
                                  page: importState.rowPage,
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
                                  rowPage: 1,
                                  rowPageSize: nextPageSize,
                                }))
                              }
                              pageSizeOptions={PAGE_SIZE_OPTIONS}
                              showFirstLastButtons={false}
                            />
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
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
                        step: 'upload',
                      }))
                    }
                  >
                    Back
                  </Button>
                </div>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={!importCanApply || applyImportMutation.isPending}
                >
                  {applyImportMutation.isPending ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : null}
                  Import Rows
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {importGuard.dialog}

      <Dialog
        open={enrollmentDialogOpen}
        onOpenChange={(next) => {
          if (!saveEnrollmentMutation.isPending) {
            setEnrollmentDialogOpen(next)
            if (!next) {
              setEditingEnrollment(null)
              setEnrollmentForm(emptyEnrollmentForm())
              setShowFormValidation(false)
              setStudentLookupSearch('')
              setSubjectOfferingLookupSearch('')
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>
              {enrollmentDialogMode === 'edit' ? 'Edit Enrollment' : 'Add Enrollment'}
            </DialogTitle>
            <DialogDescription>
              Select an existing student and subject offering. Academic term is derived from the
              offering.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {enrollmentStudentOptionsQuery.isError ||
            enrollmentSubjectOfferingOptionsQuery.isError ? (
              <p className="text-sm text-destructive">
                {resolveApiErrorMessage(
                  enrollmentStudentOptionsQuery.error ??
                    enrollmentSubjectOfferingOptionsQuery.error,
                  'Unable to load enrollment options.',
                )}
              </p>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="enrollment-student">
                Student <span className="text-destructive">*</span>
              </Label>
              <LookupSelectField
                id="enrollment-student"
                value={enrollmentForm.studentId}
                onValueChange={(value) =>
                  setEnrollmentForm((current) => ({ ...current, studentId: value }))
                }
                options={studentOptions.map((option) => ({
                  value: String(option.id),
                  label: formatStudentOptionLabel(option),
                }))}
                selectedOption={selectedStudentOption}
                placeholder="Select a student"
                searchPlaceholder="Search student"
                emptyMessage="No students found."
                disabled={saveEnrollmentMutation.isPending}
                loading={enrollmentStudentOptionsQuery.isLoading}
                ariaInvalid={showFormValidation && enrollmentForm.studentId === ''}
                searchValue={studentLookupSearch}
                onSearchValueChange={setStudentLookupSearch}
              />
              {selectedStudent ? (
                <p className="text-xs text-muted-foreground">
                  {[selectedStudent.departmentName, selectedStudent.programName]
                    .filter(Boolean)
                    .join(' • ') || 'No department or program'}
                </p>
              ) : null}
              {showFormValidation && enrollmentForm.studentId === '' ? (
                <p className="text-xs text-destructive">Student is required.</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="enrollment-subject-offering">
                Subject Offering <span className="text-destructive">*</span>
              </Label>
              <LookupSelectField
                id="enrollment-subject-offering"
                value={enrollmentForm.subjectOfferingId}
                onValueChange={(value) =>
                  setEnrollmentForm((current) => ({ ...current, subjectOfferingId: value }))
                }
                options={subjectOfferingOptions.map((option) => ({
                  value: String(option.id),
                  label: formatOfferingOptionLabel(option),
                }))}
                selectedOption={selectedOfferingOption}
                placeholder="Select a subject offering"
                searchPlaceholder="Search subject offering"
                emptyMessage="No subject offerings found."
                disabled={saveEnrollmentMutation.isPending}
                loading={enrollmentSubjectOfferingOptionsQuery.isLoading}
                ariaInvalid={showFormValidation && enrollmentForm.subjectOfferingId === ''}
                searchValue={subjectOfferingLookupSearch}
                onSearchValueChange={setSubjectOfferingLookupSearch}
              />
              {selectedOffering ? (
                <p className="text-xs text-muted-foreground">
                  {selectedOffering.instructorName}
                  {selectedOffering.scheduleLabel ? ` • ${selectedOffering.scheduleLabel}` : ''}
                </p>
              ) : null}
              {showFormValidation && enrollmentForm.subjectOfferingId === '' ? (
                <p className="text-xs text-destructive">Subject offering is required.</p>
              ) : null}
            </div>

            <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm">
              <p className="font-medium text-foreground">Academic Term</p>
              <p className="mt-1 text-muted-foreground">
                {selectedOffering?.academicTermLabel ??
                  'Select a subject offering to derive the term.'}
              </p>
            </div>

            {editingEnrollment?.archivedAt ? (
              <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm">
                <p className="font-medium text-foreground">Current Status</p>
                <p className="mt-1 text-muted-foreground">
                  {formatArchivedDate(editingEnrollment.archivedAt)}
                </p>
              </div>
            ) : null}
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
            <Button
              variant="outline"
              onClick={() => setEnrollmentDialogOpen(false)}
              disabled={saveEnrollmentMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!formReady) {
                  setShowFormValidation(true)
                  return
                }
                saveEnrollmentMutation.mutate()
              }}
              disabled={saveEnrollmentMutation.isPending}
            >
              {saveEnrollmentMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              {enrollmentDialogMode === 'edit' ? 'Save Changes' : 'Add Enrollment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveTarget != null}
        onOpenChange={(open) => (!open ? setArchiveTarget(null) : null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Archive enrollment?</DialogTitle>
            <DialogDescription>
              This record will be hidden from active enrollment views until restored.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm">
            <p className="font-medium text-foreground">{archiveTarget?.studentName}</p>
            <p className="text-muted-foreground">
              {archiveTarget
                ? `${archiveTarget.studentSchoolId} • ${archiveTarget.courseCode}`
                : ''}
            </p>
            <p className="text-muted-foreground">{archiveTarget?.academicTermLabel ?? ''}</p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setArchiveTarget(null)}
              disabled={archiveEnrollmentMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => archiveEnrollmentMutation.mutate()}
              disabled={archiveEnrollmentMutation.isPending}
            >
              {archiveEnrollmentMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={closedTermArchiveDialogOpen}
        onOpenChange={(open) => {
          if (!archiveClosedTermMutation.isPending) {
            setClosedTermArchiveDialogOpen(open)
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Archive closed-term enrollments?</DialogTitle>
            <DialogDescription>
              Move one closed academic term off the active hot path while keeping archived records
              available from the existing records filter.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {closedTermArchivePreviewQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading eligible academic terms...</p>
            ) : closedTermArchivePreviewQuery.isError ? (
              <p className="text-sm text-destructive">
                {resolveApiErrorMessage(
                  closedTermArchivePreviewQuery.error,
                  'Unable to load closed academic terms.',
                )}
              </p>
            ) : closedTermArchiveOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No closed academic terms currently have active enrollments to archive.
              </p>
            ) : (
              <>
                <SharedSelectField
                  id="closed-term-enrollment-archive"
                  label="Closed academic term"
                  value={closedTermArchiveTermId}
                  onValueChange={setClosedTermArchiveTermId}
                  options={closedTermArchiveOptions.map((option) => ({
                    value: String(option.schoolTermId),
                    label: `${option.academicTermLabel} (${option.activeEnrollmentCount})`,
                  }))}
                  placeholder="Select a closed academic term"
                  triggerClassName="h-11 px-4"
                />

                <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm">
                  <p className="font-medium text-foreground">
                    {selectedClosedTermArchive?.academicTermLabel ?? 'Select a closed term'}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {selectedClosedTermArchive
                      ? `${selectedClosedTermArchive.activeEnrollmentCount} active enrollment${selectedClosedTermArchive.activeEnrollmentCount === 1 ? '' : 's'} will move to archived records.`
                      : 'Choose a closed term to preview the archive count.'}
                  </p>
                </div>
              </>
            )}
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setClosedTermArchiveDialogOpen(false)}
              disabled={archiveClosedTermMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => archiveClosedTermMutation.mutate()}
              disabled={
                archiveClosedTermMutation.isPending ||
                closedTermArchiveOptions.length === 0 ||
                selectedClosedTermArchive == null
              }
            >
              {archiveClosedTermMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Archive Closed Term
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
