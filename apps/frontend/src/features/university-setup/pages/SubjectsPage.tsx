import type { JSX, KeyboardEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'

import axios from 'axios'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ChevronLeft,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  analyzeUniversitySetupSubjectsImport,
  applyUniversitySetupSubjectsImport,
  createUniversitySetupSubject,
  discardUniversitySetupSubjectsImportSession,
  deleteUniversitySetupSubject,
  downloadSubjectImportTemplate,
  getActiveUniversitySetupSubjectsImportSession,
  getUniversitySetupSubjectsImportSession,
  listUniversitySetupSubjects,
  listUniversitySetupSubjectsImportRows,
  type UniversitySetupSubjectsImportSession,
  updateUniversitySetupSubject,
  type UniversitySetupSubject,
} from '@/api/university-admin/subjects'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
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
import { SelectField } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
import { UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS } from '@/features/university-setup/query-defaults'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { usePageBulkSelection } from '@/hooks/use-page-bulk-selection'
import { cn } from '@/lib/utils'

const QUERY_KEY = ['university-setup', 'subjects'] as const
const PAGE_SIZE_OPTIONS = [5, 10, 25]
const IMPORT_STEPS = [
  { key: 'select', label: 'Upload File' },
  { key: 'analyze', label: 'Review & Import' },
] as const

type SubjectModalMode = 'add' | 'edit'
type ImportStep = 'select' | 'analyze'
type ImportDuplicateMode = 'replace' | 'skip'
type ImportRowStatusFilter = 'all' | 'valid' | 'warning' | 'error' | 'issue'

type SubjectFormState = {
  courseCode: string
  descriptiveTitle: string
}

type ImportState = {
  open: boolean
  step: ImportStep
  file: File | null
  sessionId: number | null
  duplicateMode: ImportDuplicateMode
  rowStatusFilter: ImportRowStatusFilter
  rowPage: number
  rowPageSize: number
  error: string | null
}

function emptySubjectForm(): SubjectFormState {
  return {
    courseCode: '',
    descriptiveTitle: '',
  }
}

function subjectFormFromRow(subject: UniversitySetupSubject): SubjectFormState {
  return {
    courseCode: subject.courseCode,
    descriptiveTitle: subject.descriptiveTitle ?? '',
  }
}

function emptyImportState(): ImportState {
  return {
    open: false,
    step: 'select',
    file: null,
    sessionId: null,
    duplicateMode: 'replace',
    rowStatusFilter: 'all',
    rowPage: 1,
    rowPageSize: 5,
    error: null,
  }
}

function resolveApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback
  const payload = error.response?.data as { error?: { message?: string | null } | null } | undefined
  const message = payload?.error?.message
  if (typeof message === 'string' && message.trim().length > 0) return message.trim()
  if (typeof error.message === 'string' && error.message.trim().length > 0) {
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
  const raw = searchToObject(search).importSessionId
  const parsed = typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function SkeletonRows({ count }: { count: number }): JSX.Element {
  return (
    <>
      {Array.from({ length: count }, (_, idx) => (
        <TableRow key={`subject-sk-${idx}`} className="animate-pulse">
          <TableCell>
            <div className="size-4 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-28 rounded bg-muted" />
          </TableCell>
          <TableCell>
            <div className="h-4 w-48 rounded bg-muted" />
          </TableCell>
          <TableCell className="text-right">
            <div className="ml-auto flex w-[4.5rem] items-center justify-end gap-2">
              <div className="size-8 rounded bg-muted" />
              <div className="size-8 rounded bg-muted" />
            </div>
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}

export default function SubjectsPage(): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useRouterState({ select: (state) => state.location })
  const searchImportSessionId = parseImportSessionId(location.search)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)
  const [subjectModalOpen, setSubjectModalOpen] = useState(false)
  const [subjectModalMode, setSubjectModalMode] = useState<SubjectModalMode>('add')
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null)
  const [subjectForm, setSubjectForm] = useState<SubjectFormState>(emptySubjectForm)
  const [showValidation, setShowValidation] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<UniversitySetupSubject | null>(null)
  const [importState, setImportState] = useState<ImportState>(emptyImportState)
  const [importDragging, setImportDragging] = useState(false)
  const [backgroundImportSessionId, setBackgroundImportSessionId] = useState<number | null>(null)
  const subjectsListQueryKey = useMemo(
    () => [...QUERY_KEY, debouncedSearch, page, pageSize] as const,
    [debouncedSearch, page, pageSize],
  )

  const subjectsQuery = useQuery({
    queryKey: subjectsListQueryKey,
    queryFn: () =>
      listUniversitySetupSubjects({
        q: debouncedSearch,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
    ...UNIVERSITY_SETUP_STABLE_QUERY_OPTIONS,
  })

  const subjects = useMemo(() => subjectsQuery.data?.subjects ?? [], [subjectsQuery.data?.subjects])

  const refreshSubjects = async (): Promise<void> => {
    await queryClient.refetchQueries({
      queryKey: subjectsListQueryKey,
      exact: true,
    })
  }

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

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

  const bulkSelection = usePageBulkSelection(
    subjects.map((subject) => String(subject.id)),
    { disabled: subjectsQuery.isLoading || subjectsQuery.isError },
  )
  const hasActiveTableFilters = search.trim().length > 0
  const importSessionQuery = useQuery({
    queryKey: [...QUERY_KEY, 'import', 'session', importState.sessionId],
    queryFn: () => getUniversitySetupSubjectsImportSession(importState.sessionId as number),
    enabled: importState.open && importState.sessionId != null,
    refetchInterval: (query) => {
      const session = query.state.data as UniversitySetupSubjectsImportSession | undefined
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
    sourceQueryKey: QUERY_KEY,
    sessionQueryKeyPrefix: [...QUERY_KEY, 'import', 'session'],
    getSession: getUniversitySetupSubjectsImportSession,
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
      listUniversitySetupSubjectsImportRows({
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
  const canLoadImportIssueRows = importSession?.hasStagedRows === true
  const importRowsData = importRowsQuery.data?.rows
  const importRows = useMemo(() => importRowsData ?? [], [importRowsData])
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
    queryKey: [...QUERY_KEY, 'import', 'rows', importState.sessionId, 'issue-summary'],
    queryFn: () =>
      listUniversitySetupSubjectsImportRows({
        sessionId: importState.sessionId as number,
        page: 1,
        pageSize: 25,
        status: 'issue',
      }),
    enabled:
      importState.open &&
      importState.step === 'analyze' &&
      importState.sessionId != null &&
      canLoadImportIssueRows &&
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
      await discardUniversitySetupSubjectsImportSession(importState.sessionId)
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
      setImportState(emptyImportState())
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

  const closeImportDialog = () => {
    setImportState(emptyImportState())
    setImportDragging(false)
  }

  const keepImportDraft = () => {
    setImportState((current) => ({
      ...current,
      open: false,
      error: null,
    }))
    setImportDragging(false)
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

  const duplicateCourseCode = useMemo(() => {
    const normalized = subjectForm.courseCode.trim().toLowerCase()
    if (!normalized) return false
    return subjects.some((subject) => {
      if (subjectModalMode === 'edit' && subject.id === editingSubjectId) return false
      return subject.courseCode.trim().toLowerCase() === normalized
    })
  }, [editingSubjectId, subjectForm.courseCode, subjectModalMode, subjects])

  const requiredErrors = useMemo(() => {
    const errors: Partial<Record<keyof SubjectFormState, string>> = {}
    if (!subjectForm.courseCode.trim()) errors.courseCode = 'Course code is required.'
    if (!subjectForm.descriptiveTitle.trim()) {
      errors.descriptiveTitle = 'Descriptive title is required.'
    }
    if (subjectForm.courseCode.trim() && duplicateCourseCode) {
      errors.courseCode = 'This course code already exists.'
    }
    return errors
  }, [duplicateCourseCode, subjectForm.courseCode, subjectForm.descriptiveTitle])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        courseCode: subjectForm.courseCode.trim(),
        descriptiveTitle: subjectForm.descriptiveTitle.trim(),
      }
      if (subjectModalMode === 'edit' && editingSubjectId != null) {
        return updateUniversitySetupSubject(editingSubjectId, payload)
      }
      return createUniversitySetupSubject(payload)
    },
    onSuccess: async () => {
      await refreshSubjects()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success(subjectModalMode === 'edit' ? 'Subject updated.' : 'Subject created.')
      setSubjectModalOpen(false)
      setEditingSubjectId(null)
      setShowValidation(false)
      setSubjectForm(emptySubjectForm())
    },
    onError: (error) => {
      const fallback =
        subjectModalMode === 'edit' ? 'Unable to update subject.' : 'Unable to create subject.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (deleteTarget == null) return
      await deleteUniversitySetupSubject(deleteTarget.id)
    },
    onSuccess: async () => {
      await refreshSubjects()
      await refreshUniversitySetupReadiness(queryClient)
      toast.success('Subject archived.')
      setDeleteOpen(false)
      setDeleteTarget(null)
    },
    onError: (error) => {
      toast.error(resolveApiErrorMessage(error, 'Unable to archive subject.'))
    },
  })

  const analyzeImportMutation = useMutation({
    mutationFn: async () => {
      if (importState.file == null) {
        throw new Error('Choose a CSV file to analyze.')
      }
      if (importState.sessionId != null) {
        if (!isUniversitySetupImportDiscardable(importSession?.status)) {
          throw new Error(
            'Discard the current review session or wait for it to finish before analyzing a different file.',
          )
        }
        await discardUniversitySetupSubjectsImportSession(importState.sessionId)
      }
      const validation = validateUniversitySetupImportFile('subjects', importState.file)
      if (!validation.ok) {
        throw new Error(validation.error)
      }
      return analyzeUniversitySetupSubjectsImport(importState.file)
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
      return applyUniversitySetupSubjectsImport({
        sessionId: importState.sessionId,
        duplicateMode: importState.duplicateMode,
      })
    },
    onSuccess: async (session) => {
      queryClient.setQueryData([...QUERY_KEY, 'import', 'session', session.sessionId], session)
      if (isUniversitySetupImportPending(session.status)) {
        setBackgroundImportSessionId(session.sessionId)
      }
      const summary = session.result
      setImportState(emptyImportState())
      setImportDragging(false)
      if (summary) {
        await refreshSubjects()
        await refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
        })
        toast.success(
          [
            `${summary.subjectsCreated} subjects created`,
            `${summary.subjectsUpdated} updated`,
            `${summary.subjectsSkipped} skipped`,
          ].join(' • '),
        )
      } else {
        void refreshUniversitySetupImportViews({
          queryClient,
          sourceQueryKey: QUERY_KEY,
          includeSourceData: false,
        })
        toast.success('Subjects import queued.')
      }
    },
    onError: (error) => {
      const fallback = error instanceof Error ? error.message : 'Unable to apply the import.'
      toast.error(resolveApiErrorMessage(error, fallback))
    },
  })

  const openAddSubject = () => {
    setSubjectModalMode('add')
    setEditingSubjectId(null)
    setSubjectForm(emptySubjectForm())
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  const openEditSubject = (subject: UniversitySetupSubject) => {
    setSubjectModalMode('edit')
    setEditingSubjectId(subject.id)
    setSubjectForm(subjectFormFromRow(subject))
    setShowValidation(false)
    setSubjectModalOpen(true)
  }

  function selectImportFile(file: File | null): void {
    setImportDragging(false)
    if (file == null) {
      setImportState((current) => ({
        ...current,
        file: null,
        sessionId: null,
        step: 'select',
        error: null,
      }))
      return
    }
    const validation = validateUniversitySetupImportFile('subjects', file)
    if (!validation.ok) {
      setImportState((current) => ({
        ...current,
        file: null,
        sessionId: null,
        step: 'select',
        error: validation.error,
      }))
      return
    }
    setImportState((current) => ({
      ...current,
      file,
      sessionId: null,
      step: 'select',
      error: null,
    }))
  }

  async function openImportDialog(): Promise<void> {
    if (importState.file != null || importState.sessionId != null) {
      setImportState((current) => ({ ...current, open: true }))
      return
    }
    try {
      const activeSession = await getActiveUniversitySetupSubjectsImportSession()
      if (activeSession != null) {
        queryClient.setQueryData(
          [...QUERY_KEY, 'import', 'session', activeSession.sessionId],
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
    setImportState((current) => ({ ...current, open: true }))
  }

  function handleImportDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    ;(document.getElementById('subjects-import-file') as HTMLInputElement | null)?.click()
  }

  function clearTableFilters(): void {
    setSearch('')
    setPage(1)
  }

  const canSubmit = Object.keys(requiredErrors).length === 0 && !saveMutation.isPending

  return (
    <section aria-label="University setup subjects management" className="space-y-6">
      <PageSectionIntro
        eyebrow="University Setup"
        title="Subjects"
        description="Manage the subject catalog used by offerings and imports."
        actions={
          <>
            <Button variant="outline" onClick={() => void openImportDialog()}>
              <Upload className="mr-2 size-4" />
              Import
            </Button>
            <Button onClick={openAddSubject}>
              <Plus className="mr-2 size-4" />
              Add subject
            </Button>
          </>
        }
      />

      <FiltersToolbar
        search={
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by course code or title"
              aria-label="Search subjects"
              className="pl-9"
            />
          </div>
        }
        filters={null}
      />

      <div className="overflow-hidden rounded-xl border border-border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <Checkbox
                  ref={bulkSelection.selectAllRef}
                  aria-label="Select all"
                  checked={bulkSelection.allSelectedOnPage}
                  disabled={bulkSelection.headerDisabled}
                  onChange={(e) => bulkSelection.toggleAllOnPage(e.currentTarget.checked)}
                />
              </TableHead>
              <TableHead>Course Code</TableHead>
              <TableHead>Descriptive Title</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subjectsQuery.isLoading ? (
              <SkeletonRows count={pageSize} />
            ) : subjectsQuery.isError ? (
              <PageTableMessageRow
                colSpan={4}
                pageSize={pageSize}
                className="text-center text-sm text-destructive"
              >
                {resolveApiErrorMessage(subjectsQuery.error, 'Unable to load subjects.')}
              </PageTableMessageRow>
            ) : subjects.length === 0 ? (
              <PageTableMessageRow colSpan={4} pageSize={pageSize}>
                <OperationalDataEmptyState
                  title={
                    hasActiveTableFilters ? 'No subjects match current search' : 'No subjects yet'
                  }
                  description={
                    hasActiveTableFilters
                      ? 'Clear search to review more subject records.'
                      : 'Add or import subjects to build your subject catalog.'
                  }
                  icon={<FileSpreadsheet className="size-5" aria-hidden="true" />}
                  actionLabel={hasActiveTableFilters ? 'Clear search' : 'Add subject'}
                  actionVariant={hasActiveTableFilters ? 'outline' : 'default'}
                  onAction={hasActiveTableFilters ? clearTableFilters : openAddSubject}
                />
              </PageTableMessageRow>
            ) : (
              subjects.map((subject) => (
                <TableRow key={subject.id}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select subject ${subject.courseCode}`}
                      checked={bulkSelection.selectedIds.has(String(subject.id))}
                      onChange={(e) =>
                        bulkSelection.toggleOne(String(subject.id), e.currentTarget.checked)
                      }
                    />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">
                    {subject.courseCode}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {subject.descriptiveTitle ?? 'No descriptive title'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit subject ${subject.courseCode}`}
                        onClick={() => openEditSubject(subject)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Archive subject ${subject.courseCode}`}
                        onClick={() => {
                          setDeleteTarget(subject)
                          setDeleteOpen(true)
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
            {!subjectsQuery.isLoading && !subjectsQuery.isError && subjects.length > 0
              ? PageTableFillerRows({
                  colSpan: 4,
                  rowCount: subjects.length,
                  pageSize,
                })
              : null}
          </TableBody>
        </Table>

        {shouldRenderTablePagination(
          subjectsQuery.data?.pagination ?? {
            page,
            pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        ) ? (
          <div className="border-t border-border px-4 py-3">
            <TablePagination
              pagination={
                subjectsQuery.data?.pagination ?? {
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
        onOpenChange={(open) => {
          if (!open) {
            importGuard.requestClose()
          } else {
            setImportState((current) => ({ ...current, open }))
          }
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="border-b px-6 py-5">
            <DialogTitle>Import Subjects</DialogTitle>
            <DialogDescription>Upload CSV, review results, then import subjects.</DialogDescription>
          </DialogHeader>

          <UniversitySetupImportStepIndicator
            steps={[...IMPORT_STEPS]}
            currentStep={importState.step}
            onStepChange={(step) =>
              setImportState((current) => ({ ...current, step: step as ImportStep }))
            }
            canNavigateToStep={(step) => step === 'select' || importState.sessionId != null}
            ariaLabel="Subjects import steps"
          />

          {importState.step === 'select' ? (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
                  <UniversitySetupImportGuidanceCard
                    summary="Use one row per subject and keep the header row unchanged."
                    columnEntries={[
                      {
                        label: 'subject_code',
                        content: <>the short subject code used by the school, like `CHEM101`.</>,
                      },
                      {
                        label: 'subject_title',
                        content: (
                          <>
                            the full name students and faculty should see, like `General Chemistry`.
                          </>
                        ),
                      },
                    ]}
                    beforeUploadEntries={[
                      {
                        content: (
                          <>Use one row per subject and keep the first row exactly as the header.</>
                        ),
                      },
                      { content: <>Save the file as CSV before uploading.</> },
                      {
                        content: (
                          <>
                            If a subject code already exists, you can choose to replace it or skip
                            it after analysis.
                          </>
                        ),
                      },
                    ]}
                  />

                  <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
                    {!importState.file ? (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Open CSV picker"
                        onClick={() =>
                          (
                            document.getElementById(
                              'subjects-import-file',
                            ) as HTMLInputElement | null
                          )?.click()
                        }
                        onKeyDown={handleImportDropzoneKeyDown}
                        onDragOver={(event) => {
                          event.preventDefault()
                          setImportDragging(true)
                        }}
                        onDragLeave={() => setImportDragging(false)}
                        onDrop={(event) => {
                          event.preventDefault()
                          setImportDragging(false)
                          const dropped = event.dataTransfer.files?.[0] ?? null
                          selectImportFile(dropped)
                        }}
                        className={cn(
                          'rounded-xl border border-dashed px-6 py-14 text-center transition-colors',
                          importDragging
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
                              {getUniversitySetupImportHelperText('subjects')}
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
                                Ready to analyze. You can replace the file before continuing.
                              </p>
                            </div>
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label="Remove file"
                            onClick={() => selectImportFile(null)}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    )}

                    <Label htmlFor="subjects-import-file" className="sr-only">
                      CSV File
                    </Label>
                    <Input
                      id="subjects-import-file"
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null
                        selectImportFile(file)
                      }}
                    />

                    {importState.error ? (
                      <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                        {importState.error}
                      </div>
                    ) : null}
                  </div>

                  <UniversitySetupTemplateDownloadCard
                    description="Download sample CSV with example subject rows."
                    onClick={downloadSubjectImportTemplate}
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
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  {uploadStepHasReviewSession ? 'Continue' : 'Analyze File'}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="min-h-0 overflow-y-auto px-6 py-6">
                <div className="space-y-5">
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
                            <p className="font-medium text-foreground">Validation summary</p>
                            <p className="text-sm text-muted-foreground">
                              Review detected rows, duplicates, warnings, and blocking issues before
                              you apply the import.
                            </p>
                          </div>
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
                          {!canLoadImportIssueRows ? (
                            <p className="mt-3">
                              Row preview is unavailable because the file failed before rows could
                              be staged. Fix the file and analyze again.
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      {importSession?.duplicateMatches.length ? (
                        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <p className="font-medium text-foreground">Duplicate handling</p>
                              <p className="text-sm text-muted-foreground">
                                Existing subjects matched by code will follow one global action.
                              </p>
                            </div>
                            <div className="w-full lg:w-72">
                              <SelectField
                                id="subject-import-duplicate-mode"
                                label="Duplicate mode"
                                value={importState.duplicateMode}
                                onValueChange={(value) =>
                                  setImportState((current) => ({
                                    ...current,
                                    duplicateMode: value as ImportDuplicateMode,
                                  }))
                                }
                                options={[
                                  { value: 'replace', label: 'Replace existing' },
                                  { value: 'skip', label: 'Skip duplicates' },
                                ]}
                                placeholder="Select duplicate mode"
                              />
                            </div>
                          </div>
                          <div className="mt-4 rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
                            <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                              <p className="font-medium text-foreground">
                                {importSession.duplicateMatches.length} duplicate match
                                {importSession.duplicateMatches.length === 1 ? '' : 'es'} detected
                              </p>
                              {importSession.duplicateMatches.map((match) => (
                                <p key={`${match.rowNumber}-${match.subjectCode}`}>
                                  Row {match.rowNumber}: {match.subjectCode} matches existing
                                  subject "{match.existingCourseCode}
                                  {match.existingDescriptiveTitle
                                    ? ` - ${match.existingDescriptiveTitle}`
                                    : ''}
                                  ".
                                </p>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : null}

                      <div className="rounded-xl border border-border bg-card shadow-sm">
                        <div className="max-h-[38vh] overflow-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Row</TableHead>
                                <TableHead>Subject Code</TableHead>
                                <TableHead>Subject Title</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Notes</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {importRows.map((row) => (
                                <TableRow key={`${row.rowNumber}-${row.subjectCode}`}>
                                  <TableCell>{row.rowNumber}</TableCell>
                                  <TableCell className="font-medium text-foreground">
                                    {row.subjectCode}
                                  </TableCell>
                                  <TableCell>
                                    {row.subjectTitle ?? 'No descriptive title'}
                                  </TableCell>
                                  <TableCell>
                                    <span
                                      className={cn(
                                        'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
                                        row.status === 'error'
                                          ? 'border-destructive/30 bg-destructive/10 text-destructive'
                                          : row.status === 'warning'
                                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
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
                              ))}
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
                        step: 'select',
                      }))
                    }
                  >
                    <ChevronLeft className="mr-2 h-4 w-4" />
                    Back
                  </Button>
                </div>
                <Button
                  onClick={() => applyImportMutation.mutate()}
                  disabled={!importCanApply || applyImportMutation.isPending}
                >
                  {applyImportMutation.isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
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
        open={subjectModalOpen}
        onOpenChange={(next) => {
          if (!next) {
            setShowValidation(false)
          }
          setSubjectModalOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>
              {subjectModalMode === 'edit' ? 'Edit Subject' : 'Add New Subject'}
            </DialogTitle>
            <DialogDescription>
              Enter the details for the subject prospectus entry.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="courseCode">
                Course Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="courseCode"
                value={subjectForm.courseCode}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, courseCode: e.target.value }))
                }
                placeholder="e.g., ENGL 100"
              />
              {showValidation && requiredErrors.courseCode ? (
                <p className="text-xs text-destructive">{requiredErrors.courseCode}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="descriptiveTitle">
                Descriptive Title <span className="text-destructive">*</span>
              </Label>
              <Input
                id="descriptiveTitle"
                value={subjectForm.descriptiveTitle}
                onChange={(e) =>
                  setSubjectForm((prev) => ({ ...prev, descriptiveTitle: e.target.value }))
                }
                placeholder="e.g., Introduction to Programming"
              />
              {showValidation && requiredErrors.descriptiveTitle ? (
                <p className="text-xs text-destructive">{requiredErrors.descriptiveTitle}</p>
              ) : null}
            </div>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4 sm:justify-between">
            <Button
              variant="ghost"
              onClick={() => setSubjectModalOpen(false)}
              disabled={saveMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!canSubmit) {
                  setShowValidation(true)
                  return
                }
                saveMutation.mutate()
              }}
              disabled={!canSubmit}
            >
              {saveMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              {subjectModalMode === 'edit' ? 'Save Changes' : 'Add Subject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!next && !deleteMutation.isPending) {
            setDeleteTarget(null)
          }
          setDeleteOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="-mx-6 -mt-6 border-b px-6 py-5">
            <DialogTitle>Archive subject?</DialogTitle>
            <DialogDescription>
              This will archive the subject if it is not referenced by any active subject offering.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">{deleteTarget?.courseCode}</p>
            <p className="text-muted-foreground">{deleteTarget?.descriptiveTitle}</p>
          </div>

          <DialogFooter className="-mx-6 -mb-6 border-t px-6 py-4">
            <Button
              variant="outline"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
