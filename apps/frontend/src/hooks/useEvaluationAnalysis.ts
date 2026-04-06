import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  escalateAnalysisRunToFailed,
  getAnalysisRunDetail,
  getDepartmentAnalysisDetail,
  getDepartmentAnalysisSummary,
  getFacultyAnalysisDetail,
  getFacultyAnalysisSummary,
  getUniversityAnalysisDetail,
  getUniversityAnalysisSummary,
  listAnalysisRuns,
  rerunAnalysisRun,
  type AnalysisResultEvaluatorSource,
  type AnalysisResultParams,
} from '@/api/evaluations/analysis'

const ANALYSIS_QUERY_KEY = ['evaluations', 'analysis'] as const
const ANALYSIS_RESULTS_QUERY_KEY = [...ANALYSIS_QUERY_KEY, 'results'] as const
const ANALYSIS_RUNS_QUERY_KEY = [...ANALYSIS_QUERY_KEY, 'runs'] as const

type AnalysisRunListQueryParams = {
  page?: number
  pageSize?: number
}

type AnalysisResultQueryInput = {
  periodId?: number
  evaluatorSource?: AnalysisResultEvaluatorSource
}

function toAnalysisResultParams(params: AnalysisResultQueryInput = {}): AnalysisResultParams {
  return {
    period_id: params.periodId,
    evaluator_source: params.evaluatorSource,
  }
}

export const analysisRunListQueryOptions = (params: AnalysisRunListQueryParams = {}) =>
  queryOptions({
    queryKey: [...ANALYSIS_RUNS_QUERY_KEY, params] as const,
    queryFn: () =>
      listAnalysisRuns({
        page: params.page,
        page_size: params.pageSize,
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

export function useDepartmentAnalysisSummary(params: AnalysisResultQueryInput = {}) {
  return useQuery(departmentAnalysisSummaryQueryOptions(params))
}

export function useDepartmentAnalysisDetail(params: AnalysisResultQueryInput = {}) {
  return useQuery(departmentAnalysisDetailQueryOptions(params))
}

export function useUniversityAnalysisSummary(params: AnalysisResultQueryInput = {}) {
  return useQuery(universityAnalysisSummaryQueryOptions(params))
}

export function useUniversityAnalysisDetail(params: AnalysisResultQueryInput = {}) {
  return useQuery(universityAnalysisDetailQueryOptions(params))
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
