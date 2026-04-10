import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  createSchoolYear,
  fetchAcademicModalities,
  fetchAcademicTerms,
  getSchoolYearTermsEditState,
  listSchoolYears,
  updateSchoolYear,
  updateSchoolYearTerms,
  validateSchoolYearCreate,
  type CreateSchoolYearPayload,
  type ListSchoolYearsParams,
  type UpdateSchoolYearPayload,
  type UpdateSchoolYearTermsPayload,
} from '@/api/academic'

const ACADEMIC_TERMS_KEY = ['academic', 'terms'] as const
const ACADEMIC_MODALITIES_KEY = ['academic', 'modalities'] as const
const SCHOOL_YEAR_MANAGER_KEY = ['academic', 'school-years'] as const
const SCHOOL_YEAR_CREATE_VALIDATION_KEY = ['academic', 'school-years', 'create-validation'] as const
const SCHOOL_YEAR_TERMS_EDIT_STATE_KEY = ['academic', 'school-years', 'terms-edit-state'] as const

export const academicTermsQueryOptions = (params: { includeInactive?: boolean } = {}) =>
  queryOptions({
    queryKey: [...ACADEMIC_TERMS_KEY, params.includeInactive ? 'include-inactive' : 'active-only'],
    queryFn: () => fetchAcademicTerms(params),
  })

export const academicModalitiesQueryOptions = () =>
  queryOptions({
    queryKey: ACADEMIC_MODALITIES_KEY,
    queryFn: fetchAcademicModalities,
  })

export function useAcademicTerms(params: { includeInactive?: boolean } = {}) {
  return useQuery(academicTermsQueryOptions(params))
}

export function useAcademicModalities() {
  return useQuery(academicModalitiesQueryOptions())
}

export function useSchoolYearCreateValidation(params: { yearStart?: number; enabled?: boolean }) {
  const yearStart = params.yearStart
  return useQuery({
    queryKey: [...SCHOOL_YEAR_CREATE_VALIDATION_KEY, yearStart ?? null],
    queryFn: () => validateSchoolYearCreate(yearStart!),
    enabled: (params.enabled ?? true) && typeof yearStart === 'number',
  })
}

export function useSchoolYearTermsEditState(params: { schoolYearId?: number; enabled?: boolean }) {
  const schoolYearId = params.schoolYearId
  return useQuery({
    queryKey: [...SCHOOL_YEAR_TERMS_EDIT_STATE_KEY, schoolYearId ?? null],
    queryFn: () => getSchoolYearTermsEditState(schoolYearId!),
    enabled: (params.enabled ?? true) && typeof schoolYearId === 'number',
    refetchOnWindowFocus: false,
  })
}

export function useSchoolYearManager(params?: ListSchoolYearsParams) {
  const queryClient = useQueryClient()
  const status = params?.status ?? 'all'
  const q = params?.q?.trim() || undefined
  const page = params?.page ?? 1
  const pageSize = params?.pageSize ?? 5

  const schoolYearsQuery = useQuery({
    queryKey: [...SCHOOL_YEAR_MANAGER_KEY, status, q ?? '', page, pageSize],
    queryFn: () =>
      listSchoolYears({
        status,
        q,
        page,
        pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  const createMutation = useMutation({
    mutationFn: (payload: CreateSchoolYearPayload) => createSchoolYear(payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SCHOOL_YEAR_MANAGER_KEY }),
        queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY }),
      ])
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({
      schoolYearId,
      payload,
    }: {
      schoolYearId: number
      payload: UpdateSchoolYearPayload
    }) => updateSchoolYear(schoolYearId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SCHOOL_YEAR_MANAGER_KEY }),
        queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY }),
      ])
    },
  })

  const updateTermsMutation = useMutation({
    mutationFn: ({
      schoolYearId,
      payload,
    }: {
      schoolYearId: number
      payload: UpdateSchoolYearTermsPayload
    }) => updateSchoolYearTerms(schoolYearId, payload),
    onSuccess: async (_, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: SCHOOL_YEAR_MANAGER_KEY }),
        queryClient.invalidateQueries({ queryKey: ACADEMIC_TERMS_KEY }),
        queryClient.invalidateQueries({
          queryKey: [...SCHOOL_YEAR_TERMS_EDIT_STATE_KEY, variables.schoolYearId],
        }),
      ])
    },
  })

  return {
    schoolYearsQuery,
    createSchoolYear: createMutation.mutateAsync,
    updateSchoolYear: updateMutation.mutateAsync,
    updateSchoolYearTerms: updateTermsMutation.mutateAsync,
    isCreatingSchoolYear: createMutation.isPending,
    isUpdatingSchoolYear: updateMutation.isPending,
    isUpdatingSchoolYearTerms: updateTermsMutation.isPending,
    updatingSchoolYearVariables: updateMutation.variables,
    updatingSchoolYearTermsVariables: updateTermsMutation.variables,
  }
}
