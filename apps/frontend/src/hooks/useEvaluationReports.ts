import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'

import {
  getAvailableReportDepartments,
  getAvailableReportSources,
  getAvailableReportSubjects,
  getEvaluationSummaryPreview,
  getAvailableReportTimeframes,
  type ReportAvailableDepartmentsParams,
  type ReportAvailableSourcesParams,
  type ReportAvailableSubjectsParams,
  type ReportAvailableTimeframesParams,
  type ReportSummaryPreviewRequest,
} from '@/api/evaluations/reports'

const REPORTS_QUERY_KEY = ['reports'] as const

export const reportAvailableTimeframesQueryOptions = (params: ReportAvailableTimeframesParams) =>
  queryOptions({
    queryKey: [...REPORTS_QUERY_KEY, 'available-timeframes', params] as const,
    queryFn: () => getAvailableReportTimeframes(params),
    placeholderData: keepPreviousData,
  })

export const reportAvailableSourcesQueryOptions = (params: ReportAvailableSourcesParams) =>
  queryOptions({
    queryKey: [...REPORTS_QUERY_KEY, 'available-sources', params] as const,
    queryFn: () => getAvailableReportSources(params),
    placeholderData: keepPreviousData,
  })

export const reportAvailableSubjectsQueryOptions = (params: ReportAvailableSubjectsParams) =>
  queryOptions({
    queryKey: [...REPORTS_QUERY_KEY, 'available-subjects', params] as const,
    queryFn: () => getAvailableReportSubjects(params),
    placeholderData: keepPreviousData,
  })

export const reportAvailableDepartmentsQueryOptions = (
  params: ReportAvailableDepartmentsParams = {},
) =>
  queryOptions({
    queryKey: [...REPORTS_QUERY_KEY, 'available-departments', params] as const,
    queryFn: () => getAvailableReportDepartments(params),
    placeholderData: keepPreviousData,
  })

export const reportSummaryPreviewQueryOptions = (payload: ReportSummaryPreviewRequest) =>
  queryOptions({
    queryKey: [...REPORTS_QUERY_KEY, 'summary-preview', payload] as const,
    queryFn: () => getEvaluationSummaryPreview(payload),
    placeholderData: keepPreviousData,
  })

export function useAvailableReportTimeframes(
  params: ReportAvailableTimeframesParams,
  enabled = true,
) {
  return useQuery({
    ...reportAvailableTimeframesQueryOptions(params),
    enabled,
  })
}

export function useAvailableReportSources(params: ReportAvailableSourcesParams, enabled = true) {
  return useQuery({
    ...reportAvailableSourcesQueryOptions(params),
    enabled,
  })
}

export function useAvailableReportSubjects(params: ReportAvailableSubjectsParams, enabled = true) {
  return useQuery({
    ...reportAvailableSubjectsQueryOptions(params),
    enabled,
  })
}

export function useAvailableReportDepartments(
  params: ReportAvailableDepartmentsParams = {},
  enabled = true,
) {
  return useQuery({
    ...reportAvailableDepartmentsQueryOptions(params),
    enabled,
  })
}

export function useReportSummaryPreview(payload: ReportSummaryPreviewRequest, enabled = true) {
  return useQuery({
    ...reportSummaryPreviewQueryOptions(payload),
    enabled,
  })
}
