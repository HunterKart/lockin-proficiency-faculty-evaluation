import type { TemplateUpsertPayload } from '@/api/evaluations/templates'
import { TemplateWizard } from '@/features/evaluations/admin/TemplateWizard'
import { useTemplateDetail } from '@/hooks/useEvaluationTemplates'
import { Button } from '@/components/ui/button'

type TemplateWizardPageProps = {
  mode: 'create' | 'edit'
  templateId?: number | null
  isSubmitting?: boolean
  onSubmit: (payload: TemplateUpsertPayload) => Promise<void> | void
  onCancel: () => void
}

function TemplateWizardPage({
  mode,
  templateId = null,
  isSubmitting = false,
  onSubmit,
  onCancel,
}: TemplateWizardPageProps) {
  const templateDetailQuery = useTemplateDetail(mode === 'edit' && templateId ? templateId : null)

  async function handleSubmit(payload: TemplateUpsertPayload) {
    await onSubmit(payload)
  }

  const isLoadingDetail = mode === 'edit' && templateId != null && templateDetailQuery.isLoading
  const loadError = templateDetailQuery.error as Error | null

  return (
    <section className="space-y-6 rounded-3xl border border-border bg-background p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-wide text-muted-foreground">Evaluations</p>
          <h2 className="text-2xl font-semibold">
            {mode === 'create' ? 'New evaluation template' : 'Edit evaluation template'}
          </h2>
          <p className="text-sm text-muted-foreground">
            Use the multi-step builder to configure criteria, questions, and preview before saving.
          </p>
        </div>
        <Button variant="outline" type="button" onClick={onCancel}>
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

      {mode === 'create' || (templateId && templateDetailQuery.data) ? (
        <TemplateWizard
          mode={mode}
          initialTemplate={mode === 'edit' ? templateDetailQuery.data : undefined}
          isSubmitting={isSubmitting}
          onSubmit={handleSubmit}
          onCancel={onCancel}
        />
      ) : null}
    </section>
  )
}

export default TemplateWizardPage
export { TemplateWizardPage }
