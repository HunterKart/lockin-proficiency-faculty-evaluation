import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type UnsavedChangesDialogProps = {
  open: boolean
  onOpenChange?: (open: boolean) => void
  title?: string
  description?: string
  details?: string
  continueLabel?: string
  leaveLabel?: string
  saveLabel?: string
  savingLabel?: string
  onContinue: () => void
  onLeave: () => void
  onSaveAndLeave?: () => void
  isSaving?: boolean
  isSaveDisabled?: boolean
  isLeaveDisabled?: boolean
  isContinueDisabled?: boolean
}

export function UnsavedChangesDialog({
  open,
  onOpenChange,
  title = 'Unsaved changes',
  description = 'You have unsaved changes. If you leave, your progress will be lost.',
  details,
  continueLabel = 'Continue editing',
  leaveLabel = 'Leave without saving',
  saveLabel = 'Save and leave',
  savingLabel = 'Saving…',
  onContinue,
  onLeave,
  onSaveAndLeave,
  isSaving = false,
  isSaveDisabled = false,
  isLeaveDisabled = false,
  isContinueDisabled = false,
}: UnsavedChangesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        <DialogHeader className="space-y-3 text-left">
          <DialogTitle className="text-2xl">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {details ? (
          <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
            {details}
          </div>
        ) : null}
        <DialogFooter className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            onClick={onContinue}
            disabled={isContinueDisabled || isSaving}
          >
            {continueLabel}
          </Button>
          {onSaveAndLeave ? (
            <Button
              type="button"
              variant="default"
              className="w-full sm:w-auto"
              onClick={onSaveAndLeave}
              disabled={isSaveDisabled || isSaving}
            >
              {isSaving ? savingLabel : saveLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="destructive"
            className="w-full sm:w-auto"
            onClick={onLeave}
            disabled={isLeaveDisabled || isSaving}
          >
            {leaveLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
