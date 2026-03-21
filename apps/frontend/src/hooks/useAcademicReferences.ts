import { queryOptions, useQuery } from '@tanstack/react-query'

import { fetchAcademicModalities, fetchAcademicTerms } from '@/api/academic'

const ACADEMIC_TERMS_KEY = ['academic', 'terms'] as const
const ACADEMIC_MODALITIES_KEY = ['academic', 'modalities'] as const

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
