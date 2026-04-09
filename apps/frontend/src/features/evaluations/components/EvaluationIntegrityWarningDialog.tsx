import { AlertTriangle, BadgeAlert } from 'lucide-react'

import type { EvaluationTriggeredRule } from '@/api/evaluations/execution'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

import {
  getValidationRuleSeverity,
  getValidationRuleHeadline,
  getValidationRuleHelperText,
} from './submission-validation-display'

type EvaluationIntegrityWarningDialogProps = {
  open: boolean
  rules: EvaluationTriggeredRule[]
  onOpenChange: (open: boolean) => void
  onSubmitAnyway: () => void
  onReview: () => void
}

export function EvaluationIntegrityWarningDialog({
  open,
  rules,
  onOpenChange,
  onSubmitAnyway,
  onReview,
}: EvaluationIntegrityWarningDialogProps) {
  const hasBlockingRule = rules.some((rule) => rule.action === 'block')
  const hasWarnRule = rules.some((rule) => rule.action === 'warn')

  if (!hasWarnRule && !hasBlockingRule) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl border-border/70 p-0 shadow-xl sm:max-w-[620px]">
        <DialogHeader className="border-b border-border/70 px-6 py-5 text-left">
          <div className="flex items-center gap-3">
            <span
              className={
                hasBlockingRule
                  ? 'inline-flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive'
                  : 'inline-flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700'
              }
            >
              <AlertTriangle className="h-5 w-5" />
            </span>
            <DialogTitle className="text-2xl font-semibold tracking-tight">
              Review Your Responses
            </DialogTitle>
          </div>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          <DialogDescription className="max-w-[52ch] text-base leading-relaxed text-muted-foreground">
            {hasBlockingRule
              ? 'Some responses need attention before you can continue. Review the red issues first, then use Review Responses to update the affected answers.'
              : 'These responses should be reviewed before you submit. You can go back and revise them, or continue with Submit Anyway if the answers still reflect your evaluation.'}
          </DialogDescription>

          <section
            className={
              hasBlockingRule
                ? 'rounded-xl border border-destructive/15 bg-destructive/5 p-4 text-foreground'
                : 'rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-amber-950'
            }
          >
            <div
              className={
                hasBlockingRule
                  ? 'mb-3 flex items-center gap-2 text-sm font-semibold text-destructive'
                  : 'mb-3 flex items-center gap-2 text-sm font-semibold'
              }
            >
              <BadgeAlert
                className={hasBlockingRule ? 'h-4 w-4 text-destructive' : 'h-4 w-4 text-amber-700'}
              />
              <span>Detected Issues:</span>
            </div>
            <ul
              className={
                hasBlockingRule ? 'divide-y divide-destructive/15' : 'divide-y divide-amber-200/80'
              }
            >
              {rules.map((rule) => {
                const isBlock = getValidationRuleSeverity(rule) === 'block'

                return (
                  <li
                    key={`${rule.code}:${rule.question_id ?? 'submission'}`}
                    className="flex items-start gap-2 py-3 text-sm leading-relaxed first:pt-0 last:pb-0"
                  >
                    <AlertTriangle
                      className={
                        isBlock
                          ? 'mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive'
                          : 'mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700'
                      }
                    />
                    <div>
                      <p
                        className={
                          isBlock ? 'font-medium text-destructive' : 'font-medium text-amber-950'
                        }
                      >
                        {getValidationRuleHeadline(rule)}
                      </p>
                      <p
                        className={
                          isBlock
                            ? 'text-xs leading-5 text-muted-foreground'
                            : 'text-xs leading-5 text-amber-900/85'
                        }
                      >
                        {getValidationRuleHelperText(rule)}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>

        <DialogFooter className="grid gap-3 border-t border-border/70 px-6 py-4 sm:flex sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="w-full cursor-pointer sm:w-auto"
            onClick={onReview}
          >
            Review Responses
          </Button>
          <Button
            type="button"
            className="w-full cursor-pointer sm:w-auto"
            onClick={onSubmitAnyway}
            disabled={hasBlockingRule}
          >
            Submit Anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
