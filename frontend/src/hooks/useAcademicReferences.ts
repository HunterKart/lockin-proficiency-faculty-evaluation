import { useMutation, useQuery, useQueryClient, queryOptions } from '@tanstack/react-query'

import {
  createSchoolYear,
  fetchAcademicModalities,
  fetchAcademicTerms,
  listSchoolYears,
  activateSchoolYear,
  retireSchoolYear,
} from '@/api/academic'

const ACADEMIC_TERMS_KEY = ['academic', 'terms'] as const
const ACADEMIC_MODALITIES_KEY = ['academic', 'modalities'] as const
const SCHOOL_YEARS_KEY = ['academic', 'school-years'] as const

export const academicTermsQueryOptions = () =>
  queryOptions({
    queryKey: ACADEMIC_TERMS_KEY,
    queryFn: fetchAcademicTerms,
  })

export const academicModalitiesQueryOptions = () =>
  queryOptions({
    queryKey: ACADEMIC_MODALITIES_KEY,
    queryFn: fetchAcademicModalities,
  })

export function useAcademicTerms() {
  return useQuery(academicTermsQueryOptions())
}

export function useAcademicModalities() {
  return useQuery(academicModalitiesQueryOptions())
}

export const schoolYearsQueryOptions = (status: 'active' | 'inactive' | 'all' = 'active') =>
  queryOptions({
    queryKey: [...SCHOOL_YEARS_KEY, status] as const,
    queryFn: () => listSchoolYears(status),
  })

export function useSchoolYears(status: 'active' | 'inactive' | 'all' = 'active') {
  return useQuery(schoolYearsQueryOptions(status))
}

export function useCreateSchoolYear() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createSchoolYear,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SCHOOL_YEARS_KEY, exact: false })
      queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY })
    },
  })
}

export function useRetireSchoolYear() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: retireSchoolYear,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SCHOOL_YEARS_KEY, exact: false })
      queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY })
    },
  })
}

export function useActivateSchoolYear() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: activateSchoolYear,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SCHOOL_YEARS_KEY, exact: false })
      queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY })
    },
  })
}
