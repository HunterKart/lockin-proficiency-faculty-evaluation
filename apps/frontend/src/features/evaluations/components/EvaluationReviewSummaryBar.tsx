import { AlertTriangle } from 'lucide-react'

import type { EvaluationTriggeredRule } from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'

import { getValidationRuleHelperText } from './submission-validation-display'

type EvaluationReviewSummaryBarProps = {
  rules: EvaluationTriggeredRule[]
  onReviewResponses: () => void
  onDismiss: () => void
}

export function EvaluationReviewSummaryBar({
  rules,
  onReviewResponses,
  onDismiss,
}: EvaluationReviewSummaryBarProps) {
  return (
    <section className="rounded-lg border border-amber-200/90 bg-amber-50/70 px-3 py-2.5 shadow-sm">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-sm font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Some responses may need review before submitting.</span>
        </p>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-8 cursor-pointer border-amber-300 bg-white/70 px-3 text-amber-900 hover:bg-amber-100/70"
            onClick={onReviewResponses}
          >
            Review Responses
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-8 cursor-pointer px-2 text-amber-900 hover:bg-amber-100"
            onClick={onDismiss}
          >
            Dismiss
          </Button>
        </div>
      </div>

      {rules.length > 0 ? (
        <div className="mt-2 border-t border-amber-200/80 pt-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-900/90">
            Server validation summary
          </p>
          <ul className="mt-1 divide-y divide-amber-200/80">
            {rules.map((rule) => (
              <li
                key={`${rule.code}:${rule.question_id ?? 'submission'}`}
                className="flex gap-2 py-2 text-amber-900/90"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-700"
                />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-amber-900">{rule.message}</p>
                  <p className="text-xs text-amber-900/85">{getValidationRuleHelperText(rule)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
