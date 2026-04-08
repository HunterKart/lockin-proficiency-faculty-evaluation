import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type EvaluationUnsavedChangesDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onStay: () => void
  onLeave: () => void
  isLeaving?: boolean
}

export function EvaluationUnsavedChangesDialog({
  open,
  onOpenChange,
  onStay,
  onLeave,
  isLeaving = false,
}: EvaluationUnsavedChangesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="gap-0 overflow-hidden rounded-2xl border-border/70 p-0 shadow-xl sm:max-w-lg"
        dismissOnInteractOutside={false}
      >
        <DialogHeader className="border-b border-border/70 px-6 py-5 text-left">
          <DialogTitle className="text-xl font-semibold">Unsaved Changes</DialogTitle>
        </DialogHeader>
        <div className="px-6 py-5">
          <DialogDescription className="leading-relaxed text-muted-foreground">
            You have unsaved changes in this evaluation.
            <br />
            If you leave this page, the current draft for this evaluation will be discarded.
          </DialogDescription>
        </div>
        <DialogFooter className="flex flex-col-reverse gap-2 border-t border-border/70 px-6 py-4 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="w-full cursor-pointer sm:w-auto"
            onClick={onLeave}
            disabled={isLeaving}
          >
            {isLeaving ? 'Leaving...' : 'Leave Page'}
          </Button>
          <Button
            type="button"
            className="w-full cursor-pointer sm:w-auto"
            onClick={onStay}
            disabled={isLeaving}
          >
            Stay and Continue Evaluation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
