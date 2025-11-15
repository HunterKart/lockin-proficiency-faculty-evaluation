import { useMemo, useState } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'

import type {
  TemplateStatusFilter,
  TemplateSummary,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TemplatePreviewAndArchive } from '@/features/evaluations/admin/TemplatePreviewAndArchive'
import TemplateWizardPage from '@/features/evaluations/admin/TemplateWizardPage'
import { useEvaluationTemplates, useTemplateDetail } from '@/hooks/useEvaluationTemplates'
import { cn } from '@/lib/utils'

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
  templateMode?: 'create' | 'edit'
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
    searchState.templateMode === 'create' || searchState.templateMode === 'edit'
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

  const queryParams = useMemo(
    () => ({ status: statusFilter, search: searchTerm.trim() || undefined }),
    [statusFilter, searchTerm],
  )

  const { templatesQuery, archiveTemplate, createTemplate, updateTemplate, isSaving, isArchiving } =
    useEvaluationTemplates(queryParams)
  const previewDetail = useTemplateDetail(isWizard ? null : previewTemplateId)
  const archiveDetail = useTemplateDetail(isWizard ? null : archiveTemplateId)

  const templates = templatesQuery.data?.data ?? []

  function setSearch(
    updater: (prev: TemplateFiltersSearch) => TemplateFiltersSearch,
    options?: { replace?: boolean },
  ) {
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
  }

  function updateFilters(partial: Partial<TemplateFiltersSearch>) {
    setSearch((prev) => ({ ...prev, ...partial }), { replace: true })
  }

  function handleStatusChange(nextStatus: TemplateStatusFilter) {
    updateFilters({ templateStatus: nextStatus })
  }

  function handleSearchChange(nextValue: string) {
    updateFilters({ templateSearch: nextValue.length > 0 ? nextValue : undefined })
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
    if (templateMode === 'edit') {
      if (!editingTemplateId) {
        throw new Error('Template ID missing for edit mode')
      }
      await updateTemplate({ templateId: editingTemplateId, payload })
    } else {
      await createTemplate(payload)
    }
    closeWizard(true)
  }

  function handleWizardCancel() {
    closeWizard(true)
  }

  async function handleArchiveConfirm(templateId: number, phrase: string) {
    await archiveTemplate({ templateId, confirmationPhrase: phrase })
    setArchiveTemplateId(null)
  }

  if (isWizard && templateMode) {
    return (
      <TemplateWizardPage
        mode={templateMode}
        templateId={templateMode === 'edit' ? editingTemplateId : null}
        isSubmitting={isSaving}
        onSubmit={handleWizardSubmit}
        onCancel={handleWizardCancel}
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
            value={searchTerm}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder="Search by name or code"
            className="w-64"
          />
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
          <div role="table" className="w-full">
            <div
              role="row"
              className="hidden border-b px-6 py-3 text-sm font-semibold sm:grid sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"
            >
              <div>Name</div>
              <div>Intended</div>
              <div>Status</div>
              <div>Updated</div>
              <div className="text-right">Actions</div>
            </div>
            {templates.map((template) => (
              <div
                role="row"
                key={template.id}
                className="grid gap-3 border-b px-6 py-4 text-sm sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"
              >
                <div>
                  <p className="font-medium">{template.name}</p>
                  <p className="text-xs text-muted-foreground">Code {template.code}</p>
                </div>
                <div className="capitalize">{template.intended_evaluator.replace('_', ' ')}</div>
                <div>
                  <span
                    className={cn(
                      'inline-flex rounded-full px-2 py-0.5 text-xs font-medium',
                      getStatusBadgeClass(template.status),
                    )}
                  >
                    {template.status}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {new Date(template.updated_at).toLocaleDateString()}
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setPreviewTemplateId(template.id)}
                  >
                    Preview
                  </Button>
                  {template.status !== 'archived' && (
                    <Button variant="ghost" size="sm" onClick={() => openEditWizard(template.id)}>
                      Edit
                    </Button>
                  )}
                  {template.status !== 'archived' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => setArchiveTemplateId(template.id)}
                    >
                      Archive
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <TemplatePreviewAndArchive
        previewTemplate={previewDetail.data ?? null}
        archiveTemplate={archiveDetail.data ?? null}
        previewOpen={previewTemplateId !== null}
        archiveOpen={archiveTemplateId !== null}
        isArchiving={isArchiving}
        onClosePreview={() => setPreviewTemplateId(null)}
        onCloseArchive={() => setArchiveTemplateId(null)}
        onConfirmArchive={handleArchiveConfirm}
      />
    </section>
  )
}
