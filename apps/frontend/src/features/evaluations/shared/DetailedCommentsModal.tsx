import type { JSX } from 'react'
import { Download, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export type DetailedCommentsFeedbackFilter =
  | 'all'
  | 'positive'
  | 'neutral'
  | 'constructive'

type DetailedCommentsTone = Exclude<DetailedCommentsFeedbackFilter, 'all'>

type DetailedCommentsComment = {
  id: string
  sentiment: DetailedCommentsTone
  text: string
}

type DetailedCommentsQuestion = {
  prompt: string
  comments: DetailedCommentsComment[]
}

function getCommentCount(
  question: DetailedCommentsQuestion,
  sentiment: DetailedCommentsFeedbackFilter,
): number {
  if (sentiment === 'all') {
    return question.comments.length
  }

  return question.comments.filter((comment) => comment.sentiment === sentiment).length
}

export function getDefaultDetailedCommentsFilter(
  questionPrompt: string,
): DetailedCommentsFeedbackFilter {
  return questionPrompt.toLowerCase().includes('improve') ? 'constructive' : 'all'
}

function getVisibleQuestionComments(
  question: DetailedCommentsQuestion,
  filter: DetailedCommentsFeedbackFilter,
): DetailedCommentsComment[] {
  if (filter === 'all') {
    return question.comments
  }

  return question.comments.filter((comment) => comment.sentiment === filter)
}

function getFeedbackToneClassName(sentiment: DetailedCommentsTone): string {
  if (sentiment === 'positive') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/12 dark:text-emerald-200'
  }
  if (sentiment === 'neutral') {
    return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/25 dark:bg-sky-500/12 dark:text-sky-200'
  }
  return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-200'
}

export function DetailedCommentsModal({
  open,
  onOpenChange,
  questions,
  filterState,
  onFilterChange,
  onExport,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  questions: DetailedCommentsQuestion[]
  filterState: Record<string, DetailedCommentsFeedbackFilter>
  onFilterChange: (questionPrompt: string, filter: DetailedCommentsFeedbackFilter) => void
  onExport: () => void
}): JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-slate-950/40 backdrop-blur-[2px]"
        className="!flex h-[100dvh] max-h-[100dvh] max-w-[100vw] translate-x-[-50%] translate-y-[-50%] flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-auto sm:max-h-[80vh] sm:w-[min(100vw-2rem,840px)] sm:max-w-[840px] sm:rounded-[1rem] sm:border"
      >
        <div className="sticky top-0 z-10 border-b border-border bg-card">
          <DialogHeader className="flex-row items-start justify-between gap-4 px-6 py-5 text-left">
            <div className="space-y-1">
              <DialogTitle className="text-2xl font-semibold tracking-tight">
                Detailed Comments
              </DialogTitle>
              <DialogDescription>Evaluation Feedback Overview</DialogDescription>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close Detailed Comments"
                className="size-10 rounded-full text-muted-foreground hover:bg-muted"
              >
                <X className="size-5" />
              </Button>
            </DialogClose>
          </DialogHeader>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <div className="space-y-6">
            {questions.map((question, index) => {
              const activeFilter =
                filterState[question.prompt] ?? getDefaultDetailedCommentsFilter(question.prompt)
              const visibleComments = getVisibleQuestionComments(question, activeFilter)
              const sectionId = `detailed-comments-question-${index}`

              return (
                <section key={question.prompt} aria-labelledby={sectionId} className="space-y-4">
                  <div className="space-y-3">
                    <h3
                      id={sectionId}
                      className="text-2xl font-semibold tracking-tight text-foreground"
                    >
                      {question.prompt}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { value: 'all', label: 'All Feedback' },
                        { value: 'positive', label: 'Positive' },
                        { value: 'neutral', label: 'Neutral' },
                        { value: 'constructive', label: 'Constructive' },
                      ].map((option) => {
                        const count = getCommentCount(
                          question,
                          option.value as DetailedCommentsFeedbackFilter,
                        )
                        const isActive = activeFilter === option.value

                        return (
                          <Button
                            key={`${question.prompt}-${option.value}`}
                            type="button"
                            variant="ghost"
                            size="md"
                            onClick={() =>
                              onFilterChange(
                                question.prompt,
                                option.value as DetailedCommentsFeedbackFilter,
                              )
                            }
                            className={cn(
                              'h-9 rounded-full border px-3.5 text-sm font-semibold',
                              isActive
                                ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/95'
                                : 'border-border bg-background text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                            )}
                          >
                            {option.label} ({count})
                          </Button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="space-y-3.5">
                    {visibleComments.map((comment) => (
                      <article
                        key={comment.id}
                        className="rounded-[0.9rem] border border-border bg-background/75 px-4 py-4"
                      >
                        <span
                          className={cn(
                            'inline-flex rounded-md border px-2.5 py-0.5 text-xs font-semibold tracking-[0.08em] uppercase',
                            getFeedbackToneClassName(comment.sentiment),
                          )}
                        >
                          {comment.sentiment}
                        </span>
                        <p className="mt-3 text-sm leading-7 text-foreground">{comment.text}</p>
                      </article>
                    ))}
                    {visibleComments.length === 0 ? (
                      <div className="rounded-[0.9rem] border border-dashed border-border bg-background/75 px-4 py-8 text-sm text-muted-foreground">
                        No comments matched the selected sentiment filter.
                      </div>
                    ) : null}
                  </div>

                  {question !== questions[questions.length - 1] ? (
                    <Separator className="mt-6" />
                  ) : null}
                </section>
              )
            })}
          </div>
        </div>

        <DialogFooter className="sticky bottom-0 gap-3 border-t border-border bg-card px-6 py-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onExport}
            className="h-11 rounded-xl px-5"
          >
            <Download className="mr-2 size-4" />
            Export PDF
          </Button>
          <DialogClose asChild>
            <Button type="button" size="lg" className="h-11 rounded-xl px-5">
              Close Detailed View
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
