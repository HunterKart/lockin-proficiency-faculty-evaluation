import { ChevronLeft } from 'lucide-react'

import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'

type DHViewEvaluationModalProps = {
  isOpen: boolean
  onClose: () => void
  facultyName?: string
  edpCode?: string
  department?: string
  submittedDate?: string
}

export default function DHViewEvaluationModal({
  isOpen,
  onClose,
  facultyName,
  edpCode,
  department,
  submittedDate,
}: DHViewEvaluationModalProps) {
  return (
    <EvaluationSubmissionModal
      open={isOpen}
      onClose={onClose}
      submittedDate={submittedDate}
      closeLabel="Back"
      closeVariant="outline"
      closeIcon={<ChevronLeft className="h-4 w-4" />}
      profileFields={[
        { label: 'Teacher Name', value: facultyName ?? 'Dr. Alexander Y. Bucol' },
        ...(edpCode ? [{ label: 'Faculty ID / EDP', value: edpCode }] : []),
        ...(department ? [{ label: 'Department', value: department }] : []),
      ]}
    />
  )
}
