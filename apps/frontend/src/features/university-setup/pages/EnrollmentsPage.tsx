import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Eye, FileSpreadsheet, Loader2, Search, Upload } from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  discardUniversitySetupEnrollmentImportSession,
  downloadEnrollmentImportTemplate,
  getActiveUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentImportSession,
  getUniversitySetupEnrollmentTermDetail,
  listUniversitySetupEnrollmentImportRows,
  listUniversitySetupEnrollmentTermRecords,
  listUniversitySetupEnrollmentTerms,
  type UniversitySetupEnrollment,
  type UniversitySetupEnrollmentImportSession,
  type UniversitySetupEnrollmentTermSummary,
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  getUniversitySetupImportHelperText,
  validateUniversitySetupImportFile,
} from '@/features/university-setup/import-file-limits'
import { refreshUniversitySetupImportViews } from '@/features/university-setup/components/import-refresh'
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
  isUniversitySetupImportTerminal,
  shouldShowUniversitySetupImportReviewSurface,
} from '@/features/university-setup/components/university-setup-import-status'
import {
  formatUniversitySetupImportRowNotes,
  getUniversitySetupImportRowStatusClassName,
} from '@/features/university-setup/components/import-row-presentation'
import { useUniversitySetupImportCompletionRefresh } from '@/features/university-setup/hooks/use-university-setup-import-completion-refresh'
import { useUniversitySetupImportGuard } from '@/features/university-setup/hooks/use-university-setup-import-guard'
import {
  UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  ensureUniversitySetupReadinessItem,
  getCachedUniversitySetupReadinessItem,
} from '@/features/university-setup/query-defaults'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { cn } from '@/lib/utils'

const TERM_LIST_QUERY_KEY = ['university-setup', 'enrollment-terms'] as const
const TERM_DETAIL_QUERY_KEY = ['university-setup', 'enrollment-term-detail'] as const
const TERM_RECORDS_QUERY_KEY = ['university-setup', 'enrollment-term-records'] as const
const IMPORT_QUERY_KEY = ['university-setup', 'enrollment-import'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const IMPORT_STEPS = [
  { key: 'upload', label: 'Upload File' },
  { key: 'analyze', label: 'Review & Import' },
] as const

type EnrollmentTermFilter = 'all' | 'current' | 'historical'
type ImportStep = 'upload' | 'analyze'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'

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

function formatDateTime(value: string | null): string {
  if (!value) return 'No recent changes'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed)
}

function formatTermStateLabel(
  value: EnrollmentTermFilter | UniversitySetupEnrollmentTermSummary['termState'],
): string {
  return value === 'current'
    ? 'Current term'
    : value === 'historical'
      ? 'Historical term'
      : 'All terms'
}

function termStateClassName(value: UniversitySetupEnrollmentTermSummary['termState']): string {
  return value === 'current'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : 'border-border bg-muted text-muted-foreground'
}

function formatTermCoverage(term: UniversitySetupEnrollmentTermSummary): string {
  return `${term.studentCount} student${term.studentCount === 1 ? '' : 's'} • ${term.subjectOfferingCount} offering${term.subjectOfferingCount === 1 ? '' : 's'}`
}

function formatTermRecordBreakdown(term: UniversitySetupEnrollmentTermSummary): string {
  if (term.archivedRecordCount > 0) {
    return `${term.activeRecordCount} available • ${term.archivedRecordCount} legacy archived`
  }
  return `${term.recordCount} available`
}

function formatStudentMeta(enrollment: UniversitySetupEnrollment): string {
  const parts = [enrollment.departmentName, enrollment.programName].filter(Boolean)
  return parts.length > 0 ? parts.join(' • ') : 'No department or program'
}

function formatSubjectMeta(enrollment: UniversitySetupEnrollment): string {
  const title = enrollment.descriptiveTitle?.trim()
  return title && title.length > 0 ? `${enrollment.edpCode} • ${title}` : enrollment.edpCode
}

function TermSkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-term-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-44" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-6 w-28 rounded-full" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-36" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-32" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-36" />
          </TableCell>
          <TableCell className="text-right">
            <Skeleton className="ml-auto h-9 w-24 rounded-md" />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

function TermRecordsSkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-term-record-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-4 w-36" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-40" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-28" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-6 w-28 rounded-full" />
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

  const [termSearch, setTermSearch] = useState('')
  const debouncedTermSearch = useDebouncedValue(termSearch, 250)
  const [termStateFilter, setTermStateFilter] = useState<EnrollmentTermFilter>('all')
  const [termPage, setTermPage] = useState(1)
  const [termPageSize, setTermPageSize] = useState(5)

  const [selectedTerm, setSelectedTerm] = useState<UniversitySetupEnrollmentTermSummary | null>(
    null,
  )
  const [termDetailOpen, setTermDetailOpen] = useState(false)
  const [hasRequestedTermRecords, setHasRequestedTermRecords] = useState(false)
  const [showTermRecords, setShowTermRecords] = useState(false)
  const [termRecordsSearch, setTermRecordsSearch] = useState('')
  const debouncedTermRecordsSearch = useDebouncedValue(termRecordsSearch, 250)
  const [termRecordsPage, setTermRecordsPage] = useState(1)
  const [termRecordsPageSize, setTermRecordsPageSize] = useState(5)

  const [isDragging, setIsDragging] = useState(false)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const [enrollmentsReadiness, setEnrollmentsReadiness] = useState(() =>
    getCachedUniversitySetupReadinessItem(queryClient, 'university_setup_enrollments'),
  )

  const selectedTermId = selectedTerm?.schoolTermId ?? null
  const termListQueryKey = useMemo(
    () =>
      [
        ...TERM_LIST_QUERY_KEY,
        debouncedTermSearch,
        termStateFilter,
        termPage,
        termPageSize,
      ] as const,
    [debouncedTermSearch, termPage, termPageSize, termStateFilter],
  )

  const termsQuery = useQuery({
    queryKey: termListQueryKey,
    queryFn: () =>
      listUniversitySetupEnrollmentTerms({
        q: debouncedTermSearch,
        termState: termStateFilter,
        page: termPage,
        pageSize: termPageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const termDetailQuery = useQuery({
    queryKey: [...TERM_DETAIL_QUERY_KEY, selectedTermId] as const,
    queryFn: () => getUniversitySetupEnrollmentTermDetail(selectedTermId as number),
    enabled: termDetailOpen && selectedTermId != null,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const termRecordsQuery = useQuery({
    queryKey: [
      ...TERM_RECORDS_QUERY_KEY,
      selectedTermId,
      debouncedTermRecordsSearch,
      termRecordsPage,
      termRecordsPageSize,
    ] as const,
    queryFn: () =>
      listUniversitySetupEnrollmentTermRecords({
        schoolTermId: selectedTermId as number,
        q: debouncedTermRecordsSearch,
        page: termRecordsPage,
        pageSize: termRecordsPageSize,
      }),
    enabled: termDetailOpen && hasRequestedTermRecords && selectedTermId != null,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const importSessionQuery = useQuery({
    queryKey: [...IMPORT_QUERY_KEY, 'session', importState.sessionId] as const,
    queryFn: () => getUniversitySetupEnrollmentImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as UniversitySetupEnrollmentImportSession | undefined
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
    sourceQueryKey: TERM_LIST_QUERY_KEY,
    additionalSourceQueryKeys: [TERM_DETAIL_QUERY_KEY, TERM_RECORDS_QUERY_KEY],
    sessionQueryKeyPrefix: [...IMPORT_QUERY_KEY, 'session'],
    getSession: getUniversitySetupEnrollmentImportSession,
    onTerminalStatus: (session) => {
      if (isUniversitySetupImportTerminal(session.status)) {
        setImportState(emptyImportState())
      }
    },
    onSettled: () => setBackgroundImportSessionId(null),
  })

  const importRowsQuery = useQuery({
    queryKey: [
      ...IMPORT_QUERY_KEY,
      'rows',
      importState.sessionId,
      importState.rowPage,
      importState.rowPageSize,
      importState.rowStatusFilter,
    ] as const,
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

  const importIssueSummaryQuery = useQuery({
    queryKey: [...IMPORT_QUERY_KEY, 'rows', importState.sessionId, 'issue-summary'] as const,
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
      importSessionQuery.data?.hasStagedRows === true &&
      shouldShowUniversitySetupImportReviewSurface(importSessionQuery.data),
  })

  const enrollmentsBlockedReason =
    enrollmentsReadiness?.status === 'blocked' ? enrollmentsReadiness.message : null

  const enrollmentTerms = useMemo(() => termsQuery.data?.terms ?? [], [termsQuery.data?.terms])
  const activeTerm =
    termDetailQuery.data?.term != null && termDetailQuery.data.term.schoolTermId === selectedTermId
      ? termDetailQuery.data.term
      : selectedTerm
  const termRecords = useMemo(
    () =>
      termRecordsQuery.data != null &&
      termRecordsQuery.data.records.every(
        (record) => record.academicTermLabel === selectedTerm?.academicTermLabel,
      )
        ? termRecordsQuery.data.records
        : [],
    [selectedTerm?.academicTermLabel, termRecordsQuery.data],
  )
  const importSession = importSessionQuery.data
  const importRows = useMemo(() => importRowsQuery.data?.rows ?? [], [importRowsQuery.data?.rows])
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

  const isEnrollmentsBootstrapPending = termsQuery.isLoading && termsQuery.data == null
  const importActionDisabled = isEnrollmentsBootstrapPending || enrollmentsBlockedReason != null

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

  useEffect(() => {
    setTermPage(1)
  }, [debouncedTermSearch, termStateFilter])

  useEffect(() => {
    setTermRecordsPage(1)
  }, [debouncedTermRecordsSearch])

  useEffect(() => {
    if (searchImportSessionId == null) return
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
    if (!termDetailOpen) return
    setHasRequestedTermRecords(false)
    setShowTermRecords(false)
    setTermRecordsSearch('')
    setTermRecordsPage(1)
  }, [selectedTermId, termDetailOpen])

  function clearTermFilters(): void {
    setTermSearch('')
    setTermStateFilter('all')
    setTermPage(1)
  }

  function resetImportFlow(): void {
    setImportState(emptyImportState())
    setIsDragging(false)
  }

  async function ensureEnrollmentsImportReady(): Promise<boolean> {
    try {
      const readiness = await ensureUniversitySetupReadinessItem(
        queryClient,
        'university_setup_enrollments',
      )
      setEnrollmentsReadiness(readiness)
      if (readiness?.status === 'blocked') {
        toast.error(readiness.message)
        return false
      }
      return true
    } catch (error) {
      toast.error(resolveApiErrorMessage(error, 'Unable to check enrollment prerequisites.'))
      return false
    }
  }

  async function openImportDialog(): Promise<void> {
    try {
      const activeSession = await getActiveUniversitySetupEnrollmentImportSession()
      if (activeSession != null && !isUniversitySetupImportTerminal(activeSession.status)) {
        queryClient.setQueryData(
          [...IMPORT_QUERY_KEY, 'session', activeSession.sessionId],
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
    if (importState.sessionId == null && importState.file != null) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    if (!(await ensureEnrollmentsImportReady())) {
      return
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

  async function refreshEnrollmentTermViews(): Promise<void> {
    await refreshUniversitySetupImportViews({
      queryClient,
      sourceQueryKey: TERM_LIST_QUERY_KEY,
      additionalSourceQueryKeys: [TERM_DETAIL_QUERY_KEY, TERM_RECORDS_QUERY_KEY],
      includeReadiness: true,
    })
  }

  const discardImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.sessionId == null) return
      await discardUniversitySetupEnrollmentImportSession(importState.sessionId)
    },
    onSuccess: async () => {
      if (importState.sessionId != null) {
        queryClient.removeQueries({
          queryKey: [...IMPORT_QUERY_KEY, 'session', importState.sessionId],
        })
        queryClient.removeQueries({
          queryKey: [...IMPORT_QUERY_KEY, 'rows', importState.sessionId],
        })
      }
      resetImportFlow()
      await refreshEnrollmentTermViews()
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

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) throw new Error('Choose a CSV file to analyze.')
      if (importState.sessionId != null) {
        if (!isUniversitySetupImportDiscardable(importSession?.status)) {
          throw new Error(
            'Discard current review session or wait for it to finish before analyzing a different file.',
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
      queryClient.setQueryData([...IMPORT_QUERY_KEY, 'session', session.sessionId], session)
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        sessionId: session.sessionId,
        error: null,
        rowPage: 1,
      }))
      void refreshEnrollmentTermViews()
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
      queryClient.setQueryData([...IMPORT_QUERY_KEY, 'session', session.sessionId], session)
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      const summary = session.result
      resetImportFlow()
      if (summary) {
        await refreshEnrollmentTermViews()
        toast.success(
          [`${summary.enrollmentsCreated} created`, `${summary.enrollmentsSkipped} skipped`].join(
            ' • ',
          ),
        )
      } else {
        void refreshEnrollmentTermViews()
        toast.success('Enrollment import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  return (
    <section aria-label="University setup enrollments" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Enrollments"
        description="Review enrollment support data by academic term. This module exists to verify evaluation eligibility and term coverage, not to manage registrar-style enrollment transactions."
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button disabled={importActionDisabled} onClick={() => void openImportDialog()}>
                  <Upload className="mr-2 size-4" />
                  Import
                </Button>
              </span>
            </TooltipTrigger>
            {enrollmentsBlockedReason ? (
              <TooltipContent sideOffset={6}>{enrollmentsBlockedReason}</TooltipContent>
            ) : null}
          </Tooltip>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={termSearch}
              onChange={(event) => setTermSearch(event.target.value)}
              placeholder="Search academic year or semester"
              aria-label="Search enrollment terms"
              className="h-11 pl-9"
            />
          </div>
        }
        filters={
          <div className="w-full sm:w-56">
            <SharedSelectField
              id="enrollment-term-state-filter"
              label="Enrollment term lifecycle filter"
              labelClassName="sr-only"
              value={termStateFilter}
              onValueChange={(value) => setTermStateFilter(value as EnrollmentTermFilter)}
              options={[
                { value: 'all', label: 'All terms' },
                { value: 'current', label: 'Current terms' },
                { value: 'historical', label: 'Historical terms' },
              ]}
              placeholder="All terms"
              triggerClassName="h-11 px-4"
            />
          </div>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table aria-label="Enrollment terms">
          <TableHeader>
            <TableRow>
              <TableHead>Academic Term</TableHead>
              <TableHead>Lifecycle</TableHead>
              <TableHead>Coverage</TableHead>
              <TableHead>Records</TableHead>
              <TableHead>Last Activity</TableHead>
              <TableHead className="w-[72px] text-center">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {termsQuery.isLoading ? (
              <TermSkeletonRows count={termPageSize} />
            ) : termsQuery.isError ? (
              <PageTableMessageRow
                colSpan={6}
                pageSize={termPageSize}
                className="text-center text-sm text-destructive"
              >
                {resolveApiErrorMessage(termsQuery.error, 'Unable to load enrollment terms.')}
              </PageTableMessageRow>
            ) : enrollmentTerms.length === 0 ? (
              <PageTableMessageRow colSpan={6} pageSize={termPageSize}>
                <OperationalDataEmptyState
                  title={
                    debouncedTermSearch.trim().length > 0 || termStateFilter !== 'all'
                      ? 'No enrollment terms match current filters'
                      : 'No enrollment terms yet'
                  }
                  description={
                    debouncedTermSearch.trim().length > 0 || termStateFilter !== 'all'
                      ? 'Clear search or filters to review more enrollment terms.'
                      : 'Import enrollments after subject offerings are ready. University Setup Overview keeps full import file and session audit.'
                  }
                  icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                  actionLabel={
                    debouncedTermSearch.trim().length > 0 || termStateFilter !== 'all'
                      ? 'Clear filters'
                      : !importActionDisabled
                        ? 'Import'
                        : undefined
                  }
                  actionVariant={
                    debouncedTermSearch.trim().length > 0 || termStateFilter !== 'all'
                      ? 'outline'
                      : 'default'
                  }
                  onAction={
                    debouncedTermSearch.trim().length > 0 || termStateFilter !== 'all'
                      ? clearTermFilters
                      : !importActionDisabled
                        ? () => void openImportDialog()
                        : undefined
                  }
                />
              </PageTableMessageRow>
            ) : (
              enrollmentTerms.map((term) => (
                <TableRow key={term.schoolTermId}>
                  <TableCell>
                    <p className="font-medium text-foreground">{term.academicTermLabel}</p>
                  </TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
                        termStateClassName(term.termState),
                      )}
                    >
                      {formatTermStateLabel(term.termState)}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatTermCoverage(term)}
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <p className="font-medium text-foreground">
                        {term.recordCount} record{term.recordCount === 1 ? '' : 's'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatTermRecordBreakdown(term)}
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(term.lastRecordUpdatedAt ?? term.lastRecordAddedAt)}
                  </TableCell>
                  <TableCell className="text-center">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:text-primary"
                          aria-label={`View details for ${term.academicTermLabel}`}
                          onClick={() => {
                            setHasRequestedTermRecords(false)
                            setShowTermRecords(false)
                            setTermRecordsSearch('')
                            setTermRecordsPage(1)
                            setSelectedTerm(term)
                            setTermDetailOpen(true)
                          }}
                        >
                          <Eye className="size-4" aria-hidden="true" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top" sideOffset={6}>
                        View term details
                      </TooltipContent>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))
            )}
            {!termsQuery.isLoading && !termsQuery.isError && enrollmentTerms.length > 0
              ? PageTableFillerRows({
                  colSpan: 6,
                  rowCount: enrollmentTerms.length,
                  pageSize: termPageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          termsQuery.data?.pagination ?? {
            page: termPage,
            pageSize: termPageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                termsQuery.data?.pagination ?? {
                  page: termPage,
                  pageSize: termPageSize,
                  totalItems: 0,
                  totalPages: 1,
                }
              }
              onPageChange={setTermPage}
              onPageSizeChange={(nextPageSize) => {
                setTermPageSize(nextPageSize)
                setTermPage(1)
              }}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showFirstLastButtons={false}
            />
          </div>
        ) : null}
      </div>

      <Dialog
        open={termDetailOpen}
        onOpenChange={(open) => {
          setTermDetailOpen(open)
          if (!open) {
            setSelectedTerm(null)
            setHasRequestedTermRecords(false)
            setShowTermRecords(false)
            setTermRecordsSearch('')
            setTermRecordsPage(1)
          }
        }}
      >
        <DialogContent className="grid max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>{activeTerm?.academicTermLabel ?? 'Enrollment term details'}</DialogTitle>
            <DialogDescription>
              Review term-level coverage first. Raw enrollment rows stay read-only and load only
              when requested.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 overflow-y-auto">
            <div className="space-y-6 px-6 py-6">
              {termDetailQuery.isError ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  {resolveApiErrorMessage(
                    termDetailQuery.error,
                    'Unable to load enrollment term details.',
                  )}
                </div>
              ) : null}

              <div className="grid gap-3 md:grid-cols-4">
                {[
                  {
                    label: 'Lifecycle',
                    value: activeTerm ? formatTermStateLabel(activeTerm.termState) : 'Loading...',
                  },
                  {
                    label: 'Records',
                    value: activeTerm ? `${activeTerm.recordCount} total` : 'Loading...',
                  },
                  {
                    label: 'Students',
                    value: activeTerm ? `${activeTerm.studentCount} linked` : 'Loading...',
                  },
                  {
                    label: 'Offerings',
                    value: activeTerm ? `${activeTerm.subjectOfferingCount} linked` : 'Loading...',
                  },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border border-border bg-muted/10 p-4">
                    <p className="text-xs text-muted-foreground">{item.label}</p>
                    <p className="mt-1 text-sm font-medium text-foreground">{item.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 rounded-lg border border-border bg-muted/10 p-4 md:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Last record added</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatDateTime(activeTerm?.lastRecordAddedAt ?? null)}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Last record updated</p>
                  <p className="text-sm font-medium text-foreground">
                    {formatDateTime(activeTerm?.lastRecordUpdatedAt ?? null)}
                  </p>
                </div>
              </div>

              {showTermRecords ? (
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium text-foreground">Enrollment records</p>
                      <p className="text-sm text-muted-foreground">
                        Read-only rows for this term only.
                      </p>
                    </div>
                    <div className="w-full sm:max-w-sm">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={termRecordsSearch}
                          onChange={(event) => setTermRecordsSearch(event.target.value)}
                          placeholder="Search student, subject, or instructor"
                          aria-label="Search enrollment rows in selected term"
                          className="h-11 pl-9"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-border">
                    <Table aria-label="Enrollment records for selected term">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Student</TableHead>
                          <TableHead>School ID</TableHead>
                          <TableHead>Subject</TableHead>
                          <TableHead>Instructor</TableHead>
                          <TableHead>Record State</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {termRecordsQuery.isLoading ? (
                          <TermRecordsSkeletonRows count={termRecordsPageSize} />
                        ) : termRecordsQuery.isError ? (
                          <PageTableMessageRow
                            colSpan={5}
                            pageSize={termRecordsPageSize}
                            className="text-center text-sm text-destructive"
                          >
                            {resolveApiErrorMessage(
                              termRecordsQuery.error,
                              'Unable to load term records.',
                            )}
                          </PageTableMessageRow>
                        ) : termRecords.length === 0 ? (
                          <PageTableMessageRow colSpan={5} pageSize={termRecordsPageSize}>
                            No enrollment rows match this search.
                          </PageTableMessageRow>
                        ) : (
                          termRecords.map((record) => (
                            <TableRow key={record.id}>
                              <TableCell>
                                <div className="space-y-1">
                                  <p className="font-medium text-foreground">
                                    {record.studentName}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {formatStudentMeta(record)}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell className="font-medium text-foreground">
                                {record.studentSchoolId}
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  <p className="font-medium text-foreground">{record.courseCode}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {formatSubjectMeta(record)}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  <p className="text-foreground">{record.instructorName}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {record.scheduleLabel ?? 'No schedule details'}
                                  </p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <span
                                  className={cn(
                                    'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
                                    record.archivedAt
                                      ? 'border-border bg-muted text-muted-foreground'
                                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                                  )}
                                >
                                  {record.archivedAt ? 'Legacy archived' : 'Available'}
                                </span>
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                        {!termRecordsQuery.isLoading &&
                        !termRecordsQuery.isError &&
                        termRecords.length > 0
                          ? PageTableFillerRows({
                              colSpan: 5,
                              rowCount: termRecords.length,
                              pageSize: termRecordsPageSize,
                            })
                          : null}
                      </TableBody>
                    </Table>

                    {shouldRenderTablePagination(
                      termRecordsQuery.data?.pagination ?? {
                        page: termRecordsPage,
                        pageSize: termRecordsPageSize,
                        totalItems: 0,
                        totalPages: 1,
                      },
                    ) ? (
                      <div className="border-t border-border px-4 py-3">
                        <TablePagination
                          pagination={
                            termRecordsQuery.data?.pagination ?? {
                              page: termRecordsPage,
                              pageSize: termRecordsPageSize,
                              totalItems: 0,
                              totalPages: 1,
                            }
                          }
                          onPageChange={setTermRecordsPage}
                          onPageSizeChange={(nextPageSize) => {
                            setTermRecordsPageSize(nextPageSize)
                            setTermRecordsPage(1)
                          }}
                          pageSizeOptions={PAGE_SIZE_OPTIONS}
                          showFirstLastButtons={false}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <DialogFooter className="border-t px-6 py-4 sm:justify-between">
            <Button variant="outline" onClick={() => setTermDetailOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              variant={showTermRecords ? 'outline' : 'default'}
              onClick={() => {
                if (showTermRecords) {
                  setShowTermRecords(false)
                  return
                }
                setHasRequestedTermRecords(true)
                setShowTermRecords(true)
              }}
            >
              {showTermRecords ? 'Hide enrollment records' : 'View enrollment records'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
              Upload CSV, review results, then import term-linked enrollments.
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
              <div className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <UniversitySetupImportGuidanceCard
                    summary="One row means one student enrolled in one subject offering."
                    columnEntries={[
                      {
                        label: 'student_school_id',
                        content: (
                          <>student school ID, exactly as stored in University Setup Users.</>
                        ),
                      },
                      {
                        label: 'offering_code',
                        content: (
                          <>subject offering code, exactly as stored in Subject Offerings.</>
                        ),
                      },
                      {
                        label: 'optional context',
                        content: (
                          <>
                            student name, subject title, academic year, semester, schedule, room, or
                            program for warning-only cross-checks.
                          </>
                        ),
                      },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            Term ownership still comes from matched subject offerings, not from a
                            required import column.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            This module supports evaluation eligibility. It does not replace a full
                            enrollment portal.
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

                  <UniversitySetupTemplateDownloadCard
                    description="Download enrollment CSV template before preparing a new batch."
                    onClick={downloadEnrollmentImportTemplate}
                    disabled={analyzeImportMutation.isPending}
                    ariaLabel="Download enrollments import template"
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
                              {formatBytes(importState.file.size)}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => selectFile(null)}
                          disabled={analyzeImportMutation.isPending}
                        >
                          Remove file
                        </Button>
                      </div>
                    </div>
                  )}

                  {importState.error ? (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                      {importState.error}
                    </div>
                  ) : null}
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => importGuard.requestClose()}>
                  Close
                </Button>
                <Button
                  onClick={() => analyzeImportMutation.mutate()}
                  disabled={importState.file == null || analyzeImportMutation.isPending}
                >
                  {analyzeImportMutation.isPending ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : null}
                  Analyze File
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <UniversitySetupImportStatusPanel
                    status={importSession?.status}
                    isLoading={importSessionQuery.isLoading}
                    isError={importSessionQuery.isError}
                    errorMessage={importStatusErrorMessage}
                  />

                  {importNeedsStatusPanel ? null : (
                    <>
                      <div className="grid gap-3 md:grid-cols-4">
                        {[
                          {
                            label: 'Rows detected',
                            value: String(importSession.rowsDetected),
                          },
                          {
                            label: 'Valid rows',
                            value: String(importSession.validRows),
                          },
                          {
                            label: 'Warnings',
                            value: String(importSession.warningCount),
                          },
                          {
                            label: 'Errors',
                            value: String(importSession.errorCount),
                          },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="rounded-lg border border-border bg-muted/10 p-4"
                          >
                            <p className="text-xs text-muted-foreground">{item.label}</p>
                            <p className="mt-1 text-sm font-medium text-foreground">{item.value}</p>
                          </div>
                        ))}
                      </div>

                      {importIssueRows.length > 0 ? (
                        <UniversitySetupImportIssueSummary
                          rows={importIssueRows}
                          totalRows={importIssueRows.length}
                        />
                      ) : null}

                      {importSession.globalErrors.length > 0 ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                          {importSession.globalErrors.map((message) => (
                            <p key={message}>{message}</p>
                          ))}
                        </div>
                      ) : null}

                      {importSession.duplicateMatches.length ? (
                        <div className="rounded-xl border border-border bg-background p-4">
                          <p className="font-medium text-foreground">Existing enrollments found</p>
                          <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                            {importSession.duplicateMatches.map((match) => (
                              <p
                                key={`${match.rowNumber}-${match.studentSchoolId}-${match.edpCode}`}
                              >
                                Row {match.rowNumber}: {match.studentSchoolId} already matches{' '}
                                {match.existingCourseCode ?? match.edpCode} for{' '}
                                {match.existingAcademicTermLabel ?? 'known term'}.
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
                                          getUniversitySetupImportRowStatusClassName(row.status),
                                        )}
                                      >
                                        {row.status}
                                      </span>
                                    </TableCell>
                                    <TableCell className="text-sm text-muted-foreground">
                                      {formatUniversitySetupImportRowNotes(
                                        row.status,
                                        row.messages,
                                      )}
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
                  )}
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
                    onClick={() => setImportState((current) => ({ ...current, step: 'upload' }))}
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
    </section>
  )
}
