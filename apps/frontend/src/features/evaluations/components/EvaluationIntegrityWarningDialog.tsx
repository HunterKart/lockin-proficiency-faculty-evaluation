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

import { getValidationRuleHelperText } from './submission-validation-display'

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-border/70 p-6 shadow-xl sm:max-w-[620px] sm:p-8">
        <DialogHeader className="space-y-4 text-left">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <DialogTitle className="text-2xl font-semibold tracking-tight">
              Review Your Responses
            </DialogTitle>
          </div>
          <DialogDescription className="max-w-[52ch] text-base leading-relaxed text-muted-foreground">
            Some responses appear generic, repetitive, or similar to previous answers. You may
            continue, but revising is recommended.
          </DialogDescription>
        </DialogHeader>

        <section className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-amber-950">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <BadgeAlert className="h-4 w-4 text-amber-700" />
            <span>Detected responses to review</span>
          </div>
          <ul className="space-y-2">
            {rules.map((rule) => (
              <li
                key={`${rule.code}:${rule.question_id ?? 'submission'}`}
                className="flex items-start gap-2 text-sm leading-relaxed"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-medium text-amber-950">{rule.message}</p>
                  <p className="text-amber-900/85">{getValidationRuleHelperText(rule)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <DialogFooter className="grid gap-3 pt-2 sm:flex sm:justify-end">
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
          >
            Submit Anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
