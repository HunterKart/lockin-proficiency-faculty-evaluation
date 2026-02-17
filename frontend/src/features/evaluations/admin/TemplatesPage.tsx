import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { ChevronDown, Eye, FileText, MoreVertical, Pencil, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'

import {
  fetchBatchArchivePhrase,
  type TemplateStatusFilter,
  type TemplateSummary,
  type TemplateUpsertPayload,
  type TemplateDetail,
} from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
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
import { cn } from '@/lib/utils'
import { triggerBlobDownload } from '@/features/evaluations/admin/download-utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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
const EXPORT_FORMATS: readonly TemplateExportFormat[] = ['xlsx', 'csv', 'docx', 'pdf']

type TemplateFiltersSearch = {
  view?: string
  templateStatus?: TemplateStatusFilter
  templateSearch?: string
  templateMode?: 'create' | 'edit' | 'import'
  templateId?: string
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

export default function TemplatesPage() {
  const router = useRouter()
  const location = useRouterState({ select: (state) => state.location })
  const searchState = location.search as TemplateFiltersSearch
  const statusFilter = STATUS_TABS.some((tab) => tab.value === searchState.templateStatus)
    ? (searchState.templateStatus as TemplateStatusFilter)
    : 'all'
  const searchTerm =
    typeof searchState.templateSearch === 'string' ? searchState.templateSearch : ''
  const sourceView = typeof searchState.view === 'string' ? searchState.view : 'evaluation_form'
  const templateMode =
    searchState.templateMode === 'create' ||
    searchState.templateMode === 'edit' ||
    searchState.templateMode === 'import'
      ? searchState.templateMode
      : undefined
  const templateIdParam =
    templateMode === 'edit' && typeof searchState.templateId === 'string'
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
  const [selectedTemplateMeta, setSelectedTemplateMeta] = useState<
    Record<number, { name: string; code: string; status: TemplateSummary['status'] }>
  >({})
  const phraseRequestIdRef = useRef(0)

  const uiPageSize = 5
  const queryParams = useMemo(
    () => ({
      status: statusFilter,
      search: searchTerm.trim() || undefined,
      page: 1,
      page_size: 100,
    }),
    [searchTerm, statusFilter],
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
  const paginationMeta = templatesQuery.data?.pagination
  const [searchInput, setSearchInput] = useState(searchTerm)
  const totalItems = paginationMeta?.total_items ?? templates.length
  const safePage = Math.min(Math.max(1, currentPage), Math.max(1, Math.ceil(totalItems / uiPageSize)))
  const pagedTemplates = useMemo(() => {
    const start = (safePage - 1) * uiPageSize
    return templates.slice(start, start + uiPageSize)
  }, [safePage, templates, uiPageSize])
  const pageTemplateIds = useMemo(
    () => pagedTemplates.map((template) => template.id),
    [pagedTemplates],
  )
  const pageCount = Math.max(1, Math.ceil(totalItems / uiPageSize))

  const paginationTokens = useMemo(() => {
    if (pageCount <= 7) {
      return Array.from({ length: pageCount }, (_, idx) => idx + 1)
    }

    const windowPages = new Set<number>([1, 2, pageCount - 1, pageCount])
    for (let page = safePage - 1; page <= safePage + 1; page += 1) {
      if (page > 1 && page < pageCount) {
        windowPages.add(page)
      }
    }

    const pages = Array.from(windowPages).sort((a, b) => a - b)
    const tokens: Array<number | 'ellipsis'> = []
    for (const page of pages) {
      const prev = tokens[tokens.length - 1]
      if (typeof prev === 'number' && page - prev > 1) {
        tokens.push('ellipsis')
      }
      tokens.push(page)
    }
    return tokens
  }, [pageCount, safePage])

  useEffect(() => {
    setCurrentPage(1)
    setSelectedTemplateIds([])
    setSelectedTemplateMeta({})
  }, [statusFilter, searchTerm])

  useEffect(() => {
    setSelectedTemplateMeta((prev) => {
      if (templates.length === 0) return prev
      const next = { ...prev }
      for (const template of templates) {
        if (selectedTemplateIds.includes(template.id)) {
          next[template.id] = { name: template.name, code: template.code, status: template.status }
        }
      }
      return next
    })
  }, [selectedTemplateIds, templates])
  const hasSelection = selectedTemplateIds.length > 0
  const requiresBulkAcknowledgement = selectedTemplateIds.length > 1
  const selectedTemplatesDetails = useMemo(
    () => {
      const list = selectedTemplateIds.map((id) => ({
        id,
        name: selectedTemplateMeta[id]?.name ?? `Template #${id}`,
        code: selectedTemplateMeta[id]?.code ?? String(id),
        status: selectedTemplateMeta[id]?.status,
      }))
      return list.sort((a, b) => a.name.localeCompare(b.name))
    },
    [selectedTemplateIds, selectedTemplateMeta],
  )
  const hasArchivedSelection = selectedTemplatesDetails.some(
    (template) => template.status === 'archived',
  )
  const multipleSelectionActive = selectedTemplateIds.length > 1
  const loadBulkArchivePhrase = useCallback(async () => {
    if (!hasSelection) {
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
  }, [hasSelection, selectedTemplateIds])
  const isBulkArchiveActionDisabled =
    !hasSelection ||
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
    setSearchInput(searchTerm)
  }, [searchTerm])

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

  const setSearch = useCallback(
    (
      updater: (prev: TemplateFiltersSearch) => TemplateFiltersSearch,
      options?: { replace?: boolean },
    ) => {
      void router.navigate({
        to: location.pathname,
        search: (prev: TemplateFiltersSearch) => {
          const next = updater(prev)
          next.view = sourceView
          if (!next.templateSearch) delete next.templateSearch
          if (!next.templateStatus) delete next.templateStatus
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

  const updateFilters = useCallback(
    (partial: Partial<TemplateFiltersSearch>) => {
      setSearch((prev) => ({ ...prev, ...partial }), { replace: true })
    },
    [setSearch],
  )

  function handleStatusChange(nextStatus: TemplateStatusFilter) {
    updateFilters({ templateStatus: nextStatus })
  }

  const handleSearchChange = useCallback(
    (nextValue: string) => {
      updateFilters({ templateSearch: nextValue.length > 0 ? nextValue : undefined })
    },
    [updateFilters],
  )

  useEffect(() => {
    if (searchInput === searchTerm) {
      return
    }
    const timer = window.setTimeout(() => {
      handleSearchChange(searchInput)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput, searchTerm, handleSearchChange])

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
          next[template.id] = { name: template.name, code: template.code, status: template.status }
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
        setSelectedTemplateMeta((prev) => ({
          ...prev,
          [templateId]: { name: template.name, code: template.code, status: template.status },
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
    setSearch((prev) => ({
      ...prev,
      templateMode: 'create',
      templateId: undefined,
      templateStatus: statusFilter,
      templateSearch: searchTerm || undefined,
    }))
  }

  function openImportWizard() {
    setSearch((prev) => ({
      ...prev,
      templateMode: 'import',
      templateId: undefined,
      templateStatus: statusFilter,
      templateSearch: searchTerm || undefined,
    }))
  }

  function openEditWizard(templateId: number) {
    setSearch((prev) => ({
      ...prev,
      templateMode: 'edit',
      templateId: String(templateId),
      templateStatus: statusFilter,
      templateSearch: searchTerm || undefined,
    }))
  }

  function closeWizard(replace = true) {
    setSearch(
      (prev) => ({
        ...prev,
        templateMode: undefined,
        templateId: undefined,
      }),
      { replace },
    )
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
    await archiveTemplate({ templateId, confirmationPhrase: phrase })
    setArchiveTemplateId(null)
  }

  async function handleBulkArchiveConfirm() {
    if (
      !hasSelection ||
      !bulkArchivePhrase ||
      (requiresBulkAcknowledgement && !bulkArchiveAcknowledged)
    ) {
      return
    }
    const result = await archiveBatch({
      template_ids: selectedTemplateIds,
      confirmation_phrase: bulkArchivePhrase,
    })
    setSelectedTemplateIds((prev) => prev.filter((id) => !result.archived.includes(id)))
    setBulkArchiveInput('')
    setBulkArchiveOpen(false)
    setBulkArchiveAcknowledged(false)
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-wide text-muted-foreground">Evaluations</p>
          <h2 className="text-2xl font-semibold">Evaluation Templates</h2>
          <p className="text-sm text-muted-foreground">
            Create reusable forms, keep assignments in sync, and archive templates safely.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={openImportWizard}>
            Import form
          </Button>
          <Button onClick={openCreateWizard}>Create template</Button>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-muted/20 p-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name or code"
              className="pl-10"
            />
          </div>
          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-11 w-full justify-between gap-2 rounded-lg bg-muted/30 px-4 shadow-sm hover:bg-muted/40 sm:w-56"
                >
                  <span>
                    {statusFilter === 'all'
                      ? 'Filter by Status'
                      : (STATUS_TABS.find((tab) => tab.value === statusFilter)?.label ??
                          'Filter by Status')}
                  </span>
                  <ChevronDown className="size-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => handleStatusChange('all')}>All statuses</DropdownMenuItem>
                <DropdownMenuSeparator />
                {STATUS_TABS.filter((tab) => tab.value !== 'all').map((tab) => (
                  <DropdownMenuItem key={tab.value} onClick={() => handleStatusChange(tab.value)}>
                    {tab.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {hasSelection ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/50 px-4 py-3">
          <div>
            <p className="text-sm font-medium">
              Selected {selectedTemplateIds.length} template
              {selectedTemplateIds.length === 1 ? '' : 's'}
            </p>
            <p className="text-xs text-muted-foreground">
              Bulk actions apply to export, archive, and unarchive. Deselect to preview or edit a
              single template.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" disabled={isBatchExporting}>
                  {isBatchExporting ? 'Exporting…' : 'Bulk export'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {EXPORT_FORMATS.map((fmt) => (
                  <DropdownMenuItem
                    key={fmt}
                    onClick={() => handleBulkExport(fmt)}
                    disabled={isBatchExporting}
                  >
                    Export as {fmt.toUpperCase()}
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
                {isBatchUnarchiving ? 'Unarchiving…' : 'Bulk unarchive'}
              </Button>
            ) : null}
            <Button
              variant="destructive"
              size="sm"
              disabled={isBatchArchiving}
              onClick={() => setBulkArchiveOpen(true)}
            >
              {isBatchArchiving ? 'Archiving…' : 'Bulk archive'}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-border">
        {templatesQuery.isLoading ? (
          <div className="p-6 text-sm text-muted-foreground">Loading evaluation templates…</div>
        ) : templates.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <FileText className="size-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">No evaluation templates found</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Try adjusting your search or create a new template.
              </p>
            </div>
            <Button onClick={openCreateWizard}>Create template</Button>
          </div>
        ) : (
          <>
            <div className="divide-y sm:hidden">
              {pagedTemplates.map((template) => (
                <div key={template.id} className="space-y-3 px-4 py-4 text-sm">
                  <div>
                    <p className="font-medium">{template.name}</p>
                    <p className="text-xs text-muted-foreground">Code: {template.code}</p>
                  </div>
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Intended</dt>
                      <dd>{formatIntendedEvaluator(template.intended_evaluator)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Status</dt>
                      <dd>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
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
                      onClick={() => setPreviewTemplateId(template.id)}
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
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditWizard(template.id)}
                          disabled={multipleSelectionActive}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => setArchiveTemplateId(template.id)}
                          disabled={multipleSelectionActive}
                        >
                          Archive
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <Table className="hidden table-fixed sm:table" aria-label="Evaluation templates">
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="w-[5%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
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
                  <TableHead className="w-[35%] px-4 py-3 text-xs font-semibold uppercase text-primary">
                    Name
                  </TableHead>
                  <TableHead className="w-[15%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
                    Intended
                  </TableHead>
                  <TableHead className="w-[15%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
                    Status
                  </TableHead>
                  <TableHead className="w-[15%] px-4 py-3 text-right text-xs font-semibold uppercase text-primary">
                    Updated
                  </TableHead>
                  <TableHead className="w-[15%] px-4 py-3 text-center text-xs font-semibold uppercase text-primary">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedTemplates.map((template) => (
                  <TableRow
                    key={`desktop-${template.id}`}
                    data-state={selectedTemplateIds.includes(template.id) ? 'selected' : undefined}
                    className="hover:bg-muted/40"
                  >
                    <TableCell className="w-[5%] px-4 py-3 text-center align-middle">
                      <Checkbox
                        aria-label={`Select ${template.name}`}
                        checked={selectedTemplateIds.includes(template.id)}
                        onChange={(event) => toggleSelectOne(template.id, event.target.checked)}
                      />
                    </TableCell>
                    <TableCell className="w-[35%] px-4 py-3 align-middle">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{template.name}</p>
                        <p className="truncate text-xs text-muted-foreground">Code: {template.code}</p>
                      </div>
                    </TableCell>
                    <TableCell className="w-[15%] px-4 py-3 text-center align-middle">
                      {formatIntendedEvaluator(template.intended_evaluator)}
                    </TableCell>
                    <TableCell className="w-[15%] px-4 py-3 text-center align-middle">
                      <div className="flex justify-center">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize',
                            getStatusBadgeClass(template.status),
                          )}
                        >
                          {template.status}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="w-[15%] px-4 py-3 text-right text-sm text-muted-foreground whitespace-nowrap">
                      {formatUpdatedDate(template.updated_at)}
                    </TableCell>
                    <TableCell className="w-[15%] px-4 py-3 text-center align-middle">
                      <div className="flex items-center justify-center gap-1.5">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:text-primary"
                              aria-label={`Preview ${template.name}`}
                              onClick={() => setPreviewTemplateId(template.id)}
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
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8 text-muted-foreground hover:text-primary"
                                  aria-label={`Edit ${template.name}`}
                                  onClick={() => openEditWizard(template.id)}
                                  disabled={multipleSelectionActive}
                                >
                                  <Pencil className="size-4" aria-hidden="true" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top" sideOffset={6}>
                                Edit
                              </TooltipContent>
                            </Tooltip>
                            <RowActionsMenu
                              template={template}
                              onExport={handleExport}
                              onArchive={() => setArchiveTemplateId(template.id)}
                              exportingTemplateId={exportingTemplateId}
                              isMutatingExport={exportMutation.isPending}
                              disabled={multipleSelectionActive}
                            />
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm text-muted-foreground">
              <div>
                {totalItems === 0
                  ? 'Showing 0 to 0 of 0 results'
                  : (() => {
                      const from = (safePage - 1) * uiPageSize + 1
                      const to = Math.min(safePage * uiPageSize, totalItems)
                      return `Showing ${from} to ${to} of ${totalItems} results`
                    })()}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={safePage <= 1}
                >
                  Prev
                </Button>
                {paginationTokens.map((token, index) =>
                  token === 'ellipsis' ? (
                    <span key={`ellipsis-${index}`} className="px-2">
                      …
                    </span>
                  ) : (
                    <Button
                      key={token}
                      variant={token === safePage ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setCurrentPage(token)}
                      aria-current={token === safePage ? 'page' : undefined}
                    >
                      {token}
                    </Button>
                  ),
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((prev) => Math.min(pageCount, prev + 1))}
                  disabled={safePage >= pageCount}
                >
                  Next
                </Button>
              </div>
            </div>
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
                  {selectedTemplateIds.length === 1 ? '' : 's'}. Assigned templates will be skipped.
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
                    <span className="text-xs text-muted-foreground">{template.code}</span>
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
            <p className="text-xs text-muted-foreground">
              Archives are soft-deleted for a limited time before permanent removal.
            </p>
            {bulkPhraseError ? (
              <div className="flex items-center justify-between text-xs text-destructive">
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

type RowActionsMenuProps = {
  template: TemplateSummary
  exportingTemplateId: number | null
  isMutatingExport: boolean
  onExport: (template: TemplateSummary, format: TemplateExportFormat) => void | Promise<void>
  onArchive: () => void
  disabled: boolean
}

function RowActionsMenu({
  template,
  exportingTemplateId,
  isMutatingExport,
  onExport,
  onArchive,
  disabled,
}: RowActionsMenuProps) {
  const isExportingThisTemplate = exportingTemplateId === template.id
  const disableExport = isMutatingExport || isExportingThisTemplate || disabled

  return (
    <DropdownMenu>
      <Tooltip>
        <DropdownMenuTrigger asChild>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative size-8"
              aria-label={`More actions for ${template.name}`}
              aria-busy={isMutatingExport}
              disabled={disableExport}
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
          </TooltipTrigger>
        </DropdownMenuTrigger>
        <TooltipContent side="top" sideOffset={6}>
          More
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={disableExport}>Export template</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {EXPORT_FORMATS.map((fmt) => (
              <DropdownMenuItem
                key={fmt}
                onClick={() => onExport(template, fmt)}
                disabled={disableExport}
              >
                Export as {fmt.toUpperCase()}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onArchive} disabled={disabled}>
          Archive
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
