import type { FormEvent } from 'react'
import { useMemo, useState } from 'react'
import { Info, X } from 'lucide-react'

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
import { Textarea } from '@/components/ui/textarea'
import { questionPromptClass } from '@/features/evaluations/components/question-prompt'
import { getLikertScaleOptions } from '@/features/evaluations/components/likert-options'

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
        <DialogContent
          className="flex max-h-[88vh] w-[92vw] max-w-[1100px] flex-col gap-0 overflow-hidden rounded-2xl p-0 shadow-2xl sm:max-w-[1100px] [&>button]:hidden"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="flex items-center justify-between border-b bg-background px-6 py-4">
            <div>
              <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
                {previewTemplate?.name ?? 'Loading template…'}
              </DialogTitle>
              {previewTemplate ? (
                <DialogDescription className="mt-1 text-sm text-muted-foreground">
                  Preview how evaluators will experience this template.
                </DialogDescription>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClosePreview}
              className="cursor-pointer rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-6 pb-8">
            {previewTemplate ? (
              <TemplatePreviewDetails template={previewTemplate} />
            ) : (
              <p className="text-sm text-muted-foreground">Loading template details…</p>
            )}
          </div>

          <div className="flex items-center justify-end border-t bg-muted/10 px-6 py-4">
            <Button
              type="button"
              onClick={onClosePreview}
              className="min-w-[100px] cursor-pointer font-medium"
            >
              Close
            </Button>
          </div>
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
  const likertScaleOptions = getLikertScaleOptions(template.likert_scale)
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
      <div className="rounded-xl border border-blue-200/60 bg-blue-50/50 p-4 shadow-none dark:border-blue-900/40 dark:bg-blue-900/20">
        <div className="mb-3 flex items-center gap-2">
          <Info className="h-4 w-4 text-blue-500" />
          <span className="text-xs font-semibold uppercase tracking-wide text-blue-600 opacity-80 dark:text-blue-400">
            Template Summary
          </span>
        </div>
        <dl className="grid grid-cols-1 gap-3 border-t border-blue-200/50 pt-3 dark:border-blue-900/50 sm:grid-cols-[1.35fr_1fr_1fr_0.75fr] sm:gap-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Intended evaluator
            </dt>
            <dd className="mt-1 text-sm capitalize text-foreground">
              {template.intended_evaluator.replace('_', ' ')}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Likert scale
            </dt>
            <dd className="mt-1 text-sm text-foreground">
              {template.likert_scale.replace('_', '-')}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Status
            </dt>
            <dd className="mt-1 text-sm capitalize text-foreground">
              {template.status}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Version
            </dt>
            <dd className="mt-1 text-sm text-foreground">
              v{template.version}
            </dd>
          </div>
        </dl>
      </div>
      <div className="space-y-6">
        {template.criteria.map((criterion, criterionIndex) => {
          const criterionQuestions = likertByCriterion.get(criterion.id) ?? []
          const romanNumerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
          const romanIndex = romanNumerals[criterionIndex] ?? String(criterionIndex + 1)
          const criterionTitle = criterion.title || 'Untitled criterion'

          return (
            <section
              key={criterion.id}
              className="overflow-hidden rounded-xl border border-border/60 bg-background"
              aria-label={criterionTitle}
            >
              <div className="flex flex-col gap-3 border-b border-border/50 bg-muted/10 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-end sm:gap-0">
                <h3 className="text-sm font-semibold text-foreground">
                  <span>{romanIndex}. </span>
                  <span className="uppercase">{criterionTitle}</span>
                  <span> ({criterion.weight_pct}%)</span>
                </h3>
                <div aria-hidden="true" className="hidden sm:block" />
                <div className="hidden self-start sm:block sm:justify-self-end">
                  <div
                    className="grid gap-3"
                    style={{
                      gridTemplateColumns: `repeat(${likertScaleOptions.length}, minmax(64px, 64px))`,
                    }}
                  >
                    {likertScaleOptions.map((option) => (
                      <span
                        key={`${criterion.id}-label-${option.value}`}
                        className="w-16 text-center text-[10px] font-bold uppercase leading-tight tracking-wide text-primary/85"
                      >
                        {option.label}
                      </span>
                    ))}
                  </div>
                </div>
                {criterion.description ? (
                  <p className="mt-1 text-xs text-muted-foreground">{criterion.description}</p>
                ) : null}
              </div>

              <div className="divide-y">
                {criterionQuestions.length > 0 ? (
                  criterionQuestions.map((question) => (
                    <div
                      key={question.id}
                      className="flex flex-col gap-4 px-4 py-4 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-start sm:gap-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`${questionPromptClass} sm:pr-4`}>
                          {question.prompt}
                          {question.is_required ? (
                            <span className="text-destructive">*</span>
                          ) : null}
                        </p>
                      </div>

                      <div aria-hidden="true" className="hidden sm:block" />

                      <div
                        className="grid gap-3 self-start sm:justify-self-end"
                        style={{
                          gridTemplateColumns: `repeat(${likertScaleOptions.length}, minmax(64px, 64px))`,
                        }}
                        aria-hidden="true"
                      >
                        {likertScaleOptions.map((option) => (
                          <div
                            key={option.value}
                            className="flex h-10 w-16 items-center justify-center"
                          >
                            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border text-sm font-semibold text-muted-foreground opacity-60">
                              {option.value}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="px-4 py-4">
                    <p className="text-xs text-muted-foreground">No rating questions yet.</p>
                  </div>
                )}
              </div>
            </section>
          )
        })}
      </div>
      <section className="overflow-hidden rounded-xl border border-border/60 bg-background">
        <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-4 py-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">
            Open-Ended Questions
          </h3>
          <span className="rounded bg-blue-100/50 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-blue-600">
            {openEndedQuestions.length} Question{openEndedQuestions.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="divide-y">
          {openEndedQuestions.length > 0 ? (
            openEndedQuestions.map((question) => (
              <div key={question.id} className="px-4 py-4">
                <div className="flex items-start justify-between gap-4">
                  <p className={questionPromptClass}>{question.prompt?.trim() || 'Open-ended question'}</p>
                  <span
                    className={
                      question.is_required
                        ? 'text-xs font-semibold uppercase tracking-wide text-destructive'
                        : 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'
                    }
                  >
                    {question.is_required ? 'Required' : 'Optional'}
                  </span>
                </div>
                <Textarea
                  value=""
                  readOnly
                  disabled
                  aria-label={question.prompt?.trim() || 'Open-ended question'}
                  placeholder="Feel free to share your thoughts or experiences."
                  className="mt-3 min-h-[120px] rounded-lg border border-border bg-background placeholder:text-muted-foreground disabled:bg-background disabled:opacity-100"
                />
              </div>
            ))
          ) : (
            <div className="px-4 py-4">
              <p className="text-xs text-muted-foreground">No open-ended prompts included.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
