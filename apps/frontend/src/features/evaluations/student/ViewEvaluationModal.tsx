import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'

type ViewEvaluationModalProps = {
  isOpen: boolean
  onClose: () => void
  facultyName?: string
  edpCode?: string
  courseCode?: string
  submittedDate?: string
}

export default function ViewEvaluationModal({
  isOpen,
  onClose,
  facultyName,
  edpCode,
  courseCode,
  submittedDate,
}: ViewEvaluationModalProps) {
  return (
    <EvaluationSubmissionModal
      open={isOpen}
      onClose={onClose}
      submittedDate={submittedDate}
      profileFields={[
        { label: 'Teacher Name', value: facultyName ?? 'Dr. Alexander Y. Bucol' },
        { label: 'EDP Code', value: edpCode ?? '44760' },
        { label: 'Course Code', value: courseCode ?? 'IT-CPSTONE40' },
      ]}
    />
  )
}
