import { AlertTriangle, X } from 'lucide-react'

import { Button } from '@/components/ui/button'

import type { EvaluationIntegrityIssue } from './evaluation-integrity'

type EvaluationIntegritySummaryBannerProps = {
  issues: EvaluationIntegrityIssue[]
  onReviewHighlighted: () => void
  onDismiss: () => void
}

export function EvaluationIntegritySummaryBanner({
  issues,
  onReviewHighlighted,
  onDismiss,
}: EvaluationIntegritySummaryBannerProps) {
  if (issues.length === 0) {
    return null
  }

  return (
    <div className="sticky top-3 z-20">
      <section className="rounded-xl border border-amber-200/90 bg-amber-50/90 p-4 shadow-sm backdrop-blur">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-amber-950">Please Review Your Answers</h2>
              <p className="max-w-[64ch] text-sm leading-relaxed text-amber-900/85">
                We detected some responses that may need your attention before submitting.
              </p>
              <ul className="space-y-1 text-sm text-amber-950">
                {issues.map((issue) => (
                  <li key={issue.code} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-700" />
                    <div className="space-y-0.5">
                      <p>{issue.message}</p>
                      <p className="text-xs text-amber-900/85">{issue.helperText}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-relaxed text-amber-900/90">
                Review the highlighted sections below. You may still submit once you confirm your
                responses are correct.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 cursor-pointer rounded-md text-amber-800 hover:bg-amber-100 hover:text-amber-900"
            aria-label="Dismiss warning summary"
            onClick={onDismiss}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="cursor-pointer border-amber-300 bg-white/70 text-amber-900 hover:bg-amber-100/70"
            onClick={onReviewHighlighted}
          >
            Review Highlighted Questions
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
      </section>
    </div>
  )
}
