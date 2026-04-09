import { AlertTriangle, ChevronRight } from 'lucide-react'

import type { EvaluationTriggeredRule } from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'

import {
  getValidationBannerHeadline,
  getValidationRuleHeadline,
  getValidationRuleHelperText,
  getValidationRuleSeverity,
} from './submission-validation-display'

type EvaluationReviewSummaryBarProps = {
  rules: EvaluationTriggeredRule[]
  onJumpToRule: (rule: EvaluationTriggeredRule) => void
  onDismiss: () => void
  dismissDisabled?: boolean
  forceBlockingHeadline?: boolean
}

export function EvaluationReviewSummaryBar({
  rules,
  onJumpToRule,
  onDismiss,
  dismissDisabled = false,
  forceBlockingHeadline = false,
}: EvaluationReviewSummaryBarProps) {
  const headline = forceBlockingHeadline
    ? 'Some responses must be corrected before submitting.'
    : getValidationBannerHeadline(rules)

  return (
    <section className="rounded-lg border border-amber-200/90 bg-amber-50/45 px-3 py-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-amber-200/80 pb-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
          <p className="text-sm font-medium text-amber-950">{headline}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          className="h-8 cursor-pointer px-2 text-amber-900 hover:bg-amber-100/70 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={onDismiss}
          disabled={dismissDisabled}
        >
          Dismiss
        </Button>
      </div>

      {rules.length > 0 ? (
        <ul className="mt-2 divide-y divide-amber-200/80">
          {rules.map((rule) => {
            const severity = getValidationRuleSeverity(rule)
            const isBlock = severity === 'block'

            return (
              <li
                key={`${rule.code}:${rule.question_id ?? 'submission'}`}
                className="flex items-start gap-3 px-2 py-3 first:pt-2"
              >
                <span
                  aria-hidden="true"
                  className={
                    isBlock
                      ? 'mt-2 h-2 w-2 shrink-0 rounded-full bg-destructive'
                      : 'mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-700'
                  }
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <p
                    className={
                      isBlock
                        ? 'text-sm font-semibold text-destructive'
                        : 'text-sm font-semibold text-amber-950'
                    }
                  >
                    {getValidationRuleHeadline(rule)}
                  </p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {getValidationRuleHelperText(rule)}
                  </p>
                </div>

                <div className="flex shrink-0 items-center self-stretch">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={
                      isBlock
                        ? 'h-8 w-8 cursor-pointer text-destructive hover:bg-destructive/10 hover:text-destructive'
                        : 'h-8 w-8 cursor-pointer text-amber-800 hover:bg-amber-100/70 hover:text-amber-900'
                    }
                    onClick={() => onJumpToRule(rule)}
                    aria-label={`Go to issue: ${getValidationRuleHeadline(rule)}`}
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
