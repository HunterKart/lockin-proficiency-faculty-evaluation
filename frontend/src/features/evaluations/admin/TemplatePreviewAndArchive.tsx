import type { FormEvent } from 'react'
import { useMemo, useState } from 'react'

import type { TemplateDetail } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EvaluationLikertQuestion, EvaluationOpenQuestion } from '@/features/evaluations/components'

type TemplatePreviewAndArchiveProps = {
  previewTemplate: TemplateDetail | null
  archiveTemplate: TemplateDetail | null
  unarchiveTemplate: TemplateDetail | null
  previewOpen: boolean
  archiveOpen: boolean
  unarchiveOpen: boolean
  isArchiving?: boolean
  isUnarchiving?: boolean
  onClosePreview: () => void
  onCloseArchive: () => void
  onCloseUnarchive: () => void
  onConfirmArchive: (templateId: number, confirmationPhrase: string) => Promise<void>
  onConfirmUnarchive: (templateId: number) => Promise<void>
  onExportTemplate?: (template: TemplateDetail) => Promise<void> | void
  isExporting?: boolean
}

export function TemplatePreviewAndArchive({
  previewTemplate,
  archiveTemplate,
  unarchiveTemplate,
  previewOpen,
  archiveOpen,
  unarchiveOpen,
  isArchiving = false,
  isUnarchiving = false,
  isExporting = false,
  onExportTemplate,
  onClosePreview,
  onCloseArchive,
  onCloseUnarchive,
  onConfirmArchive,
  onConfirmUnarchive,
}: TemplatePreviewAndArchiveProps) {
  const [confirmationPhrase, setConfirmationPhrase] = useState('')
  const archiveConfirmationTarget = useMemo(() => {
    if (!archiveTemplate) return ''
    return `${archiveTemplate.code}-Archive-Confirm`
  }, [archiveTemplate])
  const canArchive = archiveTemplate
    ? confirmationPhrase.trim() === archiveConfirmationTarget
    : false

  async function handleArchive(event: FormEvent) {
    event.preventDefault()
    if (!archiveTemplate) return
    await onConfirmArchive(archiveTemplate.id, confirmationPhrase.trim())
    setConfirmationPhrase('')
  }

  async function handleUnarchive() {
    if (!unarchiveTemplate) return
    await onConfirmUnarchive(unarchiveTemplate.id)
  }

  return (
    <>
      <Dialog open={previewOpen} onOpenChange={(open) => !open && onClosePreview()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader className="text-left">
            <DialogTitle className="text-2xl">
              {previewTemplate?.name ?? 'Loading template…'}
            </DialogTitle>
            {previewTemplate ? (
              <DialogDescription>
                Preview how evaluators will experience this template before you archive or reuse it.
              </DialogDescription>
            ) : null}
            {previewTemplate ? (
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onExportTemplate?.(previewTemplate)}
                  disabled={isExporting}
                >
                  {isExporting ? 'Exporting…' : 'Export'}
                </Button>
              </div>
            ) : null}
          </DialogHeader>
          {previewTemplate ? (
            <TemplatePreviewDetails template={previewTemplate} />
          ) : (
            <p className="text-sm text-muted-foreground">Loading template details…</p>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={archiveOpen}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmationPhrase('')
            onCloseArchive()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archive template</DialogTitle>
          </DialogHeader>
          {archiveTemplate ? (
            <form onSubmit={handleArchive} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Archiving <span className="font-medium">{archiveTemplate.name}</span> removes it
                from the Active tab and starts the 30-day soft-delete window.
              </p>
              <div>
                <Label htmlFor="archive-confirm">
                  {archiveConfirmationTarget ? (
                    <>
                      Type{' '}
                      <span className="font-mono text-xs text-muted-foreground">
                        {archiveConfirmationTarget}
                      </span>{' '}
                      to confirm
                    </>
                  ) : (
                    'Type the confirmation phrase to confirm'
                  )}
                </Label>
                <Input
                  id="archive-confirm"
                  className="mt-2"
                  value={confirmationPhrase}
                  onChange={(event) => setConfirmationPhrase(event.target.value)}
                  placeholder={archiveConfirmationTarget || 'Code-Name ARCHIVE TEMPLATE'}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onCloseArchive}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canArchive || isArchiving}>
                  {isArchiving ? 'Archiving…' : 'Archive template'}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Loading template details…</p>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={unarchiveOpen}
        onOpenChange={(open) => {
          if (!open) {
            onCloseUnarchive()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Unarchive template</DialogTitle>
            <DialogDescription>
              Move this template back to Draft so it can be edited or activated again. Templates
              past their soft-delete window cannot be restored.
            </DialogDescription>
          </DialogHeader>
          {unarchiveTemplate ? (
            <div className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                You are about to restore{' '}
                <span className="font-medium">{unarchiveTemplate.name}</span> (
                {unarchiveTemplate.code}).
              </p>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onCloseUnarchive}>
                  Cancel
                </Button>
                <Button type="button" onClick={handleUnarchive} disabled={isUnarchiving}>
                  {isUnarchiving ? 'Restoring…' : 'Unarchive template'}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Loading template details…</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function TemplatePreviewDetails({ template }: { template: TemplateDetail }) {
  type TemplateQuestion = TemplateDetail['questions'][number]
  const likertByCriterion = new Map<number, TemplateQuestion[]>()
  template.criteria.forEach((criterion) => {
    likertByCriterion.set(criterion.id, [])
  })
  const openEndedQuestions: TemplateQuestion[] = []
  template.questions.forEach((question) => {
    if (question.type === 'likert' && question.criterion_id) {
      const bucket = likertByCriterion.get(question.criterion_id)
      if (bucket) {
        bucket.push(question)
      }
      return
    }
    if (question.type === 'open_ended') {
      openEndedQuestions.push(question)
    }
  })

  return (
    <div className="space-y-6 text-sm">
      <div className="rounded-2xl border p-6 shadow-sm">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Intended evaluator</dt>
            <dd className="capitalize">{template.intended_evaluator.replace('_', ' ')}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Likert scale</dt>
            <dd>{template.likert_scale.replace('_', '-')}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Status</dt>
            <dd className="capitalize">{template.status}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-muted-foreground">Version</dt>
            <dd>v{template.version}</dd>
          </div>
        </dl>
      </div>
      <div className="space-y-6">
        {template.criteria.map((criterion) => {
          const criterionQuestions = likertByCriterion.get(criterion.id) ?? []
          return (
            <div key={criterion.id} className="rounded-2xl border p-6 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h4 className="text-lg font-semibold">{criterion.title}</h4>
                  {criterion.description ? (
                    <p className="text-xs text-muted-foreground">{criterion.description}</p>
                  ) : null}
                </div>
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Weight: {criterion.weight_pct}%
                </span>
              </div>
              <div className="mt-4 space-y-4">
                {criterionQuestions.length > 0 ? (
                  criterionQuestions.map((question) => (
                    <EvaluationLikertQuestion
                      key={question.id}
                      prompt={question.prompt}
                      required={question.is_required}
                      likertScale={template.likert_scale}
                      readOnly
                    />
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">No rating questions yet.</p>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="rounded-2xl border p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h4 className="text-lg font-semibold">Open-ended questions</h4>
          <span className="text-xs text-muted-foreground">{openEndedQuestions.length} of 3</span>
        </div>
        <div className="mt-4 space-y-4">
          {openEndedQuestions.length > 0 ? (
            openEndedQuestions.map((question) => (
              <EvaluationOpenQuestion
                key={question.id}
                prompt={question.prompt}
                placeholder={question.placeholder}
                required={question.is_required}
                readOnly
              />
            ))
          ) : (
            <p className="text-xs text-muted-foreground">No open-ended prompts included.</p>
          )}
        </div>
      </div>
    </div>
  )
}
