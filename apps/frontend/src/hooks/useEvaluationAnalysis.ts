import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  getDepartmentAnalysisDashboard,
  getDepartmentAnalysisOverview,
  getDepartmentAnalysisRecords,
  getDepartmentAnalysisTemplateDetail,
  escalateAnalysisRunToFailed,
  getAnalysisRunDetail,
  getDepartmentAnalysisDetail,
  getDepartmentAnalysisSummary,
  getFacultyAnalysisDashboard,
  getFacultyAnalysisOverview,
  getFacultyAnalysisRecords,
  getFacultyAnalysisDetail,
  getFacultyAnalysisSummary,
  getFacultyAnalysisTemplateDetail,
  getUniversityAnalysisDashboard,
  getUniversityAnalysisOverview,
  getUniversityAnalysisRecords,
  getUniversityAnalysisDetail,
  getUniversityAnalysisSummary,
  getUniversityAnalysisTemplateDetail,
  listAnalysisRuns,
  rerunAnalysisRun,
  type AnalysisRecordListParams,
  type AnalysisRunStatus,
  type AnalysisResultDepartmentScope,
  type AnalysisResultEvaluatorSource,
  type AnalysisResultParams,
  type AnalysisResultUniversityScope,
} from '@/api/evaluations/analysis'

const ANALYSIS_QUERY_KEY = ['evaluations', 'analysis'] as const
const ANALYSIS_RESULTS_QUERY_KEY = [...ANALYSIS_QUERY_KEY, 'results'] as const
const ANALYSIS_RUNS_QUERY_KEY = [...ANALYSIS_QUERY_KEY, 'runs'] as const

type AnalysisRunListQueryParams = {
  page?: number
  pageSize?: number
  search?: string
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: string
  status?: AnalysisRunStatus
}

type AnalysisResultQueryInput = {
  timeframeId?: number
  periodId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  evaluatorSource?: AnalysisResultEvaluatorSource
}

type AnalysisRecordsQueryInput = {
  page?: number
  pageSize?: number
  search?: string
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
}

type DepartmentDashboardQueryInput = {
  periodId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultDepartmentScope
}

type UniversityDashboardQueryInput = {
  periodId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultUniversityScope
  departmentId?: number
}

type FacultyOverviewQueryInput = Pick<
  AnalysisResultQueryInput,
  'timeframeId' | 'sourceKind' | 'schoolYearLabel' | 'semester' | 'assessmentPeriod'
>

type DepartmentOverviewQueryInput = {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultDepartmentScope
}

type UniversityOverviewQueryInput = {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultUniversityScope
  departmentId?: number
}

type FacultyTemplateDetailQueryInput = {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  evaluatorSource?: AnalysisResultEvaluatorSource
  subjectId?: number
}

type DepartmentTemplateDetailQueryInput = {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultDepartmentScope
  evaluatorSource?: AnalysisResultEvaluatorSource
  subjectId?: number
}

type UniversityTemplateDetailQueryInput = {
  timeframeId?: number
  sourceKind?: 'live_period' | 'historical_archive'
  schoolYearLabel?: string
  semester?: string
  assessmentPeriod?: 'midterm' | 'final'
  scope?: AnalysisResultUniversityScope
  departmentId?: number
  evaluatorSource?: AnalysisResultEvaluatorSource
}

function toAnalysisResultParams(params: AnalysisResultQueryInput = {}): AnalysisResultParams {
  return {
    timeframe_id: params.timeframeId,
    period_id: params.periodId,
    source_kind: params.sourceKind,
    school_year_label: params.schoolYearLabel,
    semester: params.semester,
    assessment_period: params.assessmentPeriod,
    evaluator_source: params.evaluatorSource,
  }
}

function toAnalysisRecordParams(params: AnalysisRecordsQueryInput = {}): AnalysisRecordListParams {
  return {
    page: params.page,
    page_size: params.pageSize,
    search: params.search,
    school_year_label: params.schoolYearLabel,
    semester: params.semester,
    assessment_period: params.assessmentPeriod,
  }
}

export const analysisRunListQueryOptions = (params: AnalysisRunListQueryParams = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RUNS_QUERY_KEY, params] as const,
    queryFn: () =>
      listAnalysisRuns({
        page: params.page,
        page_size: params.pageSize,
        search: params.search,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        status: params.status,
      }),
    placeholderData: keepPreviousData,
  })

export const analysisRunDetailQueryOptions = (runId: number) =>
  queryOptions({
    queryKey: [...ANALYSIS_RUNS_QUERY_KEY, 'detail', runId] as const,
    queryFn: () => getAnalysisRunDetail(runId),
  })

export const facultyAnalysisSummaryQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'summary', params] as const,
    queryFn: () => getFacultyAnalysisSummary(toAnalysisResultParams(params)),
  })

export const facultyAnalysisDetailQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'detail', params] as const,
    queryFn: () => getFacultyAnalysisDetail(toAnalysisResultParams(params)),
  })

export const facultyAnalysisRecordsQueryOptions = (params: AnalysisRecordsQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'records', params] as const,
    queryFn: () => getFacultyAnalysisRecords(toAnalysisRecordParams(params)),
    placeholderData: keepPreviousData,
  })

export const facultyAnalysisDashboardQueryOptions = (
  params: Pick<
    AnalysisResultQueryInput,
    'periodId' | 'sourceKind' | 'schoolYearLabel' | 'semester' | 'assessmentPeriod'
  > = {},
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'dashboard', params] as const,
    queryFn: () => getFacultyAnalysisDashboard(toAnalysisResultParams(params)),
    placeholderData: keepPreviousData,
  })

export const departmentAnalysisSummaryQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'summary', params] as const,
    queryFn: () => getDepartmentAnalysisSummary(toAnalysisResultParams(params)),
  })

export const departmentAnalysisDetailQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'detail', params] as const,
    queryFn: () => getDepartmentAnalysisDetail(toAnalysisResultParams(params)),
  })

export const departmentAnalysisRecordsQueryOptions = (params: AnalysisRecordsQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'records', params] as const,
    queryFn: () => getDepartmentAnalysisRecords(toAnalysisRecordParams(params)),
    placeholderData: keepPreviousData,
  })

export const departmentAnalysisDashboardQueryOptions = (
  params: DepartmentDashboardQueryInput = {},
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'dashboard', params] as const,
    queryFn: () =>
      getDepartmentAnalysisDashboard({
        period_id: params.periodId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
      }),
    placeholderData: keepPreviousData,
  })

export const universityAnalysisSummaryQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'summary', params] as const,
    queryFn: () => getUniversityAnalysisSummary(toAnalysisResultParams(params)),
  })

export const universityAnalysisDetailQueryOptions = (params: AnalysisResultQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'detail', params] as const,
    queryFn: () => getUniversityAnalysisDetail(toAnalysisResultParams(params)),
  })

export const universityAnalysisRecordsQueryOptions = (params: AnalysisRecordsQueryInput = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'records', params] as const,
    queryFn: () => getUniversityAnalysisRecords(toAnalysisRecordParams(params)),
    placeholderData: keepPreviousData,
  })

export const universityAnalysisDashboardQueryOptions = (
  params: UniversityDashboardQueryInput = {},
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'dashboard', params] as const,
    queryFn: () =>
      getUniversityAnalysisDashboard({
        period_id: params.periodId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
        department_id: params.departmentId,
      }),
    placeholderData: keepPreviousData,
  })

export const facultyAnalysisOverviewQueryOptions = (params: FacultyOverviewQueryInput) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'overview', params] as const,
    queryFn: () =>
      getFacultyAnalysisOverview({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
      }),
    placeholderData: keepPreviousData,
  })

export const departmentAnalysisOverviewQueryOptions = (params: DepartmentOverviewQueryInput) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'overview', params] as const,
    queryFn: () =>
      getDepartmentAnalysisOverview({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
      }),
    placeholderData: keepPreviousData,
  })

export const universityAnalysisOverviewQueryOptions = (params: UniversityOverviewQueryInput) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'overview', params] as const,
    queryFn: () =>
      getUniversityAnalysisOverview({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
        department_id: params.departmentId,
      }),
    placeholderData: keepPreviousData,
  })

export const facultyAnalysisTemplateDetailQueryOptions = (
  params: FacultyTemplateDetailQueryInput,
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'faculty', 'template-detail', params] as const,
    queryFn: () =>
      getFacultyAnalysisTemplateDetail({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        evaluator_source: params.evaluatorSource,
        subject_id: params.subjectId,
      }),
    placeholderData: keepPreviousData,
  })

export const departmentAnalysisTemplateDetailQueryOptions = (
  params: DepartmentTemplateDetailQueryInput,
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'department', 'template-detail', params] as const,
    queryFn: () =>
      getDepartmentAnalysisTemplateDetail({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
        evaluator_source: params.evaluatorSource,
        subject_id: params.subjectId,
      }),
    placeholderData: keepPreviousData,
  })

export const universityAnalysisTemplateDetailQueryOptions = (
  params: UniversityTemplateDetailQueryInput,
) =>
  queryOptions({
    queryKey: [...ANALYSIS_RESULTS_QUERY_KEY, 'university', 'template-detail', params] as const,
    queryFn: () =>
      getUniversityAnalysisTemplateDetail({
        timeframe_id: params.timeframeId,
        source_kind: params.sourceKind,
        school_year_label: params.schoolYearLabel,
        semester: params.semester,
        assessment_period: params.assessmentPeriod,
        scope: params.scope,
        department_id: params.departmentId,
        evaluator_source: params.evaluatorSource,
      }),
    placeholderData: keepPreviousData,
  })

export function useEvaluationAnalysisRuns(params: AnalysisRunListQueryParams = {}) {
  return useQuery(analysisRunListQueryOptions(params))
}

export function useEvaluationAnalysisRunDetail(runId: number | null) {
  return useQuery({
    ...analysisRunDetailQueryOptions(runId ?? 0),
    enabled: runId != null,
  })
}

export function useFacultyAnalysisSummary(params: AnalysisResultQueryInput = {}) {
  return useQuery(facultyAnalysisSummaryQueryOptions(params))
}

export function useFacultyAnalysisDetail(params: AnalysisResultQueryInput = {}) {
  return useQuery(facultyAnalysisDetailQueryOptions(params))
}

export function useFacultyAnalysisRecords(params: AnalysisRecordsQueryInput = {}) {
  return useQuery(facultyAnalysisRecordsQueryOptions(params))
}

export function useFacultyAnalysisDashboard(
  params: Pick<AnalysisResultQueryInput, 'periodId'> = {},
) {
  return useQuery(facultyAnalysisDashboardQueryOptions(params))
}

export function useDepartmentAnalysisSummary(params: AnalysisResultQueryInput = {}) {
  return useQuery(departmentAnalysisSummaryQueryOptions(params))
}

export function useDepartmentAnalysisDetail(params: AnalysisResultQueryInput = {}) {
  return useQuery(departmentAnalysisDetailQueryOptions(params))
}

export function useDepartmentAnalysisRecords(params: AnalysisRecordsQueryInput = {}) {
  return useQuery(departmentAnalysisRecordsQueryOptions(params))
}

export function useDepartmentAnalysisDashboard(params: DepartmentDashboardQueryInput = {}) {
  return useQuery(departmentAnalysisDashboardQueryOptions(params))
}

export function useUniversityAnalysisSummary(params: AnalysisResultQueryInput = {}) {
  return useQuery(universityAnalysisSummaryQueryOptions(params))
}

export function useUniversityAnalysisDetail(params: AnalysisResultQueryInput = {}) {
  return useQuery(universityAnalysisDetailQueryOptions(params))
}

export function useUniversityAnalysisRecords(params: AnalysisRecordsQueryInput = {}) {
  return useQuery(universityAnalysisRecordsQueryOptions(params))
}

export function useUniversityAnalysisDashboard(params: UniversityDashboardQueryInput = {}) {
  return useQuery(universityAnalysisDashboardQueryOptions(params))
}

export function useFacultyAnalysisOverview(params: FacultyOverviewQueryInput) {
  return useQuery(facultyAnalysisOverviewQueryOptions(params))
}

export function useDepartmentAnalysisOverview(params: DepartmentOverviewQueryInput) {
  return useQuery(departmentAnalysisOverviewQueryOptions(params))
}

export function useUniversityAnalysisOverview(params: UniversityOverviewQueryInput) {
  return useQuery(universityAnalysisOverviewQueryOptions(params))
}

export function useFacultyAnalysisTemplateDetail(params: FacultyTemplateDetailQueryInput) {
  return useQuery(facultyAnalysisTemplateDetailQueryOptions(params))
}

export function useDepartmentAnalysisTemplateDetail(params: DepartmentTemplateDetailQueryInput) {
  return useQuery(departmentAnalysisTemplateDetailQueryOptions(params))
}

export function useUniversityAnalysisTemplateDetail(params: UniversityTemplateDetailQueryInput) {
  return useQuery(universityAnalysisTemplateDetailQueryOptions(params))
}

export function useAnalysisRunMutations() {
  const queryClient = useQueryClient()

  const rerunMutation = useMutation({
    mutationFn: (runId: number) => rerunAnalysisRun(runId),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ANALYSIS_RUNS_QUERY_KEY })
      queryClient.setQueryData([...ANALYSIS_RUNS_QUERY_KEY, 'detail', result.run.id], result.run)
    },
  })

  const escalateMutation = useMutation({
    mutationFn: (runId: number) => escalateAnalysisRunToFailed(runId),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ANALYSIS_RUNS_QUERY_KEY })
      queryClient.setQueryData([...ANALYSIS_RUNS_QUERY_KEY, 'detail', result.run.id], result.run)
    },
  })

  return {
    rerunAnalysisRun: rerunMutation.mutateAsync,
    escalateAnalysisRunToFailed: escalateMutation.mutateAsync,
    isRerunning: rerunMutation.isPending,
    isEscalating: escalateMutation.isPending,
  }
}
