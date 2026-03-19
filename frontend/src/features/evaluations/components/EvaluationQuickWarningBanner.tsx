import { AlertTriangle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { EvaluationIntegrityIssue } from '@/features/evaluations/components/evaluation-integrity'
import { cn } from '@/lib/utils'

type EvaluationQuickWarningBannerProps = {
  issues: EvaluationIntegrityIssue[]
  onReviewAnswers: () => void
  onDismiss: () => void
  isDismissing?: boolean
}

export function EvaluationQuickWarningBanner({
  issues,
  onReviewAnswers,
  onDismiss,
  isDismissing = false,
}: EvaluationQuickWarningBannerProps) {
  if (issues.length === 0) {
    return null
  }

  return (
    <section
      className={cn(
        'rounded-xl border border-amber-200/90 bg-amber-50/90 px-4 py-3 shadow-sm transition-opacity duration-200 ease-out motion-reduce:transition-none',
        isDismissing && 'pointer-events-none opacity-0',
      )}
      aria-live="polite"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold text-amber-950">Please Review Your Answers</h2>
            <p className="break-words text-sm leading-relaxed text-amber-900/90">
              We detected that this evaluation was completed very quickly. Please confirm that your
              responses are correct.
            </p>
            <ul className="space-y-1 pt-0.5 text-xs text-amber-900/90">
              {issues.map((issue) => (
                <li key={issue.code} className="flex items-start gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-700" />
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer border-amber-300 bg-white/70 text-amber-900 hover:bg-amber-100/70"
            onClick={onReviewAnswers}
          >
            Review Answers
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="cursor-pointer text-amber-900 hover:bg-amber-100"
            onClick={onDismiss}
          >
            Dismiss
          </Button>
        </div>
      </div>
    </section>
  )
}
