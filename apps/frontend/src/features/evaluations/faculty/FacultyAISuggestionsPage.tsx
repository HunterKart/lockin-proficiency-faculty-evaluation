import { useEffect, useMemo, useState, type JSX } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { Archive, Download, Eye, LoaderCircle, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import type {
  AISuggestionSavedRunDetail,
  AISuggestionSavedRunSummary,
  FacultyAISuggestionsGeneratePayload,
  FacultyAISuggestionsGenerateResponse,
  FacultyAISuggestionsReadinessResponse,
} from '@/api/evaluations/ai-suggestions'
import type {
  AnalysisResultEmptyReason,
  AnalysisResultEvaluatorSource,
} from '@/api/evaluations/analysis'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableMessageRow } from '@/components/common/page-table'
import { TablePagination, type TablePaginationState } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SelectField, type SelectFieldOption } from '@/components/ui/select-field'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import { AISuggestionsSavedRunDetailPanel } from '@/features/evaluations/shared/AISuggestionsSavedRunDetail'
import { resolveAnalysisErrorMessage } from '@/features/evaluations/shared/analysis-contract'
import {
  buildDashboardAcademicYearOptionsFromFilters,
  buildDashboardAssessmentOptionsFromFilters,
  buildDashboardSemesterOptionsFromFilters,
} from '@/features/evaluations/shared/analysis-dashboard-periods'
import {
  dashboardControlBarContainerClassName,
  dashboardEnabledTriggerClassName,
  dashboardFilterLabelClassName,
  dashboardSegmentedControlButtonClassName,
  dashboardSegmentedControlClassName,
} from '@/features/evaluations/shared/dashboard-control-bar'
import {
  facultyAISuggestionRunDetailQueryOptions,
  facultyAISuggestionRunsQueryOptions,
  useFacultyAISuggestionReadiness,
  useFacultyAISuggestionRunMutations,
  useGenerateFacultyAISuggestions,
} from '@/hooks/useFacultyAISuggestions'
import {
  facultyAnalysisTemplateDetailQueryOptions,
  useFacultyAnalysisRecords,
} from '@/hooks/useEvaluationAnalysis'
import { parseApiError } from '@/lib/api-error'
import { cn } from '@/lib/utils'

type TimeMode = 'current_period' | 'custom_filters'
type EvaluatorSourceValue = 'combined' | 'student' | 'department_head'
type AISuggestionsMode = 'list' | 'generate' | 'detail'

type FacultyAISuggestionsRouteSearch = {
  view?: string
  aiSuggestionsMode?: AISuggestionsMode
  aiSuggestionId?: string
  aiSuggestionsPage?: string
  aiSuggestionsPageSize?: string
  aiSuggestionsStatus?: 'all' | 'active' | 'archived'
}

const OVERALL_SUBJECT_VALUE = 'overall'
const DEFAULT_PAGE_SIZE = 5
const STATUS_OPTIONS: SelectFieldOption[] = [
  { value: 'all', label: 'All runs' },
  { value: 'active', label: 'Active only' },
  { value: 'archived', label: 'Archived only' },
]

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

function formatAcademicYearLabel(label: string | null | undefined): string {
  if (!label) {
    return '—'
  }
  return label.replace(/(\d{4})\s*-\s*(\d{4})/, '$1 - $2')
}

function formatShortPeriodLabel(assessmentPeriod: string | null | undefined): string {
  const normalized = assessmentPeriod?.trim().toLowerCase()
  if (!normalized) {
    return ''
  }
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}

function toAssessmentPeriod(
  assessmentPeriod: string | null | undefined,
): 'midterm' | 'final' | undefined {
  return assessmentPeriod === 'midterm' || assessmentPeriod === 'final'
    ? assessmentPeriod
    : undefined
}

function buildErrorMessage(error: unknown): string {
  return resolveAnalysisErrorMessage(
    error,
    'AI Suggestions could not be completed right now. Please try again later.',
  )
}

function buildEmptyStateMessage(
  result:
    | Pick<FacultyAISuggestionsGenerateResponse, 'empty_state'>
    | Pick<FacultyAISuggestionsReadinessResponse, 'empty_state'>
    | null,
  timeMode: TimeMode,
): string {
  const reason = result?.empty_state.reason
  if (reason === 'no_completed_run') {
    return timeMode === 'current_period'
      ? 'No completed analysis run is available for the current period yet.'
      : 'No completed analysis run is available for the selected filters yet.'
  }
  if (reason === 'no_results_for_filter') {
    return 'No analyzed comment evidence is available for the selected evaluator source or subject yet.'
  }
  if (reason === 'no_scope_results') {
    return timeMode === 'current_period'
      ? 'Your current period does not have analyzed comment results available yet.'
      : 'The selected filters or subject do not have analyzed comment results available yet.'
  }
  return 'Select filters, subject, and evaluation source, then generate AI Suggestions to save a coaching-focused run.'
}

function buildGenerateEntryMessage(reason: AnalysisResultEmptyReason | null): string {
  if (reason === 'no_completed_run') {
    return 'Generate Suggestions unlocks after a completed evaluation analysis period is available.'
  }
  if (reason === 'no_scope_results') {
    return 'Generate Suggestions unlocks after analyzed evaluation results are available for your scope.'
  }
  if (reason === 'no_results_for_filter') {
    return 'Generate Suggestions unlocks after analyzed evaluation results are available for at least one period.'
  }
  return 'Generate Suggestions unlocks after at least one analyzed evaluation period is available.'
}

function EmptyState({ title, message }: { title: string; message: string }): JSX.Element {
  return (
    <section className="rounded-2xl border border-dashed border-border bg-background/60 px-6 py-14 text-center shadow-sm sm:px-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-7" />
        </div>
        <h3 className="text-xl font-semibold text-foreground">{title}</h3>
        <p className="text-sm leading-7 text-muted-foreground">{message}</p>
      </div>
    </section>
  )
}

function ErrorState({ message }: { message: string }): JSX.Element {
  return (
    <section className="rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-6 shadow-sm">
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 text-destructive" />
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-foreground">Request failed</h3>
          <p className="text-sm leading-6 text-muted-foreground">{message}</p>
        </div>
      </div>
    </section>
  )
}

function buildPaginationState(
  page: number,
  pageSize: number,
  totalItems: number,
  totalPages: number,
): TablePaginationState {
  return { page, pageSize, totalItems, totalPages }
}

function buildAcademicTermLabel(run: AISuggestionSavedRunSummary): string {
  const subjectLabel =
    run.selected_subject?.subject_code || run.selected_subject?.subject_name || 'Overall'

  return [
    formatAcademicYearLabel(run.period.school_year_label),
    run.period.semester,
    formatShortPeriodLabel(run.period.assessment_period),
    subjectLabel,
  ]
    .filter(
      (segment): segment is string => typeof segment === 'string' && segment.trim().length > 0,
    )
    .join(' · ')
}

function normalizeRouteSearch(
  search: FacultyAISuggestionsRouteSearch,
): FacultyAISuggestionsRouteSearch {
  const next: FacultyAISuggestionsRouteSearch = {
    ...search,
    view: 'ai_suggestions',
  }

  if (next.aiSuggestionsMode === 'list') {
    delete next.aiSuggestionsMode
  }
  if (next.aiSuggestionsPage === '1') {
    delete next.aiSuggestionsPage
  }
  if (next.aiSuggestionsPageSize === String(DEFAULT_PAGE_SIZE)) {
    delete next.aiSuggestionsPageSize
  }
  if (next.aiSuggestionsStatus === 'all') {
    delete next.aiSuggestionsStatus
  }

  for (const key of Object.keys(next) as Array<keyof FacultyAISuggestionsRouteSearch>) {
    if (next[key] === undefined || next[key] === '') {
      delete next[key]
    }
  }

  return next
}

function routeSearchesMatch(
  left: FacultyAISuggestionsRouteSearch,
  right: FacultyAISuggestionsRouteSearch,
): boolean {
  const leftEntries = Object.entries(left)
  const rightEntries = Object.entries(right)
  if (leftEntries.length !== rightEntries.length) {
    return false
  }
  return leftEntries.every(
    ([key, value]) => right[key as keyof FacultyAISuggestionsRouteSearch] === value,
  )
}

export default function FacultyAISuggestionsPage(): JSX.Element {
  const router = useRouter()
  const location = useRouterState({ select: (state) => state.location })
  const routeSearch = useMemo(
    () => (location.search as FacultyAISuggestionsRouteSearch | undefined) ?? {},
    [location.search],
  )

  const mode = routeSearch.aiSuggestionsMode ?? 'list'
  const selectedRunId = parsePositiveInt(routeSearch.aiSuggestionId)
  const page = parsePositiveInt(routeSearch.aiSuggestionsPage) ?? 1
  const pageSize = parsePositiveInt(routeSearch.aiSuggestionsPageSize) ?? DEFAULT_PAGE_SIZE
  const statusFilter = routeSearch.aiSuggestionsStatus ?? 'all'

  const [timeMode, setTimeMode] = useState<TimeMode>('current_period')
  const [academicYear, setAcademicYear] = useState('')
  const [semester, setSemester] = useState('')
  const [assessmentPeriod, setAssessmentPeriod] = useState('')
  const [subjectValue, setSubjectValue] = useState(OVERALL_SUBJECT_VALUE)
  const [evaluatorSource, setEvaluatorSource] = useState<EvaluatorSourceValue>('combined')
  const [emptyResult, setEmptyResult] = useState<FacultyAISuggestionsGenerateResponse | null>(null)
  const [duplicateConflict, setDuplicateConflict] = useState<{
    existingRunId: number
    filterContextLabel: string
  } | null>(null)
  const [pendingPayload, setPendingPayload] = useState<FacultyAISuggestionsGeneratePayload | null>(
    null,
  )
  const [archiveTarget, setArchiveTarget] = useState<
    AISuggestionSavedRunSummary | AISuggestionSavedRunDetail | null
  >(null)
  const [deleteTarget, setDeleteTarget] = useState<
    AISuggestionSavedRunSummary | AISuggestionSavedRunDetail | null
  >(null)

  const recordsQuery = useFacultyAnalysisRecords()
  const generateMutation = useGenerateFacultyAISuggestions()
  const { archiveRun, deleteRun, exportRunPdf, isArchiving, isDeleting, isExporting } =
    useFacultyAISuggestionRunMutations()

  const records = useMemo(() => recordsQuery.data?.records ?? [], [recordsQuery.data?.records])
  const recordsLoading = recordsQuery.isPending && !recordsQuery.data
  const canOpenGenerate =
    !recordsLoading &&
    !recordsQuery.isError &&
    !recordsQuery.data?.empty_state?.is_empty &&
    records.length > 0
  const generateEntryMessage = recordsLoading
    ? 'Checking available evaluation periods…'
    : recordsQuery.isError
      ? 'Generate Suggestions is unavailable until evaluation periods can be loaded.'
      : canOpenGenerate
        ? null
        : buildGenerateEntryMessage(recordsQuery.data?.empty_state?.reason ?? null)
  const recordFilters = recordsQuery.data?.filters
  const latestRecord = records[0] ?? null
  const activeRecord = timeMode === 'current_period' ? latestRecord : null
  const activePeriodId = activeRecord?.period.period_id ?? null
  const activeTimeframeId = activeRecord?.period.timeframe_id ?? null
  const currentSourceKind = activeRecord?.period.source_kind ?? undefined
  const currentSchoolYearLabel = activeRecord?.period.school_year_label ?? undefined
  const currentSemester = activeRecord?.period.semester ?? undefined
  const currentAssessmentPeriod = toAssessmentPeriod(activeRecord?.period.assessment_period)
  const customFiltersReady = timeMode === 'custom_filters' && academicYear.length > 0
  const subjectSelectionEnabled =
    timeMode === 'current_period'
      ? activePeriodId != null || activeTimeframeId != null
      : customFiltersReady

  const templateDetailQuery = useQuery({
    ...facultyAnalysisTemplateDetailQueryOptions({
      timeframeId: timeMode === 'current_period' ? (activeTimeframeId ?? undefined) : undefined,
      sourceKind:
        timeMode === 'current_period' && activeTimeframeId == null ? currentSourceKind : undefined,
      schoolYearLabel:
        timeMode === 'current_period'
          ? activeTimeframeId == null
            ? currentSchoolYearLabel
            : undefined
          : academicYear || undefined,
      semester:
        timeMode === 'current_period'
          ? activeTimeframeId == null
            ? currentSemester
            : undefined
          : semester || undefined,
      assessmentPeriod:
        timeMode === 'current_period'
          ? activeTimeframeId == null
            ? currentAssessmentPeriod
            : undefined
          : toAssessmentPeriod(assessmentPeriod),
      evaluatorSource: evaluatorSource,
      subjectId: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
    }),
    enabled: mode === 'generate' && subjectSelectionEnabled,
  })
  const listQuery = useQuery(
    facultyAISuggestionRunsQueryOptions({
      page,
      page_size: pageSize,
      status: statusFilter,
    }),
  )
  const detailQuery = useQuery({
    ...facultyAISuggestionRunDetailQueryOptions(selectedRunId ?? 0),
    enabled: mode === 'detail' && selectedRunId != null,
  })

  const academicYearOptions = useMemo(
    () => buildDashboardAcademicYearOptionsFromFilters(recordFilters),
    [recordFilters],
  )
  const semesterOptions = useMemo(
    () => buildDashboardSemesterOptionsFromFilters(recordFilters),
    [recordFilters],
  )
  const periodOptions = useMemo(
    () => buildDashboardAssessmentOptionsFromFilters(recordFilters),
    [recordFilters],
  )
  const subjectOptions = useMemo<SelectFieldOption[]>(
    () => [
      { value: OVERALL_SUBJECT_VALUE, label: 'Overall' },
      ...((templateDetailQuery.data?.subject_options ?? []).map((subject) => ({
        value: String(subject.subject_id),
        label: subject.subject_code
          ? `${subject.subject_code} • ${subject.subject_name}`
          : subject.subject_name,
      })) satisfies SelectFieldOption[]),
    ],
    [templateDetailQuery.data?.subject_options],
  )
  const pagination = useMemo(
    () =>
      buildPaginationState(
        page,
        pageSize,
        listQuery.data?.pagination.total_items ?? 0,
        listQuery.data?.pagination.total_pages ?? 0,
      ),
    [
      listQuery.data?.pagination.total_items,
      listQuery.data?.pagination.total_pages,
      page,
      pageSize,
    ],
  )
  const readinessEnabled =
    mode === 'generate' &&
    (timeMode === 'current_period'
      ? activePeriodId != null || activeTimeframeId != null
      : academicYear.length > 0)
  const readinessQuery = useFacultyAISuggestionReadiness(
    timeMode === 'current_period'
      ? {
          period_id: activePeriodId ?? undefined,
          timeframe_id: activePeriodId == null ? (activeTimeframeId ?? undefined) : undefined,
          subject_id: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
          evaluator_source: evaluatorSource as AnalysisResultEvaluatorSource,
        }
      : {
          school_year_label: academicYear || undefined,
          semester: semester || undefined,
          assessment_period: assessmentPeriod || undefined,
          subject_id: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
          evaluator_source: evaluatorSource as AnalysisResultEvaluatorSource,
        },
    readinessEnabled,
  )
  const readinessResponse = readinessQuery.data ?? null
  const evaluatorSourceOptions = useMemo<SelectFieldOption[]>(() => {
    const availableSources =
      readinessResponse?.evaluator_source.available ??
      templateDetailQuery.data?.evaluator_source.available ??
      []
    return [
      availableSources.includes('combined') ? { value: 'combined', label: 'Combined' } : null,
      availableSources.includes('student') ? { value: 'student', label: 'Students' } : null,
      availableSources.includes('department_head')
        ? { value: 'department_head', label: 'Dept. Head' }
        : null,
    ].filter((option): option is SelectFieldOption => option != null)
  }, [
    readinessResponse?.evaluator_source.available,
    templateDetailQuery.data?.evaluator_source.available,
  ])

  useEffect(() => {
    const validValues = new Set(evaluatorSourceOptions.map((option) => option.value))
    if (validValues.size > 0 && !validValues.has(evaluatorSource)) {
      setEvaluatorSource(evaluatorSourceOptions[0]?.value as EvaluatorSourceValue)
    }
  }, [evaluatorSource, evaluatorSourceOptions])

  useEffect(() => {
    const validValues = new Set(subjectOptions.map((option) => option.value))
    if (!validValues.has(subjectValue)) {
      setSubjectValue(OVERALL_SUBJECT_VALUE)
    }
  }, [subjectOptions, subjectValue])

  const updateRouteSearch = (updates: Partial<FacultyAISuggestionsRouteSearch>, replace = true) => {
    const nextSearch = normalizeRouteSearch({
      ...routeSearch,
      ...updates,
    })
    const currentSearch = normalizeRouteSearch(routeSearch)

    if (routeSearchesMatch(currentSearch, nextSearch)) {
      return
    }

    void router.navigate({
      to: location.pathname,
      replace,
      search: nextSearch,
    })
  }

  const resetGenerateMutation = generateMutation.reset

  useEffect(() => {
    if (mode !== 'generate') {
      setEmptyResult(null)
      resetGenerateMutation()
    }
  }, [mode, resetGenerateMutation])

  const canGenerate =
    !generateMutation.isPending &&
    readinessEnabled &&
    !readinessQuery.isPending &&
    !readinessQuery.isFetching &&
    !readinessQuery.isError &&
    !readinessResponse?.empty_state.is_empty
  const selectionNotice =
    emptyResult?.period.rollup_notice_message ?? readinessResponse?.period.rollup_notice_message

  const readinessMessage = !readinessEnabled
    ? null
    : readinessQuery.isPending || readinessQuery.isFetching
      ? 'Checking analyzed comment availability…'
      : readinessQuery.isError
        ? buildErrorMessage(readinessQuery.error)
        : readinessResponse?.empty_state.is_empty
          ? buildEmptyStateMessage(readinessResponse, timeMode)
          : null

  async function submitGeneration(
    overrides: Partial<FacultyAISuggestionsGeneratePayload> = {},
  ): Promise<void> {
    if (!canGenerate) {
      return
    }
    const payload: FacultyAISuggestionsGeneratePayload =
      timeMode === 'current_period'
        ? {
            period_id: activePeriodId ?? undefined,
            timeframe_id: activePeriodId == null ? (activeTimeframeId ?? undefined) : undefined,
            subject_id: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
            evaluator_source: evaluatorSource as AnalysisResultEvaluatorSource,
            ...overrides,
          }
        : {
            school_year_label: academicYear || undefined,
            semester: semester || undefined,
            assessment_period: assessmentPeriod || undefined,
            subject_id: subjectValue === OVERALL_SUBJECT_VALUE ? undefined : Number(subjectValue),
            evaluator_source: evaluatorSource as AnalysisResultEvaluatorSource,
            ...overrides,
          }
    setPendingPayload(payload)
    setDuplicateConflict(null)
    try {
      const response = await generateMutation.mutateAsync(payload)
      if (response.saved_suggestion?.id) {
        setEmptyResult(null)
        updateRouteSearch(
          {
            aiSuggestionsMode: 'detail',
            aiSuggestionId: String(response.saved_suggestion.id),
          },
          false,
        )
        return
      }
      setEmptyResult(response)
    } catch (error) {
      const parsed = parseApiError(error)
      if (parsed.code === 'AI_SUGGESTIONS_DUPLICATE_FILTER_EXISTS') {
        const existingRunId =
          typeof parsed.meta?.saved_run_id === 'number' ? parsed.meta.saved_run_id : null
        if (existingRunId != null) {
          setDuplicateConflict({
            existingRunId,
            filterContextLabel:
              typeof parsed.meta?.filter_context_label === 'string'
                ? parsed.meta.filter_context_label
                : 'Selected filters',
          })
          return
        }
      }
      throw error
    }
  }

  async function handleExport(runId: number): Promise<void> {
    try {
      const { blob, filename } = await exportRunPdf(runId)
      triggerBlobDownload(blob, filename)
      toast.success('AI suggestion PDF exported.')
    } catch (error) {
      toast.error(buildErrorMessage(error))
    }
  }

  async function confirmArchive(): Promise<void> {
    if (!archiveTarget) return
    try {
      await archiveRun(archiveTarget.id)
      toast.success('Saved AI suggestion archived.')
      setArchiveTarget(null)
    } catch (error) {
      toast.error(buildErrorMessage(error))
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget) return
    try {
      await deleteRun(deleteTarget.id)
      toast.success('Archived AI suggestion deleted permanently.')
      const deletedId = deleteTarget.id
      setDeleteTarget(null)
      if (selectedRunId === deletedId) {
        updateRouteSearch({ aiSuggestionsMode: 'list', aiSuggestionId: undefined }, false)
      }
    } catch (error) {
      toast.error(buildErrorMessage(error))
    }
  }

  const renderList = () => {
    return (
      <section className="space-y-4">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-[15rem_minmax(0,1fr)]">
            <SelectField
              label="Status"
              value={statusFilter}
              onValueChange={(value) =>
                updateRouteSearch(
                  {
                    aiSuggestionsStatus:
                      value as FacultyAISuggestionsRouteSearch['aiSuggestionsStatus'],
                    aiSuggestionsPage: '1',
                  },
                  false,
                )
              }
              options={STATUS_OPTIONS}
            />
            <div className="rounded-xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
              Archived runs stay viewable and exportable. Permanent deletion is only available after
              archiving.
            </div>
          </div>
        </div>

        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Generated</TableHead>
                  <TableHead>Academic Term</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Respondents</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-[14rem] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listQuery.isPending && !listQuery.data ? (
                  <PageTableMessageRow colSpan={6} pageSize={pagination.pageSize}>
                    <div className="flex items-center gap-3 text-muted-foreground">
                      <LoaderCircle className="size-5 animate-spin" />
                      <p className="text-sm font-medium">Loading saved AI suggestions…</p>
                    </div>
                  </PageTableMessageRow>
                ) : listQuery.isError ? (
                  <PageTableMessageRow colSpan={6} pageSize={pagination.pageSize}>
                    <ErrorState message={buildErrorMessage(listQuery.error)} />
                  </PageTableMessageRow>
                ) : !listQuery.data || listQuery.data.data.length === 0 ? (
                  <PageTableMessageRow colSpan={6} pageSize={pagination.pageSize}>
                    <EmptyState
                      title="No saved AI suggestions yet"
                      message="Generate your first AI suggestion run to start building a reusable history of saved outputs and exports."
                    />
                  </PageTableMessageRow>
                ) : (
                  <>
                    {listQuery.data.data.map((run) => (
                      <TableRow key={run.id}>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {new Date(run.generated_at).toLocaleString()}
                        </TableCell>
                        <TableCell className="align-top">
                          <p className="text-sm font-medium text-foreground">
                            {buildAcademicTermLabel(run)}
                          </p>
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {run.evaluator_source.selected === 'department_head'
                            ? 'Department Head'
                            : run.evaluator_source.selected === 'student'
                              ? 'Students'
                              : 'Combined'}
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {run.respondent_count}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant={run.status === 'archived' ? 'outline' : 'secondary'}>
                            {run.status === 'archived' ? 'Archived' : 'Active'}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-8"
                              aria-label={`View saved AI suggestion ${run.id}`}
                              onClick={() =>
                                updateRouteSearch(
                                  {
                                    aiSuggestionsMode: 'detail',
                                    aiSuggestionId: String(run.id),
                                  },
                                  false,
                                )
                              }
                            >
                              <Eye className="size-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-8"
                              aria-label={`Export saved AI suggestion ${run.id} to PDF`}
                              onClick={() => void handleExport(run.id)}
                            >
                              <Download className="size-4" aria-hidden="true" />
                            </Button>
                            {run.can_archive ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-8"
                                aria-label={`Archive saved AI suggestion ${run.id}`}
                                onClick={() => setArchiveTarget(run)}
                              >
                                <Archive className="size-4" aria-hidden="true" />
                              </Button>
                            ) : null}
                            {run.can_delete ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="size-8"
                                aria-label={`Delete saved AI suggestion ${run.id}`}
                                onClick={() => setDeleteTarget(run)}
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                    {PageTableFillerRows({
                      colSpan: 6,
                      rowCount: listQuery.data.data.length,
                      pageSize: pagination.pageSize,
                    })}
                  </>
                )}
              </TableBody>
            </Table>
          </div>
          {shouldRenderTablePagination(pagination) ? (
            <div className="border-t border-border px-5 py-4">
              <TablePagination
                pagination={pagination}
                onPageChange={(nextPage) =>
                  updateRouteSearch({ aiSuggestionsPage: String(nextPage) }, false)
                }
                onPageSizeChange={(nextPageSize) =>
                  updateRouteSearch(
                    {
                      aiSuggestionsPage: '1',
                      aiSuggestionsPageSize: String(nextPageSize),
                    },
                    false,
                  )
                }
                isUpdating={listQuery.isFetching}
                updatingLabel="Refreshing runs…"
              />
            </div>
          ) : null}
        </section>
      </section>
    )
  }

  const renderGenerate = () => {
    const latestRecordLine = latestRecord?.period
      ? [
          formatAcademicYearLabel(latestRecord.period.school_year_label),
          latestRecord.period.semester,
          formatShortPeriodLabel(latestRecord.period.assessment_period),
        ]
          .filter(
            (segment): segment is string =>
              typeof segment === 'string' && segment.trim().length > 0,
          )
          .join(' · ')
      : 'No completed analysis run available yet.'

    return (
      <section className="space-y-6">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
            <div className="space-y-4">
              <div className="inline-flex rounded-full border border-border bg-muted/30 p-1">
                {(
                  [
                    { value: 'current_period', label: 'Current Period' },
                    { value: 'custom_filters', label: 'Custom Filters' },
                  ] as const
                ).map((option) => {
                  const selected = timeMode === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={cn(
                        'rounded-full px-4 py-2 text-sm font-medium transition',
                        selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
                      )}
                      onClick={() => setTimeMode(option.value)}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>

              {timeMode === 'current_period' ? (
                <div className="rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
                  {latestRecordLine}
                </div>
              ) : (
                <div className={dashboardControlBarContainerClassName}>
                  <div className="grid gap-4 lg:grid-cols-4">
                    <SelectField
                      label="Academic Year"
                      value={academicYear}
                      onValueChange={(value) => {
                        setAcademicYear(value)
                        setSemester('')
                        setAssessmentPeriod('')
                      }}
                      options={academicYearOptions}
                    />
                    <SelectField
                      label="Semester"
                      value={semester}
                      onValueChange={(value) => {
                        setSemester(value)
                        setAssessmentPeriod('')
                      }}
                      options={semesterOptions}
                      disabled={!academicYear}
                    />
                    <SelectField
                      label="Period"
                      value={assessmentPeriod}
                      onValueChange={setAssessmentPeriod}
                      options={periodOptions}
                      disabled={!semester}
                    />
                    <SelectField
                      label="Subject"
                      value={subjectValue}
                      onValueChange={setSubjectValue}
                      options={subjectOptions}
                      disabled={!subjectSelectionEnabled}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-4">
              <div className={dashboardEnabledTriggerClassName}>
                <p className={dashboardFilterLabelClassName}>Evaluation Source</p>
                <div className={dashboardSegmentedControlClassName}>
                  {evaluatorSourceOptions.map((option) => {
                    const selected = evaluatorSource === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={cn(
                          dashboardSegmentedControlButtonClassName,
                          selected && 'bg-primary text-primary-foreground',
                        )}
                        onClick={() => setEvaluatorSource(option.value as EvaluatorSourceValue)}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="flex max-w-md flex-col items-end gap-2 text-right">
                <Button
                  type="button"
                  className="min-w-44"
                  onClick={() => void submitGeneration()}
                  disabled={!canGenerate}
                >
                  {generateMutation.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="size-4" aria-hidden="true" />
                  )}
                  Generate Suggestions
                </Button>
                {readinessMessage ? (
                  <p
                    className={cn(
                      'text-sm leading-6',
                      readinessQuery.isError ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {readinessMessage}
                  </p>
                ) : null}
                {selectionNotice ? (
                  <p className="max-w-md text-sm leading-6 text-amber-800">{selectionNotice}</p>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {generateMutation.isError ? (
          <ErrorState message={buildErrorMessage(generateMutation.error)} />
        ) : null}
        {!generateMutation.isError && emptyResult ? (
          <EmptyState
            title="No AI suggestions generated"
            message={buildEmptyStateMessage(emptyResult, timeMode)}
          />
        ) : null}
      </section>
    )
  }

  const renderDetail = () => {
    if (detailQuery.isPending) {
      return (
        <section className="rounded-2xl border border-border bg-card px-6 py-10 shadow-sm">
          <div className="flex items-center gap-3 text-muted-foreground">
            <LoaderCircle className="size-5 animate-spin" />
            <p className="text-sm font-medium">Loading saved AI suggestion…</p>
          </div>
        </section>
      )
    }
    if (detailQuery.isError || !detailQuery.data) {
      return <ErrorState message={buildErrorMessage(detailQuery.error)} />
    }
    return (
      <AISuggestionsSavedRunDetailPanel
        detail={detailQuery.data}
        onGenerateAnother={() =>
          updateRouteSearch(
            {
              aiSuggestionsMode: 'generate',
              aiSuggestionId: undefined,
            },
            false,
          )
        }
        onExport={() => void handleExport(detailQuery.data.id)}
        onArchive={() => setArchiveTarget(detailQuery.data)}
        onDelete={() => setDeleteTarget(detailQuery.data)}
        isArchiving={isArchiving}
        isDeleting={isDeleting}
        isExporting={isExporting}
      />
    )
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Analytics"
        title="AI Suggestions"
        description="Save, review, archive, and export AI-generated coaching suggestions grounded in analyzed evaluation feedback."
        actions={
          mode === 'list' ? (
            <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
              <Button
                type="button"
                disabled={!canOpenGenerate}
                onClick={() =>
                  updateRouteSearch(
                    {
                      aiSuggestionsMode: 'generate',
                      aiSuggestionId: undefined,
                    },
                    false,
                  )
                }
              >
                <Sparkles className="size-4" aria-hidden="true" />
                Generate Suggestions
              </Button>
              {generateEntryMessage ? (
                <p
                  className={cn(
                    'max-w-sm text-sm leading-6',
                    recordsQuery.isError ? 'text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {generateEntryMessage}
                </p>
              ) : null}
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                updateRouteSearch(
                  {
                    aiSuggestionsMode: 'list',
                    aiSuggestionId: undefined,
                  },
                  false,
                )
              }
            >
              Back to saved runs
            </Button>
          )
        }
      />

      {mode === 'generate' ? renderGenerate() : null}
      {mode === 'detail' ? renderDetail() : null}
      {mode === 'list' ? renderList() : null}

      {duplicateConflict ? (
        <Dialog open onOpenChange={(open) => !open && setDuplicateConflict(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Saved run already exists</DialogTitle>
              <DialogDescription>
                {duplicateConflict.filterContextLabel} already has a saved AI suggestion for the
                same analysis run.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-3">
              <Button type="button" variant="outline" onClick={() => setDuplicateConflict(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDuplicateConflict(null)
                  updateRouteSearch(
                    {
                      aiSuggestionsMode: 'detail',
                      aiSuggestionId: String(duplicateConflict.existingRunId),
                    },
                    false,
                  )
                }}
              >
                View existing
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const payload = pendingPayload
                  setDuplicateConflict(null)
                  if (payload) {
                    void submitGeneration({ ...payload, confirm_regenerate: true })
                  }
                }}
              >
                Generate new version
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {archiveTarget ? (
        <Dialog open onOpenChange={(open) => !open && setArchiveTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Archive saved AI suggestion</DialogTitle>
              <DialogDescription>
                This run will stay viewable and exportable, but permanent deletion will only be
                allowed after archiving.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-3">
              <Button type="button" variant="outline" onClick={() => setArchiveTarget(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void confirmArchive()} disabled={isArchiving}>
                {isArchiving ? 'Archiving…' : 'Archive'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {deleteTarget ? (
        <Dialog open onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete archived AI suggestion</DialogTitle>
              <DialogDescription>
                This permanently deletes the archived run and cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-3">
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmDelete()}
                disabled={isDeleting}
              >
                {isDeleting ? 'Deleting…' : 'Delete permanently'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  )
}
