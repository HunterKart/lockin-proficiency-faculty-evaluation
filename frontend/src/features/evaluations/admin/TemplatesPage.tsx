import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import { MoreVertical } from 'lucide-react'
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200'
    case 'assigned':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-500/10 dark:text-blue-200'
    case 'archived':
      return 'bg-slate-100 text-slate-700 dark:bg-slate-500/10 dark:text-slate-200'
    default:
      return 'bg-amber-100 text-amber-700 dark:bg-amber-500/10 dark:text-amber-200'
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
  const phraseRequestIdRef = useRef(0)

  const queryParams = useMemo(
    () => ({ status: statusFilter, search: searchTerm.trim() || undefined }),
    [statusFilter, searchTerm],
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
  const [searchInput, setSearchInput] = useState(searchTerm)
  const visibleTemplateIds = useMemo(() => templates.map((template) => template.id), [templates])
  useEffect(() => {
    setSelectedTemplateIds((prev) => prev.filter((id) => visibleTemplateIds.includes(id)))
  }, [visibleTemplateIds])
  const hasSelection = selectedTemplateIds.length > 0
  const requiresBulkAcknowledgement = selectedTemplateIds.length > 1
  const selectedTemplatesDetails = useMemo(
    () =>
      templates
        .filter((template) => selectedTemplateIds.includes(template.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [templates, selectedTemplateIds],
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
    visibleTemplateIds.length > 0 &&
    visibleTemplateIds.every((id) => selectedTemplateIds.includes(id))
  const someVisibleSelected =
    visibleTemplateIds.some((id) => selectedTemplateIds.includes(id)) && !allVisibleSelected

  const toggleSelectAllVisible = (checked: boolean) => {
    if (checked) {
      setSelectedTemplateIds((prev) => Array.from(new Set([...prev, ...visibleTemplateIds])))
    } else {
      setSelectedTemplateIds((prev) => prev.filter((id) => !visibleTemplateIds.includes(id)))
    }
  }

  const toggleSelectOne = (templateId: number, checked: boolean) => {
    if (checked) {
      setSelectedTemplateIds((prev) => (prev.includes(templateId) ? prev : [...prev, templateId]))
    } else {
      setSelectedTemplateIds((prev) => prev.filter((id) => id !== templateId))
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
    setLastSubmittedTemplate(null)
    closeWizard(true)
    if (payload.intent === 'save_draft') {
      toast.success('Evaluation Form Draft saved')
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
        onImportMetadata={templateMode === 'import' ? importMutations.importMetadata : undefined}
        onDownloadExample={
          templateMode === 'import'
            ? (format) => importMutations.downloadExample({ format })
            : undefined
        }
        onFetchExamplePreview={
          templateMode === 'import' ? importMutations.fetchExamplePreview : undefined
        }
        isDownloadingExample={
          templateMode === 'import' ? importMutations.isDownloadingExample : false
        }
        isFetchingExamplePreview={
          templateMode === 'import' ? importMutations.isFetchingExamplePreview : false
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
          <h2 className="text-2xl font-semibold">Evaluation templates</h2>
          <p className="text-sm text-muted-foreground">
            Create reusable forms, keep assignments in sync, and archive templates safely.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by name or code"
            className="w-64"
          />
          <Button variant="outline" onClick={openImportWizard}>
            Import form
          </Button>
          <Button onClick={openCreateWizard}>Create template</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b pt-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            className={cn(
              'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
              statusFilter === tab.value
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:bg-muted/70',
            )}
            aria-pressed={statusFilter === tab.value}
            onClick={() => handleStatusChange(tab.value)}
          >
            {tab.label}
          </button>
        ))}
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

      <div className="rounded-2xl border">
        {templatesQuery.isLoading ? (
          <div className="p-6 text-sm text-muted-foreground">Loading evaluation templates…</div>
        ) : templates.length === 0 ? (
          <div className="p-6 text-sm text-muted-foreground">
            No templates match this filter. Try a different tab or create a template.
          </div>
        ) : (
          <>
            <div className="divide-y sm:hidden">
              {templates.map((template) => (
                <div key={template.id} className="space-y-3 px-4 py-4 text-sm">
                  <div>
                    <p className="font-medium">{template.name}</p>
                    <p className="text-xs text-muted-foreground">Code {template.code}</p>
                  </div>
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Intended</dt>
                      <dd className="capitalize">
                        {template.intended_evaluator.replace('_', ' ')}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Status</dt>
                      <dd>
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
                            getStatusBadgeClass(template.status),
                          )}
                        >
                          {template.status}
                        </span>
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Updated</dt>
                      <dd>{new Date(template.updated_at).toLocaleDateString()}</dd>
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

            <table className="hidden w-full table-fixed sm:table">
              <thead>
                <tr className="border-b text-left text-sm font-semibold">
                  <th className="w-12 px-4 py-3 font-semibold">
                    <Checkbox
                      aria-label="Select all templates"
                      checked={allVisibleSelected}
                      ref={(input) => {
                        if (input) {
                          input.indeterminate = someVisibleSelected
                        }
                      }}
                      onChange={(event) => toggleSelectAllVisible(event.target.checked)}
                      disabled={templates.length === 0}
                    />
                  </th>
                  <th className="px-6 py-3 font-semibold">Name</th>
                  <th className="px-6 py-3 font-semibold">Intended</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold">Updated</th>
                  <th className="w-64 px-6 py-3 text-left font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={`desktop-${template.id}`} className="border-b text-sm">
                    <td className="px-4 py-4 align-middle">
                      <Checkbox
                        aria-label={`Select ${template.name}`}
                        checked={selectedTemplateIds.includes(template.id)}
                        onChange={(event) => toggleSelectOne(template.id, event.target.checked)}
                      />
                    </td>
                    <td className="px-6 py-4 align-top">
                      <p className="font-medium">{template.name}</p>
                      <p className="text-xs text-muted-foreground">Code {template.code}</p>
                    </td>
                    <td className="px-6 py-4 align-middle capitalize">
                      {template.intended_evaluator.replace('_', ' ')}
                    </td>
                    <td className="px-6 py-4 align-middle">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
                          getStatusBadgeClass(template.status),
                        )}
                      >
                        {template.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 align-middle text-xs text-muted-foreground">
                      {new Date(template.updated_at).toLocaleDateString()}
                    </td>
                    <td className="w-64 px-6 py-4 align-middle">
                      <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
        onExportTemplate={(template) => handleExport(template)}
        isExporting={exportMutation.isPending || exportingTemplateId === previewTemplateId}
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
      <DropdownMenuTrigger asChild>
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
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>More actions</DropdownMenuLabel>
        {EXPORT_FORMATS.map((fmt) => (
          <DropdownMenuItem
            key={fmt}
            onClick={() => onExport(template, fmt)}
            disabled={disableExport}
          >
            Export as {fmt.toUpperCase()}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onArchive} disabled={disabled}>
          Archive
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
