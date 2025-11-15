import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  archiveTemplate,
  createTemplate,
  fetchTemplateDetail,
  listTemplates,
  TemplateDetail,
  TemplateListParams,
  TemplateListResponse,
  TemplateStatusFilter,
  TemplateSummary,
  TemplateUpsertPayload,
  updateTemplate,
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

export function useEvaluationTemplates(params: TemplateListParams) {
  const queryClient = useQueryClient()
  const templatesQuery = useQuery(templateListQueryOptions(params))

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

  return {
    templatesQuery,
    createTemplate: createMutation.mutateAsync,
    updateTemplate: updateMutation.mutateAsync,
    archiveTemplate: archiveMutation.mutateAsync,
    isSaving: createMutation.isPending || updateMutation.isPending,
    isArchiving: archiveMutation.isPending,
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
