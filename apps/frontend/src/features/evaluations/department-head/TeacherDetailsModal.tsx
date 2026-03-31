import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EvaluationStatusPill } from '@/features/evaluations/components/evaluation-list-shared'

export type DepartmentHeadTeacherPreview = {
  facultyName: string
  edpCode?: string
  status: 'Pending' | 'Completed'
  department?: string
  email?: string
  employmentType?: string
}

type TeacherDetailsModalProps = {
  isOpen: boolean
  onClose: () => void
  teacher: DepartmentHeadTeacherPreview | null
  onProceed: () => void
}

export default function TeacherDetailsModal({
  isOpen,
  onClose,
  teacher,
  onProceed,
}: TeacherDetailsModalProps) {
  if (!teacher) {
    return null
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[480px]"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle>Teacher Details</DialogTitle>
          <DialogDescription>
            Review the teacher record before starting the evaluation. Subject assignments are not
            shown in this preview.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 rounded-xl border border-border/70 bg-muted/20 p-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Teacher Name</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{teacher.facultyName}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Status</p>
              <div className="mt-1">
                <EvaluationStatusPill status={teacher.status} />
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Department</p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {teacher.department ?? 'Not provided'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Faculty ID / EDP</p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {teacher.edpCode ?? 'Not provided'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Employment Type</p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {teacher.employmentType ?? 'Not provided'}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-medium text-muted-foreground">Email</p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {teacher.email ?? 'Not provided'}
              </p>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2 sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Back
          </Button>
          {teacher.status === 'Pending' ? (
            <Button
              type="button"
              onClick={() => {
                onClose()
                onProceed()
              }}
            >
              Proceed to Evaluation
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
