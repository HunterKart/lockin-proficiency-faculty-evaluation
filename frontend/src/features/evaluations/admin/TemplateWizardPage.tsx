import { useRef } from 'react'

import type { TemplateDetail, TemplateUpsertPayload } from '@/api/evaluations/templates'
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
  onFetchExamplePreview?: TemplateWizardProps['onFetchExamplePreview']
  isDownloadingExample?: boolean
  isFetchingExamplePreview?: boolean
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
  onFetchExamplePreview,
  isDownloadingExample = false,
  isFetchingExamplePreview = false,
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

  function handleBackToTemplates() {
    if (wizardRef.current) {
      wizardRef.current.requestExit()
      return
    }
    onCancel()
  }

  return (
    <section className="space-y-6 rounded-3xl border border-border bg-background p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-wide text-muted-foreground">Evaluations</p>
          <h2 className="text-2xl font-semibold">
            {mode === 'create'
              ? 'New evaluation template'
              : mode === 'import'
                ? 'Import Evaluation Template'
                : 'Edit evaluation template'}
          </h2>
          <p className="text-sm text-muted-foreground">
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

      {mode === 'create' || mode === 'import' || (templateId && templateDetailQuery.data) ? (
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
          onDownloadExample={onDownloadExample}
          onFetchExamplePreview={onFetchExamplePreview}
          isDownloadingExample={isDownloadingExample}
          isFetchingExamplePreview={isFetchingExamplePreview}
          onCancel={onCancel}
        />
      ) : null}
    </section>
  )
}

export default TemplateWizardPage
export { TemplateWizardPage }
