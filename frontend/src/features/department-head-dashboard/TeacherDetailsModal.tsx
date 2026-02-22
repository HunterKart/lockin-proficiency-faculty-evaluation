import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

export type DH_Teacher = {
  id: number
  faculty_name: string
  edp_code?: string
  faculty_avatar?: string
  status: string
  department?: string
  email?: string
  employment_type?: string
}

type TeacherDetailsModalProps = {
  isOpen: boolean
  onClose: () => void
  teacher: DH_Teacher | null
  onProceed: () => void
}

export default function TeacherDetailsModal({
  isOpen,
  onClose,
  teacher,
  onProceed,
}: TeacherDetailsModalProps) {
  if (!teacher) return null

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle>Teacher Details</DialogTitle>
          <DialogDescription>
            Review the details below before starting the evaluation. No subject assignments are
            shown.
          </DialogDescription>
        </DialogHeader>

        <div className="h-px bg-border/80 my-2" />

        <div className="py-2 space-y-4">
          <div className="text-center">
            <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
              Teacher Name
            </div>
            <div className="font-medium text-xl leading-tight">{teacher.faculty_name}</div>
          </div>
          <div className="grid grid-cols-2 gap-y-4 gap-x-6 bg-muted/20 p-4 rounded-lg border border-border/50">
            <div>
              <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
                Status
              </div>
              <div>
                {teacher.status === 'Pending' ? (
                  <Badge
                    variant="outline"
                    className="border-orange-200 bg-orange-50 text-orange-600 rounded-md gap-1 font-normal dark:border-orange-900/50 dark:bg-orange-900/20"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
                    Pending
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-green-200 bg-green-50 text-green-600 rounded-md gap-1 font-normal dark:border-green-900/50 dark:bg-green-900/20"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
                    Completed
                  </Badge>
                )}
              </div>
            </div>
            {teacher.department && (
              <div>
                <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
                  Department
                </div>
                <div className="text-[13px] font-medium text-foreground">{teacher.department}</div>
              </div>
            )}
            {teacher.edp_code && (
              <div>
                <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
                  Faculty ID / EDP
                </div>
                <div className="text-[13px] font-medium text-foreground">{teacher.edp_code}</div>
              </div>
            )}
            {teacher.employment_type && (
              <div>
                <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
                  Employment Type
                </div>
                <div className="text-[13px] font-medium text-foreground">
                  {teacher.employment_type}
                </div>
              </div>
            )}
            {teacher.email && (
              <div className="col-span-2">
                <div className="text-xs uppercase font-semibold text-muted-foreground tracking-wider mb-1">
                  Email
                </div>
                <div className="text-[13px] font-medium text-foreground">{teacher.email}</div>
              </div>
            )}
          </div>
        </div>

        <div className="h-px bg-border/80 mt-2 mb-2" />

        <DialogFooter className="flex-col sm:flex-row gap-3 pt-2">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Back
          </Button>
          {teacher.status === 'Pending' && (
            <Button
              onClick={() => {
                onClose()
                onProceed()
              }}
              className="w-full sm:w-auto font-semibold"
            >
              Proceed to Evaluation
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
