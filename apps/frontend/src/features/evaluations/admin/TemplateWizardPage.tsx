import { useRef } from 'react'

import type { TemplateDetail, TemplateUpsertPayload } from '@/api/evaluations/templates'
import { getTemplateUsage } from '@/api/evaluations/periods'
import {
  TemplateWizard,
  type TemplateWizardHandle,
  type TemplateWizardProps,
} from '@/features/evaluations/admin/TemplateWizard'
import { useTemplateDetail } from '@/hooks/useEvaluationTemplates'
import { Button } from '@/components/ui/button'

type TemplateWizardPageProps = {
  mode: 'create' | 'edit' | 'import'
  templateId?: number | null
  isSubmitting?: boolean
  isImporting?: boolean
  onSubmit: (
    payload: TemplateUpsertPayload,
  ) => Promise<TemplateDetail | void> | TemplateDetail | void
  onImportPreview?: TemplateWizardProps['onImportPreview']
  onImportAnalyze?: TemplateWizardProps['onImportAnalyze']
  onImportMetadata?: TemplateWizardProps['onImportMetadata']
  onDownloadExample?: TemplateWizardProps['onDownloadExample']
  isDownloadingExample?: boolean
  onCancel: () => void
  lastSubmittedTemplate?: TemplateDetail | null
}

function TemplateWizardPage({
  mode,
  templateId = null,
  isSubmitting = false,
  isImporting = false,
  onSubmit,
  onImportPreview,
  onImportAnalyze,
  onImportMetadata,
  onDownloadExample,
  isDownloadingExample = false,
  onCancel,
  lastSubmittedTemplate,
}: TemplateWizardPageProps) {
  const templateDetailQuery = useTemplateDetail(mode === 'edit' && templateId ? templateId : null)
  const wizardRef = useRef<TemplateWizardHandle | null>(null)

  async function handleSubmit(payload: TemplateUpsertPayload) {
    return onSubmit(payload)
  }

  const isLoadingDetail = mode === 'edit' && templateId != null && templateDetailQuery.isLoading
  const loadError = templateDetailQuery.error as Error | null
  const hydratedTemplate =
    lastSubmittedTemplate ?? (mode === 'edit' ? (templateDetailQuery.data ?? null) : null)
  const canEditTemplate = hydratedTemplate
    ? (hydratedTemplate.can_edit ??
      (hydratedTemplate.status !== 'assigned' && hydratedTemplate.status !== 'archived'))
    : true
  const blockedEditMessage =
    mode === 'edit' && hydratedTemplate && !canEditTemplate
      ? (hydratedTemplate.edit_lock_message ??
        (hydratedTemplate.status === 'archived'
          ? 'Edit unavailable while this template is archived. Restore it first.'
          : 'This template cannot be edited right now.'))
      : null

  function handleBackToTemplates() {
    if (wizardRef.current) {
      wizardRef.current.requestExit()
      return
    }
    onCancel()
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium leading-5 text-muted-foreground">Evaluations</p>
          <h2 className="text-3xl font-semibold tracking-tight">
            {mode === 'create'
              ? 'New evaluation template'
              : mode === 'import'
                ? 'Import Evaluation Template'
                : 'Edit evaluation template'}
          </h2>
          <p className="text-base leading-7 text-muted-foreground">
            Use the multi-step builder to configure criteria, questions, and preview before saving.
          </p>
        </div>
        <Button variant="outline" type="button" onClick={handleBackToTemplates}>
          Back to templates
        </Button>
      </div>

      {mode === 'edit' && templateId == null ? (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          Missing template identifier. Return to the templates list and try again.
        </div>
      ) : null}

      {loadError ? (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          Unable to load the selected template. Please return to the list and retry.
        </div>
      ) : null}

      {isLoadingDetail ? (
        <div className="rounded-2xl border border-border/80 bg-muted/40 p-6 text-sm text-muted-foreground">
          Loading template details…
        </div>
      ) : null}

      {blockedEditMessage ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-4 text-sm text-amber-950">
          <p className="leading-6">{blockedEditMessage}</p>
        </div>
      ) : null}

      {mode === 'create' ||
      mode === 'import' ||
      (templateId && templateDetailQuery.data && !blockedEditMessage) ? (
        <TemplateWizard
          ref={wizardRef}
          mode={mode}
          initialTemplate={hydratedTemplate ?? undefined}
          isSubmitting={isSubmitting}
          isImporting={isImporting}
          onSubmit={handleSubmit}
          onImportPreview={onImportPreview}
          onImportAnalyze={onImportAnalyze}
          onImportMetadata={onImportMetadata}
          onLoadAssignmentUsage={mode === 'edit' ? getTemplateUsage : undefined}
          onDownloadExample={onDownloadExample}
          isDownloadingExample={isDownloadingExample}
          onCancel={onCancel}
        />
      ) : null}
    </section>
  )
}

export default TemplateWizardPage
export { TemplateWizardPage }
