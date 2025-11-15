import { useMemo, useState } from 'react'

import type {
  TemplateDetail,
  TemplateSummary,
  TemplateUpsertPayload,
} from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TemplatePreviewAndArchive } from '@/features/evaluations/admin/TemplatePreviewAndArchive'
import { TemplateWizard } from '@/features/evaluations/admin/TemplateWizard'
import {
  TemplateStatusFilter,
  useEvaluationTemplates,
  useTemplateDetail,
} from '@/hooks/useEvaluationTemplates'
import { cn } from '@/lib/utils'

const STATUS_TABS: { label: string; value: TemplateStatusFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Active', value: 'active' },
  { label: 'Assigned', value: 'assigned' },
  { label: 'Archived', value: 'archived' },
]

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
  const [statusFilter, setStatusFilter] = useState<TemplateStatusFilter>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [wizardOpen, setWizardOpen] = useState(false)
  const [wizardMode, setWizardMode] = useState<'create' | 'edit'>('create')
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null)
  const [previewTemplateId, setPreviewTemplateId] = useState<number | null>(null)
  const [archiveTemplateId, setArchiveTemplateId] = useState<number | null>(null)

  const queryParams = useMemo(
    () => ({ status: statusFilter, search: searchTerm.trim() || undefined }),
    [statusFilter, searchTerm],
  )

  const { templatesQuery, createTemplate, updateTemplate, archiveTemplate, isSaving, isArchiving } =
    useEvaluationTemplates(queryParams)

  const editingDetail = useTemplateDetail(editingTemplateId)
  const previewDetail = useTemplateDetail(previewTemplateId)
  const archiveDetail = useTemplateDetail(archiveTemplateId)

  const templates = templatesQuery.data?.data ?? []

  async function handleCreate(payload: TemplateUpsertPayload) {
    await createTemplate(payload)
  }

  async function handleUpdate(payload: TemplateUpsertPayload) {
    if (!editingDetail.data) return
    await updateTemplate({ templateId: editingDetail.data.id, payload })
  }

  function closeWizard() {
    setWizardOpen(false)
    setWizardMode('create')
    setEditingTemplateId(null)
  }

  function openCreateWizard() {
    setWizardMode('create')
    setEditingTemplateId(null)
    setWizardOpen(true)
  }

  function openEditWizard(templateId: number) {
    setWizardMode('edit')
    setEditingTemplateId(templateId)
    setWizardOpen(true)
  }

  async function handleArchiveConfirm(templateId: number, phrase: string) {
    await archiveTemplate({ templateId, confirmationPhrase: phrase })
    setArchiveTemplateId(null)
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
            onChange={(event) => setSearchTerm(event.target.value)}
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
            onClick={() => setStatusFilter(tab.value)}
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

      <TemplateWizard
        open={wizardOpen}
        mode={wizardMode}
        initialTemplate={wizardMode === 'edit' ? editingDetail.data : undefined}
        isSubmitting={isSaving}
        onOpenChange={(open) => {
          if (!open) {
            closeWizard()
          } else {
            setWizardOpen(true)
          }
        }}
        onSubmit={wizardMode === 'edit' ? handleUpdate : handleCreate}
      />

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
