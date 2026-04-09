import { keepPreviousData, queryOptions, useMutation, useQuery } from '@tanstack/react-query'

import {
  generateFacultyDirectoryReportContext,
  getFacultyDirectoryDetail,
  listFacultyDirectory,
  resolveFacultyDirectoryReportContext,
  type FacultyDirectoryDetailParams,
  type FacultyDirectoryGenerateReportContextPayload,
  type FacultyDirectoryListParams,
} from '@/api/evaluations/faculty-directory'

const FACULTY_DIRECTORY_QUERY_KEY = ['faculty-directory'] as const

export const facultyDirectoryListQueryOptions = (params: FacultyDirectoryListParams = {}) =>
  queryOptions({
    queryKey: [...FACULTY_DIRECTORY_QUERY_KEY, 'list', params] as const,
    queryFn: () => listFacultyDirectory(params),
    placeholderData: keepPreviousData,
  })

export const facultyDirectoryDetailQueryOptions = (
  facultyUserId: number,
  params: FacultyDirectoryDetailParams = {},
) =>
  queryOptions({
    queryKey: [...FACULTY_DIRECTORY_QUERY_KEY, 'detail', facultyUserId, params] as const,
    queryFn: () => getFacultyDirectoryDetail(facultyUserId, params),
  })

export const facultyDirectoryReportContextQueryOptions = (token: string) =>
  queryOptions({
    queryKey: [...FACULTY_DIRECTORY_QUERY_KEY, 'report-context', token] as const,
    queryFn: () => resolveFacultyDirectoryReportContext(token),
  })

export function useFacultyDirectoryList(params: FacultyDirectoryListParams = {}) {
  return useQuery(facultyDirectoryListQueryOptions(params))
}

export function useFacultyDirectoryDetail(
  facultyUserId: number | null,
  params: FacultyDirectoryDetailParams = {},
) {
  return useQuery({
    ...facultyDirectoryDetailQueryOptions(facultyUserId ?? 0, params),
    enabled: facultyUserId != null,
  })
}

export function useGenerateFacultyDirectoryReportContext(facultyUserId: number | null) {
  return useMutation({
    mutationFn: async (payload: FacultyDirectoryGenerateReportContextPayload) => {
      if (facultyUserId == null) {
        throw new Error('Faculty user id is required to generate a report context.')
      }
      return generateFacultyDirectoryReportContext(facultyUserId, payload)
    },
  })
}
