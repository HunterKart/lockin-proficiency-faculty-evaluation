import type { ComponentProps, ReactNode } from 'react'
import { Info, X } from 'lucide-react'

import type {
  EvaluationSubmissionItemRead,
  EvaluationTemplateSnapshot,
} from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  EvaluationLikertChoiceGrid,
  EvaluationLikertScaleHeader,
} from '@/features/evaluations/components/EvaluationLikertMatrix'
import { getLikertScaleOptions } from '@/features/evaluations/components/likert-options'
import { cn } from '@/lib/utils'

type EvaluationSubmissionField = {
  label: string
  value: string
}

type EvaluationSubmissionModalProps = {
  open: boolean
  onClose: () => void
  profileFields: EvaluationSubmissionField[]
  submittedDate?: string
  closeLabel?: string
  closeVariant?: ComponentProps<typeof Button>['variant']
  closeIcon?: ReactNode
  template?: EvaluationTemplateSnapshot | null
  itemsDetail?: EvaluationSubmissionItemRead[] | null
  isLoading?: boolean
  errorMessage?: string | null
}

type SubmissionLikertGroup = {
  key: string
  title: string
  items: EvaluationSubmissionItemRead[]
}

type SubmissionOpenQuestion = {
  key: string
  prompt: string
  answer: string
}

function toRomanNumeral(value: number): string {
  const numerals: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]

  let remainder = value
  let result = ''

  for (const [amount, numeral] of numerals) {
    while (remainder >= amount) {
      result += numeral
      remainder -= amount
    }
  }

  return result
}

function buildLikertGroups(itemsDetail: EvaluationSubmissionItemRead[]): SubmissionLikertGroup[] {
  const groups = new Map<string, SubmissionLikertGroup>()

  itemsDetail
    .filter((item) => item.response_type === 'likert')
    .forEach((item, index) => {
      const key = item.criterion_title?.trim() || `criterion-${index + 1}`
      const existing = groups.get(key)
      if (existing) {
        existing.items.push(item)
        return
      }

      groups.set(key, {
        key,
        title: item.criterion_title?.trim() || `Criterion ${groups.size + 1}`,
        items: [item],
      })
    })

  return Array.from(groups.values())
}

function buildOpenQuestions(itemsDetail: EvaluationSubmissionItemRead[]): SubmissionOpenQuestion[] {
  return itemsDetail
    .filter((item) => item.response_type === 'open_ended')
    .map((item, index) => ({
      key: String(item.question_id ?? `open-${index + 1}`),
      prompt: item.question_prompt,
      answer: item.text_value?.trim() || 'No response recorded.',
    }))
}

export function EvaluationSubmissionModal({
  open,
  onClose,
  profileFields,
  submittedDate,
  closeLabel = 'Close',
  closeVariant = 'default',
  closeIcon,
  template = null,
  itemsDetail = null,
  isLoading = false,
  errorMessage = null,
}: EvaluationSubmissionModalProps) {
  const profileGridColumnsClass =
    profileFields.length >= 4
      ? 'md:grid-cols-4'
      : profileFields.length === 3
        ? 'md:grid-cols-3'
        : profileFields.length === 2
          ? 'md:grid-cols-2'
          : 'md:grid-cols-1'

  const likertOptions = getLikertScaleOptions(template?.likert_scale ?? '5_point')
  const likertGroups = buildLikertGroups(itemsDetail ?? [])
  const openQuestions = buildOpenQuestions(itemsDetail ?? [])

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose()
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="!flex max-h-[90vh] w-[min(96vw,72rem)] !max-w-[72rem] flex-col gap-0 overflow-hidden p-0 shadow-xl"
      >
        <div className="sticky top-0 z-20 flex items-center justify-between border-b bg-background px-6 py-4">
          <div>
            <DialogTitle className="text-xl font-semibold tracking-tight text-foreground">
              View Evaluation Details
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              Reviewing the submitted performance evaluation for the current term.
            </DialogDescription>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          <section className="rounded-xl border border-sky-200/60 bg-sky-50/40 p-4 dark:border-sky-900/40 dark:bg-sky-900/20">
            <div className="mb-3 flex items-center gap-2">
              <Info className="h-4 w-4 text-sky-600 dark:text-sky-300" />
              <span className="text-sm font-semibold uppercase tracking-[0.08em] text-sky-950 dark:text-sky-100">
                Evaluation For
              </span>
            </div>
            <div
              className={cn(
                'grid grid-cols-1 gap-4 border-t border-sky-200/60 pt-3 dark:border-sky-900/50',
                profileGridColumnsClass,
              )}
            >
              {profileFields.map((field) => (
                <div key={field.label}>
                  <p className="text-xs font-medium text-muted-foreground">{field.label}</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">{field.value}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-amber-950">
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div className="space-y-1 text-sm leading-6">
                <p className="font-semibold">Read-Only View</p>
                <p>
                  This evaluation has already been submitted on{' '}
                  <span className="font-medium">{submittedDate ?? 'Submission recorded'}</span> and
                  can no longer be edited.
                </p>
              </div>
            </div>
          </section>

          {isLoading ? (
            <section className="rounded-xl border border-border/70 bg-card px-5 py-8 text-sm text-muted-foreground shadow-sm">
              Loading submitted evaluation details…
            </section>
          ) : errorMessage ? (
            <section className="rounded-xl border border-destructive/40 bg-destructive/5 px-5 py-8 text-sm text-destructive shadow-sm">
              {errorMessage}
            </section>
          ) : (
            <>
              <TooltipProvider>
                <div className="space-y-5">
                  {likertGroups.map((group, groupIndex) => (
                    <section
                      key={group.key}
                      className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm"
                    >
                      <div className="flex flex-col gap-3 border-b border-border/50 bg-muted/20 px-4 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-end sm:gap-0">
                        <h3 className="text-sm font-semibold text-foreground">
                          {toRomanNumeral(groupIndex + 1)}. {group.title}
                        </h3>
                        <div aria-hidden="true" className="hidden sm:block" />
                        <EvaluationLikertScaleHeader options={likertOptions} />
                      </div>
                      <div className="divide-y divide-border/50">
                        {group.items.map((item, itemIndex) => (
                          <div
                            key={`${group.key}-${item.question_id ?? itemIndex + 1}`}
                            className="flex flex-col gap-4 px-4 py-4 sm:grid sm:grid-cols-[minmax(0,1fr)_3rem_auto] sm:items-start sm:gap-0"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm leading-6 text-foreground">
                                {itemIndex + 1}. {item.question_prompt}
                              </p>
                            </div>
                            <div aria-hidden="true" className="hidden sm:block" />
                            <EvaluationLikertChoiceGrid
                              mode="readonly"
                              options={likertOptions}
                              questionText={item.question_prompt}
                              selectedValue={item.likert_value ?? undefined}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </TooltipProvider>

              <section className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
                <div className="border-b border-border/50 bg-muted/20 px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-foreground">Open-Ended Questions</h3>
                </div>
                <div className="divide-y divide-border/50">
                  {openQuestions.length > 0 ? (
                    openQuestions.map((question, index) => (
                      <div key={question.key} className="space-y-3 px-5 py-5">
                        <div className="flex items-start justify-between gap-4">
                          <label className="text-sm font-medium leading-6 text-foreground">
                            {index + 1}. {question.prompt}
                          </label>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-muted/10 p-4 text-sm leading-6 text-foreground/90">
                          {question.answer}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="px-5 py-8 text-sm text-muted-foreground">
                      No open-ended responses were included in this submission.
                    </div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        <div className="sticky bottom-0 z-20 border-t bg-background/95 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex justify-end">
            <Button type="button" variant={closeVariant} onClick={onClose} className="gap-1.5">
              {closeIcon}
              <span>{closeLabel}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
