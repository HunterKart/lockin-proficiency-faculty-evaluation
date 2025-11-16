import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  archiveTemplate,
  createTemplate,
  fetchTemplateDetail,
  listTemplates,
  unarchiveTemplate,
  updateTemplate,
} from '@/api/evaluations/templates'
import type {
  TemplateListParams,
  TemplateStatusFilter,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'

const TEMPLATE_QUERY_KEY = ['evaluations', 'templates'] as const

export const templateListQueryOptions = (params: TemplateListParams) =>
  queryOptions({
    queryKey: [...TEMPLATE_QUERY_KEY, params] as const,
    queryFn: () => listTemplates(params),
  })

export const templateDetailQueryOptions = (templateId: number) =>
  queryOptions({
    queryKey: [...TEMPLATE_QUERY_KEY, 'detail', templateId] as const,
    queryFn: () => fetchTemplateDetail(templateId),
  })

export function useTemplateMutations() {
  const queryClient = useQueryClient()

  const createMutation = useMutation({
    mutationFn: createTemplate,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ templateId, payload }: { templateId: number; payload: TemplateUpsertPayload }) =>
      updateTemplate(templateId, payload),
    onSuccess: (detail) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.setQueryData([...TEMPLATE_QUERY_KEY, 'detail', detail.id], detail)
    },
  })

  const archiveMutation = useMutation({
    mutationFn: ({
      templateId,
      confirmationPhrase,
    }: {
      templateId: number
      confirmationPhrase: string
    }) => archiveTemplate(templateId, confirmationPhrase),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.removeQueries({
        queryKey: [...TEMPLATE_QUERY_KEY, 'detail', variables.templateId],
      })
    },
  })

  const unarchiveMutation = useMutation({
    mutationFn: ({ templateId }: { templateId: number }) => unarchiveTemplate(templateId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({
        queryKey: [...TEMPLATE_QUERY_KEY, 'detail', variables.templateId],
      })
    },
  })

  return {
    createTemplate: createMutation.mutateAsync,
    updateTemplate: updateMutation.mutateAsync,
    archiveTemplate: archiveMutation.mutateAsync,
    unarchiveTemplate: unarchiveMutation.mutateAsync,
    isSaving: createMutation.isPending || updateMutation.isPending,
    isArchiving: archiveMutation.isPending,
    isUnarchiving: unarchiveMutation.isPending,
  }
}

export function useEvaluationTemplates(params: TemplateListParams) {
  const templatesQuery = useQuery(templateListQueryOptions(params))
  const mutations = useTemplateMutations()

  return {
    templatesQuery,
    ...mutations,
  }
}

export function useTemplateDetail(templateId: number | null) {
  return useQuery({
    ...templateDetailQueryOptions(templateId ?? 0),
    enabled: templateId != null,
  })
}

export type TemplateTab = {
  label: string
  value: TemplateStatusFilter
}
