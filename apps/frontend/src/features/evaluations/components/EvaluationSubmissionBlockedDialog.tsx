import { AlertTriangle } from 'lucide-react'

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

type EvaluationSubmissionBlockedDialogProps = {
  open: boolean
  rules: EvaluationTriggeredRule[]
  onOpenChange: (open: boolean) => void
  onGoBackAndEdit: () => void
}

export function EvaluationSubmissionBlockedDialog({
  open,
  rules,
  onOpenChange,
  onGoBackAndEdit,
}: EvaluationSubmissionBlockedDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl border-border/70 p-0 shadow-xl sm:max-w-[620px]">
        <DialogHeader className="border-b border-border/70 px-6 py-5 text-left">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <DialogTitle className="text-2xl font-semibold tracking-tight">
              Submission Blocked
            </DialogTitle>
          </div>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          <DialogDescription className="max-w-[52ch] text-base leading-relaxed text-muted-foreground">
            Some responses are invalid, meaningless, or inappropriate. Please revise before
            submitting.
          </DialogDescription>

          <section className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-foreground">
            <ul className="space-y-3">
              {rules.map((rule) => (
                <li
                  key={`${rule.code}:${rule.question_id ?? 'submission'}`}
                  className="flex items-start gap-2 text-sm leading-relaxed"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                  <div>
                    <p className="font-medium text-foreground">{rule.message}</p>
                    <p className="text-muted-foreground">{getValidationRuleHelperText(rule)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <DialogFooter className="grid gap-3 border-t border-border/70 px-6 py-4 sm:flex sm:justify-end">
          <Button
            type="button"
            className="w-full cursor-pointer sm:w-auto"
            onClick={onGoBackAndEdit}
          >
            Go Back and Edit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
