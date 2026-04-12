import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import { getUniversitySetupReadiness } from '@/api/university-admin/university-setup-imports'
import {
  analyzeUniversitySetupEnrollmentImport,
  applyUniversitySetupEnrollmentImport,
  downloadEnrollmentImportTemplate,
  getUniversitySetupEnrollmentImportSession,
  downloadUniversitySetupEnrollmentBatch,
  listUniversitySetupEnrollmentImportBatches,
  listUniversitySetupEnrollmentImportRows,
  type UniversitySetupEnrollmentImportSession,
  type UniversitySetupEnrollmentImportBatchesResponse,
} from '@/api/university-admin/enrollments'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, shouldRenderTablePagination } from '@/components/common/TablePagination'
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
import { Progress } from '@/components/ui/progress'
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
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'enrollment-import-batches'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]

type ImportStep = 'select' | 'upload' | 'analyze'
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
    step: 'select',
    file: null,
    sessionId: null,
    error: null,
    rowStatusFilter: 'all',
    rowPage: 1,
    rowPageSize: 10,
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

function stepLabel(step: ImportStep): string {
  if (step === 'select') return 'Fill Up'
  if (step === 'upload') return 'Upload File'
  return 'Analyze File'
}

function StepIndicator({ currentStep }: { currentStep: ImportStep }): JSX.Element {
  const steps: ImportStep[] = ['select', 'upload', 'analyze']
  const currentIndex = steps.indexOf(currentStep)

  return (
    <ol className="grid gap-2 border-b border-border px-6 py-4 sm:grid-cols-3">
      {steps.map((step, index) => {
        const isCurrent = step === currentStep
        const isComplete = index < currentIndex
        return (
          <li
            key={step}
            className={cn(
              'flex items-center gap-3 rounded-lg border px-3 py-3 text-sm',
              isCurrent
                ? 'border-primary/40 bg-primary/5 text-foreground'
                : isComplete
                  ? 'border-border bg-muted/20 text-foreground'
                  : 'border-border/80 bg-background text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                isCurrent
                  ? 'border-primary/40 bg-primary text-primary-foreground'
                  : isComplete
                    ? 'border-border bg-background'
                    : 'border-border bg-muted/30',
              )}
            >
              {isComplete ? <Check className="size-4" /> : index + 1}
            </span>
            <span className="font-medium">{stepLabel(step)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <TableRow key={`enrollment-skeleton-${index}`}>
          <TableCell>
            <Skeleton className="h-[18px] w-[18px]" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-28" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-24" />
          </TableCell>
          <TableCell>
            <Skeleton className="h-4 w-32" />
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

export default function EnrollmentsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [academicYearFilter, setAcademicYearFilter] = useState('all')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [isDragging, setIsDragging] = useState(false)
  const [downloadingBatchId, setDownloadingBatchId] = useState<number | null>(null)

  const batchesQuery = useQuery({
    queryKey: [...QUERY_KEY, debouncedSearch, academicYearFilter, semesterFilter, page, pageSize],
    queryFn: () =>
      listUniversitySetupEnrollmentImportBatches({
        q: debouncedSearch,
        academicYear: academicYearFilter,
        semester: semesterFilter,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const readinessQuery = useQuery({
    queryKey: [...QUERY_KEY, 'readiness'],
    queryFn: getUniversitySetupReadiness,
    refetchOnWindowFocus: true,
  })

  const batches = useMemo(() => batchesQuery.data?.batches ?? [], [batchesQuery.data?.batches])

  const refreshBatches = async (): Promise<UniversitySetupEnrollmentImportBatchesResponse> => {
    const result = await queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void result
    return queryClient.fetchQuery({
      queryKey: [...QUERY_KEY, debouncedSearch, academicYearFilter, semesterFilter, page, pageSize],
      queryFn: () =>
        listUniversitySetupEnrollmentImportBatches({
          q: debouncedSearch,
          academicYear: academicYearFilter,
          semester: semesterFilter,
          page,
          pageSize,
        }),
    })
  }

  const academicYearOptions = useMemo(() => {
    return [
      { value: 'all', label: 'All academic years' },
      ...(batchesQuery.data?.academicYearOptions ?? []).map((value) => ({ value, label: value })),
    ]
  }, [batchesQuery.data?.academicYearOptions])

  const semesterOptions: SelectFieldOption[] = useMemo(() => {
    return [
      { value: 'all', label: 'All semesters' },
      ...(batchesQuery.data?.semesterOptions ?? []).map((value) => ({ value, label: value })),
    ]
  }, [batchesQuery.data?.semesterOptions])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, academicYearFilter, semesterFilter])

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

  const enrollmentsReadiness = useMemo(
    () =>
      readinessQuery.data?.items.find((item) => item.view === 'university_setup_enrollments') ??
      null,
    [readinessQuery.data?.items],
  )
  const enrollmentsBlockedReason =
    enrollmentsReadiness?.status === 'blocked' ? enrollmentsReadiness.message : null

  const pageRows = batches
  const bulkSelection = usePageBulkSelection(
    pageRows.map((batch) => String(batch.id)),
    {
      disabled: batchesQuery.isLoading || batchesQuery.isError,
    },
  )

  const importSessionQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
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
  const importSession = importSessionQuery.data
  const importRowsData = importRowsQuery.data?.rows
  const importRows = useMemo(() => importRowsData ?? [], [importRowsData])
  const importHasBlockingErrors =
    importSession != null && (importSession.errorCount > 0 || importSession.globalErrors.length > 0)
  const hasActiveTableFilters =
    search.trim().length > 0 || academicYearFilter !== 'all' || semesterFilter !== 'all'
  const importErrorRows = useMemo<UniversitySetupImportIssueRow[]>(
    () =>
      importRows
        .filter((row) => row.status === 'error')
        .map((row) => ({
          rowNumber: row.rowNumber,
          status: 'error' as const,
          messages: row.messages,
        })),
    [importRows],
  )

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) throw new Error('Choose a CSV file to analyze.')
      const validation = validateUniversitySetupImportFile('enrollments', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeUniversitySetupEnrollmentImport(importState.file)
    },
    onSuccess: (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      setImportState((current) => ({
        ...current,
        step: 'analyze',
        sessionId: session.sessionId,
        error: null,
        rowPage: 1,
      }))
      void refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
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
      return applyUniversitySetupEnrollmentImport({
        sessionId: importState.sessionId,
      })
    },
    onSuccess: async (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      const summary = session.result
      await refreshBatches()
      await refreshUniversitySetupImportViews({
        queryClient,
        sourceQueryKey: QUERY_KEY,
        includeReadiness: true,
      })
      if (summary) {
        toast.success(
          [
            `${summary.enrollmentsCreated} enrollments created`,
            `${summary.enrollmentsSkipped} skipped`,
          ].join(' • '),
        )
        setImportState(emptyImportState())
        setIsDragging(false)
        bulkSelection.setSelectedIds(() => new Set())
      } else {
        setImportState(emptyImportState())
        setIsDragging(false)
        toast.success('Enrollment import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const downloadBatchMutation = useMutation({
    mutationFn: async (batchId: number) => {
      setDownloadingBatchId(batchId)
      await downloadUniversitySetupEnrollmentBatch(batchId)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to download enrollment export.'))
    },
    onSettled: () => {
      setDownloadingBatchId(null)
    },
  })

  function resetImportFlow(): void {
    setImportState(emptyImportState())
    setIsDragging(false)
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

  function clearTableFilters(): void {
    setSearch('')
    setAcademicYearFilter('all')
    setSemesterFilter('all')
    setPage(1)
  }

  return (
    <section aria-label="University setup enrollments" className="space-y-6">
      <PageSectionIntro
        eyebrow="UNIVERSITY SETUP"
        title="Enrollments"
        description="Manage imported enrollment datasets used to link students with their enrolled subjects for the correct academic term."
        actions={
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  disabled={enrollmentsBlockedReason != null}
                  onClick={() =>
                    setImportState((current) => ({
                      ...current,
                      open: true,
                    }))
                  }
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
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by academic year or semester"
              aria-label="Search by academic year or semester"
              className="h-11 pl-9"
            />
          </div>
        }
        filters={
          <>
            <div className="w-full sm:w-56">
              <SharedSelectField
                id="enrollment-academic-year-filter"
                label="Academic year filter"
                labelClassName="sr-only"
                value={academicYearFilter}
                onValueChange={setAcademicYearFilter}
                options={academicYearOptions}
                placeholder="All academic years"
                triggerClassName="h-11 px-4"
              />
            </div>
            <div className="w-full sm:w-48">
              <SharedSelectField
                id="enrollment-semester-filter"
                label="Semester filter"
                labelClassName="sr-only"
                value={semesterFilter}
                onValueChange={setSemesterFilter}
                options={semesterOptions}
                placeholder="All semesters"
                triggerClassName="h-11 px-4"
              />
            </div>
          </>
        }
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table aria-label="Enrollment import batches">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(event) => bulkSelection.toggleAllOnPage(event.currentTarget.checked)}
                  aria-label="Select all"
                />
              </TableHead>
              <TableHead>Academic Year</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Date Uploaded</TableHead>
              <TableHead className="w-[88px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batchesQuery.isLoading ? (
              <SkeletonRows count={5} />
            ) : batchesQuery.isError ? (
              <PageTableMessageRow
                colSpan={5}
                pageSize={pageSize}
                className="text-center text-sm text-destructive"
              >
                Unable to load enrollment import history.
              </PageTableMessageRow>
            ) : batches.length === 0 ? (
              <PageTableMessageRow colSpan={5} pageSize={pageSize}>
                {hasActiveTableFilters ? (
                  <OperationalDataEmptyState
                    title="No enrollment batches match current filters"
                    description="Clear search or filters to review more enrollment imports."
                    icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                    actionLabel="Clear filters"
                    actionVariant="outline"
                    onAction={clearTableFilters}
                  />
                ) : (
                  <OperationalDataEmptyState
                    title="No enrollment data uploaded yet"
                    description="Import enrollment datasets to manage student-to-subject enrollment records for each academic term."
                    icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                    actionLabel={enrollmentsBlockedReason == null ? 'Import' : undefined}
                    onAction={
                      enrollmentsBlockedReason == null
                        ? () => setImportState((current) => ({ ...current, open: true }))
                        : undefined
                    }
                  />
                )}
              </PageTableMessageRow>
            ) : (
              pageRows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={
                    bulkSelection.selectedIds.has(String(row.id)) ? 'selected' : undefined
                  }
                >
                  <TableCell>
                    <Checkbox
                      checked={bulkSelection.selectedIds.has(String(row.id))}
                      onChange={(event) =>
                        bulkSelection.toggleOne(String(row.id), event.currentTarget.checked)
                      }
                      aria-label={`Select ${row.academicYear} ${row.semester}`}
                    />
                  </TableCell>
                  <TableCell>
                    <p className="font-semibold text-foreground">{row.academicYear}</p>
                  </TableCell>
                  <TableCell className="text-foreground">{row.semester}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatUploadDate(row.uploadedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            aria-label={`Download file for ${row.academicYear} ${row.semester}`}
                            disabled={
                              !row.downloadAvailable ||
                              (downloadBatchMutation.isPending && downloadingBatchId === row.id)
                            }
                            onClick={() => downloadBatchMutation.mutate(row.id)}
                          >
                            <Download className="size-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>
                          {row.downloadAvailable
                            ? 'Download exported enrollments for this academic term.'
                            : 'No enrollment export is available for this academic term yet.'}
                        </TooltipContent>
                      </Tooltip>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              aria-label={`Archive record unavailable for ${row.academicYear} ${row.semester}`}
                              disabled
                            >
                              <Archive className="size-4" />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent sideOffset={6}>
                          Archiving enrollment history is not available yet.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
            {!batchesQuery.isLoading && !batchesQuery.isError && batches.length > 0
              ? PageTableFillerRows({
                  colSpan: 5,
                  rowCount: pageRows.length,
                  pageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          batchesQuery.data?.pagination ?? {
            page,
            pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                batchesQuery.data?.pagination ?? {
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
          if (!next) resetImportFlow()
          setImportState((current) => ({
            ...current,
            open: next,
          }))
        }}
      >
        <DialogContent className="grid max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Enrollments</DialogTitle>
            <DialogDescription>
              Upload a CSV file to link existing students to existing subject offerings.
            </DialogDescription>
          </DialogHeader>

          <StepIndicator currentStep={importState.step} />

          <input
            id="enrollments-import-file"
            type="file"
            accept=".csv"
            className="hidden"
            onChange={handleFileInput}
          />

          {importState.step === 'select' ? (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <UniversitySetupImportGuidanceCard
                    summary="Use one row for one student enrolled in one subject offering. The template includes simple sample rows you can replace with your own data."
                    columnEntries={[
                      {
                        label: 'student_school_id',
                        content: (
                          <>the student&apos;s School ID exactly as it appears in the Users page.</>
                        ),
                      },
                      {
                        label: 'edp_code',
                        content: (
                          <>the class offering code exactly as it appears in Subject Offerings.</>
                        ),
                      },
                      { content: <>One row means one student enrolled in one subject offering.</> },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>
                            If one student is enrolled in 3 offerings, that student should appear on
                            3 separate rows.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>Both the student and the EDP code must already exist in the system.</>
                        ),
                      },
                      {
                        content: (
                          <>
                            Academic year and semester are filled in automatically from the matched
                            offering.
                          </>
                        ),
                      },
                      {
                        content: (
                          <>
                            Keep the first header row exactly as it is in the template and save the
                            file as CSV before uploading.
                          </>
                        ),
                      },
                    ]}
                  />
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportState(emptyImportState())}>
                  Cancel
                </Button>
                <Button
                  onClick={() =>
                    setImportState((current) => ({
                      ...current,
                      step: 'upload',
                    }))
                  }
                >
                  Continue
                  <ChevronRight className="ml-2 size-4" />
                </Button>
              </DialogFooter>
            </>
          ) : importState.step === 'upload' ? (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">Enrollment File</p>
                      <p className="text-sm text-muted-foreground">
                        Upload a CSV file that matches the enrollment import template.
                      </p>
                    </div>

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
                                {formatBytes(importState.file.size)} · READY TO UPLOAD
                              </p>
                            </div>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label="Remove file"
                            onClick={() =>
                              setImportState((current) => ({
                                ...current,
                                file: null,
                                error: null,
                              }))
                            }
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Uploading progress</span>
                            <span className="font-medium text-foreground">100%</span>
                          </div>
                          <Progress value={100} />
                          <p className="text-sm text-muted-foreground">
                            Upload complete. You can replace the file before analysis if needed.
                          </p>
                        </div>
                      </div>
                    )}

                    {importState.error ? (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importState.error}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="size-5" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">Need a template?</p>
                        <p className="text-sm text-muted-foreground">
                          Download the correct file format before importing.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-primary"
                      onClick={downloadEnrollmentImportTemplate}
                    >
                      Download Template
                      <Download className="ml-2 size-4" />
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button variant="outline" onClick={() => setImportState(emptyImportState())}>
                  Cancel
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() =>
                      setImportState((current) => ({
                        ...current,
                        step: 'select',
                      }))
                    }
                  >
                    <ChevronLeft className="mr-2 size-4" />
                    Back
                  </Button>
                  <Button
                    onClick={() => analyzeImportMutation.mutate()}
                    disabled={importState.file == null || analyzeImportMutation.isPending}
                  >
                    Analyze File
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : (
            <>
              <div data-testid="enrollments-import-modal-body" className="min-h-0 overflow-y-auto">
                <div className="space-y-6 px-6 py-6">
                  <div className="rounded-xl border border-border bg-muted/10 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-foreground">Validation summary</p>
                        <p className="text-sm text-muted-foreground">
                          Review duplicate rows, missing records, and import readiness before
                          applying the file.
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
                        <p className="text-xs font-semibold text-muted-foreground">ROWS DETECTED</p>
                        <p className="mt-1 text-lg font-semibold text-foreground">
                          {importSession?.rowsDetected ?? 0}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-background px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">VALID ROWS</p>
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

                  <UniversitySetupImportIssueSummary rows={importErrorRows} />

                  {importSession?.globalErrors.length ? (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                      {importSession.globalErrors.map((message) => (
                        <p key={message}>{message}</p>
                      ))}
                    </div>
                  ) : null}

                  {importSession?.duplicateMatches.length ? (
                    <div className="rounded-xl border border-border bg-background p-4">
                      <div className="mt-4 rounded-lg border border-border bg-muted/10 px-4 py-3 text-sm text-muted-foreground">
                        <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                          <p className="font-medium text-foreground">
                            {importSession.duplicateMatches.length} duplicate match
                            {importSession.duplicateMatches.length === 1 ? '' : 'es'} detected
                          </p>
                          {importSession.duplicateMatches.map((match) => (
                            <p key={`${match.rowNumber}-${match.studentSchoolId}-${match.edpCode}`}>
                              Row {match.rowNumber}: {match.studentSchoolId} is already enrolled in
                              offering {match.edpCode}
                              {match.existingCourseCode ? ` (${match.existingCourseCode})` : ''}.
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-xl border border-border bg-background">
                    <div className="max-h-[38vh] overflow-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Row</TableHead>
                            <TableHead>Student</TableHead>
                            <TableHead>EDP Code</TableHead>
                            <TableHead>Offering</TableHead>
                            <TableHead>Academic Term</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Notes</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {importRowsQuery.isLoading ? (
                            <TableRow>
                              <TableCell
                                colSpan={7}
                                className="p-6 text-center text-sm text-muted-foreground"
                              >
                                Loading review rows...
                              </TableCell>
                            </TableRow>
                          ) : importRowsQuery.isError ? (
                            <TableRow>
                              <TableCell
                                colSpan={7}
                                className="p-6 text-center text-sm text-destructive"
                              >
                                {resolveApiErrorMessage(
                                  importRowsQuery.error,
                                  'Unable to load import review rows.',
                                )}
                              </TableCell>
                            </TableRow>
                          ) : importRows.length === 0 ? (
                            <TableRow>
                              <TableCell
                                colSpan={7}
                                className="p-6 text-center text-sm text-muted-foreground"
                              >
                                No rows match selected review filters.
                              </TableCell>
                            </TableRow>
                          ) : (
                            importRows.map((row) => (
                              <TableRow
                                key={`${row.rowNumber}-${row.studentSchoolId}-${row.edpCode}`}
                              >
                                <TableCell>{row.rowNumber}</TableCell>
                                <TableCell>
                                  <div>
                                    <p className="font-medium text-foreground">
                                      {row.studentName ?? row.studentSchoolId}
                                    </p>
                                    {row.studentName ? (
                                      <p className="text-xs text-muted-foreground">
                                        {row.studentSchoolId}
                                      </p>
                                    ) : null}
                                  </div>
                                </TableCell>
                                <TableCell className="font-semibold text-foreground tabular-nums">
                                  {row.edpCode}
                                </TableCell>
                                <TableCell>
                                  <div>
                                    <p className="font-medium text-foreground">
                                      {row.courseCode ?? 'Unknown offering'}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {row.descriptiveTitle ?? 'No descriptive title'}
                                    </p>
                                  </div>
                                </TableCell>
                                <TableCell>{row.academicTermLabel ?? 'Not found'}</TableCell>
                                <TableCell>
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
                                      row.status === 'error'
                                        ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                        : row.status === 'warning'
                                          ? 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300'
                                          : 'border-border bg-muted text-foreground',
                                    )}
                                  >
                                    {row.status}
                                  </span>
                                </TableCell>
                                <TableCell className="text-sm text-muted-foreground">
                                  {row.messages.length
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
                      <div className="border-t border-border px-4 py-3">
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
                </div>
              </div>

              <DialogFooter className="border-t px-6 py-4 sm:justify-between">
                <Button
                  variant="outline"
                  onClick={() =>
                    setImportState((current) => ({
                      ...current,
                      step: 'upload',
                    }))
                  }
                >
                  <ChevronLeft className="mr-2 size-4" />
                  Back
                </Button>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={importHasBlockingErrors || applyImportMutation.isPending}
                >
                  Import Enrollments
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
