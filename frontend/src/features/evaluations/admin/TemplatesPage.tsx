import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'

import type {
  TemplateStatusFilter,
  TemplateSummary,
  TemplateUpsertPayload,
  TemplateDetail,
} from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TemplatePreviewAndArchive } from '@/features/evaluations/admin/TemplatePreviewAndArchive'
import TemplateWizardPage from '@/features/evaluations/admin/TemplateWizardPage'
import {
  useEvaluationTemplates,
  useTemplateDetail,
  useTemplateExportMutation,
  useTemplateImportMutations,
} from '@/hooks/useEvaluationTemplates'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
  } = useEvaluationTemplates(queryParams)
  const importMutations = useTemplateImportMutations()
  const exportMutation = useTemplateExportMutation()
  const previewDetail = useTemplateDetail(isWizard ? null : previewTemplateId)
  const archiveDetail = useTemplateDetail(isWizard ? null : archiveTemplateId)
  const unarchiveDetail = useTemplateDetail(isWizard ? null : unarchiveTemplateId)

  const templates = templatesQuery.data?.data ?? []
  const [searchInput, setSearchInput] = useState(searchTerm)

  useEffect(() => {
    setSearchInput(searchTerm)
  }, [searchTerm])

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
    return detail
  }

  async function handleExport(
    template: TemplateSummary | TemplateDetail,
    format?: TemplateExportFormat,
  ) {
    setExportingTemplateId(template.id)
    try {
      const blob = await exportMutation.mutateAsync({ templateId: template.id, format })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      const extension = format ?? 'xlsx'
      link.download = `${template.code || 'template'}.${extension}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } finally {
      setExportingTemplateId(null)
    }
  }

  function handleWizardCancel() {
    setLastSubmittedTemplate(null)
    closeWizard(true)
  }

  async function handleArchiveConfirm(templateId: number, phrase: string) {
    await archiveTemplate({ templateId, confirmationPhrase: phrase })
    setArchiveTemplateId(null)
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
                    >
                      Preview
                    </Button>
                    {template.status === 'archived' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setUnarchiveTemplateId(template.id)}
                      >
                        Unarchive
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditWizard(template.id)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => setArchiveTemplateId(template.id)}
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
                  <th className="px-6 py-3 font-semibold">Name</th>
                  <th className="px-6 py-3 font-semibold">Intended</th>
                  <th className="px-6 py-3 font-semibold">Status</th>
                  <th className="px-6 py-3 font-semibold">Updated</th>
                  <th className="px-6 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={`desktop-${template.id}`} className="border-b text-sm">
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
                    <td className="px-6 py-4 align-middle">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPreviewTemplateId(template.id)}
                        >
                          Preview
                        </Button>
                        {template.status === 'archived' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setUnarchiveTemplateId(template.id)}
                          >
                            Unarchive
                          </Button>
                        ) : (
                          <>
                            <div className="flex items-center gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openEditWizard(template.id)}
                              >
                                Edit
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={
                                      exportingTemplateId === template.id ||
                                      exportMutation.isPending
                                    }
                                  >
                                    {exportingTemplateId === template.id ? 'Exporting…' : 'Export'}
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {(['xlsx', 'csv', 'docx', 'pdf'] as const).map((fmt) => (
                                    <DropdownMenuItem
                                      key={fmt}
                                      onClick={() => handleExport(template, fmt)}
                                      disabled={
                                        exportingTemplateId === template.id ||
                                        exportMutation.isPending
                                      }
                                    >
                                      Export as {fmt.toUpperCase()}
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive"
                              onClick={() => setArchiveTemplateId(template.id)}
                            >
                              Archive
                            </Button>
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
    </section>
  )
}
