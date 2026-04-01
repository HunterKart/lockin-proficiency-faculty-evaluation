import { ChevronLeft } from 'lucide-react'

import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'
import { useEvaluationHistoryDetail } from '@/hooks/useEvaluationExecution'

type DHViewEvaluationModalProps = {
  isOpen: boolean
  onClose: () => void
  submissionId?: number | null
  facultyName?: string
  edpCode?: string
  department?: string
  submittedDate?: string
}

export default function DHViewEvaluationModal({
  isOpen,
  onClose,
  submissionId,
  facultyName,
  edpCode,
  department,
  submittedDate,
}: DHViewEvaluationModalProps) {
  const detailQuery = useEvaluationHistoryDetail(isOpen ? (submissionId ?? null) : null)
  const detail = detailQuery.data

  return (
    <EvaluationSubmissionModal
      open={isOpen}
      onClose={onClose}
      submittedDate={submittedDate}
      isLoading={detailQuery.isLoading}
      errorMessage={
        detailQuery.isError ? 'Unable to load this submitted evaluation right now.' : null
      }
      template={detail?.template}
      itemsDetail={detail?.items_detail}
      closeLabel="Back"
      closeVariant="outline"
      closeIcon={<ChevronLeft className="h-4 w-4" />}
      profileFields={[
        { label: 'Teacher Name', value: facultyName ?? detail?.faculty.display_name ?? 'Unknown' },
        ...(edpCode || detail?.subject_offering?.edp_code
          ? [
              {
                label: 'Faculty ID / EDP',
                value: edpCode ?? detail?.subject_offering?.edp_code ?? 'Not assigned',
              },
            ]
          : []),
        ...(department || detail?.faculty.department_name
          ? [
              {
                label: 'Department',
                value: department ?? detail?.faculty.department_name ?? 'Unknown department',
              },
            ]
          : []),
      ]}
    />
  )
}
