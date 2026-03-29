import type { ComponentProps, ReactNode } from 'react'
import { Info, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  FACULTY_EVALUATION_SECTIONS,
  LIKERT_SCALE_OPTIONS,
  REQUIRED_OPEN_ENDED_QUESTION,
} from '@/features/evaluations/components/faculty-evaluation-content'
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
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const
const MOCK_RATING_CYCLE = [4, 4, 5, 3, 4, 5, 4, 3, 4, 5, 4, 3, 5]

const MOCK_OPEN_QUESTIONS = [
  {
    id: 1,
    text: REQUIRED_OPEN_ENDED_QUESTION,
    answer:
      'The instructor consistently explains lessons clearly, gives timely feedback, and keeps class activities aligned with the learning outcomes. The practical examples and structured assessments helped me understand the course better throughout the term.',
    required: true,
  },
  {
    id: 2,
    text: 'What teaching practices worked best for you?',
    answer:
      'The guided examples and activity-based discussions were the most effective for me because they made difficult concepts easier to apply.',
    required: false,
  },
] as const

function getMockRating(sectionIndex: number, criterionIndex: number): number {
  const seed = sectionIndex * 11 + criterionIndex * 7
  return MOCK_RATING_CYCLE[seed % MOCK_RATING_CYCLE.length] ?? 4
}

export function EvaluationSubmissionModal({
  open,
  onClose,
  profileFields,
  submittedDate,
  closeLabel = 'Close',
  closeVariant = 'default',
  closeIcon,
}: EvaluationSubmissionModalProps) {
  const profileGridColumnsClass =
    profileFields.length >= 4
      ? 'md:grid-cols-4'
      : profileFields.length === 3
        ? 'md:grid-cols-3'
        : profileFields.length === 2
          ? 'md:grid-cols-2'
          : 'md:grid-cols-1'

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
        className="flex max-h-[88vh] w-[92vw] max-w-[1100px] flex-col gap-0 overflow-hidden p-0 shadow-xl"
        onInteractOutside={(event) => event.preventDefault()}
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
              <span className="text-sm font-medium text-sky-950 dark:text-sky-100">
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
                  <span className="font-medium">{submittedDate ?? 'Oct 15, 2025'}</span> and can no
                  longer be edited.
                </p>
              </div>
            </div>
          </section>

          <div className="space-y-5">
            {FACULTY_EVALUATION_SECTIONS.map((section, sectionIndex) => {
              const sectionNumber = ROMAN_NUMERALS[sectionIndex] ?? String(sectionIndex + 1)

              return (
                <section
                  key={section.id}
                  className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm"
                >
                  <div className="flex items-center justify-between border-b border-border/50 bg-muted/20 px-5 py-3.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      {sectionNumber}. {section.title} ({section.weight}%)
                    </h3>
                    <div className="hidden w-[340px] grid-cols-5 place-items-center text-center text-[10px] font-medium text-muted-foreground md:grid">
                      {LIKERT_SCALE_OPTIONS.map((option) => (
                        <span key={`${section.id}-label-${option.value}`}>{option.label}</span>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-border/50">
                    {section.criteria.map((criterion, criterionIndex) => {
                      const selectedRating = getMockRating(sectionIndex, criterionIndex)

                      return (
                        <div
                          key={`${section.id}-${criterionIndex + 1}`}
                          className="flex flex-col gap-4 px-5 py-4 md:flex-row md:items-center"
                        >
                          <div className="flex-1 pr-4">
                            <p className="text-sm leading-6 text-foreground">
                              {criterionIndex + 1}. {criterion}{' '}
                              <span className="font-medium text-destructive">*</span>
                            </p>
                          </div>
                          <div className="grid w-full grid-cols-5 gap-1 md:w-[340px] md:gap-0">
                            {LIKERT_SCALE_OPTIONS.map((option) => {
                              const isSelected = selectedRating === option.value

                              return (
                                <div
                                  key={`${section.id}-${criterionIndex + 1}-${option.value}`}
                                  className={cn(
                                    'flex h-9 w-9 items-center justify-center rounded-full border text-sm font-semibold',
                                    isSelected
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border text-muted-foreground/60',
                                  )}
                                >
                                  {option.value}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </div>

          <section className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
            <div className="border-b border-border/50 bg-muted/20 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-foreground">Open-Ended Questions</h3>
            </div>
            <div className="divide-y divide-border/50">
              {MOCK_OPEN_QUESTIONS.map((question) => (
                <div key={question.id} className="space-y-3 px-5 py-5">
                  <div className="flex items-start justify-between gap-4">
                    <label className="text-sm font-medium leading-6 text-foreground">
                      {question.text}
                    </label>
                    <span
                      className={cn(
                        'text-xs font-medium',
                        question.required ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {question.required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-muted/10 p-4 text-sm leading-6 text-foreground/90">
                    {question.answer}
                  </div>
                </div>
              ))}
            </div>
          </section>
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
