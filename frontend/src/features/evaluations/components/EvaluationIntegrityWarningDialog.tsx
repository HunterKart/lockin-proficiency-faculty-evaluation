import { AlertTriangle, BadgeAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

import type { EvaluationIntegrityIssue } from './evaluation-integrity'

type EvaluationIntegrityWarningDialogProps = {
  open: boolean
  issues: EvaluationIntegrityIssue[]
  onOpenChange: (open: boolean) => void
  onSubmitAnyway: () => void
  onReview: () => void
}

export function EvaluationIntegrityWarningDialog({
  open,
  issues,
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
              Review Your Evaluation
            </DialogTitle>
          </div>
          <DialogDescription className="max-w-[52ch] text-base leading-relaxed text-muted-foreground">
            We detected some unusual patterns in your evaluation responses. Please confirm that your
            answers accurately reflect your evaluation before submitting.
          </DialogDescription>
        </DialogHeader>

        <section className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-amber-950">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <BadgeAlert className="h-4 w-4 text-amber-700" />
            <span>Detected Issues:</span>
          </div>
          <ul className="space-y-2">
            {issues.map((issue) => (
              <li key={issue.code} className="flex items-start gap-2 text-sm leading-relaxed">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>{issue.message}</span>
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
            Review My Answers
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
