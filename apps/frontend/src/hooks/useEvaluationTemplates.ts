import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import {
  archiveTemplate,
  createTemplate,
  fetchTemplateDetail,
  importTemplateConfirm,
  importTemplateAnalyze,
  importTemplatePreview,
  listTemplates,
  unarchiveTemplate,
  updateTemplate,
  exportTemplate,
  downloadTemplateExample,
  exportTemplatesBatch,
  archiveTemplatesBatch,
  unarchiveTemplatesBatch,
  importTemplateMetadata,
} from '@/api/evaluations/templates'
import type {
  TemplateExportFormat,
  TemplateListParams,
  TemplateStatusFilter,
  TemplateSummary,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'

const TEMPLATE_QUERY_KEY = ['evaluations', 'templates'] as const
const ASSIGNMENT_SCHEDULING_TEMPLATE_QUERY_KEY = [
  ...TEMPLATE_QUERY_KEY,
  'assignment-scheduling',
] as const
const ASSIGNMENT_META_QUERY_KEY = ['evaluation-periods-meta'] as const

export const templateListQueryOptions = (params: TemplateListParams) =>
  queryOptions({
    queryKey: [...TEMPLATE_QUERY_KEY, params] as const,
    queryFn: () => listTemplates(params),
    // Keep previous page/filter data rendered while the next result is loading.
    placeholderData: keepPreviousData,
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
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ templateId, payload }: { templateId: number; payload: TemplateUpsertPayload }) =>
      updateTemplate(templateId, payload),
    onSuccess: (detail) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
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
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
      queryClient.removeQueries({
        queryKey: [...TEMPLATE_QUERY_KEY, 'detail', variables.templateId],
      })
    },
  })

  const unarchiveMutation = useMutation({
    mutationFn: ({ templateId }: { templateId: number }) => unarchiveTemplate(templateId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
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

export function useTemplateBatchMutations() {
  const queryClient = useQueryClient()

  const exportBatchMutation = useMutation({
    mutationFn: exportTemplatesBatch,
  })

  const archiveBatchMutation = useMutation({
    mutationFn: archiveTemplatesBatch,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
    },
  })

  const unarchiveBatchMutation = useMutation({
    mutationFn: unarchiveTemplatesBatch,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
    },
  })

  return {
    exportBatch: exportBatchMutation.mutateAsync,
    archiveBatch: archiveBatchMutation.mutateAsync,
    unarchiveBatch: unarchiveBatchMutation.mutateAsync,
    isBatchExporting: exportBatchMutation.isPending,
    isBatchArchiving: archiveBatchMutation.isPending,
    isBatchUnarchiving: unarchiveBatchMutation.isPending,
  }
}

export function useTemplateImportMutations() {
  const queryClient = useQueryClient()

  const previewMutation = useMutation({
    mutationFn: importTemplatePreview,
  })

  const analyzeMutation = useMutation({
    mutationFn: importTemplateAnalyze,
  })

  const metadataMutation = useMutation({
    mutationFn: importTemplateMetadata,
  })

  const confirmMutation = useMutation({
    mutationFn: importTemplateConfirm,
    onSuccess: (detail) => {
      queryClient.invalidateQueries({ queryKey: TEMPLATE_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ASSIGNMENT_META_QUERY_KEY })
      queryClient.setQueryData([...TEMPLATE_QUERY_KEY, 'detail', detail.id], detail)
    },
  })

  const downloadExampleMutation = useMutation({
    mutationFn: ({ format }: { format?: TemplateExportFormat }) => downloadTemplateExample(format),
  })

  return {
    importPreview: previewMutation.mutateAsync,
    importAnalyze: analyzeMutation.mutateAsync,
    importMetadata: metadataMutation.mutateAsync,
    importConfirm: confirmMutation.mutateAsync,
    isImporting:
      previewMutation.isPending || analyzeMutation.isPending || confirmMutation.isPending,
    downloadExample: downloadExampleMutation.mutateAsync,
    isDownloadingExample: downloadExampleMutation.isPending,
    isFetchingMetadata: metadataMutation.isPending,
  }
}

export function useTemplateExportMutation() {
  return useMutation({
    mutationFn: ({
      templateId,
      format,
      templateName,
      templateCode,
    }: {
      templateId: number
      format?: TemplateExportFormat
      templateName?: string
      templateCode?: string
    }) =>
      exportTemplate({
        templateId,
        fmt: format,
        templateName,
        templateCode,
      }),
  })
}

export function useEvaluationTemplates(params: TemplateListParams) {
  const templatesQuery = useQuery(templateListQueryOptions(params))
  const mutations = useTemplateMutations()
  const batchMutations = useTemplateBatchMutations()

  return {
    templatesQuery,
    ...mutations,
    ...batchMutations,
  }
}

export function useAssignmentSchedulingTemplates() {
  return useQuery<TemplateSummary[]>({
    queryKey: ASSIGNMENT_SCHEDULING_TEMPLATE_QUERY_KEY,
    queryFn: async () => {
      const firstPage = await listTemplates({
        status: 'all',
        page: 1,
        page_size: 100,
      })
      if (firstPage.pagination.total_pages <= 1) {
        return firstPage.data
      }

      const remainingPages = await Promise.all(
        Array.from({ length: firstPage.pagination.total_pages - 1 }, (_, index) =>
          listTemplates({
            status: 'all',
            page: index + 2,
            page_size: 100,
          }),
        ),
      )

      const templatesById = new Map<number, TemplateSummary>()
      for (const template of firstPage.data) {
        templatesById.set(template.id, template)
      }
      for (const page of remainingPages) {
        for (const template of page.data) {
          templatesById.set(template.id, template)
        }
      }
      return Array.from(templatesById.values())
    },
  })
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
