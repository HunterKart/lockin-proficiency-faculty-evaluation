import type { FormEvent } from 'react'
import { useState } from 'react'

import type { TemplateDetail } from '@/api/evaluations/templates'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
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
  previewOpen: boolean
  archiveOpen: boolean
  isArchiving?: boolean
  onClosePreview: () => void
  onCloseArchive: () => void
  onConfirmArchive: (templateId: number, confirmationPhrase: string) => Promise<void>
}

export function TemplatePreviewAndArchive({
  previewTemplate,
  archiveTemplate,
  previewOpen,
  archiveOpen,
  isArchiving = false,
  onClosePreview,
  onCloseArchive,
  onConfirmArchive,
}: TemplatePreviewAndArchiveProps) {
  const [confirmationPhrase, setConfirmationPhrase] = useState('')
  const canArchive = confirmationPhrase.trim().toUpperCase() === 'ARCHIVE TEMPLATE'

  async function handleArchive(event: FormEvent) {
    event.preventDefault()
    if (!archiveTemplate) return
    await onConfirmArchive(archiveTemplate.id, confirmationPhrase.trim())
    setConfirmationPhrase('')
  }

  return (
    <>
      <Dialog open={previewOpen} onOpenChange={(open) => !open && onClosePreview()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{previewTemplate?.name ?? 'Loading template…'}</DialogTitle>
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
                <Label htmlFor="archive-confirm">Type ARCHIVE TEMPLATE to confirm</Label>
                <Input
                  id="archive-confirm"
                  className="mt-2"
                  value={confirmationPhrase}
                  onChange={(event) => setConfirmationPhrase(event.target.value)}
                  placeholder="ARCHIVE TEMPLATE"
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
    <div className="space-y-4 text-sm">
      <div className="rounded-lg border p-4">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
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
      <div className="space-y-4">
        {template.criteria.map((criterion) => {
          const criterionQuestions = likertByCriterion.get(criterion.id) ?? []
          return (
            <div key={criterion.id} className="rounded-lg border p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h4 className="text-base font-semibold">{criterion.title}</h4>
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
      <div className="rounded-lg border p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-base font-semibold">Open-ended questions</h4>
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
