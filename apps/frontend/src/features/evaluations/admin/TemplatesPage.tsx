import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { Archive, Eye, FileText, MoreVertical, Pencil, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'

import {
  fetchBatchArchivePhrase,
  type IntendedEvaluator,
  type TemplateListResponse,
  type TemplateStatusFilter,
  type TemplateSummary,
  type TemplateUpsertPayload,
  type TemplateDetail,
} from '@/api/evaluations/templates'
import { getMyPreferences, updateMyPreferences, type UserPreferences } from '@/api/users'
import {
  KpiHiddenInlineNotice,
  KpiVisibilityToggleButton,
} from '@/components/common/KpiVisibilityControls'
import { FiltersToolbar } from '@/components/common/FiltersToolbar'
import MetricCard from '@/components/common/MetricCard'
import { PageSectionIntro } from '@/components/common/PageSectionIntro'
import { PageTableFillerRows, PageTableStateCard } from '@/components/common/page-table'
import { StatusFilterDropdown } from '@/components/common/StatusFilterDropdown'
import { TablePagination } from '@/components/common/TablePagination'
import { shouldRenderTablePagination } from '@/components/common/table-pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { OperationalDataEmptyState } from '@/components/common/OperationalDataEmptyState'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TemplatePreviewAndArchive } from '@/features/evaluations/admin/TemplatePreviewAndArchive'
import TemplateWizardPage from '@/features/evaluations/admin/TemplateWizardPage'
import {
  useEvaluationTemplates,
  useTemplateDetail,
  useTemplateExportMutation,
  useTemplateImportMutations,
} from '@/hooks/useEvaluationTemplates'
import { useDebouncedValue } from '@/hooks/use-debounce'
import { useDelayedFlag } from '@/hooks/use-delayed-flag'
import { cn } from '@/lib/utils'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TemplateExportFormat } from '@/api/evaluations/templates'

const STATUS_TABS: { label: string; value: TemplateStatusFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Active', value: 'active' },
  { label: 'Assigned', value: 'assigned' },
  { label: 'Archived', value: 'archived' },
]
type TemplateRoleFilter = 'all' | IntendedEvaluator

const ROLE_FILTER_OPTIONS: { label: string; value: TemplateRoleFilter }[] = [
  { label: 'All roles', value: 'all' },
  { label: 'Student', value: 'student' },
  { label: 'Department Head', value: 'department_head' },
  { label: 'Shared', value: 'shared' },
]
const EXPORT_FORMATS: readonly TemplateExportFormat[] = ['xlsx', 'csv', 'docx', 'pdf']
const TEMPLATE_PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

type TemplateFiltersSearch = {
  view?: string
  templateStatus?: TemplateStatusFilter
  templateSearch?: string
  templateMode?: 'create' | 'edit' | 'import'
  templateId?: string | number
  assignmentStatus?: string
  assignmentRole?: string
  assignmentSchoolYearId?: string
  assignmentTemplateId?: string
  assignmentSearch?: string
  assignmentPage?: string
  assignmentPageSize?: string
}

type TemplateKpiSummary = TemplateListResponse['summary']

const KPI_PREF_SECTION_KEY = 'evaluation_form'
const KPI_PREF_HIDDEN_KEY = 'kpis_hidden'

function defaultTemplateKpiSummary(): TemplateKpiSummary {
  return {
    total: 0,
    draft: 0,
    active: 0,
    assigned: 0,
    archived: 0,
  }
}

function readTemplatesKpisHidden(preferences: UserPreferences | undefined): boolean {
  const adminGroupState = preferences?.admin_group_state
  if (!adminGroupState || typeof adminGroupState !== 'object') return false
  const section = adminGroupState[KPI_PREF_SECTION_KEY]
  if (!section || typeof section !== 'object') return false
  return (section as Record<string, unknown>)[KPI_PREF_HIDDEN_KEY] === true
}

function buildAdminGroupStateWithKpiVisibility(
  adminGroupState: Record<string, unknown> | null | undefined,
  hidden: boolean,
): Record<string, unknown> {
  const nextState =
    adminGroupState && typeof adminGroupState === 'object' ? { ...adminGroupState } : {}
  const existingSection = nextState[KPI_PREF_SECTION_KEY]
  const nextSection =
    existingSection && typeof existingSection === 'object'
      ? { ...(existingSection as Record<string, unknown>) }
      : {}
  nextSection[KPI_PREF_HIDDEN_KEY] = hidden
  nextState[KPI_PREF_SECTION_KEY] = nextSection
  return nextState
}

function KpiCard({
  label,
  value,
  icon,
  accentClass,
  iconClass,
  onClick,
  ariaLabel,
}: {
  label: string
  value: number
  icon: ReactNode
  accentClass: string
  iconClass: string
  onClick?: () => void
  ariaLabel?: string
}) {
  return (
    <MetricCard
      title={label}
      value={value.toLocaleString()}
      icon={icon}
      accentClassName={accentClass}
      iconContainerClassName={cn('size-10 rounded-md', iconClass)}
      valueClassName="text-[2rem] sm:text-[2rem]"
      interactive={onClick != null}
      onClick={onClick}
      ariaLabel={ariaLabel ?? label}
    />
  )
}

function getStatusBadgeClass(status: TemplateSummary['status']) {
  switch (status) {
    case 'active':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-200'
    case 'assigned':
      return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-400/30 dark:bg-blue-500/10 dark:text-blue-200'
    case 'archived':
      return 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-400/30 dark:bg-slate-500/10 dark:text-slate-200'
    default:
      return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200'
  }
}

function formatIntendedEvaluator(value: TemplateSummary['intended_evaluator']): string {
  if (value === 'department_head') return 'Department Head'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function formatLikertScale(value: TemplateSummary['likert_scale']): string {
  return value.replace('_', '-').replace('point', 'point')
}

function formatUpdatedDate(value: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(value))
  } catch {
    return '—'
  }
}

function resolveTemplateStatusFilter(value: unknown): TemplateStatusFilter {
  return STATUS_TABS.some((tab) => tab.value === value) ? (value as TemplateStatusFilter) : 'all'
}

function formatTemplateUsageLabel(template: TemplateSummary): string {
  const active = template.assigned_counts?.active ?? 0
  const scheduled = template.assigned_counts?.scheduled ?? 0
  const total = active + scheduled
  if (total === 0) {
    return 'Not in use'
  }

  const parts: string[] = []
  if (active > 0) {
    parts.push(`${active} active`)
  }
  if (scheduled > 0) {
    parts.push(`${scheduled} scheduled`)
  }
  return `${total} assignment${total === 1 ? '' : 's'} • ${parts.join(' • ')}`
}

function getTemplateActionState(
  template: Pick<
    TemplateSummary,
    'status' | 'can_edit' | 'can_archive' | 'edit_lock_message' | 'archive_lock_message'
  >,
) {
  const fallbackEditLockMessage =
    template.status === 'assigned'
      ? 'Edit unavailable while this template is in use.'
      : template.status === 'archived'
        ? 'Edit unavailable while this template is archived. Restore it first.'
        : null
  const fallbackArchiveLockMessage =
    template.status === 'assigned'
      ? 'Archive unavailable while this template is in use.'
      : template.status === 'archived'
        ? 'Archive unavailable because this template is already archived.'
        : null

  return {
    canEdit:
      typeof template.can_edit === 'boolean'
        ? template.can_edit
        : template.status !== 'assigned' && template.status !== 'archived',
    canArchive:
      typeof template.can_archive === 'boolean'
        ? template.can_archive
        : template.status !== 'assigned' && template.status !== 'archived',
    editLockMessage: template.edit_lock_message ?? fallbackEditLockMessage,
    archiveLockMessage: template.archive_lock_message ?? fallbackArchiveLockMessage,
  }
}

function getTemplateApiErrorMessage(error: unknown): { code?: string; message?: string } {
  if (!isAxiosError<{ error?: { code?: string; message?: string } }>(error)) {
    return {}
  }
  return {
    code: error.response?.data?.error?.code,
    message: error.response?.data?.error?.message,
  }
}

export default function TemplatesPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const location = useRouterState({ select: (state) => state.location })
  const searchState = location.search as TemplateFiltersSearch
  const legacyStatusFilter = resolveTemplateStatusFilter(searchState.templateStatus)
  const legacySearchTerm =
    typeof searchState.templateSearch === 'string' ? searchState.templateSearch : ''
  const sourceView = typeof searchState.view === 'string' ? searchState.view : 'evaluation_form'
  const templateMode =
    searchState.templateMode === 'create' ||
    searchState.templateMode === 'edit' ||
    searchState.templateMode === 'import'
      ? searchState.templateMode
      : undefined
  const templateIdParam =
    templateMode === 'edit' &&
    (typeof searchState.templateId === 'string' || typeof searchState.templateId === 'number')
      ? Number(searchState.templateId)
      : null
  const editingTemplateId =
    templateMode === 'edit' && Number.isFinite(templateIdParam) ? (templateIdParam as number) : null
  const isWizard = Boolean(templateMode)

  const [previewTemplateId, setPreviewTemplateId] = useState<number | null>(null)
  const [archiveTemplateId, setArchiveTemplateId] = useState<number | null>(null)
  const [unarchiveTemplateId, setUnarchiveTemplateId] = useState<number | null>(null)
  const [exportingTemplateId, setExportingTemplateId] = useState<number | null>(null)
  const [lastSubmittedTemplate, setLastSubmittedTemplate] = useState<TemplateDetail | null>(null)
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<number[]>([])
  const [bulkArchiveOpen, setBulkArchiveOpen] = useState(false)
  const [bulkArchiveInput, setBulkArchiveInput] = useState('')
  const [bulkArchivePhrase, setBulkArchivePhrase] = useState('')
  const [isBulkPhraseLoading, setIsBulkPhraseLoading] = useState(false)
  const [bulkPhraseError, setBulkPhraseError] = useState<string | null>(null)
  const [bulkArchiveAcknowledged, setBulkArchiveAcknowledged] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [uiPageSize, setUiPageSize] = useState(5)
  const [statusFilter, setStatusFilter] = useState<TemplateStatusFilter>(legacyStatusFilter)
  const [roleFilter, setRoleFilter] = useState<TemplateRoleFilter>('all')
  const [searchInput, setSearchInput] = useState(legacySearchTerm)
  const [selectedTemplateMeta, setSelectedTemplateMeta] = useState<
    Record<
      number,
      {
        name: string
        code: string
        status: TemplateSummary['status']
        canArchive: boolean
        archiveLockMessage: string | null
      }
    >
  >({})
  const phraseRequestIdRef = useRef(0)
  const hasHandledLegacyFiltersRef = useRef(false)
  const [optimisticKpisHidden, setOptimisticKpisHidden] = useState<boolean | null>(null)
  const debouncedSearchInput = useDebouncedValue(searchInput, 300)
  const searchTerm = debouncedSearchInput.trim()

  const { data: preferences } = useQuery<UserPreferences>({
    queryKey: ['users', 'preferences'],
    queryFn: getMyPreferences,
  })

  const saveKpiVisibilityPreference = useMutation({
    mutationFn: async (hidden: boolean) => {
      const latestPreferences =
        queryClient.getQueryData<UserPreferences>(['users', 'preferences']) ?? preferences
      const adminGroupState = buildAdminGroupStateWithKpiVisibility(
        latestPreferences?.admin_group_state ?? null,
        hidden,
      )
      return updateMyPreferences({ admin_group_state: adminGroupState })
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['users', 'preferences'], updated)
      setOptimisticKpisHidden(null)
    },
    onError: () => {
      setOptimisticKpisHidden(null)
      toast.error('Unable to save KPI visibility preference. Please try again.')
    },
  })

  const templatesKpisHidden = useMemo(
    () => optimisticKpisHidden ?? readTemplatesKpisHidden(preferences),
    [optimisticKpisHidden, preferences],
  )

  const queryParams = useMemo(
    () => ({
      status: statusFilter,
      intended_evaluator: roleFilter === 'all' ? undefined : roleFilter,
      search: searchTerm.trim() || undefined,
      page: currentPage,
      page_size: uiPageSize,
    }),
    [currentPage, roleFilter, searchTerm, statusFilter, uiPageSize],
  )

  const {
    templatesQuery,
    archiveTemplate,
    unarchiveTemplate,
    createTemplate,
    updateTemplate,
    isSaving,
    isArchiving,
    isUnarchiving,
    exportBatch,
    archiveBatch,
    isBatchExporting,
    isBatchArchiving,
    unarchiveBatch,
    isBatchUnarchiving,
  } = useEvaluationTemplates(queryParams)
  const importMutations = useTemplateImportMutations()
  const exportMutation = useTemplateExportMutation()
  const previewDetail = useTemplateDetail(isWizard ? null : previewTemplateId)
  const archiveDetail = useTemplateDetail(isWizard ? null : archiveTemplateId)
  const unarchiveDetail = useTemplateDetail(isWizard ? null : unarchiveTemplateId)

  const templateData = templatesQuery.data?.data
  const templates = useMemo(() => templateData ?? [], [templateData])
  const templateSummary = useMemo<TemplateKpiSummary>(() => {
    if (templatesQuery.data?.summary) {
      return templatesQuery.data.summary
    }

    const fallback = defaultTemplateKpiSummary()
    for (const template of templates) {
      fallback.total += 1
      if (template.status === 'draft') fallback.draft += 1
      if (template.status === 'active') fallback.active += 1
      if (template.status === 'assigned') fallback.assigned += 1
      if (template.status === 'archived') fallback.archived += 1
    }
    return fallback
  }, [templates, templatesQuery.data?.summary])
  const paginationMeta = templatesQuery.data?.pagination
  const totalItems = paginationMeta?.total_items ?? templates.length
  const totalPages = Math.max(paginationMeta?.total_pages ?? 0, 0)
  const safePage = totalPages > 0 ? Math.min(Math.max(1, currentPage), totalPages) : 1
  const pagedTemplates = templates
  const pageTemplateIds = useMemo(() => templates.map((template) => template.id), [templates])
  const showInitialTemplatesLoading = templatesQuery.isLoading && !templatesQuery.data
  const showTemplatesUpdating = useDelayedFlag(
    templatesQuery.isFetching && Boolean(templatesQuery.data),
    250,
  )

  useEffect(() => {
    if (currentPage !== safePage) {
      setCurrentPage(safePage)
    }
  }, [currentPage, safePage])

  useEffect(() => {
    setCurrentPage(1)
    setSelectedTemplateIds([])
    setSelectedTemplateMeta({})
  }, [roleFilter, statusFilter, searchTerm])

  useEffect(() => {
    setSelectedTemplateMeta((prev) => {
      if (templates.length === 0) return prev
      const next = { ...prev }
      for (const template of templates) {
        if (selectedTemplateIds.includes(template.id)) {
          const actionState = getTemplateActionState(template)
          next[template.id] = {
            name: template.name,
            code: template.code,
            status: template.status,
            canArchive: actionState.canArchive,
            archiveLockMessage: actionState.archiveLockMessage,
          }
        }
      }
      return next
    })
  }, [selectedTemplateIds, templates])
  const hasSelection = selectedTemplateIds.length > 0
  const requiresBulkAcknowledgement = selectedTemplateIds.length > 1
  const selectedTemplatesDetails = useMemo(() => {
    const list = selectedTemplateIds.map((id) => ({
      id,
      name: selectedTemplateMeta[id]?.name ?? `Template #${id}`,
      code: selectedTemplateMeta[id]?.code ?? String(id),
      status: selectedTemplateMeta[id]?.status,
      canArchive: selectedTemplateMeta[id]?.canArchive ?? false,
      archiveLockMessage: selectedTemplateMeta[id]?.archiveLockMessage ?? null,
    }))
    return list.sort((a, b) => a.name.localeCompare(b.name))
  }, [selectedTemplateIds, selectedTemplateMeta])
  const hasArchivedSelection = selectedTemplatesDetails.some(
    (template) => template.status === 'archived',
  )
  const nonArchivableSelection = selectedTemplatesDetails.filter((template) => !template.canArchive)
  const bulkArchiveDisabledReason =
    nonArchivableSelection.length === 0
      ? null
      : nonArchivableSelection.length === 1
        ? (nonArchivableSelection[0]?.archiveLockMessage ?? 'This template cannot be archived yet.')
        : `${nonArchivableSelection.length} selected templates can’t be archived right now.`
  const multipleSelectionActive = selectedTemplateIds.length > 1
  const openTemplatePreview = useCallback(
    (templateId: number) => {
      if (multipleSelectionActive) {
        return
      }
      setPreviewTemplateId(templateId)
    },
    [multipleSelectionActive],
  )
  const loadBulkArchivePhrase = useCallback(async () => {
    if (!hasSelection) {
      setBulkArchivePhrase('')
      setBulkPhraseError(null)
      setIsBulkPhraseLoading(false)
      return
    }
    if (bulkArchiveDisabledReason) {
      setBulkArchivePhrase('')
      setBulkPhraseError(null)
      setIsBulkPhraseLoading(false)
      return
    }
    const requestId = ++phraseRequestIdRef.current
    setIsBulkPhraseLoading(true)
    setBulkPhraseError(null)
    try {
      const phrase = await fetchBatchArchivePhrase(selectedTemplateIds)
      if (phraseRequestIdRef.current !== requestId) return
      setBulkArchivePhrase(phrase)
      setBulkArchiveInput('')
    } catch {
      if (phraseRequestIdRef.current !== requestId) return
      setBulkPhraseError('Unable to load the confirmation phrase. Please try again.')
      setBulkArchivePhrase('')
    } finally {
      if (phraseRequestIdRef.current === requestId) {
        setIsBulkPhraseLoading(false)
      }
    }
  }, [bulkArchiveDisabledReason, hasSelection, selectedTemplateIds])
  const isBulkArchiveActionDisabled =
    !hasSelection ||
    Boolean(bulkArchiveDisabledReason) ||
    !bulkArchivePhrase ||
    bulkArchiveInput.trim() !== bulkArchivePhrase ||
    isBatchArchiving ||
    isBulkPhraseLoading ||
    Boolean(bulkPhraseError) ||
    (requiresBulkAcknowledgement && !bulkArchiveAcknowledged)
  useEffect(() => {
    if (!hasSelection && bulkArchiveOpen) {
      setBulkArchiveOpen(false)
      setBulkArchiveInput('')
      setBulkArchivePhrase('')
      setBulkPhraseError(null)
      setBulkArchiveAcknowledged(false)
    }
  }, [hasSelection, bulkArchiveOpen])

  useEffect(() => {
    if (hasHandledLegacyFiltersRef.current) {
      return
    }
    hasHandledLegacyFiltersRef.current = true
    setStatusFilter(legacyStatusFilter)
    setSearchInput(legacySearchTerm)

    if (
      typeof searchState.templateStatus === 'undefined' &&
      typeof searchState.templateSearch === 'undefined'
    ) {
      return
    }

    void router.navigate({
      to: location.pathname,
      search: (prev: TemplateFiltersSearch) => {
        const next = { ...prev }
        next.view = sourceView
        delete next.templateStatus
        delete next.templateSearch
        if (!next.templateMode) delete next.templateMode
        if (!next.templateId) delete next.templateId
        return next
      },
      replace: true,
    } as unknown as {
      to: string
      search: (prev: TemplateFiltersSearch) => TemplateFiltersSearch
      replace?: boolean
    })
  }, [
    legacySearchTerm,
    legacyStatusFilter,
    location.pathname,
    router,
    searchState.templateSearch,
    searchState.templateStatus,
    sourceView,
  ])

  useEffect(() => {
    void loadBulkArchivePhrase()
  }, [loadBulkArchivePhrase])

  useEffect(() => {
    if (!requiresBulkAcknowledgement) {
      setBulkArchiveAcknowledged(true)
      return
    }
    setBulkArchiveAcknowledged(false)
  }, [requiresBulkAcknowledgement])

  const setRouteSearch = useCallback(
    (
      updater: (prev: TemplateFiltersSearch) => TemplateFiltersSearch,
      options?: { replace?: boolean },
    ) => {
      void router.navigate({
        to: location.pathname,
        search: (prev: TemplateFiltersSearch) => {
          const next = updater(prev)
          next.view = sourceView
          delete next.templateSearch
          delete next.templateStatus
          if (!next.templateMode) delete next.templateMode
          if (!next.templateId) delete next.templateId
          return next
        },
        replace: options?.replace ?? false,
      } as unknown as {
        to: string
        search: (prev: TemplateFiltersSearch) => TemplateFiltersSearch
        replace?: boolean
      })
    },
    [router, location.pathname, sourceView],
  )

  function handleStatusChange(nextStatus: TemplateStatusFilter) {
    setCurrentPage(1)
    setStatusFilter(nextStatus)
  }

  function handleRoleChange(nextRole: TemplateRoleFilter) {
    setCurrentPage(1)
    setRoleFilter(nextRole)
  }

  function resetTemplateFilters() {
    setCurrentPage(1)
    setSearchInput('')
    setStatusFilter('all')
    setRoleFilter('all')
  }

  const hasActiveTemplateFilters =
    statusFilter !== 'all' || roleFilter !== 'all' || searchInput.trim().length > 0
  const showTemplateResetButton =
    [STATUS_TABS.length > 0, ROLE_FILTER_OPTIONS.length > 0].filter(Boolean).length > 1

  const handleKpiVisibilityChange = useCallback(
    (hidden: boolean) => {
      setOptimisticKpisHidden(hidden)
      saveKpiVisibilityPreference.mutate(hidden)
    },
    [saveKpiVisibilityPreference],
  )

  const allVisibleSelected =
    pageTemplateIds.length > 0 && pageTemplateIds.every((id) => selectedTemplateIds.includes(id))
  const someVisibleSelected =
    pageTemplateIds.some((id) => selectedTemplateIds.includes(id)) && !allVisibleSelected

  const toggleSelectAllVisible = (checked: boolean) => {
    if (checked) {
      setSelectedTemplateIds((prev) => Array.from(new Set([...prev, ...pageTemplateIds])))
      setSelectedTemplateMeta((prev) => {
        const next = { ...prev }
        for (const template of pagedTemplates) {
          const actionState = getTemplateActionState(template)
          next[template.id] = {
            name: template.name,
            code: template.code,
            status: template.status,
            canArchive: actionState.canArchive,
            archiveLockMessage: actionState.archiveLockMessage,
          }
        }
        return next
      })
    } else {
      setSelectedTemplateIds((prev) => prev.filter((id) => !pageTemplateIds.includes(id)))
      setSelectedTemplateMeta((prev) => {
        const next = { ...prev }
        for (const id of pageTemplateIds) {
          delete next[id]
        }
        return next
      })
    }
  }

  const toggleSelectOne = (templateId: number, checked: boolean) => {
    if (checked) {
      setSelectedTemplateIds((prev) => (prev.includes(templateId) ? prev : [...prev, templateId]))
      const template = templates.find((item) => item.id === templateId)
      if (template) {
        const actionState = getTemplateActionState(template)
        setSelectedTemplateMeta((prev) => ({
          ...prev,
          [templateId]: {
            name: template.name,
            code: template.code,
            status: template.status,
            canArchive: actionState.canArchive,
            archiveLockMessage: actionState.archiveLockMessage,
          },
        }))
      }
    } else {
      setSelectedTemplateIds((prev) => prev.filter((id) => id !== templateId))
      setSelectedTemplateMeta((prev) => {
        const next = { ...prev }
        delete next[templateId]
        return next
      })
    }
  }

  function openCreateWizard() {
    setRouteSearch((prev) => ({
      ...prev,
      templateMode: 'create',
      templateId: undefined,
    }))
  }

  function openImportWizard() {
    setRouteSearch((prev) => ({
      ...prev,
      templateMode: 'import',
      templateId: undefined,
    }))
  }

  function openEditWizard(templateId: number) {
    setRouteSearch((prev) => ({
      ...prev,
      templateMode: 'edit',
      templateId: String(templateId),
    }))
  }

  function closeWizard(replace = true) {
    setRouteSearch(
      (prev) => ({
        ...prev,
        templateMode: undefined,
        templateId: undefined,
      }),
      { replace },
    )
  }

  function openAssignmentUsage(templateId: number) {
    void router.navigate({
      to: location.pathname,
      search: (prev: TemplateFiltersSearch) => ({
        ...prev,
        view: 'evaluation_assignment',
        assignmentTemplateId: String(templateId),
        assignmentPage: '1',
      }),
    } as unknown as {
      to: string
      search: (prev: TemplateFiltersSearch) => TemplateFiltersSearch
    })
  }

  async function handleWizardSubmit(payload: TemplateUpsertPayload) {
    let detail: TemplateDetail
    if (templateMode === 'edit') {
      if (!editingTemplateId) {
        throw new Error('Template ID missing for edit mode')
      }
      detail = await updateTemplate({ templateId: editingTemplateId, payload })
    } else if (templateMode === 'import') {
      detail = await importMutations.importConfirm(payload)
    } else {
      detail = await createTemplate(payload)
    }
    setLastSubmittedTemplate(detail)
    if (payload.intent === 'activate' && detail.status !== 'active') {
      return detail
    }
    return detail
  }

  async function handleExport(
    template: TemplateSummary | TemplateDetail,
    format?: TemplateExportFormat,
  ) {
    setExportingTemplateId(template.id)
    try {
      const { blob, filename } = await exportMutation.mutateAsync({
        templateId: template.id,
        format,
        templateName: template.name,
        templateCode: template.code,
      })
      triggerBlobDownload(blob, filename)
    } finally {
      setExportingTemplateId(null)
    }
  }

  async function handleBulkExport(format: TemplateExportFormat) {
    if (!hasSelection) return
    const { blob, filename } = await exportBatch({
      template_ids: selectedTemplateIds,
      format,
    })
    triggerBlobDownload(blob, filename)
  }

  function handleWizardCancel() {
    setLastSubmittedTemplate(null)
    closeWizard(true)
  }

  async function handleArchiveConfirm(templateId: number, phrase: string) {
    try {
      await archiveTemplate({ templateId, confirmationPhrase: phrase })
      setArchiveTemplateId(null)
    } catch (error) {
      const { code, message } = getTemplateApiErrorMessage(error)
      if (code === 'TEMPLATE_LOCKED' && message) {
        toast.error(message)
      } else {
        toast.error('Unable to archive the template. Please try again.')
      }
      throw error
    }
  }

  async function handleBulkArchiveConfirm() {
    if (
      !hasSelection ||
      !bulkArchivePhrase ||
      (requiresBulkAcknowledgement && !bulkArchiveAcknowledged)
    ) {
      return
    }
    try {
      const result = await archiveBatch({
        template_ids: selectedTemplateIds,
        confirmation_phrase: bulkArchivePhrase,
      })
      setSelectedTemplateIds((prev) => prev.filter((id) => !result.archived.includes(id)))
      setBulkArchiveInput('')
      setBulkArchiveOpen(false)
      setBulkArchiveAcknowledged(false)
    } catch (error) {
      const { message } = getTemplateApiErrorMessage(error)
      toast.error(message || 'Unable to archive the selected templates. Please try again.')
    }
  }

  async function handleBulkUnarchive() {
    const targetIds = selectedTemplatesDetails
      .filter((template) => template.status === 'archived')
      .map((template) => template.id)
    if (targetIds.length === 0) return
    try {
      const result = await unarchiveBatch({ template_ids: targetIds })
      if (result.unarchived.length > 0) {
        setSelectedTemplateIds((prev) => prev.filter((id) => !result.unarchived.includes(id)))
      }
      if (result.failed.length > 0) {
        toast.error('Unable to unarchive some templates.', {
          description: result.failed.map((item) => item.reason).join(' '),
        })
      }
    } catch {
      toast.error('Bulk unarchive failed. Please try again.')
    }
  }

  async function handleUnarchiveConfirm(templateId: number) {
    await unarchiveTemplate({ templateId })
    setUnarchiveTemplateId(null)
  }

  if (isWizard && templateMode) {
    return (
      <TemplateWizardPage
        mode={templateMode}
        templateId={templateMode === 'edit' ? editingTemplateId : null}
        isSubmitting={templateMode === 'import' ? importMutations.isImporting : isSaving}
        isImporting={templateMode === 'import' ? importMutations.isImporting : false}
        onSubmit={handleWizardSubmit}
        onImportPreview={templateMode === 'import' ? importMutations.importPreview : undefined}
        onImportAnalyze={templateMode === 'import' ? importMutations.importAnalyze : undefined}
        onImportMetadata={templateMode === 'import' ? importMutations.importMetadata : undefined}
        onDownloadExample={
          templateMode === 'import'
            ? (format) => importMutations.downloadExample({ format })
            : undefined
        }
        isDownloadingExample={
          templateMode === 'import' ? importMutations.isDownloadingExample : false
        }
        onCancel={handleWizardCancel}
        lastSubmittedTemplate={lastSubmittedTemplate}
      />
    )
  }

  return (
    <section className="space-y-6">
      <PageSectionIntro
        eyebrow="Evaluation Management"
        title="Evaluation Form"
        description="Create reusable evaluation templates for different evaluator roles."
        actions={
          <>
            <Button variant="outline" onClick={openImportWizard}>
              Import Form
            </Button>
            <Button onClick={openCreateWizard}>Create Template</Button>
            {!templatesKpisHidden ? (
              <KpiVisibilityToggleButton
                hidden={templatesKpisHidden}
                isPending={saveKpiVisibilityPreference.isPending}
                onToggle={handleKpiVisibilityChange}
                className="h-8 px-3"
                variant="ghost"
              />
            ) : null}
          </>
        }
      >
        {templatesKpisHidden ? (
          <KpiHiddenInlineNotice
            onShow={() => handleKpiVisibilityChange(false)}
            isPending={saveKpiVisibilityPreference.isPending}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-5">
            <KpiCard
              label="Total Templates"
              value={templateSummary.total}
              icon={<FileText className="h-4 w-4" aria-hidden />}
              accentClass="bg-violet-500/45"
              iconClass="bg-violet-500/15 text-violet-700"
              onClick={() => handleStatusChange('all')}
              ariaLabel="Filter templates by all statuses"
            />
            <KpiCard
              label="Draft"
              value={templateSummary.draft}
              icon={<Pencil className="h-4 w-4" aria-hidden />}
              accentClass="bg-amber-500/50"
              iconClass="bg-amber-500/15 text-amber-700"
              onClick={() => handleStatusChange('draft')}
              ariaLabel="Filter templates by draft status"
            />
            <KpiCard
              label="Active"
              value={templateSummary.active}
              icon={<Eye className="h-4 w-4" aria-hidden />}
              accentClass="bg-emerald-500/50"
              iconClass="bg-emerald-500/15 text-emerald-700"
              onClick={() => handleStatusChange('active')}
              ariaLabel="Filter templates by active status"
            />
            <KpiCard
              label="Assigned"
              value={templateSummary.assigned}
              icon={<RotateCcw className="h-4 w-4" aria-hidden />}
              accentClass="bg-blue-500/45"
              iconClass="bg-blue-500/15 text-blue-700"
              onClick={() => handleStatusChange('assigned')}
              ariaLabel="Filter templates by assigned status"
            />
            <KpiCard
              label="Archived"
              value={templateSummary.archived}
              icon={<Archive className="h-4 w-4" aria-hidden />}
              accentClass="bg-slate-500/50"
              iconClass="bg-slate-500/15 text-slate-700"
              onClick={() => handleStatusChange('archived')}
              ariaLabel="Filter templates by archived status"
            />
          </div>
        )}
      </PageSectionIntro>

      <FiltersToolbar
        search={
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search templates"
              className="h-11 bg-background pl-10"
            />
          </div>
        }
        filtersClassName="justify-start lg:justify-end"
        filters={
          <>
            <div className="w-full sm:w-[220px]">
              <StatusFilterDropdown
                value={statusFilter}
                options={STATUS_TABS}
                allValue="all"
                onValueChange={handleStatusChange}
                triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                matchTriggerWidth
              />
            </div>
            <div className="w-full sm:w-[220px]">
              <StatusFilterDropdown
                value={roleFilter}
                options={ROLE_FILTER_OPTIONS}
                allValue="all"
                onValueChange={handleRoleChange}
                triggerPlaceholder="Filter by Role"
                allOptionLabel="All roles"
                ariaLabel="Filter by Role"
                triggerClassName="h-11 w-full rounded-lg bg-background px-3.5"
                matchTriggerWidth
              />
            </div>
            {showTemplateResetButton ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-11 w-11 shrink-0"
                    onClick={resetTemplateFilters}
                    disabled={!hasActiveTemplateFilters}
                    aria-label="Reset Filters"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>
                  Reset Filters
                </TooltipContent>
              </Tooltip>
            ) : null}
          </>
        }
      />

      {hasSelection ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3">
          <div>
            <p className="text-sm font-medium">
              Selected {selectedTemplateIds.length} template
              {selectedTemplateIds.length === 1 ? '' : 's'}
            </p>
            <p className="text-sm leading-5 text-muted-foreground">
              Bulk actions apply to export, archive, and unarchive. Deselect to preview or edit a
              single template.
            </p>
            {bulkArchiveDisabledReason ? (
              <p className="mt-1 text-sm leading-5 text-muted-foreground">
                {bulkArchiveDisabledReason}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" disabled={isBatchExporting}>
                  {isBatchExporting ? 'Exporting…' : 'Bulk Export'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {EXPORT_FORMATS.map((fmt) => (
                  <DropdownMenuItem
                    key={fmt}
                    onClick={() => handleBulkExport(fmt)}
                    disabled={isBatchExporting}
                  >
                    Export As {fmt.toUpperCase()}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {hasArchivedSelection ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBatchUnarchiving}
                onClick={handleBulkUnarchive}
              >
                {isBatchUnarchiving ? 'Unarchiving…' : 'Bulk Unarchive'}
              </Button>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={isBatchArchiving || Boolean(bulkArchiveDisabledReason)}
                    onClick={() => setBulkArchiveOpen(true)}
                  >
                    {isBatchArchiving ? 'Archiving…' : 'Bulk Archive'}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={6}>
                {bulkArchiveDisabledReason ?? 'Archive the current selection'}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-border">
        {showInitialTemplatesLoading ? (
          <div className="space-y-3 p-4" aria-hidden="true">
            {Array.from({ length: 7 }).map((_, index) => (
              <div
                key={`templates-skeleton-row-${index}`}
                className="grid grid-cols-12 items-center gap-3"
              >
                <Skeleton className="col-span-4 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
              </div>
            ))}
            <span className="sr-only">Loading evaluation templates</span>
          </div>
        ) : templates.length === 0 ? (
          <PageTableStateCard pageSize={paginationMeta?.page_size ?? uiPageSize}>
            <OperationalDataEmptyState
              title={
                hasActiveTemplateFilters
                  ? 'No evaluation templates match current filters'
                  : 'No evaluation templates yet'
              }
              description={
                hasActiveTemplateFilters
                  ? 'Clear search or filters to review more templates.'
                  : 'Create an evaluation template to start assignment planning and imports.'
              }
              icon={<FileText className="size-5" aria-hidden="true" />}
              actionLabel={hasActiveTemplateFilters ? 'Clear filters' : 'Create Template'}
              actionVariant={hasActiveTemplateFilters ? 'outline' : 'default'}
              onAction={hasActiveTemplateFilters ? resetTemplateFilters : openCreateWizard}
            />
          </PageTableStateCard>
        ) : (
          <>
            <div className="divide-y sm:hidden">
              {pagedTemplates.map((template) => {
                const actionState = getTemplateActionState(template)

                return (
                  <div key={template.id} className="space-y-3 px-4 py-4 text-sm">
                    <div>
                      <p className="font-medium">{template.name}</p>
                      <p className="text-xs leading-5 text-muted-foreground">
                        Code: {template.code}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs leading-5 text-muted-foreground">
                          {formatTemplateUsageLabel(template)}
                        </span>
                        <span className="text-xs leading-5 text-muted-foreground">
                          Likert: {formatLikertScale(template.likert_scale)} • v{template.version}
                        </span>
                        {(template.assigned_counts?.active ?? 0) +
                          (template.assigned_counts?.scheduled ?? 0) >
                        0 ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto px-0 text-sm font-medium"
                            onClick={() => openAssignmentUsage(template.id)}
                          >
                            Open in Assignment
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <dl className="space-y-1 text-xs leading-5">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Intended</dt>
                        <dd>{formatIntendedEvaluator(template.intended_evaluator)}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Status</dt>
                        <dd>
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 capitalize',
                              getStatusBadgeClass(template.status),
                            )}
                          >
                            {template.status}
                          </span>
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Updated</dt>
                        <dd>{formatUpdatedDate(template.updated_at)}</dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openTemplatePreview(template.id)}
                        disabled={multipleSelectionActive}
                      >
                        Preview
                      </Button>
                      {template.status === 'archived' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setUnarchiveTemplateId(template.id)}
                          disabled={multipleSelectionActive}
                        >
                          Unarchive
                        </Button>
                      ) : (
                        <>
                          <TemplateTextActionButton
                            label="Edit"
                            onClick={() => openEditWizard(template.id)}
                            disabled={multipleSelectionActive}
                            disabledReason={
                              !actionState.canEdit ? actionState.editLockMessage : null
                            }
                          />
                          <TemplateTextActionButton
                            label="Archive"
                            onClick={() => setArchiveTemplateId(template.id)}
                            disabled={multipleSelectionActive}
                            disabledReason={
                              !actionState.canArchive ? actionState.archiveLockMessage : null
                            }
                            className="text-destructive"
                          />
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <Table className="hidden table-fixed sm:table" aria-label="Evaluation form templates">
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="w-[5%] px-4 py-3 text-center">
                    <Checkbox
                      aria-label="Select all templates"
                      checked={allVisibleSelected}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate = someVisibleSelected
                        }
                      }}
                      onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                      disabled={pagedTemplates.length === 0}
                      className="align-middle"
                    />
                  </TableHead>
                  <TableHead className="w-[24%] px-4 py-3">Template Name</TableHead>
                  <TableHead className="w-[14%] px-4 py-3 text-center">
                    Intended Evaluator
                  </TableHead>
                  <TableHead className="w-[11%] px-4 py-3 text-center">Likert Scale</TableHead>
                  <TableHead className="w-[10%] px-4 py-3 text-center">Status</TableHead>
                  <TableHead className="w-[8%] px-4 py-3 text-center">Version</TableHead>
                  <TableHead className="w-[14%] px-4 py-3 text-right">Last Updated</TableHead>
                  <TableHead className="w-[14%] px-4 py-3 text-center">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedTemplates.map((template) => {
                  const actionState = getTemplateActionState(template)

                  return (
                    <TableRow
                      key={`desktop-${template.id}`}
                      data-state={
                        selectedTemplateIds.includes(template.id) ? 'selected' : undefined
                      }
                    >
                      <TableCell className="w-[5%] px-4 py-3 text-center align-middle">
                        <Checkbox
                          aria-label={`Select ${template.name}`}
                          checked={selectedTemplateIds.includes(template.id)}
                          onChange={(event) => toggleSelectOne(template.id, event.target.checked)}
                        />
                      </TableCell>
                      <TableCell className="w-[24%] px-4 py-3 align-middle">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{template.name}</p>
                          <p className="truncate text-xs leading-5 text-muted-foreground">
                            Code: {template.code}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="text-xs leading-5 text-muted-foreground">
                              {formatTemplateUsageLabel(template)}
                            </span>
                            {(template.assigned_counts?.active ?? 0) +
                              (template.assigned_counts?.scheduled ?? 0) >
                            0 ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-auto px-0 text-sm font-medium"
                                onClick={() => openAssignmentUsage(template.id)}
                              >
                                Open in Assignment
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="w-[15%] px-4 py-3 text-center align-middle">
                        {formatIntendedEvaluator(template.intended_evaluator)}
                      </TableCell>
                      <TableCell className="w-[11%] px-4 py-3 text-center align-middle">
                        {formatLikertScale(template.likert_scale)}
                      </TableCell>
                      <TableCell className="w-[10%] px-4 py-3 text-center align-middle">
                        <div className="flex justify-center">
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 capitalize',
                              getStatusBadgeClass(template.status),
                            )}
                          >
                            {template.status}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="w-[8%] px-4 py-3 text-center text-sm text-muted-foreground whitespace-nowrap">
                        v{template.version}
                      </TableCell>
                      <TableCell className="w-[14%] px-4 py-3 text-right text-sm text-muted-foreground whitespace-nowrap">
                        {formatUpdatedDate(template.updated_at)}
                      </TableCell>
                      <TableCell className="w-[14%] px-4 py-3 text-center align-middle">
                        <div className="flex items-center justify-center gap-1.5">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 text-muted-foreground hover:text-primary"
                                aria-label={`Preview ${template.name}`}
                                onClick={() => openTemplatePreview(template.id)}
                                disabled={multipleSelectionActive}
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top" sideOffset={6}>
                              Preview
                            </TooltipContent>
                          </Tooltip>
                          {template.status === 'archived' ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8 text-muted-foreground hover:text-primary"
                                  aria-label={`Unarchive ${template.name}`}
                                  onClick={() => setUnarchiveTemplateId(template.id)}
                                  disabled={multipleSelectionActive}
                                >
                                  <RotateCcw className="size-4" aria-hidden="true" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top" sideOffset={6}>
                                Unarchive
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <>
                              <TemplateIconActionButton
                                label={`Edit ${template.name}`}
                                tooltipLabel="Edit"
                                onClick={() => openEditWizard(template.id)}
                                icon={<Pencil className="size-4" aria-hidden="true" />}
                                disabled={multipleSelectionActive}
                                disabledReason={
                                  !actionState.canEdit ? actionState.editLockMessage : null
                                }
                              />
                              <TemplateIconActionButton
                                label={`Archive ${template.name}`}
                                tooltipLabel="Archive"
                                onClick={() => setArchiveTemplateId(template.id)}
                                icon={<Archive className="size-4" aria-hidden="true" />}
                                disabled={multipleSelectionActive}
                                disabledReason={
                                  !actionState.canArchive ? actionState.archiveLockMessage : null
                                }
                                destructive
                              />
                              <RowActionsMenu
                                template={template}
                                onExport={handleExport}
                                exportingTemplateId={exportingTemplateId}
                                isMutatingExport={exportMutation.isPending}
                                disabled={multipleSelectionActive}
                              />
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
                {PageTableFillerRows({
                  colSpan: 8,
                  rowCount: pagedTemplates.length,
                  pageSize: paginationMeta?.page_size ?? uiPageSize,
                })}
              </TableBody>
            </Table>

            {shouldRenderTablePagination({
              page: safePage,
              pageSize: paginationMeta?.page_size ?? uiPageSize,
              totalItems,
              totalPages,
            }) ? (
              <div className="border-t border-border px-4 py-3">
                <TablePagination
                  pagination={{
                    page: safePage,
                    pageSize: paginationMeta?.page_size ?? uiPageSize,
                    totalItems,
                    totalPages,
                  }}
                  onPageChange={setCurrentPage}
                  onPageSizeChange={(nextPageSize) => {
                    setUiPageSize(nextPageSize)
                    setCurrentPage(1)
                  }}
                  pageSizeOptions={TEMPLATE_PAGE_SIZE_OPTIONS}
                  isUpdating={showTemplatesUpdating}
                />
              </div>
            ) : null}
          </>
        )}
      </div>
      <TemplatePreviewAndArchive
        previewTemplate={previewDetail.data ?? null}
        archiveTemplate={archiveDetail.data ?? null}
        unarchiveTemplate={unarchiveDetail.data ?? null}
        previewOpen={previewTemplateId !== null}
        archiveOpen={archiveTemplateId !== null}
        unarchiveOpen={unarchiveTemplateId !== null}
        isArchiving={isArchiving}
        isUnarchiving={isUnarchiving}
        onClosePreview={() => setPreviewTemplateId(null)}
        onCloseArchive={() => setArchiveTemplateId(null)}
        onCloseUnarchive={() => setUnarchiveTemplateId(null)}
        onConfirmArchive={handleArchiveConfirm}
        onConfirmUnarchive={handleUnarchiveConfirm}
      />
      <Dialog
        open={bulkArchiveOpen}
        onOpenChange={(open) => {
          setBulkArchiveOpen(open)
          if (!open) {
            setBulkArchiveInput('')
            setBulkArchiveAcknowledged(!requiresBulkAcknowledgement)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive selected templates</DialogTitle>
            <DialogDescription>
              {bulkArchivePhrase ? (
                <>
                  Type <span className="font-semibold text-foreground">{bulkArchivePhrase}</span> to
                  confirm archiving {selectedTemplateIds.length} template
                  {selectedTemplateIds.length === 1 ? '' : 's'}.
                </>
              ) : isBulkPhraseLoading ? (
                'Loading the confirmation phrase…'
              ) : (
                'Unable to load the confirmation phrase right now. Close this dialog and try again.'
              )}
            </DialogDescription>
          </DialogHeader>
          {requiresBulkAcknowledgement && selectedTemplatesDetails.length > 0 ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="font-medium">You are about to archive:</p>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {selectedTemplatesDetails.map((template) => (
                  <li key={`archive-${template.id}`} className="flex justify-between gap-4">
                    <span className="font-medium text-foreground">{template.name}</span>
                    <span className="text-xs leading-5 text-muted-foreground">{template.code}</span>
                  </li>
                ))}
              </ul>
              <label className="mt-3 flex items-center gap-2">
                <Checkbox
                  checked={bulkArchiveAcknowledged}
                  onChange={(event) => setBulkArchiveAcknowledged(event.target.checked)}
                />
                <span>I reviewed this list and want to archive these templates.</span>
              </label>
            </div>
          ) : null}
          <div className="space-y-2">
            <Input
              value={bulkArchiveInput}
              onChange={(event) => setBulkArchiveInput(event.target.value)}
              placeholder={bulkArchivePhrase || 'Waiting for archive phrase…'}
              disabled={!bulkArchivePhrase || isBulkPhraseLoading || Boolean(bulkPhraseError)}
              autoFocus
            />
            <p className="text-sm leading-5 text-muted-foreground">
              Archives are soft-deleted for a limited time before permanent removal.
            </p>
            {bulkPhraseError ? (
              <div className="flex items-center justify-between text-sm leading-5 text-destructive">
                <span>{bulkPhraseError}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="px-0 text-destructive hover:bg-transparent"
                  onClick={() => {
                    void loadBulkArchivePhrase()
                  }}
                >
                  Try again
                </Button>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkArchiveOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleBulkArchiveConfirm}
              disabled={isBulkArchiveActionDisabled}
            >
              {isBatchArchiving ? 'Archiving…' : 'Archive selected'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

type TemplateIconActionButtonProps = {
  label: string
  tooltipLabel: string
  icon: ReactNode
  onClick: () => void
  disabled?: boolean
  disabledReason?: string | null
  destructive?: boolean
}

function TemplateIconActionButton({
  label,
  tooltipLabel,
  icon,
  onClick,
  disabled = false,
  disabledReason,
  destructive = false,
}: TemplateIconActionButtonProps) {
  const isUnavailable = Boolean(disabledReason)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'size-8',
              destructive
                ? 'text-destructive hover:text-destructive'
                : 'text-muted-foreground hover:text-primary',
              isUnavailable && 'cursor-not-allowed opacity-45 hover:bg-transparent',
            )}
            aria-label={label}
            aria-disabled={isUnavailable ? true : undefined}
            disabled={disabled}
            onClick={(event) => {
              if (disabled || isUnavailable) {
                event.preventDefault()
                return
              }
              onClick()
            }}
          >
            {icon}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {disabledReason ?? tooltipLabel}
      </TooltipContent>
    </Tooltip>
  )
}

type TemplateTextActionButtonProps = {
  label: string
  onClick: () => void
  disabled?: boolean
  disabledReason?: string | null
  className?: string
}

function TemplateTextActionButton({
  label,
  onClick,
  disabled = false,
  disabledReason,
  className,
}: TemplateTextActionButtonProps) {
  const isUnavailable = Boolean(disabledReason)

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              isUnavailable && 'cursor-not-allowed opacity-45 hover:bg-transparent',
              className,
            )}
            aria-disabled={isUnavailable ? true : undefined}
            disabled={disabled}
            onClick={(event) => {
              if (disabled || isUnavailable) {
                event.preventDefault()
                return
              }
              onClick()
            }}
          >
            {label}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {disabledReason ?? label}
      </TooltipContent>
    </Tooltip>
  )
}

type RowActionsMenuProps = {
  template: TemplateSummary
  exportingTemplateId: number | null
  isMutatingExport: boolean
  onExport: (template: TemplateSummary, format: TemplateExportFormat) => void | Promise<void>
  disabled: boolean
}

function RowActionsMenu({
  template,
  exportingTemplateId,
  isMutatingExport,
  onExport,
  disabled,
}: RowActionsMenuProps) {
  const isExportingThisTemplate = exportingTemplateId === template.id
  const disableExport = isMutatingExport || isExportingThisTemplate || disabled

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-8"
          aria-label={`More actions for ${template.name}`}
          aria-busy={isMutatingExport}
          disabled={disableExport}
          title="More"
        >
          <MoreVertical className="size-4" aria-hidden="true" />
          {isExportingThisTemplate ? (
            <span
              aria-hidden="true"
              className="bg-primary absolute -right-0.5 -top-0.5 size-2 rounded-full animate-pulse"
            />
          ) : null}
          <span className="sr-only">
            {disableExport ? 'Processing template actions' : 'Open more template actions'}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={disableExport}>Export Template</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {EXPORT_FORMATS.map((fmt) => (
              <DropdownMenuItem
                key={fmt}
                onClick={() => onExport(template, fmt)}
                disabled={disableExport}
              >
                Export As {fmt.toUpperCase()}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
