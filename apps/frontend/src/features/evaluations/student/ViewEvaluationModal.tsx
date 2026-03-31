import { EvaluationSubmissionModal } from '@/features/evaluations/components/EvaluationSubmissionModal'
import { useEvaluationHistoryDetail } from '@/hooks/useEvaluationExecution'

type ViewEvaluationModalProps = {
  isOpen: boolean
  onClose: () => void
  submissionId?: number | null
  facultyName?: string
  edpCode?: string
  courseCode?: string
  submittedDate?: string
}

export default function ViewEvaluationModal({
  isOpen,
  onClose,
  submissionId,
  facultyName,
  edpCode,
  courseCode,
  submittedDate,
}: ViewEvaluationModalProps) {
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
      profileFields={[
        { label: 'Teacher Name', value: facultyName ?? detail?.faculty.display_name ?? 'Unknown' },
        {
          label: 'EDP Code',
          value: edpCode ?? detail?.subject_offering?.edp_code ?? 'Not assigned',
        },
        {
          label: 'Course Code',
          value: courseCode ?? detail?.subject?.subject_name_abbreviated ?? 'Unknown course',
        },
      ]}
    />
  )
}
